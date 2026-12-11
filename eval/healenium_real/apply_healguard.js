// Applies healguard's real compare() (dist/compare.js) to the fingerprints captured
// by Selenium before and after each Healenium heal.
// healguard decision: 'different' -> heal rejected (default mode);
// 'uncertain' -> reported in default mode, rejected with failOnUncertain (strict).
const fs = require('fs');
const hg = process.argv[2] || '/home/claude/healguard';
const { compare } = require(hg + '/dist/compare.js');
const version = require(hg + '/package.json').version;
const runs = JSON.parse(fs.readFileSync(__dirname + '/raw/healenium_run.json', 'utf8'));
const rows = runs.map(r => {
  const row = {
    id: r.id, expected: r.expected, healenium_healed: r.healed,
    healenium_score: r.hlm_healing_result ? r.hlm_healing_result[0].score : null,
    healenium_picked: r.after_fp ? `${r.after_fp.role} "${r.after_fp.name}"` : null,
    original: `${r.before_fp.role} "${r.before_fp.name}"`,
    picked_intended_element: !!r.picked_intended_element,
  };
  row.outcome = !r.healed ? (r.expected === 'fail' ? 'correctly not healed' : 'missed heal')
    : r.picked_intended_element ? 'correct heal'
    : r.expected === 'fail' ? 'healed a removed/changed target' : 'wrong element';
  if (r.healed) {
    const c = compare(r.before_fp, r.after_fp);
    row.healguard_verdict = c.verdict; row.healguard_reasons = c.reasons;
    row.healguard_default_blocks = c.verdict === 'different';
    row.healguard_strict_blocks = c.verdict !== 'same';
  }
  return row;
});
fs.writeFileSync(__dirname + '/raw/healguard_verdicts.json', JSON.stringify({ healguard_version: version, rows }, null, 2));
for (const r of rows) console.log([r.id, r.outcome, r.healenium_score?.toFixed(3), r.original, '->', r.healenium_picked, '|', r.healguard_verdict, '|', (r.healguard_reasons||[]).join('; ')].join(' '));
