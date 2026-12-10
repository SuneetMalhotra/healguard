const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');
const { HealGuard, healAndVerify, llmProposer, similarityProposer, semanticProposer } = require('../dist');

let browser, page;
before(async () => { browser = await chromium.launch(); page = await browser.newPage(); });
after(async () => { await browser.close(); });

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hgh-'));
const record = async (html, sel) => { await page.setContent(html); return HealGuard.fingerprint(page.locator(sel).first()); };
const mockLLM = (choiceFn) => ({ name: 'mock', async complete(prompt) { return JSON.stringify({ choice: choiceFn(prompt), reason: 'mock' }); } });

const FORM = `<h2>Profile</h2><form aria-label="Profile"><button id="save" class="btn primary">Save</button><button id="cancel" class="btn">Cancel</button></form>`;

test('id renamed: heal accepted with a durable role locator', async () => {
  const original = await record(FORM, '#save');
  await page.setContent(FORM.replace('id="save" class="btn primary"', 'id="x91" class="b-1"'));
  const d = await healAndVerify(page, { key: 'save', original }, { ledgerFile: null });
  assert.equal(d.status, 'accepted');
  assert.match(d.suggestedLocator, /getByRole\('button', \{ name: \/\^save\$\/i \}\)/);
  // The suggested code must resolve to the healed element on the real page ("Save", capital S).
  assert.equal(await new Function('page', `return ${d.suggestedLocator};`)(page).getAttribute('id'), 'x91');
  assert.equal(await page.locator(d.selector).innerText(), 'Save');
});

test('Save removed, healer proposes Cancel: rejected, not healed', async () => {
  const original = await record(FORM, '#save');
  await page.setContent(FORM.replace('<button id="save" class="btn primary">Save</button>', ''));
  const d = await healAndVerify(page, { key: 'save', original }, { ledgerFile: null });
  assert.equal(d.status, 'rejected');
  assert.ok(d.candidates.some(c => /cancel/.test(c.summary) && c.verdict === 'different'));
});

test('rows reordered: heal finds Bob\'s Edit, not the row in the old position', async () => {
  const T = (rows) => `<table>${rows.map(n => `<tr><td>${n}</td><td><button class="edit">Edit</button></td></tr>`).join('')}</table>`;
  const original = await record(T(['Alice', 'Bob', 'Chandra']), 'tr:nth-child(2) button');
  await page.setContent(T(['Chandra', 'Alice', 'Bob']));
  const d = await healAndVerify(page, { key: 'edit-bob', original }, { ledgerFile: null });
  assert.equal(d.status, 'accepted');
  assert.equal(await page.locator(d.selector).evaluate(e => e.closest('tr').cells[0].textContent), 'Bob');
  assert.match(d.suggestedLocator, /getByRole\('row'\)\.filter\(\{ hasText: 'bob' \}\)/);
});

test('two identical candidates both verify: abstain to a human', async () => {
  const original = await record(`<div><button id="go">Continue</button></div>`, '#go');
  await page.setContent(`<div><button>Continue</button></div><div><button>Continue</button></div>`);
  const d = await healAndVerify(page, { key: 'go', original }, { ledgerFile: null });
  assert.equal(d.status, 'abstained');
});

test('LLM agent picks the wrong element: the verifier overrules it', async () => {
  const original = await record(FORM, '#save');
  await page.setContent(FORM.replace('<button id="save" class="btn primary">Save</button>', '<button class="btn primary">Save draft</button>'));
  // The mock agent always answers the Cancel button's index.
  const llm = mockLLM(p => Number((p.match(/\[(\d+)\] <button id="cancel" class="btn">Cancel/) || [])[1]));
  const d = await healAndVerify(page, { key: 'save', original }, { proposers: [llmProposer(llm)], ledgerFile: null });
  assert.notEqual(d.status, 'accepted');
  assert.ok(d.candidates.some(c => c.votes[0].startsWith('llm') && c.verdict === 'different'));
});

test('LLM agent agrees with the DOM healer on the right element: accepted with two votes', async () => {
  const original = await record(FORM, '#save');
  await page.setContent(FORM.replace('id="save" class="btn primary"', 'class="primary-7"'));
  const llm = mockLLM(p => Number((p.match(/\[(\d+)\] <button class="primary-7">Save/) || [])[1]));
  const d = await healAndVerify(page, { key: 'save', original }, { proposers: [similarityProposer, llmProposer(llm)], allowSingleVote: false, ledgerFile: null });
  assert.equal(d.status, 'accepted');
  assert.equal(d.candidates[0].votes.length, 2);
});

test('HealGuard.heal uses the recorded baseline and writes the heal ledger', async () => {
  const dir = tmp();
  const g = new HealGuard({ baselineFile: path.join(dir, 'b.json'), reportFile: path.join(dir, 'r.json'), mode: 'record' });
  await page.setContent(FORM);
  await g.check('save', page.locator('#save'));
  g.flush();
  const v = new HealGuard({ baselineFile: path.join(dir, 'b.json'), reportFile: path.join(dir, 'r.json'), mode: 'verify' });
  await page.setContent(FORM.replace('id="save"', 'id="zz"'));
  const ledger = path.join(dir, 'heals.jsonl');
  const d = await v.heal(page, 'save', { ledgerFile: ledger, oldSelector: '#save', intent: 'save the profile' });
  assert.equal(d.status, 'accepted');
  const rec = JSON.parse(fs.readFileSync(ledger, 'utf8').trim().split('\n').pop());
  assert.equal(rec.oldSelector, '#save');
  assert.equal(rec.status, 'accepted');
});
