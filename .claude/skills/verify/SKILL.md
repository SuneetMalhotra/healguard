---
name: verify
description: Prove that a change to healguard works before calling it done. Use after any change to src, action, examples or the package setup, and before opening or updating a pull request.
---

# Verify a healguard change

Goal: evidence that healguard still catches false heals, still passes good heals, and works when installed. Run the parts yourself and report what they printed. "It should work" is not a result.

1. **Tests:** `npm test`. Everything passes, with nothing newly skipped.
2. **Sample suite:** `npm run demo`. All 5 steps behave as expected. Two of them expect a failure (the guard stopping a wrong click, the audit rejecting a weakened test), so read the step results, not only the exit code.
3. **Benchmark:** `npm run eval`, then `git diff --stat eval/results`. No difference is the expected result. A difference means a verdict changed: explain it, and never commit it as noise.
   If `src/compare.ts`, `src/fingerprint.ts`, `src/heal.ts` or `src/proposers.ts` changed, also run the TodoMVC evals (setup is at the top of `eval/todomvc_eval.js`). Without `HEALGUARD_LLM_CMD` they write `"llm": "skipped"`; don't commit that over the recorded LLM results.
4. **The package:** `npm pack --dry-run` lists `dist`, `docs`, `agents` and `CHANGELOG.md`, and no test or eval files.
5. **The change itself:** exercise the exact behaviour you changed, the way a user would reach it, and show the output before and after. For a bug fix, show that the new test fails without the fix.

If Chromium can't be downloaded, point `PLAYWRIGHT_BROWSERS_PATH` at an installed one. If a part can't run, say which and why; don't count it as passed.

Report in a few lines: what ran, the counts, any verdict that moved, and what was not checked. Don't publish, tag or release: that is a separate step that Suneet approves.
