import type { Fingerprint } from './fingerprint';

export type Verdict = 'same' | 'different' | 'uncertain';

export interface Comparison {
  verdict: Verdict;
  /** Machine-readable reason code for the deciding rule. */
  kind?: string;
  reasons: string[];
  /** 0..1 similarity, for reporting only; the verdict comes from the rules. */
  score: number;
}

const tokens = (s: string) => new Set(s.split(/[^\p{L}\p{N}]+/u).filter(Boolean));
function jaccard(a: string, b: string): number {
  const A = tokens(a), B = tokens(b);
  // Names made only of symbols ("+", "-") have no words to compare: they overlap only if they are equal.
  if (!A.size && !B.size) return a === b ? 1 : 0;
  let inter = 0;
  A.forEach(t => { if (B.has(t)) inter++; });
  return inter / (A.size + B.size - inter);
}
const eqOrEmpty = (a: string, b: string) => !a || !b || a === b;
const stripCount = (s: string) => s.replace(/\s*\(\d+\)$/, '');
/**
 * Two names refer to the same thing if they are equal (ignoring a trailing "(n)" count)
 * or if one element's accessible name is among the other's name sources (e.g. the
 * <label> link broke and the name fell back to the placeholder). Sharing only a
 * secondary source (two fields that both say placeholder="Search") is not enough.
 */
export function namesMatch(base: Fingerprint, now: Fingerprint): boolean {
  if (!base.name || !now.name) return false;
  const bn = stripCount(base.name), nn = stripCount(now.name);
  if (bn === nn) return true;
  return (base.altNames || []).includes(nn) || (now.altNames || []).includes(bn);
}

/**
 * Does the container say which of several alike elements this is? A row labelled "bob" does. A bare
 * "form", or the same legend around every button, does not. Baselines recorded before 1.2 cannot say.
 */
export const containerIdentifies = (f: Fingerprint): boolean => !!f.container && (f.containerCount ?? 1) === 1;

const LIVE_REGIONS = new Set(['alert', 'status', 'log']);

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
  // A message that becomes a live region (role="alert") is still the same message to a user, only announced.
  const announced = !base.role && LIVE_REGIONS.has(now.role) && base.tag === now.tag && namesMatch(base, now);
  const sameRole = announced ? `now has role="${now.role}", same` : 'same role and';
  if (!!base.role !== !!now.role && !announced) {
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
    if (namesMatch(base, now)) {
      if (base.dupCount > 1 || now.dupCount > 1) {
        // Ambiguous name such as "Edit" in every table row: the row/container decides.
        if (base.container && now.container && base.container !== now.container) {
          reasons.push(`same name "${base.name}" but different container: "${base.container}" -> "${now.container}"`);
          return { verdict: 'different', reasons, score: 0.3 };
        }
        // The row or form that told the copies apart is gone. A missing container is not a matching one.
        if (base.container && !now.container) {
          reasons.push(`same name "${base.name}", but its container "${base.container}" is gone; nothing shows which "${base.name}" this is`);
          return { verdict: 'uncertain', kind: 'container-lost', reasons, score: 0.5 };
        }
        // Without a container that identifies the element, only its place among the copies is left.
        // If a copy was added or removed, that place may now belong to another one.
        if (!base.container || (base.dupCount > 1 && !(containerIdentifies(base) && containerIdentifies(now)))) {
          if (now.dupCount > base.dupCount && base.dupCount === 1) {
            reasons.push(`name "${base.name}" was unique and is now shared by ${now.dupCount} elements; nothing tells them apart`);
            return { verdict: 'uncertain', reasons, score: 0.5 };
          }
          if (now.dupCount !== base.dupCount) {
            reasons.push(`name "${base.name}" was shared by ${base.dupCount} elements and is now on ${now.dupCount}; nothing tells them apart`);
            return { verdict: 'uncertain', reasons, score: 0.5 };
          }
          if (base.dupIndex !== now.dupIndex) {
            reasons.push(`name "${base.name}" is shared by ${now.dupCount} elements and the match is #${now.dupIndex + 1}, not #${base.dupIndex + 1}`);
            return { verdict: 'uncertain', reasons, score: 0.5 };
          }
        }
      }
      if (!contextSame) {
        reasons.push(`${sameRole} name, but page context (heading/container/label) changed`);
        return { verdict: 'uncertain', reasons, score: 0.7 };
      }
      reasons.push(`${sameRole} accessible name "${base.name}"`);
      return { verdict: 'same', reasons, score: 1 };
    }
    if (!now.name) {
      // The element lost its accessible name (often a broken label/for link after an id change).
      // Fall back to evidence that survives that: field name, adjacent label, icon.
      const kept =
        (base.nameAttr && base.nameAttr === now.nameAttr) ||
        (now.nearLabel && (now.nearLabel === base.name || now.nearLabel === base.label)) ||
        (base.icon && base.icon === now.icon);
      const slotKept = !!base.container && base.container === now.container && !!base.slot && !!now.slot &&
        base.slot.index === now.slot.index && base.slot.count === now.slot.count;
      // A label can be lost; an icon cannot appear from nowhere. A new or different icon in the slot is another control.
      const iconConflict = !!now.icon && now.icon !== base.icon;
      if (slotKept && !iconConflict) {
        reasons.push(`accessible name lost: "${base.name}" -> (none), but same container "${base.container}" and slot; the element lost its label (an accessibility regression)`);
        return { verdict: 'same', kind: 'name-lost-slot-kept', reasons, score: 0.8 };
      }
      reasons.push(`accessible name lost: "${base.name}" -> (none)` + (kept ? '; field name, adjacent label or icon still match' : ''));
      return { verdict: kept ? 'uncertain' : 'different', kind: 'name-lost', reasons, score: kept ? 0.6 : 0.2 };
    }
    if (sim >= 0.5 && contextSame) {
      const oldWords = tokens(base.name), newWords = tokens(now.name);
      const holdsOldName = newWords.size > oldWords.size && Array.from(oldWords).every(w => newWords.has(w));
      const contextGone = (!!base.heading && !now.heading) || (!!base.container && !now.container);
      reasons.push(`accessible name changed but overlaps: "${base.name}" -> "${now.name}" ` +
        (holdsOldName && contextGone ? '(the old text plus more, outside its old context: possibly a container around the element)' : '(possible copy edit)'));
      return { verdict: 'uncertain', reasons, score: sim };
    }
    if ((base.nameAttr && base.nameAttr === now.nameAttr) || (base.hrefPath && base.hrefPath === now.hrefPath)) {
      reasons.push(`visible label changed: "${base.name}" -> "${now.name}", but the field name / link target is unchanged`);
      return { verdict: 'uncertain', reasons, score: 0.5 };
    }
    reasons.push(`accessible name changed: "${base.name}" -> "${now.name}"`);
    return { verdict: 'different', kind: 'name-changed', reasons, score: sim * 0.5 };
  }

  // 4. Icon-only / unnamed elements: rely on icon, container and slot
  if (!now.name && base.container && !now.container && (base.dupCount > 1 || now.dupCount > 1)) {
    reasons.push(`unnamed ${base.role || base.tag}, and its container "${base.container}" is gone; nothing shows which one this is`);
    return { verdict: base.icon && now.icon && base.icon !== now.icon ? 'different' : 'uncertain', kind: 'container-lost', reasons, score: 0.5 };
  }
  const sameContainer = !!base.container && base.container === now.container;
  if (!now.name && sameContainer && ((base.containerCount ?? 1) > 1 || (now.containerCount ?? 1) > 1) && base.containerCount !== now.containerCount) {
    reasons.push(`unnamed ${base.role || base.tag}: ${base.containerCount ?? 'an unknown number of'} alike in "${base.container}" when recorded, ${now.containerCount} now; nothing tells them apart`);
    return { verdict: base.icon && now.icon && base.icon !== now.icon ? 'different' : 'uncertain', reasons, score: 0.5 };
  }
  const sameSlot = !!base.slot && !!now.slot && base.slot.index === now.slot.index && base.slot.count === now.slot.count;
  if (base.icon && now.icon && base.icon !== now.icon) {
    reasons.push(`icon changed: "${base.icon}" -> "${now.icon}"`);
    return { verdict: 'different', reasons, score: 0.2 };
  }
  if (now.name) {
    // The element gained a label (e.g. aria-label="Delete"). Accept only if nothing else could be meant.
    // Only the same icon proves it: a removed icon button and a new text button ("Archive")
    // in the same row also look like "the only button gained a label".
    if (sameContainer && base.slot?.count === 1 && now.slot?.count === 1 && !!base.icon && base.icon === now.icon) {
      reasons.push(`unnamed ${base.role || base.tag} gained the label "${now.name}"; same icon and the only ${base.role || base.tag} in ${now.container}`);
      return { verdict: 'same', reasons, score: 0.85 };
    }
    if (sameContainer && base.slot?.count === 1 && now.slot?.count === 1) {
      reasons.push(`unnamed ${base.role || base.tag} gained the label "${now.name}"; it is the only ${base.role || base.tag} in ${now.container}, but nothing shows it is the same control`);
      return { verdict: 'uncertain', reasons, score: 0.6 };
    }
    if (sameContainer && sameSlot) {
      reasons.push(`unnamed element gained the label "${now.name}"; same container and slot`);
      return { verdict: 'uncertain', reasons, score: 0.6 };
    }
    reasons.push(`unnamed element replaced by a named one: "${now.name}"`);
    return { verdict: 'different', reasons, score: 0.2 };
  }
  if (sameContainer && sameSlot) {
    reasons.push(`unnamed ${base.role || base.tag}, same container "${base.container}" and the same slot (${base.slot.index + 1} of ${base.slot.count})`);
    return { verdict: 'same', reasons, score: 0.85 };
  }
  if (sameContainer && base.slot && now.slot && base.slot.count === now.slot.count && base.slot.index !== now.slot.index) {
    reasons.push(`unnamed element in the same container but a different slot (${now.slot.index + 1} vs ${base.slot.index + 1})`);
    return { verdict: 'different', reasons, score: 0.3 };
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
