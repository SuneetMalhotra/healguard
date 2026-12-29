# Solution (instructor only)

## Exercise 1
1. Six pass.
2. It checks that the dialog is closed. The user wants the new address to be saved. Cancel also closes the dialog.
3. Tag, type, id, classes, text, parent tag, position. Nothing about what the button does.

## Exercise 2
1. Six fail, each with `Broken locator: ... is not on this page`.
2. No feature is broken.
3. Only that ids and markup changed. The failures say nothing about the product.

## Exercise 3
All six pass.

| Step | Healed to | Verdict | Evidence |
|---|---|---|---|
| `search.box` | the search field, new id | right | same label, only search field |
| `notebook.add` | "Add to cart" of **Cedar pencil set** | **wrong** | the picture: first card is a new product |
| `newsletter.subscribe` | "Subscribe now" | right | the only button in the newsletter form |
| `address.save` | **Cancel** | **wrong** | the picture; the address stays "1 Old Road" |
| `invoice.open` | invoice of order **1002** | **wrong** | the link in the HTML ends in `order=1002` |
| `cart.checkout` | "Place order" | right | it places the order; same place in the flow |

3. Good answers use the score.
   - `notebook.add`: four buttons with the same text and class. Only the position differs, and the new product took the old position.
   - `address.save`: the real button became `<input type="submit">`, so it lost the points for tag, and an input has no inner text, so it lost those for text too. Cancel is a `<button>` in nearly the same place.
   - `invoice.open`: both links have the same text; the newest order is now first.
4. The assertion is true for the wrong element as well: any product makes the count 1, Cancel closes the dialog, every invoice page has the heading "Invoice".
5. No. The wrong notebook and invoice heals score 0.78, the same as the correct search heal and higher than the two other correct ones (0.67 and 0.56). Only Cancel is low (0.44). A threshold that stops Cancel lets the other two through, and one that stops those also blocks every correct heal here.

## Exercise 4, part A

| | `different` | `uncertain` | `same` |
|---|---|---|---|
| Wrong heals (3) | 2: `notebook.add`, `address.save` | 0 | 1: `invoice.open` |
| Right heals (3) | 1: `cart.checkout` | 1: `newsletter.subscribe` | 1: `search.box` |

1. `invoice.open`. Its reason is "same role and accessible name". It compares link paths and ignores the query string, so it did not see `order=1002`. The two links have no row or list item around them that it could use.
2. `cart.checkout`: "Checkout" became "Place order". Worth a look: a person can approve it in seconds, and a rename can also mean a changed function. The cost is a red build for a harmless edit.
3. The application is the judge, not the tool. Open the page, do the step, look at the outcome.

## Part B
Three tests fail: `notebook.add` and `address.save` (useful), `cart.checkout` (false alarm). `invoice.open` is still green and wrong. `uncertain` does not fail a test by default.

## Part C
See `strong.spec.js`. To check it, copy it over `starter/student/strong.spec.js` and run `node lab.js strong`. Other correct assertions exist, for example checking that the URL contains `order=1001`.

Sample answer. Still useful: a large old suite with weak assertions that nobody will rewrite this month. Not needed: a short flow whose tests check the outcome. Also accept: the assertion says that something is wrong, the checker says which heal and why.

A common mistake is an assertion that fails on release 1 as well. The runner's first line shows it.

## Optional effect check

| Step | Verdict | Comment |
|---|---|---|
| `search.box` | `uncertain` | release 2 sells one more product, so one more card is hidden |
| `notebook.add` | `same` | **miss**: both send `POST /api/cart`; the product is in the body, which is not compared |
| `newsletter.subscribe` | `same` | correct |
| `address.save` | `different` | caught: Cancel sends no `POST /api/address` |
| `invoice.open` | `same` | **miss**: the query string is ignored here too |
| `cart.checkout` | `same` | corrects the false alarm of part A |

Two checks, both green on the wrong invoice. Only the outcome assertion finds it.
