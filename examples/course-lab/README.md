# When a self-healed test passes for the wrong reason

A 90-minute lab for courses on software testing, web engineering or software quality.

Self-healing tools repair a broken UI test by finding the element that looks most like the old one. When they pick the wrong element, the test can still pass. This is a **false heal**: the test is green and checks the wrong thing. In this lab students cause three false heals, find them, judge an automatic checker that is itself sometimes wrong, and then write the assertions that make the false heals visible.

Author: Suneet Malhotra. He also wrote healguard, the checker used in Exercise 4 (the lab pins version 1.0.0). The lab shows where it fails as well as where it works.

## What is in the kit

| File | For |
|---|---|
| `STUDENT_HANDOUT.md` | Students: four exercises and answer tables |
| `starter/` | Students: demo shop (two releases), a small healer, tests, lab runner |
| `QUIZ.md` | Students: 10 questions |
| `FEEDBACK_FORM.md` | Optional anonymous feedback, 5 questions |
| `solution/` | **Instructors: contains the answers.** Teaching notes with timing and discussion questions, expected results, a solved test file, quiz answers, grading rubric (20 points) |

Students: start with [STUDENT_HANDOUT.md](STUDENT_HANDOUT.md) and leave `solution/` closed until you have handed in.

Instructors: start with [solution/TEACHING_NOTES.md](solution/TEACHING_NOTES.md). This repository is public, so students can find the answers. Give them a copy without `solution/`, and grade the evidence and reasoning rather than the verdicts, as the rubric does.

## Learning goals

After the lab a student can:

1. explain why a passing test is not proof that the right element was used;
2. classify a heal as right or wrong from evidence (the page, the HTML, the intent of the step);
3. count the false alarms and misses of an automatic checker, and say what each costs;
4. turn a weak assertion into one that checks the outcome the user cares about.

## Prerequisites

- Students: basic HTML and JavaScript, and one earlier contact with any test framework. No Playwright experience is needed: they write three assertions, with hints.
- Machines: Node.js 20 or later, about 1 GB of free disk space (the browser alone took about 720 MB here), Windows, macOS or Linux. The lab was tested on Linux only, with a browser that was already installed, so try the `playwright install` step on your own machines first.
- Network is needed once, for installation. After that the lab runs offline. There are no accounts, API keys or AI services.

## Before class (15 minutes)

```
cd starter
npm ci
npx playwright install chromium
node lab.js record
```

You should see `6 passed`. Ask students to do the same **before** the session: the browser download is the step most likely to fail on a classroom network. On Linux, `npx playwright install --with-deps chromium` also installs system libraries (it needs admin rights).

If port 4321 is taken, set another one: `LAB_PORT=5000 node lab.js record` (PowerShell: `$env:LAB_PORT=5000; node lab.js record`).

## What this lab does not show

The six cases were chosen for teaching. They are not a measurement, so do not quote them as an accuracy rate for healguard or for any healer. The healer in `starter/lib/healer.js` was written for this lab. It uses the common "most similar element" idea and is not a copy of any product, so do not draw conclusions about a named tool from it.

## Adapting it

- **Another checker, or none:** the only healguard calls are in `starter/lib/find.js` (Exercise 4) and `starter/effects.js` (optional). Exercises 1 to 3 and part C do not depend on it.
- **Your own cases:** change the markup in `starter/shop/v2/` and the step list in `starter/lib/steps.js`.
- **Another framework:** the shop is plain HTML served by `starter/server.js`, so Selenium or Cypress can drive it.

## Reading

- S. Malhotra, "LLM self-healing of web locators as assisted triage", *Journal of Systems and Software*, 2026 (by the author of this lab). [doi:10.1016/j.jss.2026.113157](https://doi.org/10.1016/j.jss.2026.113157)
- [Playwright: best practices](https://playwright.dev/docs/best-practices) and [locators](https://playwright.dev/docs/locators)
- [healguard: what it is and its known limits](https://github.com/SuneetMalhotra/healguard/blob/main/PRODUCT.md)

## Licence

Text (all `.md` files): [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), see `LICENSE-TEXT.md`. Code (`starter/`, `solution/*.js`): MIT, see `LICENSE-CODE.txt`. Use it, change it, translate it. Credit: "Suneet Malhotra, *When a self-healed test passes for the wrong reason*, CC BY 4.0".

If you use it, I would like to know what broke or confused students: please open an [issue on the healguard repository](https://github.com/SuneetMalhotra/healguard/issues). Please do not send student names or student work.
