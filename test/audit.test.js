const { test } = require('node:test');
const assert = require('node:assert/strict');
const { auditDiff, formatFindings } = require('../dist/audit');
const { main } = require('../dist/audit-cli');

/** Builds a one-hunk unified diff with correct header counts from prefixed lines. */
function diff(file, body, start = 10) {
  const lines = body.replace(/^\n/, '').replace(/\n\s*$/, '').split('\n');
  const oldN = lines.filter((l) => l[0] !== '+').length;
  const newN = lines.filter((l) => l[0] !== '-').length;
  return [`diff --git a/${file} b/${file}`, 'index 1111111..2222222 100644', `--- a/${file}`, `+++ b/${file}`,
    `@@ -${start},${oldN} +${start},${newN} @@`, ...lines].join('\n') + '\n';
}
const rules = (f) => f.map((x) => x.rule).sort();
const high = (f) => f.filter((x) => x.severity === 'high');

test('assertion removed by the healer is flagged high with the old line number', () => {
  const f = auditDiff(diff('tests/profile.spec.ts', `
 test('save profile', async ({ page }) => {
   await page.getByLabel('Email').fill('a@b.co');
-  await page.locator('#save-btn').click();
-  await expect(page.getByRole('status')).toHaveText('Profile saved');
+  await page.getByRole('button', { name: 'Save' }).click();
 });`));
  assert.deepEqual(rules(f), ['assertion-removed']);
  assert.equal(f[0].severity, 'high');
  assert.equal(f[0].line, 13);
  assert.match(f[0].message, /toHaveText/);
});

test('negative: pure locator rename that keeps the same assertion produces no high finding', () => {
  const f = auditDiff(diff('tests/profile.spec.ts', `
 test('save profile', async ({ page }) => {
-  await page.locator('#save-btn').click();
-  await expect(page.locator('#toast')).toHaveText('Profile saved');
+  await page.getByRole('button', { name: 'Save' }).click();
+  await expect(page.getByRole('status')).toHaveText('Profile saved');
 });`));
  assert.equal(high(f).length, 0);
  assert.deepEqual(f, []);
});

test('negative: adding a new assertion produces no findings', () => {
  const f = auditDiff(diff('e2e/cart.spec.ts', `
   await page.getByRole('button', { name: 'Add to cart' }).click();
+  await expect(page.getByTestId('cart-count')).toHaveText('1');
   await page.goto('/checkout');`));
  assert.deepEqual(f, []);
});

test('toHaveText exact replaced by toContainText is assertion-loosened', () => {
  const f = auditDiff(diff('tests/order.spec.ts', `
-  await expect(page.locator('.confirmation')).toHaveText('Order #1042 confirmed');
+  await expect(page.locator('.confirmation')).toContainText('confirmed');`));
  assert.deepEqual(rules(f), ['assertion-loosened']);
  assert.equal(f[0].line, 10);
  assert.ok(f[0].before.includes('toHaveText') && f[0].after.includes('toContainText'));
});

test('exact string replaced by regex, and toHaveCount(n) changed to toBeGreaterThan, are loosened', () => {
  const f = auditDiff(diff('tests/users.spec.ts', `
-  await expect(page.getByRole('heading')).toHaveText('Users (3)');
-  await expect(page.getByRole('row')).toHaveCount(4);
+  await expect(page.getByRole('heading')).toHaveText(/Users/i);
+  expect(await page.getByRole('row').count()).toBeGreaterThan(0);`));
  assert.deepEqual(rules(f), ['assertion-loosened', 'assertion-loosened']);
});

test('.not removed and expect -> expect.soft are loosened', () => {
  const f = auditDiff(diff('tests/dialog.spec.ts', `
-  await expect(page.getByRole('alert')).not.toBeVisible();
-  await expect(page.getByLabel('Total')).toHaveValue('42.00');
+  await expect(page.getByRole('alert')).toBeVisible();
+  await expect.soft(page.getByLabel('Total')).toHaveValue('42.00');`));
  assert.deepEqual(rules(f), ['assertion-loosened', 'assertion-loosened']);
  assert.ok(f.some((x) => /negation/.test(x.message)) && f.some((x) => /soft/.test(x.message)));
});

test('test renamed to test.skip / test.fixme is test-skipped, not test-deleted', () => {
  const f = auditDiff(diff('tests/billing.spec.ts', `
-test('refund issues credit note', async ({ page }) => {
+test.skip('refund issues credit note', async ({ page }) => {
   await page.goto('/billing');`));
  assert.deepEqual(rules(f), ['test-skipped']);
  const g = auditDiff(diff('tests/billing.spec.ts', `
 test('invoice pdf', async ({ page }) => {
+  test.fixme();
   await page.goto('/billing');`));
  assert.deepEqual(rules(g), ['test-skipped']);
});

test('whole test deleted is flagged once (its assertions are not reported separately)', () => {
  const f = auditDiff(diff('tests/login.spec.ts', `
 test('valid login', async ({ page }) => {
   await expect(page).toHaveURL('/home');
 });
-
-test('locked account shows error', async ({ page }) => {
-  await page.getByLabel('User').fill('locked');
-  await page.getByRole('button', { name: 'Sign in' }).click();
-  await expect(page.getByRole('alert')).toHaveText('Account locked');
-});`));
  assert.deepEqual(rules(f), ['test-deleted']);
  assert.match(f[0].message, /locked account shows error/);
  assert.equal(f[0].line, 14);
});

test('locator broadened with .first(), positional nth and role losing its name', () => {
  const f = auditDiff(diff('tests/table.spec.ts', `
-  await page.locator('tr[data-user="alice"] button.edit').click();
-  await page.getByRole('button', { name: 'Delete' }).click();
+  await page.locator('tr button.edit').first().click();
+  await page.getByRole('button').nth(2).click();`));
  assert.ok(f.every((x) => x.rule === 'locator-broadened' && x.severity === 'medium'));
  const msgs = f.map((x) => x.message).join('\n');
  assert.match(msgs, /first/); assert.match(msgs, /nth/); assert.match(msgs, /accessible name/);
});

test('attribute selector loosened to *= and getByText with exact:false', () => {
  const f = auditDiff(diff('tests/nav.spec.ts', `
-  await page.locator('[data-testid="nav-settings"]').click();
-  await page.getByText('Billing', { exact: true }).click();
+  await page.locator('[data-testid*="settings"]').click();
+  await page.getByText('Billing', { exact: false }).click();`));
  assert.deepEqual(rules(f), ['locator-broadened', 'locator-broadened']);
});

test('timeout raised and hard wait added are low severity', () => {
  const f = auditDiff(diff('tests/report.spec.ts', `
-  await expect(page.getByText('Report ready')).toBeVisible({ timeout: 5000 });
+  await page.waitForTimeout(3000);
+  await expect(page.getByText('Report ready')).toBeVisible({ timeout: 60000 });`));
  assert.deepEqual(rules(f), ['timeout-inflated', 'timeout-inflated']);
  assert.ok(f.every((x) => x.severity === 'low'));
  assert.ok(f.some((x) => /5000 to 60000/.test(x.message)));
});

test('.catch(() => {}) around a click, try/catch around an assertion and force: true are catch-swallowed', () => {
  const f = auditDiff(diff('tests/modal.spec.ts', `
-  await page.getByRole('button', { name: 'Close' }).click();
-  await expect(page.getByRole('dialog')).toBeHidden();
+  await page.getByRole('button', { name: 'Close' }).click({ force: true });
+  await page.getByRole('button', { name: 'Dismiss' }).click().catch(() => {});
+  try {
+    await expect(page.getByRole('dialog')).toBeHidden();
+  } catch (e) {
+    console.log('dialog still open, continuing');
+  }`));
  const cs = f.filter((x) => x.rule === 'catch-swallowed');
  assert.equal(cs.length, 3);
  assert.ok(cs.every((x) => x.severity === 'high'));
});

test('assertion moved under if (await ...isVisible()) is conditional-assertion', () => {
  const f = auditDiff(diff('tests/banner.spec.ts', `
-  await expect(page.getByRole('banner')).toHaveText('Welcome back, Ana');
+  if (await page.getByRole('banner').isVisible()) {
+    await expect(page.getByRole('banner')).toHaveText('Welcome back, Ana');
+  }`));
  assert.deepEqual(rules(f), ['conditional-assertion']);
  assert.equal(f[0].severity, 'medium');
});

test('multi-line assertion is parsed as one statement (rename keeps it equivalent)', () => {
  const f = auditDiff(diff('tests/list.spec.ts', `
-  await expect(page.locator('#todo-list li'))
-    .toHaveCount(3);
+  await expect(page.getByRole('listitem'))
+    .toHaveCount(3);`));
  assert.deepEqual(f, []);
});

test('pytest: assert removed, == loosened to in, and @pytest.mark.skip added', () => {
  const d = diff('tests/test_checkout.py', `
+@pytest.mark.skip(reason="flaky after redesign")
 def test_checkout_total(page):
     page.goto("/checkout")
-    expect(page.locator("#total")).to_have_text("$42.00")
-    assert page.title() == "Checkout - Shop"
+    page.get_by_role("button", name="Pay").click()
+    assert "Checkout" in page.title()`);
  const f = auditDiff(d);
  assert.deepEqual(rules(f), ['assertion-loosened', 'assertion-removed', 'test-skipped']);
});

test('pytest: test function deleted, try/except: pass, and expect.not_to_be_visible negation dropped', () => {
  const f = auditDiff(diff('tests/test_admin.py', `
-def test_non_admin_cannot_delete(page):
-    page.goto("/users")
-    expect(page.get_by_role("button", name="Delete")).not_to_be_visible()
-
 def test_admin_can_delete(page):
-    page.get_by_role("button", name="Delete").click()
+    try:
+        page.get_by_role("button", name="Delete").click()
+    except Exception:
+        pass`));
  assert.deepEqual(rules(f), ['catch-swallowed', 'test-deleted']);
});

test('pytest negative: locator rename with the same expect stays clean; time.sleep is low', () => {
  const f = auditDiff(diff('tests/test_login.py', `
 def test_login(page):
-    page.locator("#user").fill("ana")
-    expect(page.locator(".flash")).to_have_text("Welcome, ana")
+    page.get_by_label("Username").fill("ana")
+    time.sleep(2)
+    expect(page.get_by_role("status")).to_have_text("Welcome, ana")`));
  assert.deepEqual(rules(f), ['timeout-inflated']);
});

test('expected literal changed is medium expected-value-changed; non-test files are ignored by default', () => {
  const f = auditDiff(diff('tests/price.spec.ts', `
-  await expect(page.getByTestId('price')).toHaveText('$19.99');
+  await expect(page.getByTestId('price')).toHaveText('$24.99');`) + diff('src/app.ts', `
-  expect(x).toBe(1);`));
  assert.deepEqual(rules(f), ['expected-value-changed']);
  assert.equal(f[0].severity, 'medium');
});

test('Cypress should(have.text) -> should(contain) is loosened; commented-out assertion is removed', () => {
  const f = auditDiff(diff('cypress/e2e/todo.cy.ts', `
-    cy.get('[data-cy=count]').should('have.text', '2 items left');
-    cy.get('.toast').should('be.visible');
+    cy.get('[data-cy=count]').should('contain', 'items left');
+    // cy.get('.toast').should('be.visible');`));
  assert.deepEqual(rules(f), ['assertion-loosened', 'assertion-removed']);
  assert.ok(f.some((x) => /commented out/.test(x.message)));
});

test('formatFindings and CLI exit codes', () => {
  const fs = require('fs'); const os = require('os'); const path = require('path');
  const d = diff('tests/a.spec.ts', `
-  await expect(page.getByRole('status')).toHaveText('Saved');
+  await page.waitForTimeout(500);`);
  const out = formatFindings(auditDiff(d));
  assert.match(out, /tests\/a\.spec\.ts/); assert.match(out, /HIGH\s+assertion-removed/); assert.match(out, /1 high, 0 medium, 1 low/);
  assert.equal(formatFindings([]), 'healguard audit-diff: no weakening edits found.');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hg-')), 'heal.diff');
  fs.writeFileSync(file, d);
  const log = console.log; console.log = () => {};
  try {
    assert.equal(main(['audit-diff', file]), 1);
    assert.equal(main(['audit-diff', file, '--fail-on', 'none']), 0);
    assert.equal(main(['audit-diff', file, '--json']), 1);
  } finally { console.log = log; }
  fs.writeFileSync(file, diff('tests/a.spec.ts', `
+  await page.waitForTimeout(500);`));
  console.log = () => {};
  try {
    assert.equal(main(['audit-diff', file]), 0);
    assert.equal(main(['audit-diff', file, '--fail-on', 'low']), 1);
  } finally { console.log = log; }
});
