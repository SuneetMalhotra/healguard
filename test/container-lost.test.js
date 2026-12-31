// A control told apart by its row or form must not be verified once that row or form is gone.
// Reported by Niranjan Kumar Agri (finding F-19 of github.com/niranjankagri/self-healing-locator-benchmark).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { HealGuard, compare, healAndVerify } = require('../dist');

let browser, page;
before(async () => { browser = await chromium.launch(); page = await browser.newPage(); });
after(async () => { await browser.close(); });

const row = (user, id = '') => `<tr><td>${user}</td><td><button id="${id}">Delete</button></td></tr>`;
const form = (user, id = '') => `<form aria-label="${user}"><input aria-label="Role"><button type="button" id="${id}">Delete</button></form>`;
const outside = '<button id="now">Delete</button>';
const record = async (html, sel) => { await page.setContent(html); return HealGuard.fingerprint(page.locator(sel)); };

for (const [name, part, whole] of [
  ['row', row, (parts, rest = '') => `<h1>Users</h1><table>${parts}</table>${rest}`],
  ['form', form, (parts, rest = '') => `<h1>Users</h1>${parts}${rest}`],
]) {
  test(`${name}: a button outside is not verified as the one inside`, async () => {
    const base = await record(whole(part('Alice') + part('Bob', 'was')), '#was');
    assert.equal(compare(base, await record(whole(part('Alice') + part('Bob'), outside), '#now')).verdict, 'uncertain');
    // Controls: the right button is still verified, and the one of another user is still rejected.
    assert.equal(compare(base, await record(whole(part('Alice') + part('Bob', 'now')), '#now')).verdict, 'same');
    assert.equal(compare(base, await record(whole(part('Alice', 'now') + part('Bob')), '#now')).verdict, 'different');
  });

  test(`${name}: heal() abstains when the container is gone`, async () => {
    const original = await record(whole(part('Alice') + part('Bob', 'was')), '#was');
    for (const rest of [whole(part('Alice'), outside), whole('', outside)]) {
      await page.setContent(rest);
      const d = await healAndVerify(page, { key: 'k', original }, { ledgerFile: null });
      assert.equal(d.status, 'abstained', d.explanation);
    }
  });
}

// Containers that look the same for every user. All three were reported by Niranjan Kumar Agri while testing the first version of this fix.
const ALIKE = {
  'form without a label in each row': (u, id = '') => `<tr><td>${u}</td><td><form><button type="button" id="${id}">Delete</button></form></td></tr>`,
  'user name in an input': (u, id = '') => `<tr><td><input value="${u}"></td><td><button id="${id}">Delete</button></td></tr>`,
  'same legend everywhere': (u, id = '') => `<tr><td>${u}</td><td><fieldset><legend>Actions</legend><button type="button" id="${id}">Delete</button></fieldset></td></tr>`,
};
const table = (rows, rest = '') => `<h1>Users</h1><table>${rows}</table>${rest}`;
const healed = async (html, original) => { await page.setContent(html); return healAndVerify(page, { key: 'k', original }, { ledgerFile: null }); };
for (const [name, part] of Object.entries(ALIKE)) {
  test(`${name}: the button of another user is never taken`, async () => {
    const original = await record(table(part('Alice') + part('Bob', 'was')), '#was');
    for (const html of [
      table(part('Alice'), outside),                    // Bob is gone, a copy outside
      table(part('Alice')),                             // Bob is gone
      table(part('Bob') + part('Alice')),               // sorted the other way round
      table(part('Alice') + part('Cara')),              // Bob was replaced
    ]) {
      const d = await healed(html, original);
      assert.equal(d.status, 'abstained', d.explanation);
    }
    assert.equal(compare(original, await record(table(part('Alice', 'now')), '#now')).verdict, 'uncertain');
  });
}

test('a container that identifies the element still heals beside a copy outside', async () => {
  const original = await record(table(row('Alice') + row('Bob', 'was')), '#was');
  const d = await healed(table(row('Alice') + row('Bob', 'right'), outside), original);
  assert.equal(d.status, 'accepted', d.explanation);
  assert.equal(await page.locator(d.selector).getAttribute('id'), 'right');
});

test('a baseline recorded before 1.2 abstains when it cannot say whether the container was the only one', async () => {
  const part = ALIKE['same legend everywhere'];
  const { containerCount, ...old } = await record(table(part('Alice') + part('Bob', 'was')), '#was');
  assert.equal(containerCount, 2);
  assert.equal((await healed(table(part('Alice'), outside), old)).status, 'abstained');
  assert.equal((await healed(table(part('Bob') + part('Alice')), old)).status, 'abstained'); // sorted the other way round
});

test('icon buttons: a lost row is not a matching row', async () => {
  const icon = (u, id = '') => `<tr><td>${u}</td><td><button id="${id}"><i class="fa fa-trash">.</i></button></td></tr>`.replace('>.<', '><');
  const original = await record(table(icon('Alice') + icon('Bob', 'was')), '#was');
  assert.equal(compare(original, await record(table(icon('Alice') + icon('Bob'), '<button id="now"><i class="fa fa-trash"></i></button>'), '#now')).verdict, 'uncertain');
  assert.equal(compare(original, await record(table(icon('Alice') + icon('Bob', 'now')), '#now')).verdict, 'same');
});

test('without a container, a copy that disappeared makes the place unreliable', async () => {
  const card = (u, id = '') => `<article aria-label="${u}"><button id="${id}">Delete</button></article>`;
  const original = await record('<h1>Users</h1>' + card('Alice') + card('Bob', 'was') + card('Cara'), '#was');
  assert.equal(compare(original, await record('<h1>Users</h1>' + card('Alice') + card('Cara', 'now'), '#now')).verdict, 'uncertain');
});

test('a name that was unique may still move out of its container', async () => {
  const base = await record('<h1>Users</h1><form aria-label="New"><button id="was">Invite</button></form>', '#was');
  assert.equal(compare(base, await record('<h1>Users</h1><button id="now">Invite</button>', '#now')).verdict, 'same');
});
