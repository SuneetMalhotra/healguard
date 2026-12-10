// Real-application evaluation 2: "the next release" of a real TodoMVC app.
//
// Each app is recorded, then changed the way real releases change UIs:
//   - every class name is hashed (CSS-modules / Tailwind-JIT style), with the
//     stylesheet rewritten so the page still renders the same;
//   - ids are renamed (labels that point at them are updated);
//   - the todo list is shown newest-first (rows reversed);
//   - the filter links are reordered.
// The recorded test selectors (class + :nth-child, the way people write them)
// all break. Three healers then pick a replacement:
//   positional  - same tag at the same document position (recorded fallbacks)
//   similarity  - Healenium-style weighted DOM similarity
//   llm         - an LLM agent (HEALGUARD_LLM_CMD, e.g. `claude -p`)
// and healguard decides accept / abstain / reject for each healer's pick and
// for its own propose -> verify -> abstain pipeline.
//
// Usage: serve todomvc/examples on :8765 (see todomvc_eval.js), then
//   npm run build && HEALGUARD_LLM_CMD="claude -p" node eval/todomvc_release_eval.js
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { HealGuard, compare, healAndVerify, similarityProposer, semanticProposer, llmProposer, listCandidates, CommandClient } = require('../dist');

const BASE = process.env.TODOMVC_URL || 'http://localhost:8765';
const APPS = (process.env.TODOMVC_APPS || 'react/dist,vue/dist,svelte/dist,preact/dist,jquery/dist,backbone/dist,javascript-es6/dist,react-redux/dist,elm,knockoutjs,mithril,riotjs,canjs,dojo').split(',');
const LLM_CMD = process.env.HEALGUARD_LLM_CMD;
const CONCURRENCY = Number(process.env.LLM_CONCURRENCY || 6);
// SCENARIO=removed: the target element itself is gone in the new release (feature removed,
// button replaced). Any element a healer picks is a false heal; the right answer is "none".
const SCENARIO = process.env.SCENARIO || 'release';

const ROW_OF = `function rowOf(t){return Array.from(document.querySelectorAll('.todo-list li, #todo-list li')).find(li=>{const l=li.querySelector('label');return l&&l.textContent.trim()===t;});}`;
// Recorded selectors in the style real suites use.
const TARGETS = [
  { key: 'new-todo', sel: '.new-todo', truth: `document.querySelector('.new-todo, #new-todo')` },
  { key: 'toggle-pay-rent', sel: '.todo-list li:nth-child(3) .toggle', truth: `rowOf('Pay rent')?.querySelector('input[type=checkbox]')` },
  { key: 'destroy-buy-milk', sel: '.todo-list li:nth-child(1) .destroy', hover: 'buy-milk', truth: `rowOf('Buy milk')?.querySelector('.destroy')` },
  { key: 'label-walk-dog', sel: '.todo-list li:nth-child(2) label', truth: `rowOf('Walk dog')?.querySelector('label')` },
  { key: 'filter-active', sel: '.filters li:nth-child(2) a', truth: `Array.from(document.querySelectorAll('.filters a, #filters a')).find(a=>a.textContent.trim()==='Active')` },
  { key: 'filter-completed', sel: '.filters li:nth-child(3) a', truth: `Array.from(document.querySelectorAll('.filters a, #filters a')).find(a=>a.textContent.trim()==='Completed')` },
  { key: 'clear-completed', sel: '.clear-completed', truth: `document.querySelector('.clear-completed, #clear-completed')` },
  { key: 'toggle-all', sel: '.toggle-all', truth: `document.querySelector('.toggle-all, #toggle-all')` },
];

function releaseInPage() {
  const h = (s) => 'c' + Array.from(s).reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7).toString(36);
  // Rewrite stylesheets so hashed classes keep their styles.
  for (const sheet of Array.from(document.styleSheets)) {
    let rules; try { rules = sheet.cssRules; } catch { continue; }
    for (const r of Array.from(rules || [])) {
      if (r.selectorText) r.selectorText = r.selectorText.replace(/\.([A-Za-z_][\w-]*)/g, (_, c) => '.' + h(c)).replace(/#([A-Za-z_][\w-]*)/g, (_, i) => '.' + h('id-' + i));
    }
  }
  for (const e of Array.from(document.querySelectorAll('*'))) {
    if (e.classList.length) e.className = Array.from(e.classList).map(h).join(' ');
    if (e.id) {
      // Rename ids the way a refactor would: the <label for> that points at it is updated too.
      const nid = h('id-' + e.id);
      document.querySelectorAll(`label[for="${e.id}"]`).forEach(l => l.setAttribute('for', nid));
      e.classList.add(nid); e.id = nid;
    }
  }
  const list = document.querySelector('[data-hg-list]');
  if (list) Array.from(list.children).reverse().forEach(c => list.appendChild(c));
  const filters = document.querySelector('[data-hg-filters]');
  if (filters) { const items = Array.from(filters.children); filters.appendChild(items[0]); }  // All moves to the end
}

async function prepare(page, app) {
  await page.goto(`${BASE}/${app}`, { waitUntil: 'load' });
  await page.evaluate(() => localStorage.clear());
  await page.goto(`${BASE}/${app}`, { waitUntil: 'load' });
  const inp = page.locator('.new-todo, #new-todo').first();
  await inp.waitFor({ timeout: 8000 });
  for (const t of ['Buy milk', 'Walk dog', 'Pay rent']) { await inp.fill(t); await inp.press('Enter'); }
  await page.evaluate(`(()=>{${ROW_OF}; rowOf('Walk dog').querySelector('input[type=checkbox]').click();})()`);
  await page.waitForTimeout(150);
  await page.evaluate(`(()=>{${ROW_OF};
    const l=document.querySelector('.todo-list, #todo-list'); if(l) l.setAttribute('data-hg-list','1');
    const f=document.querySelector('.filters, #filters'); if(f) f.setAttribute('data-hg-filters','1');
    const m=rowOf('Buy milk'); if(m) m.setAttribute('data-hg-row','buy-milk');
    ${TARGETS.map(t => `{const e=(()=>${t.truth})(); if(e) e.setAttribute('data-hg-truth-${t.key}','1');}`).join('\n')}
  })()`);
}

const isTruth = (page, sel, key) => page.locator(sel).first().evaluate((e, k) => e.hasAttribute('data-hg-truth-' + k), key).catch(() => false);
async function pool(items, n, fn) { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; await fn(items[k]); } })); }

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const cases = [];
  const jobs = SCENARIO === 'removed' ? APPS.flatMap(a => TARGETS.map(t => [a, t.key])) : APPS.map(a => [a, null]);
  for (const [app, only] of jobs) {
    const page = await ctx.newPage();
    try { await prepare(page, app); } catch (e) { console.error('skip', app, String(e).slice(0, 80)); await page.close(); continue; }
    // Record (version 1).
    const recorded = {};
    for (const t of TARGETS) {
      if (t.hover) await page.locator(`[data-hg-row="${t.hover}"]`).hover().catch(() => {});
      const loc = page.locator(`[data-hg-truth-${t.key}]`);
      if (!(await loc.count())) continue;
      const pos = await loc.evaluate(e => Array.from(document.body.getElementsByTagName(e.tagName)).indexOf(e));
      recorded[t.key] = { fp: await HealGuard.fingerprint(loc), pos };
    }
    // Release (version 2).
    await page.evaluate(releaseInPage);
    if (only) await page.evaluate(k => document.querySelector(`[data-hg-truth-${k}]`)?.remove(), only);
    await page.waitForTimeout(100);
    for (const t of TARGETS) {
      if (only && t.key !== only) continue;
      const r = recorded[t.key]; if (!r) continue;
      if (t.hover) await page.locator(`[data-hg-row="${t.hover}"]`).hover().catch(() => {});
      const c = { app, key: t.key };
      c.oldSelector = (await page.locator(t.sel).count()) ? ((await isTruth(page, t.sel, t.key)) ? 'correct' : 'retargeted') : 'broken';
      const cands = await listCandidates(page, r.fp.tag);
      const truthIdx = await page.evaluate(k => { const e = document.querySelector(`[data-hg-truth-${k}]`); return e && e.hasAttribute('data-hg-c') ? Number(e.getAttribute('data-hg-c')) : null; }, t.key);
      const judge = (idx) => {
        if (idx === undefined || idx === null) return { pick: 'none' };
        const fp = cands.find(x => x.idx === idx)?.fp;
        return { pick: idx === truthIdx ? 'correct' : 'wrong', verdict: fp ? compare(r.fp, fp).verdict : 'n/a' };
      };
      // positional healer: same tag at the recorded document position
      const posIdx = await page.evaluate(({ tag, pos }) => { const e = document.body.getElementsByTagName(tag)[pos]; return e && e.hasAttribute('data-hg-c') ? Number(e.getAttribute('data-hg-c')) : null; }, { tag: r.fp.tag, pos: r.pos });
      c.positional = judge(posIdx);
      const sim = await similarityProposer.propose({ key: t.key, original: r.fp }, cands);
      c.similarity = judge(sim[0]?.idx);
      const d = await healAndVerify(page, { key: t.key, original: r.fp }, { proposers: [similarityProposer, semanticProposer], ledgerFile: null, oldSelector: t.sel });
      c.gated = d.status === 'accepted' ? ((await isTruth(page, d.selector, t.key)) ? 'accepted-correct' : 'accepted-WRONG') : d.status;
      c.why = d.explanation.slice(0, 160);
      c._ctx = { fp: r.fp, cands, truthIdx, sel: t.sel };
      cases.push(c);
    }
    await page.close();
  }

  if (LLM_CMD) {
    const prop = llmProposer(new CommandClient(LLM_CMD, 180000));
    let done = 0;
    await pool(cases, CONCURRENCY, async (c) => {
      const { fp, cands, truthIdx, sel } = c._ctx;
      const intent = { 'new-todo': 'type a new todo', 'toggle-pay-rent': 'tick the todo "Pay rent"', 'destroy-buy-milk': 'delete the todo "Buy milk"', 'label-walk-dog': 'double-click "Walk dog" to edit it', 'filter-active': 'show active todos', 'filter-completed': 'show completed todos', 'clear-completed': 'clear completed todos', 'toggle-all': 'mark all todos complete' }[c.key];
      const ps = await prop.propose({ key: c.key, original: fp, intent, oldSelector: sel }, cands);
      const idx = ps[0]?.idx;
      c.llm = idx === undefined ? { pick: 'none' } : { pick: idx === truthIdx ? 'correct' : 'wrong', verdict: compare(fp, cands.find(x => x.idx === idx).fp).verdict };
      if (++done % 20 === 0) console.error(`llm ${done}/${cases.length}`);
    });
  }

  const count = (rows, f) => rows.reduce((m, r) => { const k = f(r); if (k !== undefined) m[k] = (m[k] || 0) + 1; return m; }, {});
  const healerTable = (name) => {
    const rows = cases.filter(c => c[name]);
    return {
      picks: count(rows, c => c[name].pick),
      wrongPicks_healguardVerdict: count(rows.filter(c => c[name].pick === 'wrong'), c => c[name].verdict),
      correctPicks_healguardVerdict: count(rows.filter(c => c[name].pick === 'correct'), c => c[name].verdict),
    };
  };
  const summary = {
    scenario: SCENARIO, apps: APPS.length, cases: cases.length,
    oldSelector: count(cases, c => c.oldSelector),
    positional: healerTable('positional'),
    similarity: healerTable('similarity'),
    llm: LLM_CMD ? healerTable('llm') : 'skipped',
    healguardPipeline: count(cases, c => c.gated),
  };
  const out = path.join(__dirname, 'results');
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, `todomvc_${SCENARIO}_summary.json`), JSON.stringify(summary, null, 2) + '\n');
  const cols = ['app', 'key', 'oldSelector', 'positional', 'similarity', 'llm', 'gated', 'why'];
  fs.writeFileSync(path.join(out, `todomvc_${SCENARIO}_rows.csv`), [cols.join(','), ...cases.map(c => cols.map(k => JSON.stringify(typeof c[k] === 'object' ? `${c[k].pick}/${c[k].verdict || ''}` : (c[k] ?? ''))).join(','))].join('\n') + '\n');
  console.log(JSON.stringify(summary, null, 2));
  await browser.close();
})();
