import { test, expect } from '../fixtures';

// Run on v2 with the baseline recorded on v1.
test('Confirm moved: healed to the right button', async ({ page, healguard }) => {
  const d = await healguard.heal(page, 'order.confirm', { oldSelector: '#confirm', intent: 'confirm the order' });
  expect(d.status, d.explanation).toBe('accepted');
  await page.locator(d.selector!).click();
  await expect(page.getByRole('status')).toHaveText('Order confirmed');
});

test('Email invoice was removed: not healed to a neighbour', async ({ page, healguard }) => {
  const d = await healguard.heal(page, 'order.invoice', { oldSelector: '#invoice', intent: 'email the invoice' });
  expect(d.status, d.explanation).toBe('rejected');
});
