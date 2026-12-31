import * as fs from 'fs';
import * as path from 'path';
import type { Page } from '@playwright/test';
import { captureInPage, Fingerprint } from './fingerprint';
import { compare, namesMatch, Verdict, containerIdentifies } from './compare';
import { Candidate, HealContext, Proposal, Proposer, semanticProposer, similarityProposer } from './proposers';

export type HealStatus = 'original-ok' | 'accepted' | 'abstained' | 'rejected';

export interface CandidateReport {
  idx: number;
  votes: string[];          // proposers that proposed it
  verdict: Verdict;         // healguard's independent identity verdict
  reasons: string[];
  summary: string;          // role "name" in container
}

export interface HealDecision {
  key: string;
  status: HealStatus;
  /** Data-attribute locator for the accepted element in this page session. */
  selector?: string;
  /** A durable locator to put back into the test (Playwright syntax). */
  suggestedLocator?: string;
  candidates: CandidateReport[];
  explanation: string;
  /** Healers that threw instead of voting (a missing API key, a retired model, a timeout). Omitted when none did. */
  proposerErrors?: string[];
  at: string;
}

export interface HealOptions {
  proposers?: Proposer[];
  /** Accept a candidate that only one proposer found. Default true; set false to require agreement. */
  allowSingleVote?: boolean;
  /** Append every decision to this JSONL ledger. Default .healguard/heals.jsonl; null disables. */
  ledgerFile?: string | null;
  intent?: string;
  oldSelector?: string;
  /** Max candidate elements listed on the page (default 400). Elements with the original's role come first; if even those don't fit, healguard abstains. */
  maxCandidates?: number;
}

const CANDIDATE_SELECTOR =
  'a,button,input,select,textarea,label,summary,option,li,td,th,h1,h2,h3,h4,h5,h6,img,svg,[role],[tabindex],[onclick],[aria-label],[title],[data-testid]';

/** Elements that can carry each implicit role (a superset is fine: compare() checks the real role). */
const ROLE_TAGS: Record<string, string> = {
  button: 'button,input', link: 'a[href]', textbox: 'input,textarea', searchbox: 'input', combobox: 'select',
  checkbox: 'input', radio: 'input', slider: 'input', heading: 'h1,h2,h3,h4,h5,h6', img: 'img', listitem: 'li',
  row: 'tr', cell: 'td', navigation: 'nav', dialog: 'dialog', form: 'form',
};

/** List candidate elements on the page with their fingerprints. Runs via CDP, so page CSP does not block it. */
export async function listCandidates(page: Page, tag: string, max = 400): Promise<Candidate[]> {
  return (await collectCandidates(page, tag, '', max)).cands;
}

/**
 * `omitted` counts the elements that could be the original (same tag or role) but did not fit in `max`.
 * While it is above 0, nobody can say that a match is the only one on the page.
 */
async function collectCandidates(page: Page, tag: string, role: string, max: number): Promise<{ cands: Candidate[]; omitted: number }> {
  const likely = [tag, ROLE_TAGS[role], role && `[role^=${cssString(role)}]`].filter(Boolean).join(',');
  const expr = `(() => {
    const capture = ${captureInPage.toString()};
    const sel = ${JSON.stringify(CANDIDATE_SELECTOR)} + ',' + ${JSON.stringify(likely)};
    // Walk open shadow roots too: a control the light-DOM query cannot see could be the real target,
    // and leaving it out would make a lookalike look unique.
    const found = [];
    const walk = (root) => {
      root.querySelectorAll('[data-hg-c]').forEach(e => e.removeAttribute('data-hg-c'));
      found.push(...root.querySelectorAll(sel));
      root.querySelectorAll('*').forEach(e => { if (e.shadowRoot) walk(e.shadowRoot); });
    };
    walk(document);
    const visible = found.filter(e => {
      const r = e.getBoundingClientRect();
      const st = getComputedStyle(e);
      return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none';
    });
    const isLikely = (e) => e.matches(${JSON.stringify(likely)});
    const first = visible.filter(isLikely);
    const keep = new Set([...first, ...visible.filter(e => !isLikely(e))].slice(0, ${max}));
    const kept = visible.filter(e => keep.has(e));
    const memo = {};
    const cands = kept.map((e, i) => {
      const open = e.outerHTML.split('>')[0].replace(/\\sdata-hg-[a-z-]+="[^"]*"/g, '').replace(/\\s+/g, ' ') + '>';
      const txt = (e.innerText || e.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 60);
      return { idx: i, fp: capture(e, memo), html: (open + txt).slice(0, 240) };
    });
    // Marking while capturing would make the browser redo its layout for every element.
    kept.forEach((e, i) => e.setAttribute('data-hg-c', String(i)));
    return { cands, omitted: Math.max(0, first.length - ${max}) };
  })()`;
  return page.evaluate(expr) as Promise<{ cands: Candidate[]; omitted: number }>;
}

const q = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n')}'`;
/**
 * Fingerprint names are normalised (lower-cased, whitespace collapsed, capped at 200 chars),
 * so `{ name: 'save', exact: true }` would NOT match a button labelled "Save". Emit a
 * case-insensitive anchored regex instead, with every regex metacharacter escaped.
 */
function nameRegex(name: string): string {
  const body = name.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  return `/^${body}${name.length >= 200 ? '' : '$'}/i`;
}
const cssString = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/** Build a durable Playwright locator for an element from its fingerprint. */
export function suggestLocator(fp: Fingerprint, originalName?: string): string {
  const rawName = fp.name;
  if (fp.role && rawName) {
    const exact = `page.getByRole(${q(fp.role)}, { name: ${nameRegex(rawName)} })`;
    if (fp.dupCount > 1 && fp.container.includes(':')) {
      const [kind, ctx] = fp.container.split(':', 2);
      const scope = kind === 'tr' ? 'row' : kind === 'li' ? 'listitem' : kind === 'form' ? 'form' : kind === 'dialog' ? 'dialog' : null;
      if (scope && ctx.trim()) {
        const firstCtx = ctx.split('|')[0].trim().slice(0, 40);
        return `page.getByRole(${q(scope)}).filter({ hasText: ${q(firstCtx)} }).getByRole(${q(fp.role)}, { name: ${nameRegex(rawName)} })`;
      }
    }
    return exact;
  }
  if (fp.label) return `page.getByLabel(${q(fp.label)})`;
  if (fp.dom?.attrs?.['data-testid']) return `page.getByTestId(${q(fp.dom.attrs['data-testid'])})`;
  if (fp.dom?.attrs?.name) return `page.locator(${q(`${fp.tag}[name=${cssString(fp.dom.attrs.name)}]`)})`;
  return `/* no durable locator: ${fp.tag} without role/name/label${originalName ? `, was "${originalName}"` : ''} */`;
}

/**
 * Propose -> verify -> abstain.
 *
 * Several independent healers propose candidates; healguard's identity check
 * (role, accessible name, field, link target, row, icon) verifies every one.
 * A heal is ACCEPTED only when exactly one distinct candidate verifies as
 * `same`. Two different elements that both verify, or only `uncertain`
 * matches, ABSTAIN to a human; no verified candidate is REJECTED. The
 * healers never get the last word.
 */
export async function healAndVerify(page: Page, ctx: Omit<HealContext, 'intent' | 'oldSelector'>, opts: HealOptions = {}): Promise<HealDecision> {
  const proposers = opts.proposers ?? [similarityProposer, semanticProposer];
  const full: HealContext = { ...ctx, intent: opts.intent, oldSelector: opts.oldSelector };
  const max = opts.maxCandidates ?? 400;
  const { cands, omitted } = await collectCandidates(page, ctx.original.tag, ctx.original.role, max);
  const byIdx = new Map(cands.map(c => [c.idx, c]));

  const proposals: Proposal[] = [];
  const proposerErrors: string[] = [];
  for (const p of proposers) {
    try { proposals.push(...(await p.propose(full, cands))); } catch (e) { proposerErrors.push(`${p.name}: ${(e as Error)?.message ?? e}`); }
  }
  const votes = new Map<number, string[]>();
  for (const p of proposals) votes.set(p.idx, [...(votes.get(p.idx) || []), p.proposer]);

  // If the recorded name no longer appears anywhere on the page, a name change on a
  // candidate with the same role and heading is more likely a relabel than a different element.
  const oldNameGone = !!ctx.original.name && !cands.some(c => namesMatch(ctx.original, c.fp));
  const reports: CandidateReport[] = [...votes.entries()].map(([idx, vs]) => {
    const fp = byIdx.get(idx)!.fp;
    const c = compare(ctx.original, fp);
    const strip = (n: string) => n.replace(/\s*\(\d+\)$/, '');
    const wasNeighbour = !!fp.name && (ctx.original.peerNames || []).some(p => strip(p) === strip(fp.name));
    if ((c.kind === 'name-changed' || c.kind === 'name-lost') && c.verdict === 'different' && oldNameGone && !wasNeighbour && fp.role === ctx.original.role && (fp.heading === ctx.original.heading || !ctx.original.heading)) {
      c.verdict = 'uncertain';
      c.reasons.push(`the old name "${ctx.original.name}" no longer exists anywhere on the page: possibly relabelled`);
    }
    return { idx, votes: [...new Set(vs)], verdict: c.verdict, reasons: c.reasons, summary: `${fp.role || fp.tag} "${fp.name}"${fp.container ? ` in ${fp.container}` : ''}` };
  }).sort((a, b) => b.votes.length - a.votes.length);

  // Uniqueness is a property of the page, not of what the healers happened to propose:
  // if an element nobody proposed also verifies as the same identity, the proposal is a coin flip.
  const proposed = new Set(reports.map(r => r.idx));
  const unproposedSame = cands.filter(c => !proposed.has(c.idx) && compare(ctx.original, c.fp).verdict === 'same');
  const same = reports.filter(r => r.verdict === 'same');
  const uncertain = reports.filter(r => r.verdict === 'uncertain');
  // Baselines from before 1.2 do not say whether other copies had the same container label. If a copy
  // outside any container is on the page, the one match left may be somebody else's.
  const outside = ctx.original.containerCount === undefined && ctx.original.dupCount > 1
    && cands.some(c => compare(ctx.original, c.fp).kind === 'container-lost');
  let status: HealStatus, chosen: CandidateReport | undefined, explanation: string;
  if (omitted && same.length <= 1) {
    status = 'abstained';
    explanation = `abstained: the page has ${omitted} more possible match(es) than the ${max} that were checked, so ${same.length ? `${same[0].summary} may not be the only match` : 'the element may be among them'}; raise maxCandidates`;
  } else if (!reports.length && proposerErrors.length) {
    status = 'abstained';
    explanation = 'abstained: no healer could give an answer';
  } else if (same.length === 1 && ctx.original.dupCount > 1 && ctx.original.container
    && !(containerIdentifies(ctx.original) && containerIdentifies(byIdx.get(same[0].idx)!.fp))) {
    status = 'abstained';
    explanation = `abstained: ${same[0].summary} matches by its position only; ${ctx.original.dupCount} elements shared the name "${ctx.original.name}" and the container "${ctx.original.container}" does not tell them apart`;
  } else if (same.length === 1 && outside) {
    status = 'abstained';
    explanation = `abstained: ${same[0].summary} verifies, but the page also has a copy outside "${ctx.original.container}", and this baseline does not say whether that container was the only one of its kind; record it again to tell them apart`;
  } else if (same.length === 1 && unproposedSame.length) {
    status = 'abstained';
    explanation = `abstained: ${same[0].summary} verifies, but ${unproposedSame.length} other element(s) on the page that no healer proposed also match the recorded identity (${unproposedSame.slice(0, 3).map(c => `${c.fp.role || c.fp.tag} "${c.fp.name}"${c.fp.container ? ` in ${c.fp.container}` : ''}`).join('; ')})`;
  } else if (same.length === 1 && (opts.allowSingleVote !== false || same[0].votes.length > 1)) {
    status = 'accepted'; chosen = same[0];
    explanation = `accepted ${chosen.summary}: verified same identity; proposed by ${chosen.votes.join(', ')}`;
  } else if (same.length > 1) {
    status = 'abstained';
    explanation = `abstained: ${same.length} different elements all match the recorded identity (${same.map(s => s.summary).join('; ')})`;
  } else if (same.length === 1) {
    status = 'abstained';
    explanation = `abstained: only ${same[0].votes[0]} found the verified element; agreement required`;
  } else if (uncertain.length) {
    status = 'abstained';
    explanation = `abstained: best candidates are only "uncertain" (${uncertain.map(u => `${u.summary}: ${u.reasons[0]}`).join('; ')})`;
  } else {
    status = 'rejected';
    const wrong = reports.slice(0, 3).map(r => `${r.summary} [${r.votes.join(', ')}]: ${r.reasons[0]}`);
    explanation = reports.length ? `rejected: every proposed element is a different element (${wrong.join('; ')})` : 'rejected: no healer proposed a candidate';
  }

  if (proposerErrors.length) explanation += ` [healer failed: ${proposerErrors.join('; ')}]`;

  const decision: HealDecision = {
    key: ctx.key, status, candidates: reports, explanation, at: new Date().toISOString(),
    ...(proposerErrors.length ? { proposerErrors } : {}),
    selector: chosen ? `[data-hg-c="${chosen.idx}"]` : undefined,
    suggestedLocator: chosen ? suggestLocator(byIdx.get(chosen.idx)!.fp, ctx.original.name) : undefined,
  };
  const ledger = opts.ledgerFile === undefined ? path.join('.healguard', 'heals.jsonl') : opts.ledgerFile;
  if (ledger) {
    fs.mkdirSync(path.dirname(ledger), { recursive: true });
    fs.appendFileSync(ledger, JSON.stringify({ ...decision, oldSelector: opts.oldSelector, intent: opts.intent }) + '\n');
  }
  return decision;
}
