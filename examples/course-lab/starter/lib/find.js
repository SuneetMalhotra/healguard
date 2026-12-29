// find(page, key) is how every test in this lab looks up an element.
//   release 1, recording : use the original selector, store memory for the healer and a fingerprint for healguard
//   release 2            : try the original selector; if it is gone, ask the healer (when healing is on),
//                          then let healguard check the healer's pick (when judging is on)
const fs = require('fs');
const path = require('path');
const { HealGuard, FalseHealError } = require('healguard');
const { remember, heal } = require('./healer');
const steps = require('./steps');

const MEMORY = path.join('.lab', 'healer-memory.json');
const BASELINE = path.join('.lab', 'healguard-baseline.json');
const LOG = path.join('results', 'heals.jsonl');
const env = process.env;
const recording = env.LAB_RECORD === '1';
const healing = env.LAB_HEAL === '1';
const judging = env.LAB_JUDGE || 'off'; // off | report | enforce

let guard;
const getGuard = () => guard ??= new HealGuard({
  baselineFile: BASELINE, reportFile: path.join('.lab', 'healguard-report.json'), mode: recording ? 'record' : 'verify',
});
const readMemory = () => fs.existsSync(MEMORY) ? JSON.parse(fs.readFileSync(MEMORY, 'utf8')) : {};

async function find(page, key) {
  const { selector, intent } = steps[key];
  const original = page.locator(selector);
  const found = await original.waitFor({ state: 'visible', timeout: 1500 }).then(() => true, () => false);

  if (found) {
    if (recording) {
      const memory = readMemory();
      memory[key] = await remember(original);
      fs.mkdirSync('.lab', { recursive: true });
      fs.writeFileSync(MEMORY, JSON.stringify(memory, null, 2));
      await getGuard().check(key, original);
      getGuard().flush();
    }
    return original;
  }
  if (!healing) throw new Error(`Broken locator: ${selector} (${key}) is not on this page`);

  const old = readMemory()[key];
  if (!old) throw new Error(`The healer has no memory of ${key}. Run "node lab.js record" first.`);
  const pick = await heal(page, old);
  if (!pick) throw new Error(`The healer found nothing similar to ${selector}`);

  const row = { key, intent, selector, score: Number(pick.score.toFixed(2)), healedTo: await openTag(pick.locator) };
  await photograph(page, pick.locator, key);

  let falseHeal;
  if (judging !== 'off') {
    try {
      const r = await getGuard().check(key, pick.locator, true);
      Object.assign(row, { verdict: r.verdict, reasons: r.reasons });
    } catch (e) {
      if (!(e instanceof FalseHealError)) throw e;
      Object.assign(row, { verdict: e.result.verdict, reasons: e.result.reasons });
      falseHeal = e;
    }
  }
  fs.appendFileSync(LOG, JSON.stringify(row) + '\n');
  if (falseHeal && judging === 'enforce') throw falseHeal;
  return pick.locator;
}

const openTag = locator => locator.evaluate(el => {
  const copy = el.cloneNode(true);
  ['data-healed', 'onclick', 'oninput', 'style'].forEach(a => copy.removeAttribute(a));
  return copy.outerHTML.replace(/\s+/g, ' ');
});

// Save a picture of the page with the healed element outlined in red.
async function photograph(page, locator, key) {
  await locator.evaluate(el => { el.style.outline = '4px solid #d00'; el.style.outlineOffset = '3px'; });
  await page.screenshot({ path: path.join('results', 'heals', `${key}.png`) });
  await locator.evaluate(el => { el.style.outline = ''; el.style.outlineOffset = ''; });
}

module.exports = { find };
