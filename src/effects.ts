/**
 * Effect oracle: a second, independent identity check based on what an
 * action DOES rather than what the element looks like.
 *
 * Record the observable effect of an action on the original element, then,
 * after a heal, perform the same action on the healed element and require
 * the same effect. A healer that lands on "Cancel" instead of "Save" sends no
 * POST, closes a dialog instead of showing a toast, and so on.
 *
 * compareEffects() is pure. captureEffect() needs a Playwright Page, but only
 * as a type: Playwright stays a peer dependency.
 */
import type { Page, Request, Dialog } from '@playwright/test';
import type { Verdict } from './compare';

export interface Effect {
  /** "METHOD /path" for fetch/xhr/document requests, query stripped, sorted, deduped. */
  requests: string[];
  /** New pathname+hash if the URL changed, else null. */
  urlChange: string | null;
  /** Types of dialogs opened (alert/confirm/prompt/beforeunload), in order. */
  dialogs: string[];
  /** Change in the count of rendered elements per ARIA role, plus "live" (aria-live/alert/status regions with text). Zero entries omitted. */
  domDelta: Record<string, number>;
  /** Role of the focused element after the action, or null. */
  focusRole: string | null;
  /** Number of form controls whose value/checked/selection changed. */
  valueChanges: number;
}

export interface EffectComparison {
  verdict: Verdict;
  reasons: string[];
}

interface Snapshot {
  roles: Record<string, number>;
  focusRole: string | null;
  valueChanges: number;
}

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const RESOURCE_TYPES = new Set(['fetch', 'xhr', 'document']);
const SNAP_KEY = '__healguardEffectValues';

/**
 * Runs inside the browser. Must be self-contained (it is serialised by Playwright).
 * mode "before" stores form control states; mode "after" counts how many changed.
 */
export function snapshotInPage(arg: { mode: 'before' | 'after'; key: string }): Snapshot {
  const implicitRole = (e: Element): string => {
    const explicit = e.getAttribute('role');
    if (explicit) return explicit.split(' ')[0];
    const tag = e.tagName.toLowerCase();
    const type = (e.getAttribute('type') || '').toLowerCase();
    if (tag === 'button') return 'button';
    if (tag === 'a' && e.hasAttribute('href')) return 'link';
    if (tag === 'input') {
      if (type === 'hidden') return '';
      if (['button', 'submit', 'reset', 'image'].includes(type)) return 'button';
      if (type === 'checkbox') return 'checkbox';
      if (type === 'radio') return 'radio';
      if (type === 'range') return 'slider';
      if (type === 'search') return 'searchbox';
      return 'textbox';
    }
    if (tag === 'textarea') return 'textbox';
    if (tag === 'select') return 'combobox';
    if (tag === 'option') return 'option';
    if (/^h[1-6]$/.test(tag)) return 'heading';
    if (tag === 'img') return 'img';
    if (tag === 'ul' || tag === 'ol') return 'list';
    if (tag === 'li') return 'listitem';
    if (tag === 'table') return 'table';
    if (tag === 'tr') return 'row';
    if (tag === 'td') return 'cell';
    if (tag === 'nav') return 'navigation';
    if (tag === 'dialog') return 'dialog';
    if (tag === 'form') return 'form';
    if (tag === 'output') return 'status';
    return '';
  };
  const rendered = (e: Element): boolean => {
    const anyEl = e as any;
    if (typeof anyEl.checkVisibility === 'function') return anyEl.checkVisibility();
    return (e as HTMLElement).getClientRects().length > 0;
  };
  const doc = document;
  const roles: Record<string, number> = {};
  const all = Array.from(doc.querySelectorAll('*'));
  for (const e of all) {
    const role = implicitRole(e);
    if (!role || !rendered(e)) continue;
    roles[role] = (roles[role] || 0) + 1;
  }
  // Live regions that currently say something (toasts, inline errors, status text).
  let live = 0;
  for (const e of all) {
    const al = e.getAttribute('aria-live');
    const r = e.getAttribute('role');
    const isLive = (al && al !== 'off') || r === 'alert' || r === 'status' || e.tagName === 'OUTPUT';
    if (isLive && rendered(e) && ((e as HTMLElement).innerText || e.textContent || '').trim()) live++;
  }
  roles.live = live;

  const active = doc.activeElement;
  const focusRole = active && active !== doc.body && active !== doc.documentElement ? implicitRole(active) || active.tagName.toLowerCase() : null;

  const state = (e: Element): string => {
    if (e instanceof HTMLInputElement) return e.type === 'checkbox' || e.type === 'radio' ? String(e.checked) : e.value;
    if (e instanceof HTMLSelectElement) return Array.from(e.selectedOptions).map(o => o.value).join('\u0001');
    if (e instanceof HTMLTextAreaElement) return e.value;
    return '';
  };
  const controls = Array.from(doc.querySelectorAll('input,select,textarea'));
  const w = window as any;
  let valueChanges = 0;
  if (arg.mode === 'before') {
    const m = new Map<Element, string>();
    controls.forEach(c => m.set(c, state(c)));
    w[arg.key] = m;
  } else {
    const m: Map<Element, string> | undefined = w[arg.key];
    if (m) {
      m.forEach((v, el) => { if (el.isConnected && state(el) !== v) valueChanges++; });
      delete w[arg.key];
    }
  }
  return { roles, focusRole, valueChanges };
}

const pathOf = (url: string): { path: string; hash: string } => {
  try { const u = new URL(url); return { path: u.pathname, hash: u.hash }; } catch { return { path: url.split('?')[0], hash: '' }; }
};

async function snapshot(page: Page, mode: 'before' | 'after'): Promise<Snapshot> {
  let last: unknown;
  for (let i = 0; i < 5; i++) {
    try {
      return await page.evaluate(snapshotInPage, { mode, key: SNAP_KEY });
    } catch (e) {
      last = e;
      // Execution context destroyed by a navigation: wait for the new page and retry.
      await page.waitForLoadState('domcontentloaded').catch(() => {});
      await page.waitForTimeout(50);
    }
  }
  // An empty snapshot would compare as "nothing happened", and two of them as "same".
  throw new Error(`healguard: could not read the page ${mode} the action: ${(last as Error)?.message ?? last}`);
}

/**
 * Perform `action` and record what it observably did: network requests,
 * URL change, dialogs (auto-dismissed), change in rendered roles, focus
 * and form control values.
 */
export async function captureEffect(
  page: Page,
  action: () => Promise<void>,
  opts: { settleMs?: number; idleTimeoutMs?: number } = {}
): Promise<Effect> {
  const settleMs = opts.settleMs ?? 300;
  const idleTimeoutMs = opts.idleTimeoutMs ?? 3000;
  const requests = new Set<string>();
  const dialogs: string[] = [];
  const inflight = new Set<Request>();

  const onRequest = (r: Request) => {
    if (!RESOURCE_TYPES.has(r.resourceType())) return;
    requests.add(`${r.method().toUpperCase()} ${pathOf(r.url()).path}`);
    inflight.add(r);
  };
  const onDone = (r: Request) => { inflight.delete(r); };
  const onDialog = (d: Dialog) => { dialogs.push(d.type()); d.dismiss().catch(() => {}); };

  const before = await snapshot(page, 'before');
  const urlBefore = pathOf(page.url());

  page.on('request', onRequest);
  page.on('requestfinished', onDone);
  page.on('requestfailed', onDone);
  page.on('dialog', onDialog);
  let after: Snapshot;
  let urlAfter: { path: string; hash: string };
  try {
    await action();
    await page.waitForTimeout(settleMs);
    const deadline = Date.now() + idleTimeoutMs;
    while (inflight.size && Date.now() < deadline) await page.waitForTimeout(25);
    await page.waitForLoadState('load').catch(() => {});
    after = await snapshot(page, 'after');
    urlAfter = pathOf(page.url());
  } finally {
    page.off('request', onRequest);
    page.off('requestfinished', onDone);
    page.off('requestfailed', onDone);
    page.off('dialog', onDialog);
  }

  const domDelta: Record<string, number> = {};
  const keys = new Set([...Object.keys(before.roles), ...Object.keys(after.roles)]);
  keys.forEach(k => {
    const d = (after.roles[k] || 0) - (before.roles[k] || 0);
    if (d) domDelta[k] = d;
  });

  const changed = urlBefore.path !== urlAfter.path || urlBefore.hash !== urlAfter.hash;
  return {
    requests: Array.from(requests).sort(),
    urlChange: changed ? urlAfter.path + urlAfter.hash : null,
    dialogs,
    domDelta,
    focusRole: after.focusRole,
    valueChanges: after.valueChanges,
  };
}

const sign = (n: number) => (n > 0 ? 1 : n < 0 ? -1 : 0);
const describeDelta = (n: number) => (n > 0 ? `added ${n}` : n < 0 ? `removed ${-n}` : 'left the count unchanged');
const isMutating = (req: string) => MUTATING.has(req.split(' ')[0]);

/**
 * Decide whether the healed action (`now`) had the same effect as the recorded
 * one (`base`). Pure: no Playwright at runtime.
 *
 * different: a recorded request is missing (mutating), a new mutating request
 *   appears, the URL change differs, the dialogs differ, a role count moves in
 *   the opposite direction (or one side moves it and the other does not), or one
 *   side changes form values and the other does not.
 * uncertain: only magnitudes differ, only GET requests differ, or only focus differs.
 */
export function compareEffects(base: Effect, now: Effect): EffectComparison {
  const different: string[] = [];
  const uncertain: string[] = [];

  // Requests
  const nowReq = new Set(now.requests), baseReq = new Set(base.requests);
  for (const r of base.requests) {
    if (nowReq.has(r)) continue;
    (isMutating(r) ? different : uncertain).push(
      isMutating(r)
        ? `the original action sent "${r}" but the healed action did not`
        : `the original action fetched "${r}" but the healed action did not (read-only request)`
    );
  }
  for (const r of now.requests) {
    if (baseReq.has(r)) continue;
    (isMutating(r) ? different : uncertain).push(
      isMutating(r)
        ? `the healed action sent "${r}", which the original action never sent`
        : `the healed action fetched "${r}", which the original did not (read-only request)`
    );
  }

  // URL
  if (base.urlChange !== now.urlChange) {
    const d = (u: string | null) => (u === null ? 'stayed on the same page' : `navigated to ${u}`);
    different.push(`the original action ${d(base.urlChange)} but the healed action ${d(now.urlChange)}`);
  }

  // Dialogs
  if (base.dialogs.join(',') !== now.dialogs.join(',')) {
    const d = (x: string[]) => (x.length ? `opened a ${x.join(', ')} dialog` : 'opened no browser dialog');
    different.push(`the original action ${d(base.dialogs)} but the healed action ${d(now.dialogs)}`);
  }

  // DOM delta per role
  const roles = new Set([...Object.keys(base.domDelta), ...Object.keys(now.domDelta)]);
  for (const role of Array.from(roles).sort()) {
    const b = base.domDelta[role] || 0, n = now.domDelta[role] || 0;
    if (b === n) continue;
    const what = role === 'live' ? 'live message(s) (toast, alert, status text)' : `"${role}" element(s)`;
    const msg = `${what}: the original action ${describeDelta(b)}, the healed action ${describeDelta(n)}`;
    if (sign(b) !== sign(n) && Math.max(Math.abs(b), Math.abs(n)) >= 1) different.push(msg);
    else uncertain.push(msg + ' (same direction, different amount)');
  }

  // Form values
  if (base.valueChanges !== now.valueChanges) {
    const msg = `the original action changed ${base.valueChanges} form value(s); the healed action changed ${now.valueChanges}`;
    if ((base.valueChanges === 0) !== (now.valueChanges === 0)) different.push(msg);
    else uncertain.push(msg + ' (same kind of effect, different amount)');
  }

  // Focus
  if (base.focusRole !== now.focusRole) {
    uncertain.push(`focus ended on ${base.focusRole ?? 'nothing'} originally but on ${now.focusRole ?? 'nothing'} after the heal`);
  }

  if (different.length) return { verdict: 'different', reasons: [...different, ...uncertain] };
  if (uncertain.length) return { verdict: 'uncertain', reasons: uncertain };
  return { verdict: 'same', reasons: [] };
}
