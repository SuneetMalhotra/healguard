// Optional extension: healguard's effect check. Do the step on release 1, do the healed step on
// release 2, and compare what each one DID (requests, navigation, dialogs, page changes).
const { spawn } = require('child_process');
const fs = require('fs');
const { chromium } = require('@playwright/test');
const { captureEffect, compareEffects } = require('healguard/effects');
const steps = require('./lib/steps');
const { heal } = require('./lib/healer');

const port = process.env.LAB_PORT || '4321';
async function withShop(release, run) {
  const server = spawn(process.execPath, ['server.js'], { env: { ...process.env, LAB_RELEASE: release, LAB_PORT: port } });
  await new Promise((ok, fail) => { server.stdout.once('data', ok); server.once('exit', () => fail(new Error('The shop did not start. Is the port in use?'))); });
  const browser = await chromium.launch();
  const effects = {};
  try {
    for (const [key, step] of Object.entries(steps)) {
      const page = await browser.newPage({ baseURL: `http://127.0.0.1:${port}`, viewport: { width: 1100, height: 760 } });
      await step.open(page);
      effects[key] = await captureEffect(page, async () => step.act(await run(page, key, step)));
      await page.close();
    }
  } finally {
    await browser.close();
    await new Promise(done => { server.removeAllListeners('exit'); server.once('exit', done); server.kill(); });
  }
  return effects;
}

(async () => {
  const memory = JSON.parse(fs.readFileSync('.lab/healer-memory.json', 'utf8'));
  const before = await withShop('v1', (page, key, step) => page.locator(step.selector));
  const after = await withShop('v2', async (page, key) => (await heal(page, memory[key])).locator);
  console.log('\nEffect check: does the healed step still DO the same thing?\n');
  for (const key of Object.keys(steps)) {
    const { verdict, reasons } = compareEffects(before[key], after[key]);
    console.log(`  ${key.padEnd(22)} ${verdict.padEnd(10)} ${reasons.join('; ') || 'no difference seen'}`);
  }
})().catch(e => { console.error(e.message); process.exit(1); });
