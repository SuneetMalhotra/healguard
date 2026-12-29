// Lab runner. Usage: node lab.js <command>
const { spawnSync } = require('child_process');
const fs = require('fs');

const [, , command] = process.argv;
const playwright = require.resolve('@playwright/test/cli');
const HELP = `node lab.js <command>

  shop1 | shop2   open release 1 or 2 yourself at http://127.0.0.1:4321 (Ctrl+C stops it)
  record          Exercise 1: run the suite on release 1; store what each element looks like
  break           Exercise 2: run the same suite on release 2, no healing
  heal            Exercise 3: release 2 with the self-healer on
  judge           Exercise 4: the same heals, now with healguard's verdict on each
  enforce         Exercise 4: let healguard fail the test when it says "different"
  strong          Exercise 4: run your student/strong.spec.js on both releases
  effects         Optional: compare what each step did, not what it looks like
  clean           delete everything the lab recorded`;

function run(vars, tests = './tests') {
  fs.mkdirSync('results/heals', { recursive: true });
  fs.rmSync('results/heals.jsonl', { force: true });
  fs.rmSync('results/last-run.json', { force: true });
  const r = spawnSync(process.execPath, [playwright, 'test'], { stdio: 'inherit', env: { ...process.env, LAB_TESTS: tests, ...vars } });
  if (!fs.existsSync('results/last-run.json')) { console.error('\nPlaywright did not finish. Read the error above.'); process.exit(2); }
  const report = JSON.parse(fs.readFileSync('results/last-run.json', 'utf8'));
  if (report.errors?.length && !report.stats?.expected && !report.stats?.unexpected) process.exit(2);
  return { code: r.status, passed: report.stats.expected, failed: report.stats.unexpected };
}
const heals = () => fs.existsSync('results/heals.jsonl')
  ? fs.readFileSync('results/heals.jsonl', 'utf8').trim().split('\n').map(l => JSON.parse(l)) : [];
const needRecord = () => {
  if (!fs.existsSync('.lab/healer-memory.json')) { console.error('Run "node lab.js record" first.'); process.exit(2); }
};
function printHeals(withVerdict) {
  console.log('\nWhat the healer did:\n');
  for (const h of heals()) {
    console.log(`  ${h.key}  (${h.intent})`);
    console.log(`    was:       ${h.selector}`);
    console.log(`    healed to: ${h.healedTo}   similarity ${h.score}`);
    if (withVerdict) console.log(`    healguard: ${h.verdict.toUpperCase()} - ${h.reasons.join('; ')}`);
    console.log(`    picture:   results/heals/${h.key}.png\n`);
  }
}

const V2 = { LAB_RELEASE: 'v2' };
const commands = {
  shop1: () => spawnSync(process.execPath, ['server.js'], { stdio: 'inherit', env: { ...process.env, LAB_RELEASE: 'v1' } }),
  shop2: () => spawnSync(process.execPath, ['server.js'], { stdio: 'inherit', env: { ...process.env, LAB_RELEASE: 'v2' } }),
  record() {
    fs.rmSync('.lab', { recursive: true, force: true });
    process.exitCode = run({ LAB_RELEASE: 'v1', LAB_RECORD: '1' }).code;
    console.log('\nRecorded: .lab/healer-memory.json (for the healer) and .lab/healguard-baseline.json (for healguard).');
  },
  break() { process.exitCode = run(V2).code; },
  heal() { needRecord(); process.exitCode = run({ ...V2, LAB_HEAL: '1' }).code; printHeals(false); },
  judge() { needRecord(); process.exitCode = run({ ...V2, LAB_HEAL: '1', LAB_JUDGE: 'report' }).code; printHeals(true); },
  enforce() { needRecord(); process.exitCode = run({ ...V2, LAB_HEAL: '1', LAB_JUDGE: 'enforce' }).code; },
  strong() {
    needRecord();
    const one = run({ LAB_RELEASE: 'v1' }, './student');
    const two = run({ ...V2, LAB_HEAL: '1' }, './student');
    const ok = one.failed === 0 && one.passed === 6 && two.failed === 3 && two.passed === 3;
    console.log(`\nRelease 1: ${one.passed} passed, ${one.failed} failed (goal: 6 and 0)`);
    console.log(`Release 2, healed: ${two.passed} passed, ${two.failed} failed (goal: 3 and 3)`);
    console.log(ok ? 'Goal reached. Check that the three failures are the three wrong heals.' : 'Not there yet.');
    process.exitCode = ok ? 0 : 1;
  },
  effects() { needRecord(); process.exitCode = spawnSync(process.execPath, ['effects.js'], { stdio: 'inherit' }).status; },
  clean() { for (const d of ['.lab', 'results', 'test-results']) fs.rmSync(d, { recursive: true, force: true }); console.log('Clean.'); },
};
if (commands[command]) commands[command](); else console.log(HELP);
