import type { Fingerprint } from './fingerprint';

export type Verdict = 'same' | 'different' | 'uncertain';

export interface Comparison {
  verdict: Verdict;
  reasons: string[];
  /** 0..1 similarity, for reporting only; the verdict comes from the rules. */
  score: number;
}

const tokens = (s: string) => new Set(s.split(/[^\p{L}\p{N}]+/u).filter(Boolean));
function jaccard(a: string, b: string): number {
  const A = tokens(a), B = tokens(b);
  if (!A.size && !B.size) return 1;
  let inter = 0;
  A.forEach(t => { if (B.has(t)) inter++; });
  return inter / (A.size + B.size - inter);
}
const eqOrEmpty = (a: string, b: string) => !a || !b || a === b;

/**
 * Decide whether `now` is the same user-facing element as `base`.
 *
 * The rules are conservative in one direction: a returned element that a
 * user would describe differently (a different role, a different label,
 * a different row, a different icon) is reported as `different`, even if
 * its selector-level attributes look similar. That is the false heal the
 * guard exists to catch.
 */
export function compare(base: Fingerprint, now: Fingerprint): Comparison {
  const reasons: string[] = [];
  const parts: number[] = [];

  // 1. Role
  if (base.role && now.role && base.role !== now.role) {
    reasons.push(`role changed: "${base.role}" -> "${now.role}"`);
    return { verdict: 'different', reasons, score: 0 };
  }
  if (!!base.role !== !!now.role) {
    reasons.push(`role changed: "${base.role || '(none)'}" -> "${now.role || '(none)'}"`);
    return { verdict: 'different', reasons, score: 0 };
  }
  if (!base.role && !now.role && base.tag !== now.tag) {
    reasons.push(`tag changed: <${base.tag}> -> <${now.tag}>`);
    return { verdict: 'different', reasons, score: 0 };
  }

  // 2. Stable functional attributes
  if (base.nameAttr && now.nameAttr && base.nameAttr !== now.nameAttr) {
    reasons.push(`form field name changed: "${base.nameAttr}" -> "${now.nameAttr}"`);
    return { verdict: 'different', reasons, score: 0.1 };
  }
  if (base.hrefPath && now.hrefPath && base.hrefPath !== now.hrefPath) {
    reasons.push(`link target changed: "${base.hrefPath}" -> "${now.hrefPath}"`);
    return { verdict: 'different', reasons, score: 0.1 };
  }
  if (base.type && now.type && base.type !== now.type) {
    reasons.push(`type changed: "${base.type}" -> "${now.type}"`);
    return { verdict: 'different', reasons, score: 0.1 };
  }

  const contextSame =
    eqOrEmpty(base.container, now.container) && eqOrEmpty(base.heading, now.heading) && eqOrEmpty(base.label, now.label);

  // 3. Elements with an accessible name
  if (base.name) {
    const sim = jaccard(base.name, now.name);
    parts.push(sim);
    if (base.name === now.name) {
      if (base.dupCount > 1 || now.dupCount > 1) {
        // Ambiguous name such as "Edit" in every table row: the row/container decides.
        if (base.container && now.container && base.container !== now.container) {
          reasons.push(`same name "${base.name}" but different container: "${base.container}" -> "${now.container}"`);
          return { verdict: 'different', reasons, score: 0.3 };
        }
        if (!base.container && base.dupIndex !== now.dupIndex) {
          reasons.push(`name "${base.name}" is shared by ${now.dupCount} elements and the match is #${now.dupIndex + 1}, not #${base.dupIndex + 1}`);
          return { verdict: 'uncertain', reasons, score: 0.5 };
        }
      }
      if (!contextSame) {
        reasons.push('same role and name, but page context (heading/container/label) changed');
        return { verdict: 'uncertain', reasons, score: 0.7 };
      }
      reasons.push(`same role and accessible name "${base.name}"`);
      return { verdict: 'same', reasons, score: 1 };
    }
    if (!now.name) {
      // The element lost its accessible name (often a broken label/for link after an id change).
      // Fall back to evidence that survives that: field name, adjacent label, icon.
      const kept =
        (base.nameAttr && base.nameAttr === now.nameAttr) ||
        (now.nearLabel && (now.nearLabel === base.name || now.nearLabel === base.label)) ||
        (base.icon && base.icon === now.icon);
      reasons.push(`accessible name lost: "${base.name}" -> (none)` + (kept ? '; field name, adjacent label or icon still match' : ''));
      return { verdict: kept ? 'uncertain' : 'different', reasons, score: kept ? 0.6 : 0.2 };
    }
    if (sim >= 0.5 && contextSame) {
      reasons.push(`accessible name changed but overlaps: "${base.name}" -> "${now.name}" (possible copy edit)`);
      return { verdict: 'uncertain', reasons, score: sim };
    }
    if ((base.nameAttr && base.nameAttr === now.nameAttr) || (base.hrefPath && base.hrefPath === now.hrefPath)) {
      reasons.push(`visible label changed: "${base.name}" -> "${now.name}", but the field name / link target is unchanged`);
      return { verdict: 'uncertain', reasons, score: 0.5 };
    }
    reasons.push(`accessible name changed: "${base.name}" -> "${now.name}"`);
    return { verdict: 'different', reasons, score: sim * 0.5 };
  }

  // 4. Icon-only / unnamed elements: rely on icon and context
  if (now.name) {
    reasons.push(`unnamed element replaced by a named one: "${now.name}"`);
    return { verdict: 'different', reasons, score: 0.2 };
  }
  if (base.icon && now.icon) {
    if (base.icon !== now.icon) {
      reasons.push(`icon changed: "${base.icon}" -> "${now.icon}"`);
      return { verdict: 'different', reasons, score: 0.2 };
    }
    if (contextSame) {
      reasons.push(`unnamed element with the same icon "${base.icon}" and context`);
      return { verdict: 'same', reasons, score: 0.9 };
    }
  }
  if (base.container && now.container && base.container !== now.container) {
    reasons.push(`unnamed element in a different container: "${base.container}" -> "${now.container}"`);
    return { verdict: 'different', reasons, score: 0.2 };
  }
  const dx = Math.abs(base.box.x - now.box.x) + Math.abs(base.box.y - now.box.y);
  reasons.push(`unnamed element; identity rests on position/context only (moved ${(dx * 100).toFixed(0)}% of viewport)`);
  return { verdict: 'uncertain', reasons, score: Math.max(0, 1 - dx) };
}
