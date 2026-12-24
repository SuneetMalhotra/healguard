# API reference

Everything on this page is stable: it changes only in a major version. Anything else you can reach in `dist/` is internal.

## `new HealGuard(options?)`

| Option | Default | Meaning |
|---|---|---|
| `mode` | `HEALGUARD_MODE`, else `auto` | `auto` records unknown keys and verifies known ones. `record` re-records every key it meets. `verify` never writes, and an unknown key is an error. |
| `baselineFile` | `.healguard/baseline.json` | The recorded fingerprints. Commit this file. |
| `reportFile` | `.healguard/report.json` | The run report. Don't commit it. |
| `failOnUncertain` | `HEALGUARD_STRICT=1`, else `false` | Throw on `uncertain` too. |

An unreadable baseline or an unknown mode throws.

| Method | What it does |
|---|---|
| `check(key, locator, healed?)` | Compares the element with the one recorded under `key`. Throws `FalseHealError` when it is `different`. Returns a `CheckResult`. |
| `resolve(key, locators, { primaryTimeout }?)` | Returns the first locator that matches, after checking it. Waits up to `primaryTimeout` (2000 ms) for the first one. |
| `heal(page, key, options?)` | Searches the page for the recorded element and returns a `HealDecision`. Never throws for a bad match: read `status`. |
| `flush()` | Writes the baseline and the report. The fixture calls it for you. |
| `HealGuard.fingerprint(locator)` | Returns the element's `Fingerprint`. |

`FalseHealError.result` is the `CheckResult`: `verdict`, `reasons`, `baseline`, `actual`, `healed`.

## `healguardFixtures(options?)`

A worker-scoped `healguard` fixture for `base.extend(...)` in Playwright Test. It takes the same options.

## `heal` options and result

| Option | Default | Meaning |
|---|---|---|
| `proposers` | similarity and semantic | The healers to ask. |
| `intent`, `oldSelector` | | Passed to the LLM healer and written to the ledger. |
| `allowSingleVote` | `true` | `false` accepts only what two healers agree on. |
| `maxCandidates` | 400 | How many elements to check. Elements with the original's role come first. |
| `ledgerFile` | `.healguard/heals.jsonl` | `null` turns the ledger off. |

| `status` | Meaning |
|---|---|
| `accepted` | Exactly one element verifies. `selector` finds it in this page session; `suggestedLocator` is code to put in the test. |
| `abstained` | A person should decide: several matches, only `uncertain` ones, too many elements to check, or no healer that could answer. |
| `rejected` | Every proposed element is a different one. The feature was probably removed. |

`explanation` says why. `candidates` lists each proposed element with its verdict. `proposerErrors` lists healers that failed. `healAndVerify(page, { key, original }, options?)` does the same with a fingerprint you hold yourself.

## Healers and LLM clients

- `similarityProposer`, `semanticProposer`, and `llmProposer(client, { samples, maxCandidates }?)`.
- Your own: `{ name, async propose(context, candidates) }`, returning `[{ proposer, idx, score }]`.
- `new AnthropicClient(model?, apiKey?)`, `new OpenAICompatibleClient(model?, apiKey?, baseUrl?)`, `new CommandClient(command?, timeoutMs?)`, or `llmFromEnv()`. Your own client is `{ name, complete(prompt) }`.

Default model names may change in a minor version, because providers retire models. Set `HEALGUARD_LLM_MODEL` to pin one.

## `compare(before, after)`

Compares two fingerprints. Returns `{ verdict, reasons, score }`, where `verdict` is `same`, `different` or `uncertain`. Decide on `verdict`; `score` is only for reports.

## `healguard/effects`

`captureEffect(page, action, { settleMs, idleTimeoutMs }?)` and `compareEffects(before, after)`. See [EFFECTS.md](EFFECTS.md).

## `healguard/audit`

`auditDiff(diffText, { allFiles }?)` returns the findings, and `formatFindings(findings)` prints them. See [AUDIT.md](AUDIT.md) for the rules. New rules may be added in a minor version, so a pull request can get findings it did not get before.

## Command line

| Command | Exit code |
|---|---|
| `healguard audit-diff [file\|-] [--git <range>] [--fail-on high\|medium\|low\|none] [--json] [--all-files]` | 1 on a finding at or above `--fail-on`, 2 when it could not run |
| `healguard heals [ledger]` | 0 |
| `healguard --version` | 0 |

## The baseline file

`baseline.json` maps each key to a fingerprint. Baselines recorded by any 0.2 or 1.x version can be read by every later 1.x version.
