# Lab: when a self-healed test passes for the wrong reason

You are testing *Paper & Pine*, a small web shop. Release 1 is live. Release 2 is about to ship: same features, new markup. Your six UI tests will break, a tool will repair them, and all six will pass. Some of them will be lying.

**Setup** (before class): Node.js 20 or later, then

```
cd starter
npm ci
npx playwright install chromium
```

All commands are run inside `starter/`. `node lab.js` alone lists them.

Words used below:
- **Locator:** how a test finds an element, for example `#save-address`.
- **Heal:** a tool replaces a broken locator with the element it thinks is the same one.
- **False heal:** the tool picked a different element, and the test goes on with it.

---

## Exercise 1. Record (10 min)

```
node lab.js record
```

The suite runs on release 1. While it runs, the lab stores what each element looks like, once for the healer and once for the checker you will meet in Exercise 4.

1. How many tests pass?
2. Open `tests/shop.spec.js`. For the test "saving a new address closes the dialog", write down what it **checks**. Then write down what a user would want to be **true**.
3. Open `.lab/healer-memory.json` and find `address.save`. Which facts about the button does the healer remember?

## Exercise 2. Break (10 min)

```
node lab.js break
```

The same suite runs on release 2.

1. How many tests fail, and with what message?
2. Look at the release yourself: `node lab.js shop2`, then open http://127.0.0.1:4321 (Ctrl+C stops it). Try to search, add a notebook, change the address and check out. Is any feature broken?
3. So what did the failures tell you?

## Exercise 3. Heal (20 min)

```
node lab.js heal
```

Now a self-healer is on. When a locator is gone, it picks the most similar element on the page. Read `lib/healer.js` (about 70 lines) to see how it scores them.

1. How many tests pass now?
2. **Three of the six heals are wrong.** For each heal, compare the intent of the step with the element it was healed to. The command prints both, and `results/heals/` has a picture of each with the chosen element outlined in red. Write your verdict:

| Step | Intent | Your verdict (right / wrong) | Your evidence |
|---|---|---|---|
| `search.box` | type into the product search box | | |
| `notebook.add` | add the Pine notebook to the cart | | |
| `newsletter.subscribe` | submit the newsletter form | | |
| `address.save` | save the new delivery address | | |
| `invoice.open` | open the invoice of order 1001 | | |
| `cart.checkout` | place the order | | |

3. Take one wrong heal. Why did the healer prefer that element? Use the score in `lib/healer.js`.
4. For the same heal: why did the test still pass?
5. Does a higher similarity score mean a heal is more likely to be right? Use the numbers on your screen.

## Exercise 4. Judge (30 min)

### Part A. A checker with an opinion

[healguard](https://www.npmjs.com/package/healguard) is an open-source checker. It does not heal. It compares the healed element with the recorded one by what a user would notice (role, visible name, row, link target), and says `same`, `different` or `uncertain`.

```
node lab.js judge
```

Copy its verdicts next to yours, then fill in the counts:

| | `different` | `uncertain` | `same` |
|---|---|---|---|
| Heals **you** judged wrong | | | |
| Heals **you** judged right | | | |

1. Which wrong heal did it miss? Read its reason. What did it not look at?
2. Which right heal did it reject? Is that rejection useless, or worth a look?
3. If you and the checker disagree, who is right? Open the page and prove it.

### Part B. Let it fail the build

```
node lab.js enforce
```

Now `different` fails the test. How many tests fail? How many of those failures are useful? What is still green and wrong?

### Part C. Fix the tests, not the tool

A checker is a second opinion. The strongest protection is a test that checks the right outcome. Open `student/strong.spec.js`. There are three TODOs. Add **one** assertion at each, so that the test fails when the wrong element was used and still passes on release 1.

```
node lab.js strong
```

Goal: release 1 gives 6 passed; release 2 with healing gives 3 passed and 3 failed, and the three failures are exactly the three wrong heals.

Then answer: with your new assertions, do you still need the checker? Give one situation where you would and one where you would not.

### Optional. What did the step do?

```
node lab.js effects
```

This check ignores what the element looks like. It compares what the step *did* on each release: requests sent, page changes, navigation. Which mistake from Part A does it correct? Which wrong heals does it miss, and why?

---

## Hand in

- The verdict table (Exercise 3) and the counts (Exercise 4A)
- Your `student/strong.spec.js` and the last three lines printed by `node lab.js strong`
- Your answers to 3.3, 3.4, 4A.1, 4A.2 and the last question of Part C, in one or two sentences each

## If something goes wrong

| You see | Do this |
|---|---|
| `Executable doesn't exist` | `npx playwright install chromium` |
| `Run "node lab.js record" first` | Do that; Exercise 1 creates the files the others need |
| `http://127.0.0.1:4321/... is already used` | Stop `shop1` or `shop2` with Ctrl+C, or set `LAB_PORT` to another number |
| Results look mixed up | `node lab.js clean`, then `node lab.js record` |

Text: CC BY 4.0, Suneet Malhotra. Code: MIT.
