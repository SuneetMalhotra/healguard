import { test, expect } from '../fixtures';

// The fallback is what a careless healer would leave behind: "some button in the form".
// On v2 it finds Cancel, and healguard stops the test before it clicks.
test('confirm an order', async ({ page, healguard }) => {
  const confirm = await healguard.resolve('order.confirm', [page.locator('#confirm'), page.locator('form .btn')], { primaryTimeout: 200 });
  await confirm.click();
  await expect(page.getByRole('status')).toHaveText('Order confirmed');
});

test('email the invoice', async ({ page, healguard }) => {
  const invoice = await healguard.resolve('order.invoice', [page.locator('#invoice'), page.locator('form .btn')], { primaryTimeout: 200 });
  await invoice.click();
  await expect(page.getByRole('status')).toHaveText('Invoice sent');
});
