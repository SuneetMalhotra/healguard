# healguard

**Catch false heals.** When a self-healing tool, a fallback selector or an AI agent "repairs" a broken UI locator, healguard checks that the repaired locator still points at the element the test was written for. If it now points somewhere else, such as Cancel instead of Save, or Bob's row instead of Alice's, the test fails loudly and doesn't pass silently.

```
FalseHealError: healguard: "profile.save" now resolves to a DIFFERENT element.
  accessible name changed: "save" -> "cancel"
  If the UI change is intended, re-record with HEALGUARD_MODE=record.
```

## Why

Self-healing locators fix tests that broke because an id or class changed. The hard case is when the healer finds *an* element but not *the* element. The test passes again, and from then on it checks the wrong behaviour. Practitioners report it (for example, [a Katalon forum thread](https://forum.katalon.com/t/katalon-self-healing-is-picking-the-wrong-element/191950)), and [BrowserStack's docs](https://www.browserstack.com/docs/test-companion/web-testing/test-lifecycle/make-self-heals-permanent) warn that a wrong fix "still passes". It has also been measured: in a study of LLM locator repair on two open-source web apps, about a quarter of repairs passed again while pointing at a different element ([Malhotra, *Journal of Systems and Software*, 2026](https://doi.org/10.1016/j.jss.2026.113157)).

A passing test doesn't show that a heal was correct. healguard adds the missing check.

## How it works

When a locator first works, healguard records a **fingerprint** of what the element *is* to a user, not how it was found:

- role and accessible name (label, `aria-label`, text)
- form field `name`, link target path and input type
- the surrounding row, form, dialog or landmark, and the nearest heading
- for icon-only controls, the icon
- for repeated names (every row has "Edit"), which row it belongs to

Ids, test ids and layout class names are left out on purpose, because those are what break and get healed. The one exception is icon class names such as `fa-trash`, which are used only as an icon hint.

After a heal, healguard fingerprints the element the healed locator returns and compares it with the recording:

| Verdict | Meaning | Default action |
|---|---|---|
| `same` | Same role and name in the same context | pass |
| `uncertain` | Likely the same element, but its label or context changed (for example "Save" became "Save changes") | pass, but listed in the report; fail with `HEALGUARD_STRICT=1` |
| `different` | A different element: different role, label, row, icon, field or link target | **throw `FalseHealError`** |

healguard doesn't replace your healer. It checks whatever element a healer returns, whether that's a fallback chain, an LLM repair step or vendor self-healing whose result you can read back as a locator. It doesn't include a Healenium integration yet; the evaluation below uses two simple healers written for it.

## Install

```bash
npm i -D healguard
```

## Use with Playwright Test

```ts
// fixtures.ts
import { test as base } from '@playwright/test';
import { healguardFixtures } from 'healguard';
export const test = base.extend(healguardFixtures());
export { expect } from '@playwright/test';
```

```ts
// profile.spec.ts
import { test } from './fixtures';

test('save profile', async ({ page, healguard }) => {
  await page.goto('/settings/profile');
  const save = await healguard.resolve('profile.save', [
    page.locator('#save-btn'),                       // the original selector
    page.locator('[data-testid="save-profile"]'),    // fallbacks, in order
    page.locator('form .btn-primary'),
  ]);
  await save.click();
});
```

If you already use a healer, check whatever it returns:

```ts
const healed = await myHealer.find(page, '#save-btn');   // any healer
await healguard.check('profile.save', healed, /* healed */ true);
```

### Modes

| `HEALGUARD_MODE` | Behaviour |
|---|---|
| `auto` (default) | Records keys it hasn't seen and verifies keys it has. It never records a fallback: if the original selector doesn't match (after waiting up to `primaryTimeout`, 2 s), an unknown key fails rather than being recorded wrongly. |
| `record` | Re-records every key. Use this after an intended UI change. |
| `verify` | Never writes. Fails on unknown keys. Use this in CI. |

Fingerprints are saved in `.healguard/baseline.json`. Commit that file. Each run writes `.healguard/report*.json` with every check, heal and verdict.

### Without the fixture

```ts
import { HealGuard } from 'healguard';
const guard = new HealGuard({ baselineFile: '.healguard/baseline.json' });
await guard.check('login.submit', page.getByRole('button', { name: 'Sign in' }));
guard.flush();
```

## Evaluation

`npm run eval` reproduces these numbers. Six small admin-style pages (settings form, users table, icon toolbar, sidebar nav, confirm dialog, login) contain 26 targets. Each target's recorded selector is broken in six ways:

- bands 1–5 follow the break design of the JSS study: rename hook, rename id/test id, wrap in containers, retext siblings, strip attributes
- band 6 reorders the repeating group the target belongs to

Two healers then pick a replacement: a Healenium-style similarity healer and a positional "nth element" healer. A hidden JS marker (not an attribute) records the true element.

| | Heals | Correct heals | False heals | False heals caught (`different`) | Correct heals passed (`same`) | Correct heals flagged `uncertain` | Correct heals blocked (`different`) |
|---|---:|---:|---:|---:|---:|---:|---:|
| Similarity healer | 156 | 132 | 24 | **24** | 118 | 14 | 0 |
| Positional healer | 156 | 140 | 16 | **16** | 123 | 17 | 0 |
| **All** | 312 | 272 | 40 | **40 (100%)** | 241 | 31 (11%) | **0** |

The false heals came from container wrapping (13), stripped attributes (8) and reordered rows or lists (19), which are the changes that move a similarity or position match onto a neighbour.

**Limits. Read before you rely on the numbers:**

- The evaluation scores `compare()` only. `resolve`, `check`, the modes and the fixture are covered by unit tests, not by the evaluation.
- The pages are small and synthetic, and the rules were tuned on this same set. Treat 40/40 as an upper bound, not a field result. Validation on real application releases is the next step. Results on your app are welcome as issues.
- Icon-only controls without any icon hint, and copy changes, come out `uncertain`. Run with `HEALGUARD_STRICT=1` if you'd rather fail on those.
- healguard checks identity, not behaviour. A correct element that now does something different is out of scope.

## Related work and citation

The identity-oracle idea and the false-heal measurements come from:

> S. Malhotra, "LLM self-healing of web locators as assisted triage," *Journal of Systems and Software*, 2026. doi:[10.1016/j.jss.2026.113157](https://doi.org/10.1016/j.jss.2026.113157)

If you use healguard in research, please cite the paper (see `CITATION.cff`).

## License

MIT
