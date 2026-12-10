// Evaluation: how often does a self-healer return the WRONG element, and
// how many of those wrong heals does healguard catch?
//
// For every target on every page we:
//   1. record the healguard fingerprint and the healer's stored snapshot on the original page;
//   2. mark the true element with a JS property (invisible to the healer: not an attribute);
//   3. break the recorded selector with one of six mutation bands;
//   4. let a healer pick a replacement element;
//   5. score the heal against the truth (success / false-heal) and ask healguard
//      whether the healed element is the same element (same / uncertain / different).
//
// Bands 1-5 follow the break design of Malhotra, J. Syst. Softw. (2026),
// doi:10.1016/j.jss.2026.113157. Band 6 (reorder siblings) is added here.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { HealGuard, compare } = require('../dist');
const PAGES = require('./pages');

const BANDS = ['rename-hook', 'rename-id-testid', 'restructure-dom', 'retext-sibling', 'attr-strip-minify', 'reorder-siblings'];

// ---------- in-page helpers (serialised into the browser) ----------
function snapshotInPage(el) {
  const node = (e) => {
    const attrs = {};
    for (const a of Array.from(e.attributes)) if (a.name !== 'class' && a.name !== 'id') attrs[a.name] = a.value;
    let own = '';
    e.childNodes.forEach(n => { if (n.nodeType === 3) own += n.textContent; });
    const idx = e.parentElement ? Array.from(e.parentElement.children).filter(c => c.tagName === e.tagName).indexOf(e) : 0;
    return { tag: e.tagName, id: e.id, cls: Array.from(e.classList), attrs, text: own.replace(/\s+/g, ' ').trim(), idx };
  };
  const pathArr = [];
  for (let e = el; e && e.tagName !== 'HTML'; e = e.parentElement) pathArr.push(node(e));
  return pathArr; // [self, parent, grandparent, ...]
}

function mutateInPage({ sel, band, seed }) {
  const el = document.querySelector(sel);
  window.__truth = el;
  const rnd = (n) => 'x' + ((seed * 9301 + n * 49297) % 233280).toString(36);
  // A real refactor that renames an id also updates the <label for=...> that points at it.
  const setId = (v) => { const old = el.id; el.id = v; if (old) document.querySelectorAll(`label[for="${old}"]`).forEach(l => l.setAttribute('for', v)); };
  // Always break the recorded hook.
  if (sel.startsWith('#')) setId(rnd(1));
  else if (sel.includes('data-testid')) el.setAttribute('data-testid', rnd(2));
  else if (sel.startsWith('.')) { el.classList.remove(sel.slice(1)); el.classList.add(rnd(3)); }
  if (band >= 2 && band !== 6) { if (el.id) setId(rnd(4)); if (el.hasAttribute('data-testid')) el.setAttribute('data-testid', rnd(5)); }
  if (band === 3) {
    const w1 = document.createElement('div'), w2 = document.createElement('div');
    el.parentNode.insertBefore(w1, el); w1.appendChild(w2); w2.appendChild(el);
  }
  if (band === 4) {
    Array.from(el.parentElement.children).filter(s => s !== el && s.children.length === 0 && s.textContent.trim())
      .forEach((s, i) => { s.textContent = 'Item ' + rnd(10 + i); });
  }
  if (band === 5) {
    for (const a of Array.from(el.attributes)) if (!['href', 'type', 'value'].includes(a.name)) el.removeAttribute(a.name);
    el.className = rnd(6);
  }
  if (band === 6) {
    // Reorder the repeating group the target belongs to (rows, list items, buttons).
    let unit = el;
    while (unit.parentElement && unit.parentElement.children.length < 2) unit = unit.parentElement;
    let grp = unit.parentElement;
    const rowish = el.closest('tr,li');
    if (rowish) { unit = rowish; grp = rowish.parentElement; }
    Array.from(grp.children).reverse().forEach(c => grp.appendChild(c));
  }
}

// Healenium-style similarity healer: compares the stored node path of the old
// element with the path of every candidate and returns the best scoring one.
function similarityHealInPage(oldPath) {
  const jac = (a, b) => { const A = new Set(a), B = new Set(b); if (!A.size && !B.size) return 1; let i = 0; A.forEach(x => B.has(x) && i++); return i / (A.size + B.size - i); };
  const nodeSim = (o, n) => {
    let s = 0, w = 0;
    s += (o.tag === n.tag ? 1 : 0) * 3; w += 3;
    s += (o.id && o.id === n.id ? 1 : 0) * 2; w += o.id ? 2 : 0;
    s += jac(o.cls, n.cls) * 2; w += 2;
    const keys = new Set([...Object.keys(o.attrs), ...Object.keys(n.attrs)]);
    let am = 0; keys.forEach(k => { if (o.attrs[k] === n.attrs[k]) am++; });
    s += (keys.size ? am / keys.size : 1) * 2; w += 2;
    s += (o.text === n.text ? 1 : 0) * 1; w += 1;
    s += (o.idx === n.idx ? 1 : 0) * 1; w += 1;
    return s / w;
  };
  const snap = (e) => {
    const node = (x) => { const attrs = {}; for (const a of Array.from(x.attributes)) if (a.name !== 'class' && a.name !== 'id') attrs[a.name] = a.value; let own = ''; x.childNodes.forEach(c => { if (c.nodeType === 3) own += c.textContent; }); const idx = x.parentElement ? Array.from(x.parentElement.children).filter(c => c.tagName === x.tagName).indexOf(x) : 0; return { tag: x.tagName, id: x.id, cls: Array.from(x.classList), attrs, text: own.replace(/\s+/g, ' ').trim(), idx }; };
    const p = []; for (let y = e; y && y.tagName !== 'HTML'; y = y.parentElement) p.push(node(y)); return p;
  };
  let best = null, bestS = -1;
  for (const c of Array.from(document.body.querySelectorAll('*'))) {
    if (c.tagName !== oldPath[0].tagName && c.tagName !== oldPath[0].tag) { /* allow any tag but penalised */ }
    const np = snap(c);
    let s = nodeSim(oldPath[0], np[0]) * 0.7;
    const depth = Math.min(4, oldPath.length - 1, np.length - 1);
    let anc = 0; for (let i = 1; i <= depth; i++) anc += nodeSim(oldPath[i], np[i]);
    s += (depth ? anc / depth : 0) * 0.3;
    if (s > bestS) { bestS = s; best = c; }
  }
  document.querySelectorAll('[data-hg-healed]').forEach(e => e.removeAttribute('data-hg-healed'));
  if (!best || bestS < 0.45) return null;
  best.setAttribute('data-hg-healed', '1');
  return { score: bestS, correct: best === window.__truth };
}

// Positional healer: the same tag at the same document position (what many
// recorded fallbacks such as "nth button in the toolbar" amount to).
function positionalHealInPage({ tag, ordinal }) {
  document.querySelectorAll('[data-hg-healed]').forEach(e => e.removeAttribute('data-hg-healed'));
  const all = Array.from(document.body.getElementsByTagName(tag));
  const best = all[ordinal];
  if (!best) return null;
  best.setAttribute('data-hg-healed', '1');
  return { score: 1, correct: best === window.__truth };
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const rows = [];
  let seed = 1;
  for (const pg of PAGES) {
    for (const sel of pg.targets) {
      for (let b = 1; b <= BANDS.length; b++) {
        await page.setContent(pg.html);
        const base = await HealGuard.fingerprint(page.locator(sel).first());
        const oldPath = await page.locator(sel).first().evaluate(snapshotInPage);
        const tag = oldPath[0].tag;
        const ordinal = await page.locator(sel).first().evaluate((el) => Array.from(document.body.getElementsByTagName(el.tagName)).indexOf(el));
        await page.evaluate(mutateInPage, { sel, band: b, seed: seed++ });
        for (const healer of ['similarity', 'positional']) {
          // Re-run healers on the same mutated DOM.
          const h = healer === 'similarity'
            ? await page.evaluate(similarityHealInPage, oldPath)
            : await page.evaluate(positionalHealInPage, { tag, ordinal });
          if (!h) { rows.push({ page: pg.name, sel, band: BANDS[b - 1], healer, heal: 'miss', guard: '' }); continue; }
          const now = await HealGuard.fingerprint(page.locator('[data-hg-healed]').first());
          // Remove our marker's effect on identity (it is an attribute, not part of the fingerprint).
          const cmp = compare(base, now);
          rows.push({ page: pg.name, sel, band: BANDS[b - 1], healer, heal: h.correct ? 'success' : 'false-heal', guard: cmp.verdict, reason: cmp.reasons[0] });
        }
      }
    }
  }
  await browser.close();

  const out = path.join(__dirname, 'results');
  fs.mkdirSync(out, { recursive: true });
  const csv = ['page,selector,band,healer,heal,guard,reason', ...rows.map(r =>
    [r.page, r.sel, r.band, r.healer, r.heal, r.guard, r.reason || ''].map(v => '"' + String(v).replace(/"/g, '""') + '"').join(','))];
  fs.writeFileSync(path.join(out, 'eval_rows.csv'), csv.join('\n') + '\n');

  const summarize = (rs) => {
    const fh = rs.filter(r => r.heal === 'false-heal'), ok = rs.filter(r => r.heal === 'success');
    const c = (a, v) => a.filter(r => r.guard === v).length;
    return {
      cases: rs.length, success: ok.length, falseHeal: fh.length, miss: rs.filter(r => r.heal === 'miss').length,
      falseHealCaught_different: c(fh, 'different'), falseHealFlagged_uncertain: c(fh, 'uncertain'), falseHealMissed_same: c(fh, 'same'),
      correctHealPassed_same: c(ok, 'same'), correctHealFlagged_uncertain: c(ok, 'uncertain'), correctHealBlocked_different: c(ok, 'different'),
    };
  };
  const summary = { all: summarize(rows) };
  for (const h of ['similarity', 'positional']) summary[h] = summarize(rows.filter(r => r.healer === h));
  for (const b of BANDS) summary['band:' + b] = summarize(rows.filter(r => r.band === b));
  fs.writeFileSync(path.join(out, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
  console.log(JSON.stringify(summary, null, 2));
})();
