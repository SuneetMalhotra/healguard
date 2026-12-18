# heal-verify rules replayed on real release pairs (ReleasePair data), 18 Dec 2026

Answers open question 6 in DESIGN_NOTE.md ("validation data") with real releases instead of hand-built pages.

## What was run
- Data: ReleasePair `harness/raw/final_rows.json` (24 release pairs, 21 apps). 401 heals returned by unmodified Healenium 3.7.0. Labels: 232 same function, 169 different function (labels as described in the ReleasePair paper: four agreeing AI passes plus the author's labels on disputed rows).
- Rules: a Python port of `IdentityVerifier` (`releasepair_replay.py`).
- Limitation: it uses only the element's own outer HTML and visible text from the records. The stored ancestor path is not in the records, so the enclosing-row, enclosing-form and ancestor `<label>` checks are skipped. This is a replay of the element-level rules, not a run of the patched library.

## Results
| Rules | Wrong heals flagged MISMATCH (strict would block) | Correct heals flagged MISMATCH (strict would wrongly block) |
|---|---|---|
| v1 (as in PR #326) | 163 of 169 (96%) | 152 of 232 (66%) |
| v2: accessible-name change alone -> UNCERTAIN; MISMATCH needs role/type/field name/href/value | 80 of 169 (47%) | 10 of 232 (4%) |

- **Why v1 over-blocks on real releases:** 146 of the 152 false alarms are accessible-name changes on the same control. For example, Grafana's "Login button" became "Log in", and Keycloak's help buttons' aria-labels change with the test id. On the 12 hand-built pages this did not happen.
- **Change made in PR #326 (18 Dec 2026):** the v2 rule is now the default. A changed accessible name alone is UNCERTAIN; `heal-verify-name-change = mismatch` restores v1. `report` stays the suggested first mode.
- **With v2 strict:** about half the wrong heals are blocked, and only 4% of correct heals.
- **Keycloak only (v2):** 26 of 45 wrong heals blocked, 1 of 151 correct heals blocked.

## Re-run
`python3 releasepair_replay.py <releasepair repo>/harness/raw/final_rows.json` (ReleasePair data: https://doi.org/10.5281/zenodo.25314221).
