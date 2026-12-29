const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { captureEffect, compareEffects } = require('../dist/effects');

const ORIGIN = 'http://app.test';
let browser, page, html = '';

before(async () => {
  browser = await chromium.launch();
  page = await browser.newPage();
  // Every app page serves the current fixture (with a heading naming the path); every API call succeeds.
  await page.route(`${ORIGIN}/**`, r => {
    const p = new URL(r.request().url()).pathname;
    r.fulfill({ status: 200, contentType: 'text/html', body: p === '/' ? html : `<h1>${p}</h1>` });
  });
  await page.route('**/api/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
});
after(async () => { await browser.close(); });

/** Load `fixture` on a fresh page and capture the effect of clicking `sel`. */
async function effectOf(fixture, sel) {
  html = fixture;
  await page.goto(`${ORIGIN}/`);
  return captureEffect(page, () => page.locator(sel).click(), { settleMs: 150 });
}
async function verdict(fixture, baseSel, nowSel) {
  const base = await effectOf(fixture, baseSel);
  const now = await effectOf(fixture, nowSel);
  return { base, now, ...compareEffects(base, now) };
}

const PROFILE = `<form aria-label="Profile" onsubmit="return false">
  <input name="email" value="a@b.c">
  <button type="button" id="save" onclick="fetch('/api/profile?x=1',{method:'POST',body:'{}'}).then(()=>{document.getElementById('toast').textContent='Saved'})">Save</button>
  <button type="button" id="cancel" onclick="document.getElementById('dlg').remove()">Cancel</button>
  <div id="toast" role="status"></div></form><div id="dlg" role="dialog" aria-label="Edit">x</div>`;

test('Save vs Cancel: POST and toast vs no request and a dialog closes -> different', async () => {
  const r = await verdict(PROFILE, '#save', '#cancel');
  assert.deepEqual(r.base.requests, ['POST /api/profile']);
  assert.equal(r.base.domDelta.live, 1);
  assert.deepEqual(r.now.requests, []);
  assert.equal(r.now.domDelta.dialog, -1);
  assert.equal(r.verdict, 'different');
  assert.match(r.reasons.join('\n'), /sent "POST \/api\/profile" but the healed action did not/);
});

test('identical action twice -> same', async () => {
  const r = await verdict(PROFILE, '#save', '#save');
  assert.equal(r.verdict, 'same', r.reasons.join('\n'));
  assert.deepEqual(r.reasons, []);
});

const ROWS = `<ul><li>Alice <button id="del" onclick="fetch('/api/items/1',{method:'DELETE'});this.closest('li').remove()">Delete</button>
  <button id="edit" onclick="const d=document.createElement('div');d.setAttribute('role','dialog');d.textContent='Edit Alice';document.body.append(d)">Edit</button></li>
  <li>Bob</li></ul>`;

test('delete row vs edit row (listitem -1 vs dialog +1) -> different', async () => {
  const r = await verdict(ROWS, '#del', '#edit');
  assert.equal(r.base.domDelta.listitem, -1);
  assert.equal(r.now.domDelta.dialog, 1);
  assert.equal(r.verdict, 'different');
  const text = r.reasons.join('\n');
  assert.match(text, /"listitem" element\(s\): the original action removed 1, the healed action left the count unchanged/);
  assert.match(text, /"dialog" element\(s\): the original action left the count unchanged, the healed action added 1/);
  assert.match(text, /DELETE \/api\/items\/1/);
});

const NAV = `<nav><a id="billing" href="/billing">Billing</a> <a id="account" href="/account">Account</a></nav>`;

test('navigation link /billing vs /account -> different', async () => {
  const r = await verdict(NAV, '#billing', '#account');
  assert.equal(r.base.urlChange, '/billing');
  assert.equal(r.now.urlChange, '/account');
  assert.ok(r.base.requests.includes('GET /billing'));
  assert.equal(r.verdict, 'different');
  assert.match(r.reasons.join('\n'), /navigated to \/billing but the healed action navigated to \/account/);
});

const CONFIRM = `<button id="rm" onclick="if(confirm('Remove?')){}">Remove</button><button id="noop">Close</button>`;

test('dialog confirm vs none -> different', async () => {
  const r = await verdict(CONFIRM, '#rm', '#noop');
  assert.deepEqual(r.base.dialogs, ['confirm']);
  assert.deepEqual(r.now.dialogs, []);
  assert.equal(r.verdict, 'different');
  assert.match(r.reasons.join('\n'), /opened a confirm dialog but the healed action opened no browser dialog/);
});

const SEARCH = `<button id="search" onclick="fetch('/api/search?q=a')">Search</button>
  <button id="suggest" onclick="fetch('/api/suggest?q=a')">Suggest</button>`;

test('GET-only difference -> uncertain', async () => {
  const r = await verdict(SEARCH, '#search', '#suggest');
  assert.deepEqual(r.base.requests, ['GET /api/search']);
  assert.deepEqual(r.now.requests, ['GET /api/suggest']);
  assert.equal(r.verdict, 'uncertain');
  assert.match(r.reasons.join('\n'), /read-only request/);
});

const ADD = `<ul id="l"></ul>
  <button id="one" onclick="l.insertAdjacentHTML('beforeend','<li>x</li>')">Add item</button>
  <button id="two" onclick="l.insertAdjacentHTML('beforeend','<li>x</li><li>y</li>')">Add sample items</button>`;

test('magnitude-only difference (listitem +1 vs +2) -> uncertain', async () => {
  const r = await verdict(ADD, '#one', '#two');
  assert.equal(r.base.domDelta.listitem, 1);
  assert.equal(r.now.domDelta.listitem, 2);
  assert.equal(r.verdict, 'uncertain');
  assert.match(r.reasons.join('\n'), /same direction, different amount/);
});

// Checkboxes: "Notify by email" toggles one box; the healer lands on "Select all",
// which toggles three. Same kind of effect (form values change, nothing else),
// different amount. The oracle cannot honestly call this a false heal or a match.
const CHECKS = `<fieldset><label><input type="checkbox" id="all"
  onchange="document.querySelectorAll('.c').forEach(c=>c.checked=this.checked)"> Select all</label>
  <label><input type="checkbox" class="c" id="email"> Notify by email</label>
  <label><input type="checkbox" class="c" id="sms"> Notify by SMS</label></fieldset>`;

test('checkbox toggle vs a different checkbox (1 vs 3 values changed) -> uncertain', async () => {
  const r = await verdict(CHECKS, '#email', '#all');
  assert.equal(r.base.valueChanges, 1);
  assert.equal(r.now.valueChanges, 3);
  assert.deepEqual(r.base.domDelta, r.now.domDelta);
  assert.equal(r.verdict, 'uncertain');
  assert.match(r.reasons.join('\n'), /changed 1 form value\(s\); the healed action changed 3/);
});

test('documented limit: two independent checkboxes with identical effects are indistinguishable -> same', async () => {
  const r = await verdict(CHECKS, '#email', '#sms');
  assert.equal(r.base.valueChanges, 1);
  assert.equal(r.verdict, 'same');
});

const STATUS = `<div id="toast" role="status"></div><div id="state">Status: draft</div>
  <button id="place" onclick="toast.textContent='Action completed';state.textContent='Status: confirmed'">Place order</button>
  <button id="quote" onclick="toast.textContent='Action completed';state.textContent='Status: quote saved'">Save quote</button>`;

test('documented limit: the same toast with a different visible status is indistinguishable -> same', async () => {
  const r = await verdict(STATUS, '#place', '#quote');
  assert.equal(r.base.domDelta.live, 1);
  assert.equal(r.verdict, 'same');
});

test('compareEffects is pure: a new mutating request is different, a lost focus alone is uncertain', () => {
  const e = { requests: [], urlChange: null, dialogs: [], domDelta: {}, focusRole: 'button', valueChanges: 0 };
  assert.equal(compareEffects(e, { ...e, requests: ['PUT /api/x'] }).verdict, 'different');
  assert.equal(compareEffects(e, { ...e, focusRole: null }).verdict, 'uncertain');
  assert.equal(compareEffects(e, { ...e }).verdict, 'same');
});
