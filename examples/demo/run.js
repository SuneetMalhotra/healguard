// Runs the demo suite the way a project would use healguard, and checks each outcome.
//   npm run demo
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..', '..');
const cli = path.join(root, 'dist', 'audit-cli.js');
const playwright = path.join(path.dirname(require.resolve('@playwright/test/package.json')), 'cli.js');
const run = (args, env = {}) => {
  const r = spawnSync(process.execPath, args, { cwd: __dirname, encoding: 'utf8', env: { ...process.env, ...env } });
  return { code: r.status, out: r.stdout + r.stderr };
};

fs.rmSync(path.join(__dirname, '.healguard'), { recursive: true, force: true });
let failed = 0;
const step = (what, r, code, ...patterns) => {
  const ok = r.code === code && patterns.every((p) => p.test(r.out));
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${what}`);
  if (!ok) { failed++; console.log(`      exit ${r.code}, expected ${code} and ${patterns.join(' ')}\n${r.out}`); }
};

step('v1: the suite passes and records what each element is',
  run([playwright, 'test', 'guard.spec'], { APP_VERSION: 'v1', HEALGUARD_MODE: 'record' }), 0, /2 passed/);
step('v2: fallbacks that now find Cancel are stopped before the click',
  run([playwright, 'test', 'guard.spec'], { APP_VERSION: 'v2', HEALGUARD_MODE: 'verify' }), 1, /2 failed/, /"confirm order" -> "cancel order"/, /"email invoice" -> "cancel order"/);
step('v2: Confirm is healed to the right button, and the removed button is not healed',
  run([playwright, 'test', 'heal.spec'], { APP_VERSION: 'v2', HEALGUARD_MODE: 'verify' }), 0, /2 passed/);
step('the heal ledger shows both decisions',
  run([cli, 'heals']), 0, /1 accepted, 0 need review, 1 rejected/, /getByRole\('button', \{ name: \/\^confirm order\$\/i \}\)/);
step('the audit fails a "fix" that dropped the assertion',
  run([cli, 'audit-diff', 'weakened.diff']), 1, /assertion-removed/, /locator-broadened/);

console.log(failed ? `\n${failed} of 5 steps failed` : '\nall 5 steps behaved as expected');
process.exitCode = failed ? 1 : 0;
