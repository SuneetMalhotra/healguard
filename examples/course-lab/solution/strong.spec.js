// Exercise 4, part C. Solution: one outcome assertion was added to three tests.
// Check with: copy this file to starter/student/strong.spec.js, then: node lab.js strong
const { test, expect } = require('@playwright/test');
const { find } = require('../lib/find');
const steps = require('../lib/steps');

test('search narrows the product list', async ({ page }) => {
  await steps['search.box'].open(page);
  await (await find(page, 'search.box')).fill('notebook');
  await expect(page.getByRole('heading', { name: 'Brass ruler' })).toBeHidden();
});

test('adding the Pine notebook updates the cart', async ({ page }) => {
  await steps['notebook.add'].open(page);
  await (await find(page, 'notebook.add')).click();
  await expect(page.getByTestId('cart-count')).toHaveText('1');
  await page.goto('/cart');
  await expect(page.getByTestId('cart-lines')).toHaveText('Pine notebook');
});

test('newsletter sign-up is confirmed', async ({ page }) => {
  await steps['newsletter.subscribe'].open(page);
  await (await find(page, 'newsletter.subscribe')).click();
  await expect(page.getByTestId('subscribe-status')).toHaveText('Thanks for subscribing');
});

test('saving a new address closes the dialog', async ({ page }) => {
  await steps['address.save'].open(page);
  await (await find(page, 'address.save')).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByTestId('address')).toHaveText('12 Elm Street');
});

test('the invoice of order 1001 opens', async ({ page }) => {
  await steps['invoice.open'].open(page);
  await (await find(page, 'invoice.open')).click();
  await expect(page.getByRole('heading', { name: 'Invoice' })).toBeVisible();
  await expect(page.getByTestId('invoice-order')).toHaveText('Order 1001');
});

test('checkout places the order', async ({ page }) => {
  await steps['cart.checkout'].open(page);
  await (await find(page, 'cart.checkout')).click();
  await expect(page.getByRole('heading', { name: 'Thank you' })).toBeVisible();
});
