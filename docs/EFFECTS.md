# Effect oracle

## Why

A fingerprint checks what an element *looks like*. The effect oracle checks what an action on it *does*, so it gives an independent second opinion. If a healer lands on "Cancel" instead of "Save", the fingerprint may be fooled by a relabelled button, but the effect will not match: no `POST /api/profile`, a dialog closes instead of a toast appearing.

Record the effect once while the original locator works. After a heal, perform the same action on the healed element and compare the two effects.

## API

```ts
import { captureEffect, compareEffects } from 'healguard/effects';

const base = await captureEffect(page, () => page.locator('#save').click());   // record
// ... later, on a fresh page, after a heal:
const now = await captureEffect(page, () => healed.click(), { settleMs: 300 });
const { verdict, reasons } = compareEffects(base, now);  // 'same' | 'different' | 'uncertain'
```

`Effect` fields:

| Field | Meaning |
|---|---|
| `requests` | `"METHOD /path"` for fetch, XHR and document requests; query stripped, sorted, deduplicated |
| `urlChange` | new pathname plus hash if the URL changed, else `null` |
| `dialogs` | `alert` / `confirm` / `prompt` dialogs opened (auto-dismissed) |
| `domDelta` | change in the count of rendered elements per ARIA role, plus `live` (aria-live, alert or status regions that contain text) |
| `focusRole` | role of the focused element afterwards |
| `valueChanges` | number of form controls whose value, checked state or selection changed |

`captureEffect` waits `settleMs` (default 300) and then until in-flight requests finish (up to `idleTimeoutMs`, default 3000).

Verdict rules:

- **different**: a mutating request (POST/PUT/PATCH/DELETE) is missing or new; the URL change differs; the dialogs differ; a role count moves in the opposite direction, or one side moves it and the other does not; one side changes form values and the other does not.
- **uncertain**: only magnitudes differ (+1 vs +2 list items, 1 vs 3 values changed), only GET requests differ, or only focus differs.
- **same**: none of the above.

`compareEffects` is pure and JSON-serialisable, so you can store effects next to fingerprints.

## Limits

- **The action really runs twice** (once to record, once to verify). Use it only where the action is safe to repeat in a test environment: a test backend, routed or mocked APIs, or disposable data.
- **Record and verify from the same fresh state.** Effects depend on state: a second "Delete" on an already-deleted row does nothing.
- **Indistinguishable effects return `same`.** Two checkboxes that each toggle one value and do nothing else cannot be told apart by their effect. Use the fingerprint check for those.
- **Text is not compared.** Only the number of elements and live messages is. Two buttons that show the same toast but set a different status on the page ("Status: confirmed" and "Status: draft") return `same`. Assert the text that matters in the test itself.
- Only fetch, XHR and document requests are counted; WebSocket messages, `sendBeacon`, storage writes and timers that fire after the settle window are not seen.
- Dialogs are dismissed, so code that runs only when a `confirm` is accepted will not run during capture.
- Non-deterministic pages (polling, analytics, animations adding elements) can add noise; raise `settleMs` or stub those requests.
