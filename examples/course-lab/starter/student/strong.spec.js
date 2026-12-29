// Exercise 4, part C. Add ONE assertion at each TODO, so that the test fails when the wrong element was used.
// Check with: node lab.js strong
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
  // TODO 1: which product should be in the cart? (hint: page.goto('/cart'), then getByTestId('cart-lines'))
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
  // TODO 2: which address should the account page show now? (hint: getByTestId('address'))
});

test('the invoice of order 1001 opens', async ({ page }) => {
  await steps['invoice.open'].open(page);
  await (await find(page, 'invoice.open')).click();
  await expect(page.getByRole('heading', { name: 'Invoice' })).toBeVisible();
  // TODO 3: whose invoice should this be? (hint: getByTestId('invoice-order'))
});

test('checkout places the order', async ({ page }) => {
  await steps['cart.checkout'].open(page);
  await (await find(page, 'cart.checkout')).click();
  await expect(page.getByRole('heading', { name: 'Thank you' })).toBeVisible();
});
