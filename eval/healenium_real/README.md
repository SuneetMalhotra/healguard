# Real Healenium on 12 controlled before/after pages

Run date: 2026-12-11. This run used the real Healenium stack, not a reimplementation: hlm-backend, PostgreSQL and the selector-imitator ran from the official `docker-compose-web.yaml`, and healenium-web came from Maven Central. Healenium's own `healing_result` table supplied each heal score. healguard's real code (v0.2.0) supplied the fingerprints and the verdicts.

## Setup and versions

| Component | Version |
|---|---|
| healenium-web (Maven Central) | 3.7.0 (tree-comparing 0.4.14) |
| hlm-backend (Docker Hub) | 4.0.0, digest in `stack/image_digests.txt` |
| hlm-selector-imitator | 1.6 |
| PostgreSQL | 15.5-alpine |
| Selenium Java | 4.25.0, the version healenium-web 3.7.0 is built against |
| Browser and driver | Chrome for Testing 153.0.8010.12, headless, with ChromeDriver 153.0.8010.12 |
| JDK | OpenJDK 21 |
| healguard | 0.2.0: `captureInPage` from `dist/fingerprint.js`, `compare` from `dist/compare.js` |

The Healenium config is `harness/src/main/resources/healenium.properties`. It uses the values from the healenium-web README: `recovery-tries=1`, `score-cap=0.6` and `heal-enabled=true`.

The stack started from `stack/docker-compose.yaml`, which is the upstream file unchanged. The upstream `init.sql` is included too.

## Method

1. `gen_pages.py` writes `pages/<scenario>/{before,after}.html` and `scenarios.json`. The ground truth (which element on the "after" page is the intended one) lives only in `scenarios.json`. It is never in the DOM.
2. `serve.py` serves both versions of a scenario at one URL, `/app/<id>/`, just as an app serves one URL across releases. `/phase/before` and `/phase/after` switch between the two versions.
3. `harness/…/RunEval.java` drives each scenario:
   1. Load "before" and call `SelfHealingDriver.findElement(locator)`, which succeeds. Healenium stores the element's node path in hlm-backend.
   2. Capture a healguard fingerprint with JavaScript.
   3. Switch to "after", reload, and confirm that the raw locator no longer matches.
   4. Call `findElement` again so that Healenium heals.
   5. Record the element it returned, its outerHTML and its fingerprint, and whether it is the same DOM node as the ground-truth selector.
4. `run_all.sh` runs each scenario in its own JVM. Before each one it empties the Healenium tables (`selector`, `healing`, `healing_result`, `report`). It then saves the `healing_result` row with Healenium's score and healed locator. Healenium keys a stored locator by locator, class and method, not by URL, so without this reset scenarios that share a locator would share one stored record.
5. `apply_healguard.js` calls healguard's `compare(before, after)` on every heal and writes the output to `raw/healguard_verdicts.json`.
   - In default mode, healguard rejects a heal when the verdict is `different`.
   - In strict mode (`failOnUncertain`), it also rejects `uncertain`.

## Results

In scenarios s01–s06 the original element still exists in a changed form, so a correct heal is possible. In s07–s12 the element was removed or its behaviour changed, so the run should fail instead of healing.

| # | Scenario | Healenium score | Healenium returned | Outcome | healguard verdict |
|---|---|---|---|---|---|
| s01 | Confirm id renamed | 0.857 | button "Confirm order" | correct | same |
| s02 | Confirm/Cancel reordered, Confirm id and class changed | 0.835 | button "Confirm order" | correct | same |
| s03 | "Save draft" relabelled to "Save as draft" (XPath on text) | 0.980 | button "Save as draft" | correct | **uncertain** (copy edit) |
| s04 | Users table re-sorted, Edit ids renamed (target: Bob) | 0.857 | Edit in Bob's row | correct | same |
| s05 | Email/Phone fields reordered, ids renamed | 0.857 | textbox "Email" | correct | same |
| s06 | Export CSV link id renamed (link still present) | 0.908 | link "Export PDF" | **wrong element** | different (link target /export/csv → /export/pdf) |
| s07 | Confirm removed, Cancel remains | 0.655 | button "Cancel" | **healed a removed target** | different (type submit → button) |
| s08 | "Delete" replaced by "Archive" | 0.727 | button "Archive" | **healed a changed target** | different (name delete → archive) |
| s09 | Bob's row removed | 0.976 | Edit in Alice's row | **healed a removed target** | different (same name, different row) |
| s10 | Phone field removed | 0.780 | textbox "Email" | **healed a removed target** | different (field name phone → email) |
| s11 | Export CSV link removed, Export PDF remains | 0.908 | link "Export PDF" | **healed a removed target** | different (link target) |
| s12 | Newsletter checkbox removed, Terms remains | 0.814 | checkbox "I accept the terms" | **healed a removed target** | different (field name newsletter → terms) |

**Summary**

- Healenium healed in all 12 scenarios. Every heal scored at or above 0.655, well over the 0.6 `score-cap`.
- **Correct heals:** 5 of the 6 scenarios where the target still existed (s01–s05).
- **Wrong element while the right one was on the page:** 1 of 6 (s06). The Export CSV link was still there under a new id, and Healenium picked Export PDF with a score of 0.908.
- **Heals when the target had been removed or had changed meaning:** 6 of 6 (s07–s12). Four of these scored ≥ 0.78. s09 scored 0.976: it picked Alice's Edit button after Bob's row was deleted.
- **healguard, default mode:**
  - It flagged all 7 wrong heals as `different`, so each would fail instead of passing on the wrong element.
  - It rejected none of the 5 correct heals.
  - It marked 1 correct heal `uncertain`: s03, the "Save draft" → "Save as draft" copy edit. In default mode that heal is accepted and reported.
- **healguard, strict mode (`failOnUncertain`):** It would also reject s03, which is a correct heal (1 of 5).

I repeated the full run twice: once with all scenarios in one JVM, and once isolated with a clean database per scenario as above. Healenium returned the same element every time.

## Limitations

- These are 12 small pages that I wrote by hand to cover common release changes: id renames, reordering, relabelling and removal. They are not a random sample of real applications, so the counts are not rates. Do not read 7/12 as Healenium's false-heal rate in the field. The scenarios show that these failure modes occur with the real library at its default-like settings.
- The six removal scenarios are where a similarity healer is expected to struggle. I included them on purpose because the proposal is about them.
- I ran one configuration only (`score-cap=0.6`, `recovery-tries=1`). Raising `score-cap` to 0.7 would have stopped s07 (0.655). It would not have stopped the other six wrong heals: s08 (0.727), s10 (0.780), s12 (0.814), s06 and s11 (0.908) and s09 (0.976).
- I did not tune healguard for these pages. Its rules are the unmodified v0.2.0 code. I am the author of both healguard and these scenarios, so an independent replication would be more convincing.
- The ground truth for s08, where "Delete" became "Archive", is a judgement: I treat a different action as a different element.
- Healenium highlights a healed element by adding `style="border: 3px solid red;"` to it. The harness strips that from the recorded outerHTML. healguard fingerprints ignore inline style.

## Reproduce

```bash
cd stack && docker compose -f docker-compose.yaml up -d          # Healenium backend, Postgres, selector-imitator
python3 gen_pages.py && python3 serve.py 8099 &                  # pages + local server
node export_capture.js /path/to/healguard                         # writes harness/src/main/resources/capture.js
CHROMEDRIVER=/path/to/chromedriver bash run_all.sh                # real Healenium run -> raw/healenium_run.json
node apply_healguard.js /path/to/healguard                        # healguard verdicts -> raw/healguard_verdicts.json
```

## Files

- `raw/healenium_run.json`: one record per scenario: before and after fingerprints, outerHTML, healed or not, whether the intended element was picked, and Healenium's `healing_result` (score and healed locator).
- `raw/per_scenario/`: the per-JVM outputs and DB dumps that `run_all.sh` merges.
- `raw/healguard_verdicts.json`: healguard verdicts and reasons.
