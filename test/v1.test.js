// Pre-1.0 review: each test pins a way healguard could report "fine" without having checked.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawn, spawnSync } = require('child_process');
const { chromium } = require('playwright');
const { HealGuard, AnthropicClient, captureEffect, healAndVerify, llmProposer } = require('../dist');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'dist', 'audit-cli.js');
let browser, page;
before(async () => { browser = await chromium.launch(); page = await browser.newPage(); });
after(async () => { await browser.close(); });

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hg1-'));
const files = (dir) => ({ baselineFile: path.join(dir, 'b.json'), reportFile: path.join(dir, 'r.json') });
const record = async (html, sel) => { await page.setContent(html); return HealGuard.fingerprint(page.locator(sel).first()); };

test('an unreadable baseline stops the run instead of being re-recorded', () => {
  const o = files(tmp());
  fs.writeFileSync(o.baselineFile, '<<<<<<< HEAD\n{"save": {}}\n');
  assert.throws(() => new HealGuard({ ...o, mode: 'auto' }), /cannot read the baseline/);
  assert.match(fs.readFileSync(o.baselineFile, 'utf8'), /^<<<<<<< HEAD/);
});

test('a mistyped HEALGUARD_MODE is an error', () => {
  process.env.HEALGUARD_MODE = 'verfiy';
  try { assert.throws(() => new HealGuard(files(tmp())), /unknown mode "verfiy"/); } finally { delete process.env.HEALGUARD_MODE; }
});

test('parallel workers that finish together keep every recorded key', async () => {
  const o = files(tmp());
  const worker = `
    const { HealGuard } = require(${JSON.stringify(path.join(ROOT, 'dist'))});
    const [i, at] = process.argv.slice(1).map(Number);
    const g = new HealGuard({ baselineFile: ${JSON.stringify(o.baselineFile)}, reportFile: ${JSON.stringify(o.reportFile)} + i, mode: 'record' });
    g.check('k' + i, { evaluate: async () => ({ tag: 'button', name: 'n' + i }) }).then(() => { while (Date.now() < at); g.flush(); });`;
  const at = Date.now() + 1500;
  const codes = await Promise.all([...Array(8).keys()].map(i => new Promise(res =>
    spawn(process.execPath, ['-e', worker, String(i), String(at)], { stdio: 'inherit' }).on('close', res))));
  assert.deepEqual(codes, Array(8).fill(0));
  assert.equal(Object.keys(JSON.parse(fs.readFileSync(o.baselineFile, 'utf8'))).length, 8);
  assert.ok(!fs.existsSync(o.baselineFile + '.lock'));
});

const FILLER = '<p><a href="#">more</a></p>'.repeat(420);
const NEXT = '<h2>Tour</h2><div><button>Continue</button></div>';

test('on a page with more than maxCandidates elements the target is still found', async () => {
  const original = await record(NEXT, 'button');
  await page.setContent(FILLER + NEXT);
  const d = await healAndVerify(page, { key: 'k', original }, { ledgerFile: null });
  assert.equal(d.status, 'accepted', d.explanation);
});

test('a lookalike late on a long page still blocks the heal', async () => {
  const original = await record(NEXT, 'button');
  await page.setContent(NEXT + FILLER + '<div id="host"></div>');
  await page.evaluate(() => { document.getElementById('host').attachShadow({ mode: 'open' }).innerHTML = '<button>Continue</button>'; });
  const d = await healAndVerify(page, { key: 'k', original }, { ledgerFile: null });
  assert.equal(d.status, 'abstained', d.explanation);
});

test('when not every possible match could be checked, healguard abstains', async () => {
  const original = await record(NEXT, 'button');
  await page.setContent(NEXT + '<button>Other</button>'.repeat(5));
  const d = await healAndVerify(page, { key: 'k', original }, { ledgerFile: null, maxCandidates: 3 });
  assert.equal(d.status, 'abstained');
  assert.match(d.explanation, /3 more possible match/);
});

test('a healer that fails is reported, and is not taken for "nothing found"', async () => {
  const original = await record(NEXT, 'button');
  const broken = llmProposer({ name: 'broken', async complete() { throw new Error('HTTP 404 model retired'); } });
  const alone = await healAndVerify(page, { key: 'k', original }, { ledgerFile: null, proposers: [broken] });
  assert.equal(alone.status, 'abstained');
  assert.match(alone.explanation, /model retired/);
  assert.equal(alone.proposerErrors.length, 1);
});

test('AnthropicClient sends no temperature and reports what the server said', async (t) => {
  let body, reply = { status: 200, json: { stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: 'ok' }] } };
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    body = JSON.parse(init.body);
    return new Response(JSON.stringify(reply.json), { status: reply.status });
  });
  const c = new AnthropicClient('some-model', 'test-key');
  assert.equal(await c.complete('hi', { temperature: 0 }), 'ok');
  assert.ok(!('temperature' in body));
  reply = { status: 404, json: { error: { message: 'model: some-model' } } };
  await assert.rejects(c.complete('hi'), /HTTP 404.*model: some-model/);
  reply = { status: 200, json: { stop_reason: 'max_tokens', content: [] } };
  await assert.rejects(c.complete('hi'), /no complete answer/);
});

test('captureEffect fails when the page cannot be read, instead of reporting "no effect"', async () => {
  const p = await browser.newPage();
  p.evaluate = () => Promise.reject(new Error('page is gone'));
  await assert.rejects(captureEffect(p, async () => {}), /could not read the page before the action: page is gone/);
  await p.close();
});

test('audit-diff --git sees every test file, whatever the git settings', () => {
  const cwd = tmp();
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...a], { cwd });
  const write = (f, s) => { fs.mkdirSync(path.dirname(path.join(cwd, f)), { recursive: true }); fs.writeFileSync(path.join(cwd, f), s); };
  git('init', '-q');
  write('cypress/e2e/cart.cy.ts', `cy.get('#total').should('have.text', '$42');\n`);
  write('lib/checks.ts', `expect(total).toBe(42);\n`);
  git('add', '.'); git('commit', '-qm', 'before');
  write('cypress/e2e/cart.cy.ts', `cy.get('#total');\n`);
  write('lib/checks.ts', `\n`);
  git('commit', '-qam', 'after');
  git('config', 'diff.noprefix', 'true'); git('config', 'color.diff', 'always');
  const audit = (...a) => JSON.parse(spawnSync(process.execPath, [CLI, 'audit-diff', '--git', 'HEAD~1...HEAD', '--json', ...a], { cwd, encoding: 'utf8' }).stdout).map(f => f.file);
  assert.deepEqual(audit(), ['cypress/e2e/cart.cy.ts']);
  assert.deepEqual(audit('--all-files'), ['cypress/e2e/cart.cy.ts', 'lib/checks.ts']);
  // A range that git would read as an option is refused.
  assert.equal(spawnSync(process.execPath, [CLI, 'audit-diff', '--git', '--output=x'], { cwd }).status, 2);
});

test('the Action summary says so when the audit did not run', () => {
  const f = path.join(tmp(), 'healguard.json');
  const summary = (s) => { fs.writeFileSync(f, s); return execFileSync(process.execPath, [path.join(ROOT, 'action', 'summary.js'), f], { encoding: 'utf8' }); };
  assert.match(summary(''), /did not run/);
  assert.match(summary('[]'), /No findings/);
});

test('public entry points resolve by package name, old dist paths included', () => {
  for (const id of ['healguard', 'healguard/audit', 'healguard/effects', 'healguard/dist/audit', 'healguard/dist/effects', 'healguard/dist/compare.js', 'healguard/package.json']) {
    assert.ok(require(id), id);
  }
  assert.equal(execFileSync(process.execPath, [CLI, '--version'], { encoding: 'utf8' }).trim(), require('../package.json').version);
});
