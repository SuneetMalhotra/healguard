// The six steps under test. `selector` is what the test author wrote for release 1.
// `open` brings the page to the point where the element is needed; `act` uses the element.
module.exports = {
  'search.box': {
    selector: '#q', intent: 'type into the product search box',
    open: page => page.goto('/index'),
    act: el => el.fill('notebook'),
  },
  'notebook.add': {
    selector: '#add-notebook', intent: 'add the Pine notebook to the cart',
    open: page => page.goto('/index'),
    act: el => el.click(),
  },
  'newsletter.subscribe': {
    selector: '#subscribe', intent: 'submit the newsletter form',
    open: async page => { await page.goto('/index'); await page.getByLabel('Email').fill('sam@example.com'); },
    act: el => el.click(),
  },
  'address.save': {
    selector: '#save-address', intent: 'save the new delivery address',
    open: async page => {
      await page.goto('/account');
      await page.getByRole('button', { name: 'Change' }).click();
      await page.getByLabel('Street').fill('12 Elm Street');
    },
    act: el => el.click(),
  },
  'invoice.open': {
    selector: '#invoice-1001', intent: 'open the invoice of order 1001',
    open: page => page.goto('/account'),
    act: el => el.click(),
  },
  'cart.checkout': {
    selector: '#checkout', intent: 'place the order',
    open: page => page.goto('/cart'),
    act: el => el.click(),
  },
};
