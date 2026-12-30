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

test('a name that was unique may still move out of its container', async () => {
  const base = await record('<h1>Users</h1><form aria-label="New"><button id="was">Invite</button></form>', '#was');
  assert.equal(compare(base, await record('<h1>Users</h1><button id="now">Invite</button>', '#now')).verdict, 'same');
});
