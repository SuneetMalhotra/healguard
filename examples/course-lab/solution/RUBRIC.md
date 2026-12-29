# Grading rubric (instructor only, 20 points)

| Part | Full marks | Half marks | No marks |
|---|---|---|---|
| **Verdicts, Exercise 3** (6) | 1 per step: correct verdict **with** evidence from the page, picture or HTML | correct verdict, evidence missing or "the test passed" | wrong or empty |
| **Why the healer chose it, 3.3** (2) | names the signals that decided the score | "it looked similar" | none |
| **Why the test passed, 3.4** (2) | shows that the assertion is also true for the wrong element | "weak assertion", not explained | none |
| **Checker's errors, 4A** (4) | counts are right; the miss (2) and the false alarm (2) are each identified and explained | identified, not explained | none |
| **Stronger tests, 4C** (4) | `node lab.js strong` prints "Goal reached" and all three assertions check an outcome | 1 per correct assertion | release 1 fails, or the assertion only checks the element's markup |
| **Do you still need the checker? 4C** (2) | one situation for and one against, each with a reason | only one side | none |

Notes
- Accept a verdict that differs from the solution if the evidence supports it. "Checkout" to "Place order" can be argued: some teams would want a person to approve it.
- Do not give marks for agreeing with healguard. It is wrong twice.
- An assertion on the id or class of the healed element is not an outcome check: it breaks in the next release.
- The optional effect check is worth up to 2 bonus points for explaining one of its two misses.
