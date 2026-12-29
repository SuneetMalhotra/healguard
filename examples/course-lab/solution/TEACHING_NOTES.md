# Teaching notes (instructor only)

These notes contain the answers. See also `SOLUTION.md`, `strong.spec.js`, `QUIZ_ANSWERS.md` and `RUBRIC.md` in this folder.

## Timing (90 minutes)

| Minutes | What | Notes |
|---|---|---|
| 0-10 | Introduction | Ask: "If a repair tool makes your test green again, what do you know?" Collect answers, do not resolve them |
| 10-20 | Exercise 1, Record | Everyone reaches `6 passed` |
| 20-30 | Exercise 2, Break | Six failures, zero real bugs. Ask who would want a tool to fix this |
| 30-50 | Exercise 3, Heal | Let them enjoy the green run first. Then: "Three of these are wrong. Which?" |
| 50-80 | Exercise 4, Judge | Part A alone, parts B and C in pairs. Part C takes the longest |
| 80-90 | Discussion | Questions below |

Short of time? Drop Exercise 4 part C and set it as homework. With two hours, add the optional effect check.

## Discussion questions

- The checker rejected a correct heal ("Checkout" became "Place order"). Would your team keep it switched on? What if that happened once a day?
- It accepted the wrong invoice. What would it have needed to look at? Could it know which order the test meant?
- The three weak assertions were not silly. Why do people write them?
- Who should approve a heal: the tool, the test author, or the reviewer of the pull request?

## What healguard gets wrong here

Six heals: three right, three wrong.

| | healguard says `different` | `uncertain` | `same` |
|---|---|---|---|
| Heal is wrong (3) | 2 caught | 0 | **1 missed**: the invoice link of another order |
| Heal is right (3) | **1 false alarm**: "Checkout" renamed "Place order" | 1: "Subscribe" became "Subscribe now" | 1 |

- **The miss.** healguard compares links by path and ignores the query string, so `/invoice?order=1001` and `/invoice?order=1002` look the same. This limit is documented in its `PRODUCT.md`.
- **The false alarm.** A renamed button is, to healguard, a different button. It cannot know that the meaning stayed the same.
- **The optional effect check** clears the Checkout false alarm and catches the Cancel button, but it misses both the wrong product and the wrong invoice: it records which address was called, not what was sent.

These six cases were chosen for teaching, so do not quote them as an accuracy rate. For measurements and their limits see the [healguard results](https://github.com/SuneetMalhotra/healguard#results). The least flattering is an independent run on 90 repairs proposed by Healenium: the identity check accepted 3 of the 14 wrong repairs and rejected 15 of the 76 correct ones.
