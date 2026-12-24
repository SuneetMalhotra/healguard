# heal-diff audit

A passing test after an AI repair can mean the test was fixed, or that it now checks less. LLM repair agents are known to converge on green by weakening assertions or deleting test cases, and Playwright's healer agent may mark a test as skipped or switch to a regex locator. `healguard audit-diff` reads the unified diff of the repair and flags those edits before they merge.

```bash
git diff main...heal-branch | npx healguard audit-diff -
npx healguard audit-diff --git main...HEAD --fail-on medium
npx healguard audit-diff heal.diff --json
```

It exits 2 when it could not run, and 1 when any finding is at or above `--fail-on` (`high` by default; also `medium`, `low`, `none`). It looks at JS/TS (Playwright, Cypress, WebdriverIO, Jest/Chai) and Python (pytest-playwright, Selenium, unittest) test files. Pass `--all-files` to include files that don't look like tests.

From code: `const { auditDiff, formatFindings } = require('healguard/audit')`.

The audit is static and works line by line. It flags edits for a person to review and doesn't decide whether they are wrong.

## Rules

| Rule | Severity | Fires when |
|---|---|---|
| `assertion-removed` | high | An assertion is removed (or commented out), and no assertion with the same matcher, negation and expected value is added. A changed locator or subject doesn't count as a removal. |
| `assertion-loosened` | high | An exact matcher is replaced by a weaker one, an exact value by a regex, `.not` is dropped, or `expect` becomes `expect.soft` / `expect.anything()`. |
| `test-skipped` | high | `test.skip/fixme/fail`, `it.skip`, `xit`, `describe.skip`, `@pytest.mark.skip/skipif/xfail`, `pytest.skip()` or `@unittest.skip` is added. |
| `test-deleted` | high | A whole `test(`/`it(`/`def test_` block is removed and not re-added under the same or another name. |
| `catch-swallowed` | high | `.catch(() => {})` is added on an action or assertion, `try/catch` or `try/except` is added around one without re-raising, `contextlib.suppress` is used, or `force: true` is added. |
| `locator-broadened` | medium | A locator gains `.first()/.last()/.nth()`, `:nth-child`, a regex name or text, `exact: false`, `//*`, `contains()`, `*=`/`^=`/`$=`, or `:has-text`, or a role locator loses its `name`. |
| `conditional-assertion` | medium | An existing assertion is moved under `if (await x.isVisible())`, `count() > 0` or a similar guard. |
| `expected-value-changed` | medium | Same matcher, but a different literal expected value. The healer may have copied the app's wrong output. |
| `timeout-inflated` | low | A timeout or retries value goes up, or a hard wait (`waitForTimeout`, `sleep`, `cy.wait(ms)`, `browser.pause`) is added. |

## One example each

```diff
# assertion-removed
-  await expect(page.getByRole('status')).toHaveText('Profile saved');

# assertion-loosened
-  await expect(page.locator('.confirmation')).toHaveText('Order #1042 confirmed');
+  await expect(page.locator('.confirmation')).toContainText('confirmed');

# test-skipped
-test('refund issues credit note', async ({ page }) => {
+test.skip('refund issues credit note', async ({ page }) => {

# test-deleted
-def test_non_admin_cannot_delete(page):

# catch-swallowed
+  await page.getByRole('button', { name: 'Dismiss' }).click().catch(() => {});

# locator-broadened
-  await page.getByRole('button', { name: 'Delete' }).click();
+  await page.getByRole('button').nth(2).click();

# conditional-assertion
-  await expect(page.getByRole('banner')).toHaveText('Welcome back, Ana');
+  if (await page.getByRole('banner').isVisible()) {
+    await expect(page.getByRole('banner')).toHaveText('Welcome back, Ana');
+  }

# expected-value-changed
-  await expect(page.getByTestId('price')).toHaveText('$19.99');
+  await expect(page.getByTestId('price')).toHaveText('$24.99');

# timeout-inflated
-  await expect(page.getByText('Report ready')).toBeVisible({ timeout: 5000 });
+  await expect(page.getByText('Report ready')).toBeVisible({ timeout: 60000 });
```

These don't fire: a locator rename that keeps the same assertion (`#toast` changed to `getByRole('status')`, still `toHaveText('Profile saved')`), a newly added assertion, and a line that was only moved or re-indented.

## Limits

- Assertions are matched within a file. An assertion moved into a helper in another file shows up as `assertion-removed`.
- A custom assertion helper (`await checkSaved(page)`) isn't recognised as an assertion, so removing it isn't flagged.
- By default, a file counts as a test by its name (`*.spec.*`, `*.test.*`, `*.cy.*`, `*.e2e.*`, `test_*.py`, `*_test.py`, `conftest.py`) or its folder (`test`, `tests`, `e2e`, `__tests__`, `cypress`, `spec`, `specs`, `playwright`). Add `--all-files` for the rest.
