import * as fs from 'fs';
import * as path from 'path';
import { captureInPage, Fingerprint } from './fingerprint';
import { compare, Comparison, Verdict } from './compare';
import { healAndVerify, HealDecision, HealOptions } from './heal';

/** Minimal structural type so Playwright is a peer, not a hard, dependency. */
export interface LocatorLike {
  evaluate<R>(fn: (el: Element) => R): Promise<R>;
}

export type Mode = 'record' | 'verify' | 'auto';

export interface GuardOptions {
  /** JSON file holding the recorded fingerprints. Default: .healguard/baseline.json */
  baselineFile?: string;
  /** record: always (re)write; verify: never write, fail on unknown keys; auto: record unknown keys, verify known ones. Default: auto, or HEALGUARD_MODE. */
  mode?: Mode;
  /** Treat `uncertain` as a failure. Default false (reported, not thrown). */
  failOnUncertain?: boolean;
  /** Where to write the run report. Default: .healguard/report.json */
  reportFile?: string;
}

export interface CheckResult extends Comparison {
  key: string;
  recorded: boolean;
  healed: boolean;
  baseline?: Fingerprint;
  actual: Fingerprint;
}

export class FalseHealError extends Error {
  constructor(public result: CheckResult) {
    super(
      `healguard: "${result.key}" now resolves to a ${result.verdict === 'different' ? 'DIFFERENT' : 'possibly different'} element.\n  ` +
        result.reasons.join('\n  ') +
        `\n  If the UI change is intended, re-record with HEALGUARD_MODE=record.`
    );
    this.name = 'FalseHealError';
  }
}

type Baseline = Record<string, Fingerprint>;

function writeAtomic(file: string, data: string): void {
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}
/**
 * A baseline that cannot be read must stop the run. Treating it as empty would make auto mode
 * record whatever the page shows now, wrong elements included, as the new truth.
 */
function readBaseline(file: string): Baseline {
  if (!fs.existsSync(file)) return {};
  let data: unknown;
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) {
    throw new Error(`healguard: cannot read the baseline ${file} (${(e as Error).message}). Fix it (an unresolved merge conflict?) or delete it and record again on a known-good build.`);
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error(`healguard: the baseline ${file} is not a JSON object of fingerprints.`);
  return data as Baseline;
}

const LOCK_STALE_MS = 10_000;
/** Run `fn` while holding `file`.lock, so parallel workers that finish together do not drop each other's keys. */
function withLock(file: string, fn: () => void): void {
  const lock = `${file}.lock`;
  for (;;) {
    try { fs.mkdirSync(lock); break; } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      // A worker that was killed while holding the lock leaves it behind.
      try { if (Date.now() - fs.statSync(lock).mtimeMs > LOCK_STALE_MS) { fs.rmdirSync(lock); continue; } } catch { continue; }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  }
  try { fn(); } finally { try { fs.rmdirSync(lock); } catch { /* already released */ } }
}

const MODES: Mode[] = ['record', 'verify', 'auto'];

export class HealGuard {
  private baseline: Baseline;
  private dirty = false;
  readonly results: CheckResult[] = [];
  readonly opts: Required<GuardOptions>;

  constructor(opts: GuardOptions = {}) {
    const mode = opts.mode ?? ((process.env.HEALGUARD_MODE || 'auto') as Mode);
    if (!MODES.includes(mode)) throw new Error(`healguard: unknown mode "${mode}"; use ${MODES.join(', ')}.`);
    this.opts = {
      baselineFile: opts.baselineFile ?? path.join('.healguard', 'baseline.json'),
      mode,
      failOnUncertain: opts.failOnUncertain ?? process.env.HEALGUARD_STRICT === '1',
      reportFile: opts.reportFile ?? path.join('.healguard', 'report.json'),
    };
    this.baseline = readBaseline(this.opts.baselineFile);
  }

  /** Capture the identity of whatever the locator currently resolves to. */
  static async fingerprint(locator: LocatorLike): Promise<Fingerprint> {
    return locator.evaluate(captureInPage);
  }

  /**
   * Check that `locator` (possibly healed or repaired) still points at the
   * element recorded under `key`. Throws FalseHealError on a mismatch.
   *
   * @param healed set true when the locator came from a healer / fallback,
   *               so the report can separate heals from normal lookups.
   */
  async check(key: string, locator: LocatorLike, healed = false): Promise<CheckResult> {
    const actual = await HealGuard.fingerprint(locator);
    const base = this.baseline[key];
    const mode = this.opts.mode;

    if (mode === 'record' || (mode === 'auto' && !base)) {
      this.baseline[key] = actual;
      this.dirty = true;
      const r: CheckResult = { key, recorded: true, healed, actual, verdict: 'same', reasons: ['recorded'], score: 1 };
      this.results.push(r);
      return r;
    }
    if (!base) {
      throw new Error(`healguard: no baseline for "${key}" (mode=verify). Run once with HEALGUARD_MODE=record.`);
    }
    const cmp = compare(base, actual);
    const r: CheckResult = { key, recorded: false, healed, baseline: base, actual, ...cmp };
    this.results.push(r);
    if (cmp.verdict === 'different' || (cmp.verdict === 'uncertain' && this.opts.failOnUncertain)) {
      throw new FalseHealError(r);
    }
    return r;
  }

  /**
   * Resolve an element through a primary selector and ordered fallbacks
   * (or any healer), then verify identity. Returns the first candidate that
   * exists; throws FalseHealError if that candidate is a different element.
   */
  async resolve<L extends LocatorLike & { count(): Promise<number>; first(): L; waitFor?(o: { state: 'attached'; timeout: number }): Promise<void> }>(
    key: string,
    candidates: L[],
    { primaryTimeout = 2000 }: { primaryTimeout?: number } = {},
  ): Promise<L> {
    // Give the original selector a chance to render before falling back.
    if (candidates[0]?.waitFor) {
      try { await candidates[0].first().waitFor?.({ state: 'attached', timeout: primaryTimeout }); } catch { /* fall back */ }
    }
    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      if ((await c.count()) > 0) {
        const el = c.first();
        if (i > 0 && !this.baseline[key] && this.opts.mode !== 'record') {
          throw new Error(`healguard: "${key}" has no baseline and the original selector did not match; refusing to record a fallback as the truth.`);
        }
        await this.check(key, el, i > 0);
        return el;
      }
    }
    throw new Error(`healguard: no candidate matched for "${key}"`);
  }

  /**
   * When every selector is broken: let the configured healers (DOM similarity,
   * semantic, optional LLM agent) propose candidates, verify each against the
   * recorded identity, and accept only an unambiguous verified match.
   * Returns the decision; `decision.selector` locates the accepted element.
   */
  async heal(page: import('@playwright/test').Page, key: string, opts: HealOptions = {}): Promise<HealDecision> {
    const base = this.baseline[key];
    if (!base) throw new Error(`healguard: no baseline for "${key}"; record it before healing`);
    const d = await healAndVerify(page, { key, original: base }, opts);
    this.results.push({
      key, recorded: false, healed: true, baseline: base, actual: base,
      verdict: d.status === 'accepted' ? 'same' : d.status === 'abstained' ? 'uncertain' : 'different',
      reasons: [d.explanation], score: d.status === 'accepted' ? 1 : 0,
    });
    return d;
  }

  /** Write the baseline (if changed) and the run report. Call once after the run. */
  flush(): void {
    if (this.dirty) {
      fs.mkdirSync(path.dirname(this.opts.baselineFile), { recursive: true });
      // Merge with what other workers may have written since we loaded.
      const recordedNow = new Set(this.results.filter(r => r.recorded).map(r => r.key));
      withLock(this.opts.baselineFile, () => {
        const merged: Baseline = readBaseline(this.opts.baselineFile);
        for (const k of recordedNow) merged[k] = this.baseline[k];
        const sorted = Object.fromEntries(Object.entries(merged).sort(([a], [b]) => a.localeCompare(b)));
        writeAtomic(this.opts.baselineFile, JSON.stringify(sorted, null, 2) + '\n');
      });
      this.dirty = false;
    }
    fs.mkdirSync(path.dirname(this.opts.reportFile), { recursive: true });
    const count = (v: Verdict) => this.results.filter(r => !r.recorded && r.verdict === v).length;
    const report = {
      generatedAt: new Date().toISOString(),
      summary: {
        checks: this.results.length,
        recorded: this.results.filter(r => r.recorded).length,
        healed: this.results.filter(r => r.healed).length,
        same: count('same'),
        uncertain: count('uncertain'),
        different: count('different'),
      },
      results: this.results.map(({ key, recorded, healed, verdict, reasons, score }) => ({ key, recorded, healed, verdict, reasons, score })),
    };
    writeAtomic(this.opts.reportFile, JSON.stringify(report, null, 2) + '\n');
  }
}
