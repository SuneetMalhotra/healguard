# How self-healing works today, and what nobody verifies

This survey was compiled in December 2026 from vendor documentation, project repositories and papers. Every claim links to its source. "Not documented" means we couldn't find it, not that it doesn't exist.

## Runtime self-healing tools

| Tool | How candidates are found | Threshold or confidence | Human review | Safeguard against the wrong element |
|---|---|---|---|---|
| [Healenium](https://github.com/healenium/healenium-web) (open source) | Weighted longest-common-subsequence over the stored DOM path; tag, id, class and value carry extra weight ([overview](https://medium.com/geekculture/healenium-self-healing-library-for-selenium-test-automation-26c2358629c5)) | `score-cap` (default 0.5) | Report with screenshots; a heal can be flipped to Failed | Score cap only |
| [BrowserStack Automate](https://www.browserstack.com/docs/automate/selenium/self-healing) | Stored locator, attributes, DOM structure, "AI signals" | Not documented | Report afterwards; PR or MCP fix | Docs: it "can't tell apart a locator that changed from an element that's intentionally absent" |
| [BrowserStack Test Companion](https://www.browserstack.com/docs/test-companion/web-testing/test-lifecycle/make-self-heals-permanent) | Maps heals back to code | Skips ambiguous cases | Plan approval | Re-run: "a wrong fix heals again and still passes… a passing test alone does not prove the fix" |
| [Katalon](https://docs.katalon.com/katalon-studio/maintain-tests/self-healing-tests-in-katalon-studio) | Alternative locators; AI fallback | Not documented | Approve before saving | Excluded keywords; forum report of a heal that clicked Cancel instead of Confirm ([thread](https://forum.katalon.com/t/katalon-self-healing-is-picking-the-wrong-element/191950)) |
| [Testim](https://www.tricentis.com/blog/testim-locator-technologies) | ML smart locator plus fallbacks | Confidence threshold | "No manual intervention" | Threshold only |
| [mabl](https://help.mabl.com/docs/how-auto-heal-works) | Attribute history; GenAI semantic matching | Fails the step below a confidence floor | Insights review | Advanced healing only after 5 passing plan runs |
| [Applitools Execution Cloud](https://applitools.com/docs/eyes/concepts/test-execution/execution-cloud/self-healing) | Text, size, position, style | Not documented | Fully automatic | Shows the used selector |
| [Tosca](https://docs.tricentis.com/tosca-2026.1/en-us/content/tbox/selfhealing.htm) | Weighted self-healing properties | `SelfHealingWeightThreshold` 0.75 | Manual apply | Threshold |

## AI agents that repair tests

| Agent or framework | How it re-finds elements | How it validates |
|---|---|---|
| [Playwright healer agent](https://playwright.dev/docs/test-agents) | Accessibility snapshot, console, network, `browser_generate_locator`; edits the test code | Re-runs the test until it passes; may mark the test skipped. No identity check is documented. |
| [Stagehand](https://docs.stagehand.dev/v3/best-practices/caching.md) | A cache miss triggers a fresh LLM call | No post-action check documented |
| [Skyvern](https://skyvern.com/docs/developers/features/code-caching) | Agent regenerates the code when cached code fails | Not documented |
| [Momentic](https://momentic.ai/docs/reliability/auto-heal.md) | Locator agent re-finds from the step description | Not documented; PRs for permanent heals |
| [Octomind](https://octomind.dev/docs/maintain-tests/auto-fix) | Compares with the last passing run | Human approval; "verified" means re-run |
| [QA Wolf](https://www.qawolf.com/automation-ai) | Repair during failure investigation | Re-run |

## Research

- **VON Similo plus an LLM** picks from a top-10 similarity list. In 13 cases the right element was not in the list, so the LLM could not pick it ([arXiv 2310.02046](https://arxiv.org/html/2310.02046v1)).
- **Similo++ / HybridSimilo** locate 98.8% of broken elements on a 10,376-pair benchmark ([arXiv 2505.16424](https://arxiv.org/html/2505.16424v1)).
- **Explanation-consistency validation** for LLM re-matching is the closest prior work to a verifier ([arXiv 2312.05778](https://arxiv.org/abs/2312.05778v3)).
- **"Practical Limits of Autonomous Test Repair"** documents assertion weakening and test deletion: tests that pass without keeping their checks ([2605.01471](https://www.alphaxiv.org/abs/2605.01471)).
- **WebTestPilot** infers checkable pre- and post-conditions over GUI elements ([arXiv 2602.11724](https://arxiv.org/abs/2602.11724)).
- **Measured false heals.** About a quarter of LLM locator repairs pass while pointing at a different element ([Malhotra, JSS 2026](https://doi.org/10.1016/j.jss.2026.113157)).

## Gaps healguard fills

1. **An independent identity check.** Every tool above judges a heal with the signals it used to make it, or by re-running the test.
2. **Abstain with an explanation.** Only mabl and Tosca have a floor. None reports that two candidates both look right.
3. **"The element is gone."** The tools treat the case where the target was removed like any other heal.
4. **Effect equivalence.** No tool checks that the healed action does what the original did.
5. **Auditing AI-made test edits** for weakened assertions and skipped tests.
6. **A published false-heal rate** on a labelled benchmark.
7. **Tool-neutral verification** of heals made by another tool.
