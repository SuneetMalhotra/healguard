# healguard

**An independent verifier for self-healing and AI-repaired UI tests.**

Self-healing tools and AI test agents fix broken locators by finding "the most similar element" and re-running the test. When they pick the wrong element, the test passes again and from then on checks the wrong thing. healguard sits between the healer and your test. It checks every heal against a record of what the element *is* to a user, from evidence the healer did not use to pick it. It accepts a heal only when exactly one candidate is verifiably the same element. Otherwise it abstains or rejects, and it explains why.

```
FalseHealError: healguard: "profile.save" now resolves to a DIFFERENT element.
  accessible name changed: "save" -> "cancel"
```

It has four parts:

| | What it does | Who else does this |
|---|---|---|
| **Identity check** (`check`, `resolve`) | Fingerprints the element by role, accessible name and its sources, form field, link target, row or container, slot, icon and heading. It flags a healed locator whose element no longer matches the record. A relabelled control can be flagged too, so a person decides. | Nobody independently. Vendors verify with the same signals they healed with, or by re-running the test ([research notes](docs/RESEARCH.md)). |
| **Propose, verify, abstain healer** (`heal`) | Several healers propose candidates: Healenium-style DOM similarity, a semantic healer, and optionally an **LLM agent** (Claude, GPT or any CLI). healguard verifies each candidate. It accepts only an unambiguous verified match. Otherwise it abstains to a human or rejects. | mabl and Tosca use one confidence threshold. Playwright's healer agent checks by re-running the test. |
| **Effect oracle** (`captureEffect`, `compareEffects`) | A second, behavioural check. The healed action must have the same effect as the recorded one: the same requests, navigation, dialogs, and changes to the accessibility tree. | Not offered by any tool we found. |
| **Heal-diff audit** (`healguard audit-diff`) | Audits code changes made by AI healers such as Playwright's healer agent, Copilot or Claude Code. It catches fixes that pass by checking less: removed or loosened assertions, skipped or deleted tests, swallowed errors, broadened locators, inflated timeouts. | Not offered by any tool we found. |

Every heal decision is appended to `.healguard/heals.jsonl`, an audit trail you can read with `npx healguard heals`.

## Results

All numbers are reproducible from `eval/`. Raw rows are in `eval/results/`.

### 1. Real applications: the next release (TodoMVC, 14 frameworks)

Each [TodoMVC](https://github.com/tastejs/todomvc) app (React, Vue, Svelte, Preact, jQuery, Backbone, ES6, React-Redux, Elm, Knockout, Mithril, Riot, CanJS, Dojo) gets a realistic release:
- class names are hashed, CSS-modules style, with the stylesheet rewritten so the page renders the same;
- ids are renamed, and their labels are updated;
- the list shows newest first;
- the filter links are reordered.

All 112 recorded selectors, which use class and `:nth-child` the way people write them, break. Three healers then pick a replacement.

| Healer | Correct picks | **Wrong picks (false heals)** | healguard on the wrong picks | healguard on the correct picks |
|---|---:|---:|---|---|
| Positional (recorded fallback) | 56 | **42** | 42/42 flagged `different` | 52 `same`, 4 `uncertain`, **0 blocked** |
| DOM similarity (Healenium-style) | 99 | **13** | 13/13 flagged `different` | 95 `same`, 4 `uncertain`, **0 blocked** |
| LLM agent (Claude Sonnet via `claude -p`) | 111 | **0** (1 no answer) | n/a | 107 `same`, 4 `uncertain`, **0 blocked** |
| **healguard's own propose, verify, abstain pipeline** | **107 accepted, all correct** | **0** | 5 abstained to a human | |

### 2. Real applications: the element was removed

The same release, but the target element is removed, as when a feature is dropped or a button is replaced. The right answer is "don't heal". Any element a healer picks is a false heal.

| Healer | **Healed anyway (false heals)** | healguard's verdict on those heals |
|---|---:|---|
| Positional | **72 / 112** | 68 `different`, 4 `uncertain`, 0 `same` |
| DOM similarity (Healenium-style) | **91 / 112** | 87 `different`, 4 `uncertain`, 0 `same` |
| LLM agent (Claude Sonnet) | **18 / 112** | 17 `different`, 1 `uncertain`, 0 `same` |
| **healguard pipeline** | **0 / 112** | 86 rejected, 26 abstained |

This is the case BrowserStack's documentation says its self-healing "can't tell apart" from a changed locator.

### 3. Real applications: framework migration (TodoMVC, 8 frameworks, 56 ordered pairs)

Tests are recorded on one implementation and run on another (for example React to Elm). Across 448 steps, the old CSS-path selector still worked in 244 and broke in 204.
- **Where the old selector still worked:** healguard agreed it was the same element in 224 of 244 and marked 8 `uncertain`. It raised 12 false alarms (4.9%), mostly on controls whose labels differ between implementations.
- **Where it broke:** the pipeline accepted 176 heals, all correct. It abstained on 23 and rejected 5. (An unlabelled delete button that gains a label in another implementation is deliberately left to a human: with no matching icon, it can't be told apart from a different button that replaced it.) It accepted **0 wrong heals**.

### 4. Synthetic stress set

Six admin-style pages, six break types (following the design of [Malhotra, *JSS* 2026](https://doi.org/10.1016/j.jss.2026.113157)) and two healers give 312 heals. healguard flagged all 40 false heals and blocked none of the 272 correct ones. It marked 26 of the correct heals `uncertain`.

### 5. An independent benchmark

[Niranjan Kumar Agri](https://github.com/niranjankagri/self-healing-locator-benchmark) ran healguard 1.0.0 on 90 repairs that Healenium really proposed: 14 wrong, 76 correct. The author of healguard suggested the scenario. The cases, labels, scoring and results are Agri's. healguard's author reran the recorded cases with 1.1.0, and this table stays the same. Two of Agri's other cases led to fixes in 1.1.0 ([changelog](CHANGELOG.md)).

| On the 90 Healenium repairs | Wrong repairs: rejected / `uncertain` / accepted | Correct repairs: accepted / `uncertain` / rejected |
|---|---|---|
| Identity check | 8 / 3 / 3 of 14 | 40 / 21 / 15 of 76 |
| Identity and effect | 12 / 1 / 1 of 14 | 40 / 21 / 15 of 76 |

**This is worse than the numbers above, and closer to what a release with renamed labels looks like:**
- About one correct repair in five was rejected, mostly because the label changed ("Log in" to "Sign in").
- By default an `uncertain` heal lets the test go on. Set `failOnUncertain` to stop it.
- When the right element was also relabelled, healguard rejects the right and the wrong one alike. It flags identity changes for review; it does not tell you which element is correct.
- The cases were chosen, not sampled, so these are not failure rates for real projects.

**Read before relying on these numbers:**
- TodoMVC is one app written many times; larger apps will be messier.
- The release changes are applied by a script, not taken from real version history.
- The identity rules were tuned during this work, and the synthetic set was used for tuning.
- The LLM agent was strong on breaks that keep the target, and it still healed to a wrong element in 16% of the removed-element cases.

- The LLM rows were measured on v0.2. For 1.0, every other result above was rerun and came out identical. For 1.1, the results in sections 1 to 4 were rerun without the LLM agent, and no verdict changed.

Results on your app are very welcome as issues.

## GitHub Action: audit AI test fixes on every pull request

When an AI healer or coding agent (Playwright's healer agent, Copilot, Claude Code) changes your tests, this action checks the diff for fixes that pass by checking less: removed or loosened assertions, skipped tests, broadened locators, swallowed errors and inflated waits. Findings appear in the job summary, and the check fails at the level you choose.

```yaml
- uses: actions/checkout@v4
  with:
    fetch-depth: 0
- uses: SuneetMalhotra/healguard@v1
  with:
    fail-on: high
```

A full workflow is in [examples/github-action/healguard.yml](examples/github-action/healguard.yml). If your tests write a heal ledger (`.healguard/heals.jsonl`), the action also summarises the heal decisions.

## Install

```bash
npm i -D healguard
```

Needs Node.js 20 or later, and Playwright for everything except the diff audit.

To see it work first, clone this repository and run `npm ci && npx playwright install chromium && npm run demo`. The [demo suite](examples/demo) records a small app, ships a release that breaks its selectors, and shows a wrong heal stopped, a right one accepted, a removed button left alone and a weakened test caught.

## Use

The [API reference](docs/API.md) lists every option.

### 1. Guard any locator (Playwright Test fixture)

```ts
// fixtures.ts
import { test as base } from '@playwright/test';
import { healguardFixtures } from 'healguard';
export const test = base.extend(healguardFixtures());
```

```ts
test('save profile', async ({ page, healguard }) => {
  const save = await healguard.resolve('profile.save', [
    page.locator('#save-btn'),                      // original selector
    page.locator('[data-testid="save-profile"]'),   // fallbacks, in order
  ]);
  await save.click();
});
```

| `HEALGUARD_MODE` | Behaviour |
|---|---|
| `auto` (default) | Records unknown keys and verifies known ones. It never records a fallback as the reference. |
| `record` | Re-records every key after an intended UI change. |
| `verify` | Never writes. Use this in CI. |

Commit `.healguard/baseline.json`; the reports and `heals.jsonl` next to it are per-run output.

### 2. Verified healing, with or without an LLM agent

```ts
import { HealGuard, llmProposer, similarityProposer, semanticProposer, CommandClient, AnthropicClient } from 'healguard';

const guard = new HealGuard();
const decision = await guard.heal(page, 'profile.save', {
  proposers: [similarityProposer, semanticProposer, llmProposer(new CommandClient('claude -p'))],
  intent: 'save the profile form',
  oldSelector: '#save-btn',
});
// decision.status: 'accepted' | 'abstained' | 'rejected'
// decision.selector: where the accepted element is now
// decision.suggestedLocator: e.g. page.getByRole('row').filter({ hasText: 'bob' }).getByRole('button', { name: /^edit$/i })
```

Available LLM clients:
- `AnthropicClient`, which uses `ANTHROPIC_API_KEY`;
- `OpenAICompatibleClient`, which works with OpenAI, Ollama or any compatible server;
- `CommandClient`, which runs any CLI that reads a prompt on stdin (`claude -p`, `llm`, `ollama run`).

The LLM agent is given what real LLM healers get: the old selector, the old element's HTML, the step intent and the page's candidates. It is **not** given healguard's fingerprint, so its vote is independent of the verifier.

### 3. Check the effect, not just the element

```ts
import { captureEffect, compareEffects } from 'healguard';
const base = await captureEffect(page, () => page.locator('#save').click());      // on a known-good build
const now  = await captureEffect(page, () => healedLocator.click());              // after a heal
compareEffects(base, now); // { verdict: 'different', reasons: ['expected request POST /api/profile did not happen', ...] }
```

See [docs/EFFECTS.md](docs/EFFECTS.md).

### 4. Audit what an AI healer changed

```bash
npx healguard audit-diff --git main...HEAD     # exit 1 on any high-severity finding
npx healguard heals                            # what was healed, what needs review
```

See [docs/AUDIT.md](docs/AUDIT.md) for the rules. For Playwright's healer agent, [`agents/healguard-healer.agent.md`](agents/healguard-healer.agent.md) adds these checks to its loop.

## How identity is decided

A heal is accepted only when the candidate:
- has the same role;
- matches on name: the names are equal, ignoring a trailing "(3)" count, or one element's name is among the other's name sources (`aria-label`, the label, `placeholder`, `title`, the text). Two fields that share only a placeholder do not match;
- keeps the same form field or link target (hash routes are compared by route);
- sits in the same row or container, and in the same slot within it;
- for unnamed controls, has the same icon or the same container slot.

A candidate that matches an old neighbour's name, such as Cancel next to Save, is never treated as a relabel. Ids, test ids and layout classes are not part of identity, because those are exactly what change.

What counts as a false heal, and what healguard can't see, is in [PRODUCT.md](PRODUCT.md).

## Research

See [docs/RESEARCH.md](docs/RESEARCH.md) for how Healenium, BrowserStack, Katalon, Testim, mabl, Applitools, Tosca, Playwright's healer agent, Stagehand, Momentic and recent academic work heal, and what none of them verify. The false-heal measurements that motivated healguard:

> S. Malhotra, "LLM self-healing of web locators as assisted triage," *Journal of Systems and Software*, 2026. doi:[10.1016/j.jss.2026.113157](https://doi.org/10.1016/j.jss.2026.113157)

## Related

[BugDrill](https://github.com/SuneetMalhotra/bugdrill) asks the same question about AI code reviewers: it plants realistic bugs in copies of past pull requests and measures which ones the reviewer catches.

[Course lab](examples/course-lab): a free 90-minute lab for software testing courses, where students find three false heals and see where healguard itself is wrong.

## License

MIT
