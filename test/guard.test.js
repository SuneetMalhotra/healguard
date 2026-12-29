const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');
const { HealGuard, FalseHealError, compare } = require('../dist');

let browser, page;
before(async () => { browser = await chromium.launch(); page = await browser.newPage(); });
after(async () => { await browser.close(); });

const fp = async (html, sel) => { await page.setContent(html); return HealGuard.fingerprint(page.locator(sel).first()); };

const FORM_V1 = `<h2>Profile settings</h2><form aria-label="Profile">
  <label for="em">Email</label><input id="em" name="email">
  <button id="save-btn" class="btn primary">Save</button>
  <button id="cancel-btn" class="btn">Cancel</button></form>`;

test('id renamed and element wrapped: still the same element', async () => {
  const a = await fp(FORM_V1, '#save-btn');
  const v2 = FORM_V1.replace('id="save-btn" class="btn primary"', 'id="submit-7f" class="x9a"')
    .replace('<button id="submit-7f"', '<div><div><button id="submit-7f"').replace('Save</button>', 'Save</button></div></div>');
  const b = await fp(v2, '#submit-7f');
  assert.equal(compare(a, b).verdict, 'same');
});

test('healer lands on Cancel instead of Save: different (the classic false heal)', async () => {
  const a = await fp(FORM_V1, '#save-btn');
  const b = await fp(FORM_V1, '#cancel-btn');
  const c = compare(a, b);
  assert.equal(c.verdict, 'different');
  assert.match(c.reasons.join(' '), /save.*cancel/);
});

test('"Edit" button healed into the wrong table row: different', async () => {
  const html = `<table><tr><td>Alice</td><td><button>Edit</button></td></tr>
                <tr><td>Bob</td><td><button>Edit</button></td></tr></table>`;
  const a = await fp(html, 'tr:nth-child(1) button');
  const b = await fp(html, 'tr:nth-child(2) button');
  assert.equal(compare(a, b).verdict, 'different');
});

test('icon-only buttons: trash vs pencil is different, same icon is same', async () => {
  const html = `<div role="toolbar"><button class="a"><i class="fa-pencil"></i></button><button class="b"><i class="fa-trash"></i></button></div>`;
  const a = await fp(html, 'button.a');
  const b = await fp(html, 'button.b');
  assert.equal(compare(a, b).verdict, 'different');
  const a2 = await fp(html.replace('class="a"', 'class="zz"'), 'button.zz');
  assert.equal(compare(a, a2).verdict, 'same');
});

test('copy edit Save -> Save changes: uncertain, not silently same', async () => {
  const a = await fp(FORM_V1, '#save-btn');
  const b = await fp(FORM_V1.replace('>Save<', '>Save changes<'), '#save-btn');
  assert.equal(compare(a, b).verdict, 'uncertain');
});

test('link with same text but different target: different', async () => {
  const a = await fp('<nav><a href="/billing">Settings</a></nav>', 'a');
  const b = await fp('<nav><a href="/account">Settings</a></nav>', 'a');
  assert.equal(compare(a, b).verdict, 'different');
});

test('same label, different form field: different', async () => {
  const a = await fp('<label>Name <input name="first_name"></label>', 'input');
  const b = await fp('<label>Name <input name="last_name"></label>', 'input');
  assert.equal(compare(a, b).verdict, 'different');
});

// From a real release (BookStack 23.10 to 24.10): Healenium healed the visible box to the editor's hidden copy.
test('same role, label and form, but another field name: different, not uncertain', async () => {
  const form = (id, style) => `<h1>Create new shelf</h1><form><label for="${id}">Description</label><textarea id="${id}" name="${id}" ${style}></textarea></form>`;
  const a = await fp(form('description', ''), 'textarea');
  const b = await fp(form('description_html', 'style="display:none"'), 'textarea');
  assert.deepEqual([b.role, b.name, b.container, b.dupCount], [a.role, a.name, a.container, a.dupCount]);
  assert.equal(compare(a, b).verdict, 'different');
});

test('record then verify; resolve() throws FalseHealError when the fallback is wrong', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hg-'));
  const opts = { baselineFile: path.join(dir, 'b.json'), reportFile: path.join(dir, 'r.json') };

  await page.setContent(FORM_V1);
  const rec = new HealGuard({ ...opts, mode: 'record' });
  await rec.check('profile.save', page.locator('#save-btn'));
  rec.flush();
  assert.ok(JSON.parse(fs.readFileSync(opts.baselineFile, 'utf8'))['profile.save']);

  // New release: the id is gone; a naive fallback picks the first .btn, which is now Cancel.
  await page.setContent(FORM_V1.replace('id="save-btn" class="btn primary"', 'class="primary"')
    .replace('id="cancel-btn" class="btn"', 'class="btn"'));
  const ver = new HealGuard({ ...opts, mode: 'verify' });
  await assert.rejects(
    ver.resolve('profile.save', [page.locator('#save-btn'), page.locator('.btn')]),
    (e) => e instanceof FalseHealError && e.result.healed === true,
  );
  // A better fallback (by role and name) passes.
  const ok = await ver.resolve('profile.save', [page.locator('#save-btn'), page.getByRole('button', { name: 'Save' })]);
  assert.ok(ok);
  ver.flush();
  const rep = JSON.parse(fs.readFileSync(opts.reportFile, 'utf8'));
  assert.equal(rep.summary.different, 1);
  assert.equal(rep.summary.same, 1);
});

test('non-Latin labels: 取消 is not 保存', async () => {
  const a = await fp('<button id="s">保存</button><button id="c">取消</button>', '#s');
  const b = await fp('<button id="s">保存</button><button id="c">取消</button>', '#c');
  assert.equal(compare(a, b).verdict, 'different');
});

test('a <div> with the same text replacing a <button>: different', async () => {
  const a = await fp('<button>Delete</button>', 'button');
  const b = await fp('<div>Delete</div>', 'div');
  assert.equal(compare(a, b).verdict, 'different');
});

test('row identity does not depend on the first cell (checkbox column)', async () => {
  const html = `<table><tr><td><input type="checkbox"></td><td>Alice</td><td><button>Edit</button></td></tr>
                <tr><td><input type="checkbox"></td><td>Bob</td><td><button>Edit</button></td></tr></table>`;
  const a = await fp(html, 'tr:nth-child(1) button');
  const b = await fp(html, 'tr:nth-child(2) button');
  assert.equal(compare(a, b).verdict, 'different');
});

test('auto mode never records a fallback as the baseline', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hg-'));
  const g = new HealGuard({ baselineFile: path.join(dir, 'b.json'), reportFile: path.join(dir, 'r.json'), mode: 'auto' });
  await page.setContent('<button class="btn">Cancel</button>');
  await assert.rejects(g.resolve('k', [page.locator('#save'), page.locator('.btn')], { primaryTimeout: 200 }), /refusing to record a fallback/);
});

test('resolve waits for a late-rendering original element', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hg-'));
  const g = new HealGuard({ baselineFile: path.join(dir, 'b.json'), reportFile: path.join(dir, 'r.json'), mode: 'auto' });
  await page.setContent('<button class="btn">Cancel</button><script>setTimeout(()=>{const b=document.createElement("button");b.id="save";b.textContent="Save";document.body.prepend(b)},300)</script>');
  const el = await g.resolve('k', [page.locator('#save'), page.locator('.btn')]);
  assert.equal(g.results[0].healed, false);
  assert.match(await el.innerText(), /Save/);
});
