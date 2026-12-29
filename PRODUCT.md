# What healguard is

healguard checks the work of tools that repair UI tests. It does not try to be the best healer. It decides whether a heal, or an AI's edit to a test, can be trusted, and it says why.

## Who it is for

- **Teams that run a self-healing tool or an AI test agent** (Healenium, BrowserStack, Playwright's healer, Copilot, Claude Code) and need to know when a green run checked the wrong thing.
- **Reviewers of AI-written test fixes**, who need the weakened assertions pointed out in the pull request.

It is not for teams looking for a test runner, a recorder or a hosted dashboard.

## What a false heal is

A **false heal** is a repaired step that runs against a different element than the one the test was written for. The test usually passes, which is what makes it dangerous.

"The same element" means the same thing **to a user**: the same role and name, in the same row or form, going to the same place. Ids, test ids, classes and position in the DOM are not identity, because those are what a release changes.

| After a release | Verdict |
|---|---|
| "Save" has a new id and moved into a wrapper | `same` |
| The heal finds "Cancel" where "Save" was | `different`: a false heal |
| The heal finds Alice's "Edit" and the test meant Bob's | `different`: a false heal |
| "Save" was removed and the heal finds any other button | `different`: a false heal, since the right answer was not to heal |
| "Save" became "Save changes" | `uncertain`: a person decides |

A **weakened test** is the same failure in code: an edit that turns the test green by checking less.

## Promises

1. **A heal is accepted only when exactly one element on the page verifies.** Two matches, or a page too large to check fully, means abstain.
2. **No answer is never reported as a good answer.** An unreadable baseline, a failed healer, a page that could not be read or an audit that did not run is an error or an abstention, not a pass.
3. **The healer never verifies itself.** The LLM healer is not shown the fingerprint that judges its pick.
4. **Every verdict has a reason a tester can read.**
5. **Published numbers come from scripts in `eval/`**, with the raw rows committed and the limits stated next to them.

When a change trades false alarms against false heals, prefer the false alarm. A false alarm costs a minute; a false heal hides a broken feature.

## Known limits

- Links are compared by path and in-page route. Two links that differ only in host or query string look the same.
- A form field whose `name` attribute changed is `different`, even if its role, label and form are the same. That is sometimes a false alarm. It stays because the same pattern also hides real false heals: in the [releasepair](https://github.com/SuneetMalhotra/releasepair) data, two BookStack heals moved from the "Description" box to a hidden "Description" field with another name.
- Only the main frame is searched when healing; elements inside iframes and closed shadow roots are not seen.
- A trailing count is ignored, so "Drafts (2)" and "Drafts (3)" are the same name.
- The diff audit reads lines, not program flow. An assertion moved to a helper in another file is reported as removed, and a test file renamed so that it no longer looks like a test is not reported.
- The effect oracle runs the action twice, so it needs a test environment.
