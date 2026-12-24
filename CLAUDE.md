# healguard

Read `PRODUCT.md` first: it defines a false heal, who the tool is for, and what it promises.

## Commands

- `npm test`: build and run the tests (needs `npx playwright install chromium` once)
- `npm run demo`: run the sample suite in `examples/demo` and check each outcome
- `npm run eval`: the synthetic benchmark; it rewrites `eval/results/`

## Standing rules

- **Prove a change before calling it done.** Use the `verify` skill, and show its output.
- **Never make a check pass by checking less.** Don't loosen a verdict, delete or skip a test, or edit a test's expected value to get green. This tool exists to catch that.
- **A bug fix starts with a test that fails without it.**
- **When in doubt, abstain.** Code that can't tell returns `uncertain`, abstains or throws. Never swallow an error into a pass.
- **`src/compare.ts` and `src/fingerprint.ts` decide the published numbers.** After changing either, rerun the evals. If a number moves, update the README and `CHANGELOG.md` in the same change, and say so. releasepair also computes its verdicts with `dist/compare.js`.
- **Never edit files in `eval/results/` or `eval/healenium_real/raw/` by hand.** Never state a number that isn't in them.
- **No runtime dependencies.** Playwright stays an optional peer, imported only as a type.
- `captureInPage` and `snapshotInPage` run inside the browser: they can't use anything defined outside themselves.
- The public API is what `docs/API.md` lists. Changing it, or the baseline file format, needs a major version.
- **Publishing to npm, pushing tags and creating releases are Suneet's call each time.** Prepare them, then ask.
