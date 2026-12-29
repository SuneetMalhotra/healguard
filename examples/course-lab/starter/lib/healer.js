// A small self-healer of the "most similar element" kind.
// remember() stores what the element looked like on release 1.
// heal() scores every control on the current page against that memory and returns the best one.
// It never asks whether the best one is the RIGHT one. That is the point of the lab.
const describe = el => {
  const r = el.getBoundingClientRect();
  return {
    tag: el.tagName.toLowerCase(),
    type: el.getAttribute('type') || '',
    id: el.id,
    classes: [...el.classList],
    text: (el.innerText || '').trim().toLowerCase(),
    parent: el.parentElement ? el.parentElement.tagName.toLowerCase() : '',
    x: r.x / innerWidth, y: r.y / innerHeight,
  };
};

const WEIGHTS = { tag: 2, type: 1, id: 1, classes: 1, text: 2, parent: 1, place: 1 };
const THRESHOLD = 0.35;

function overlap(a, b) { // shared words / all words
  const A = new Set(a), B = new Set(b);
  if (!A.size && !B.size) return 1;
  const shared = [...A].filter(w => B.has(w)).length;
  return shared / (A.size + B.size - shared);
}

function score(old, now) {
  const words = s => s.split(/\s+/).filter(Boolean);
  const parts = {
    tag: old.tag === now.tag ? 1 : 0,
    type: old.type === now.type ? 1 : 0,
    id: old.id && old.id === now.id ? 1 : 0,
    classes: overlap(old.classes, now.classes),
    text: overlap(words(old.text), words(now.text)),
    parent: old.parent === now.parent ? 1 : 0,
    place: 1 - Math.min(1, Math.abs(old.x - now.x) + Math.abs(old.y - now.y)),
  };
  const total = Object.values(WEIGHTS).reduce((a, b) => a + b, 0);
  return Object.keys(WEIGHTS).reduce((sum, k) => sum + WEIGHTS[k] * parts[k], 0) / total;
}

const remember = locator => locator.evaluate(describe);

async function heal(page, old) {
  const controls = page.locator('a[href]:visible, button:visible, input:visible, select:visible, textarea:visible');
  let best = null;
  for (let i = 0; i < await controls.count(); i++) {
    const s = score(old, await controls.nth(i).evaluate(describe));
    if (!best || s > best.score) best = { index: i, score: s };
  }
  if (!best || best.score < THRESHOLD) return null;
  const handle = controls.nth(best.index);
  await handle.evaluate((el, n) => el.setAttribute('data-healed', n), String(best.index));
  return { locator: page.locator(`[data-healed="${best.index}"]`), score: best.score };
}

module.exports = { remember, heal, score };
