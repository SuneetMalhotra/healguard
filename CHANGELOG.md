# Changelog

healguard follows [semantic versioning](https://semver.org). The public API is what [docs/API.md](docs/API.md) lists, plus the baseline file format.

## Unreleased

### Fixed

- When several elements shared a name ("Delete" in every row) and the recorded row or form was gone, another element with that name outside any row or form was `same`, so `heal()` accepted it, also in strict mode. It is now `uncertain`, and `heal()` abstains. The cost: a right heal is `uncertain` too when such a control moves out of its row or form, for example when a table becomes a card layout. A name that was and stays unique on the page may still move. Found by Niranjan Kumar Agri (finding F-19 of the [self-healing locator benchmark](https://github.com/niranjankagri/self-healing-locator-benchmark)).

## 1.1.0

Fingerprints and the baseline file are unchanged, so baselines recorded with 1.0.0 work as they are. Verdicts change in two situations (the first two items below). The first can turn an `uncertain` heal into a failed check.

### Fixed

- Names made only of symbols, such as "+" and "-", counted as overlapping, so a plus button healed to a minus button was `uncertain`. It is now `different`. The cost: a symbol swapped for a similar one, such as "×" for "✕", is now `different` too. Found by the independent [self-healing locator benchmark](https://github.com/niranjankagri/self-healing-locator-benchmark) (case EXT-076).
- A message that gained `role="alert"`, `"status"` or `"log"` and kept its text and tag was `different`, so the right message was rejected. The role no longer decides there: the verdict is `same`, or `uncertain` if the heading or container changed too. Raised by Niranjan Kumar Agri, whose [self-healing locator benchmark](https://github.com/niranjankagri/self-healing-locator-benchmark) covers it (case EXT-129).
- When the healed element holds the old text plus more and has lost its heading or container, the reason now says it may be a container around the element, not a "possible copy edit". The verdict is still `uncertain`. Same source (case HLM-06).

### Changed

- Healing is faster on pages with many elements: listing the candidates of a 100-row table took 210 ms instead of 552 ms, and of a 500-row table 428 ms instead of 1583 ms (medians of 3 on one machine). Each candidate used to work out the name of every element with its role again.

## 1.0.0

Identity verdicts are unchanged from 0.2.1: `compare()` and the fingerprint are the same code, and existing baselines work as they are.

### Fixed: cases where healguard could say "fine" without having checked

- An unreadable `baseline.json` (for example, with a merge conflict in it) was treated as empty, so `auto` mode recorded whatever the page showed as the new truth. It is now an error.
- Parallel workers that finished together could overwrite each other's recorded keys.
- On pages with more than 400 candidate elements, the healer checked only the first 400. It could miss the target, or accept an element without seeing its lookalike. Elements with the target's role now come first, and if even those don't fit, healguard abstains.
- `captureEffect` returned an empty effect when it could not read the page, and two empty effects compared as `same`. It now throws.
- `audit-diff --git`, and so the GitHub Action, skipped test files not named `*.spec.*`, `*.test.*`, `test_*.py` or `*_test.py`. Cypress `*.cy.ts` files and helpers under `tests/` were never audited, and `--all-files` had no effect. Git settings such as `diff.noprefix` or `color.diff=always` could also hide changes.
- When the audit could not run, the Action's job summary said "No findings". It now says that the audit did not run.
- A healer that failed was ignored silently. Its error is now in the decision (`proposerErrors`) and the explanation, and if no healer could answer, healguard abstains instead of rejecting.
- `AnthropicClient` defaulted to a retired model and sent `temperature`, which current Claude models reject. The default is now `claude-sonnet-5-6`, and `temperature` is not sent.
- A mistyped `HEALGUARD_MODE` is now an error.

### Added

- Entry points `healguard/audit` and `healguard/effects`. The old `healguard/dist/...` paths still work.
- Types for the Playwright fixture, which used to be `any`.
- `healguard --version`.
- A runnable sample suite in `examples/demo` (`npm run demo`), and an [API reference](docs/API.md).

### Changed

- Node.js 20 or later is required, as in current Playwright.
- The GitHub Action installs `healguard@1` by default instead of `latest`.

## 0.2.1 and earlier

See the [commit history](https://github.com/SuneetMalhotra/healguard/commits/main).
