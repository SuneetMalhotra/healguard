// Real-application evaluation on TodoMVC (https://github.com/tastejs/todomvc).
//
// The same app implemented in different frameworks gives real, independently
// written DOMs for identical user-facing features. Scenario: a test suite was
// recorded against implementation A; the UI is rewritten as implementation B
// (a framework migration, the most aggressive "UI change" there is).
//
// For each ordered pair (A, B) and each target step we:
//   1. record healguard's fingerprint and the old selector (a full CSS path,
//      as recorders such as Chrome DevTools fall back to) on A;
//   2. on B, see what the old selector does: broken, still correct, or
//      SILENTLY RETARGETED to a different element (the test keeps passing);
//   3. let healers pick a replacement: a Healenium-style DOM similarity healer
//      and an LLM agent (any CLI/API via HEALGUARD_LLM_CMD, e.g. `claude -p`);
//   4. run healguard's propose -> verify -> abstain pipeline.
// Truth comes from a semantic definition of each target, evaluated on B.
//
// Usage:
//   git clone --depth 1 https://github.com/tastejs/todomvc.git
//   (cd todomvc/examples && python3 -m http.server 8765) &
//   npm run build && HEALGUARD_LLM_CMD="claude -p" node eval/todomvc_eval.js
//   (omit HEALGUARD_LLM_CMD to skip the LLM agent)
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { HealGuard, compare, healAndVerify, similarityProposer, semanticProposer, llmProposer, listCandidates, CommandClient } = require('../dist');

const BASE = process.env.TODOMVC_URL || 'http://localhost:8765';
const APPS = (process.env.TODOMVC_APPS || 'react/dist,vue/dist,svelte/dist,jquery/dist,backbone/dist,elm,knockoutjs,dojo').split(',');
const LLM_CMD = process.env.HEALGUARD_LLM_CMD;
const LLM_LIMIT = Number(process.env.LLM_LIMIT || 1e9);
const CONCURRENCY = Number(process.env.LLM_CONCURRENCY || 6);

// Semantic truth for each step (runs in the page). `hover` is the row to hover first.
const TARGETS = [
  { key: 'new-todo', intent: 'type a new todo into the input', truth: () => document.querySelector('.new-todo, #new-todo') },
  { key: 'toggle-pay-rent', intent: 'tick the checkbox of the todo "Pay rent"', truth: () => rowOf('Pay rent')?.querySelector('input[type=checkbox]') },
  { key: 'destroy-buy-milk', intent: 'delete the todo "Buy milk"', hover: 'Buy milk', truth: () => rowOf('Buy milk')?.querySelector('button.destroy, .destroy') },
  { key: 'label-walk-dog', intent: 'double-click the todo "Walk dog" to edit it', truth: () => Array.from(document.querySelectorAll('.todo-list label, #todo-list label')).find(l => l.textContent.trim() === 'Walk dog') },
  { key: 'filter-active', intent: 'show only active todos', truth: () => Array.from(document.querySelectorAll('.filters a, #filters a')).find(a => a.textContent.trim() === 'Active') },
  { key: 'filter-completed', intent: 'show only completed todos', truth: () => Array.from(document.querySelectorAll('.filters a, #filters a')).find(a => a.textContent.trim() === 'Completed') },
  { key: 'clear-completed', intent: 'clear completed todos', truth: () => document.querySelector('.clear-completed, #clear-completed') },
  { key: 'toggle-all', intent: 'mark all todos as complete', truth: () => document.querySelector('.toggle-all, #toggle-all') },
];
const ROW_OF = `function rowOf(t){return Array.from(document.querySelectorAll('.todo-list li, #todo-list li')).find(li=>{const l=li.querySelector('label');return l&&l.textContent.trim()===t;});}`;

async function prepare(page, app) {
  await page.goto(`${BASE}/${app}`, { waitUntil: 'load' });
  await page.evaluate(() => localStorage.clear());
  await page.goto(`${BASE}/${app}`, { waitUntil: 'load' });
  const inp = page.locator('.new-todo, #new-todo').first();
  await inp.waitFor({ timeout: 8000 });
  for (const t of ['Buy milk', 'Walk dog', 'Pay rent']) { await inp.fill(t); await inp.press('Enter'); }
  // Complete "Walk dog" so "Clear completed" appears.
  await page.evaluate(`(()=>{${ROW_OF}; rowOf('Walk dog').querySelector('input[type=checkbox]').click();})()`);
  await page.waitForTimeout(150);
}

async function markTruth(page, t) {
  if (t.hover) {
    const ok = await page.evaluate(`(()=>{${ROW_OF}; const r=rowOf(${JSON.stringify(t.hover)}); if(!r) return false; r.setAttribute('data-hg-hover','1'); return true;})()`);
    if (ok) await page.locator('[data-hg-hover]').first().hover().catch(() => {});
  }
  return page.evaluate(`(()=>{${ROW_OF}; document.querySelectorAll('[data-hg-truth]').forEach(e=>e.removeAttribute('data-hg-truth')); const e=(${t.truth.toString()})(); if(!e) return false; e.setAttribute('data-hg-truth','1'); return true;})()`);
}

// Full CSS path with :nth-of-type, like DevTools "Copy selector" fallbacks.
async function cssPath(page) {
  return page.locator('[data-hg-truth]').evaluate(el => {
    const parts = [];
    for (let e = el; e && e.nodeType === 1 && e.tagName !== 'HTML'; e = e.parentElement) {
      const tag = e.tagName.toLowerCase();
      const sibs = e.parentElement ? Array.from(e.parentElement.children).filter(c => c.tagName === e.tagName) : [e];
      parts.unshift(sibs.length > 1 ? `${tag}:nth-of-type(${sibs.indexOf(e) + 1})` : tag);
    }
    return parts.join(' > ');
  });
}

const isTruth = (page, sel) => page.locator(sel).first().evaluate(e => e.hasAttribute('data-hg-truth')).catch(() => false);

async function pool(items, n, fn) {
  const out = []; let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } }));
  return out;
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  // 1. Record on every app.
  const rec = {};
  for (const app of APPS) {
    const page = await ctx.newPage();
    try {
      await prepare(page, app);
      rec[app] = {};
      for (const t of TARGETS) {
        if (!(await markTruth(page, t))) continue;
        rec[app][t.key] = { fp: await HealGuard.fingerprint(page.locator('[data-hg-truth]')), sel: await cssPath(page) };
      }
    } catch (e) { console.error('record failed', app, String(e).slice(0, 120)); }
    await page.close();
  }

  // 2. Migrate A -> B.
  const cases = [];
  for (const A of APPS) for (const B of APPS) {
    if (A === B || !rec[A] || !rec[B]) continue;
    const page = await ctx.newPage();
    try { await prepare(page, B); } catch { await page.close(); continue; }
    for (const t of TARGETS) {
      const r = rec[A][t.key];
      if (!r || !(await markTruth(page, t))) continue;
      const c = { from: A, to: B, key: t.key, intent: t.intent };
      // What the old selector does.
      const n = await page.locator(r.sel).count();
      if (!n) c.old = 'broken';
      else {
        c.old = (await isTruth(page, r.sel)) ? 'correct' : 'retargeted';
        const fp = await HealGuard.fingerprint(page.locator(r.sel).first());
        c.guardOnOld = compare(r.fp, fp).verdict;
      }
      // Healenium-style healer, top-1, unguarded.
      const cands = await listCandidates(page, r.fp.tag);
      const sim = await similarityProposer.propose({ key: t.key, original: r.fp }, cands);
      c.similarity = sim.length ? ((await isTruth(page, `[data-hg-c="${sim[0].idx}"]`)) ? 'correct' : 'wrong') : 'none';
      // healguard gated (no LLM).
      const d = await healAndVerify(page, { key: t.key, original: r.fp }, { proposers: [similarityProposer, semanticProposer], ledgerFile: null, intent: t.intent, oldSelector: r.sel });
      c.gated = d.status === 'accepted' ? ((await isTruth(page, d.selector)) ? 'accepted-correct' : 'accepted-WRONG') : d.status;
      c.gatedWhy = d.explanation.slice(0, 160);
      c.pageHtmlCands = cands; c.fp = r.fp; c.sel = r.sel;
      c.truthIdx = await page.evaluate(() => { const e = document.querySelector('[data-hg-truth]'); return e && e.hasAttribute('data-hg-c') ? Number(e.getAttribute('data-hg-c')) : null; });
      cases.push(c);
    }
    await page.close();
  }

  // 3. LLM agent, run offline on the captured candidate lists (same prompt a live run would send).
  if (LLM_CMD) {
    const llm = new CommandClient(LLM_CMD, 180000);
    const prop = llmProposer(llm);
    const subset = cases.filter(c => c.old !== 'correct').slice(0, LLM_LIMIT);
    let done = 0;
    await pool(subset, CONCURRENCY, async (c) => {
      const ps = await prop.propose({ key: c.key, original: c.fp, intent: c.intent, oldSelector: c.sel }, c.pageHtmlCands);
      const pick = ps[0]?.idx;
      c.llm = pick === undefined ? 'none' : pick === c.truthIdx ? 'correct' : 'wrong';
      // Gate the LLM's pick with healguard's verifier (independent signal).
      if (pick !== undefined) {
        const fp = c.pageHtmlCands.find(x => x.idx === pick).fp;
        c.llmGatedVerdict = compare(c.fp, fp).verdict;
      }
      if (++done % 20 === 0) console.error(`llm ${done}/${subset.length}`);
    });
  }

  // 4. Summaries.
  const count = (rows, f) => rows.reduce((m, r) => { const k = f(r); m[k] = (m[k] || 0) + 1; return m; }, {});
  const healNeeded = cases.filter(c => c.old !== 'correct');
  const summary = {
    apps: APPS, pairs: APPS.length * (APPS.length - 1), cases: cases.length,
    oldSelector: count(cases, c => c.old),
    guardOnRetargeted: count(cases.filter(c => c.old === 'retargeted'), c => c.guardOnOld),
    guardOnStillCorrect: count(cases.filter(c => c.old === 'correct'), c => c.guardOnOld),
    healNeeded: healNeeded.length,
    similarityTop1: count(healNeeded, c => c.similarity),
    healguardGated: count(healNeeded, c => c.gated),
    llmTop1: LLM_CMD ? count(healNeeded.filter(c => c.llm), c => c.llm) : 'skipped',
    llmWrongPicksVerifierVerdict: LLM_CMD ? count(healNeeded.filter(c => c.llm === 'wrong'), c => c.llmGatedVerdict) : 'skipped',
    llmCorrectPicksVerifierVerdict: LLM_CMD ? count(healNeeded.filter(c => c.llm === 'correct'), c => c.llmGatedVerdict) : 'skipped',
    similarityWrongByTarget: count(healNeeded.filter(c => c.similarity === 'wrong'), c => c.key),
  };
  const out = path.join(__dirname, 'results');
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'todomvc_summary.json'), JSON.stringify(summary, null, 2) + '\n');
  const cols = ['from', 'to', 'key', 'old', 'guardOnOld', 'similarity', 'gated', 'llm', 'llmGatedVerdict', 'gatedWhy'];
  fs.writeFileSync(path.join(out, 'todomvc_rows.csv'), [cols.join(','), ...cases.map(c => cols.map(k => JSON.stringify(c[k] ?? '')).join(','))].join('\n') + '\n');
  console.log(JSON.stringify(summary, null, 2));
  await browser.close();
})();
