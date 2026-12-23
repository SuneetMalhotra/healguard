// Writes a GitHub job summary (markdown) from `healguard audit-diff --json` output.
const fs = require('fs');
const [jsonPath] = process.argv.slice(2);
let findings = [];
try { findings = JSON.parse(fs.readFileSync(jsonPath, 'utf8')); } catch { findings = []; }
if (!Array.isArray(findings)) findings = findings.findings || [];
const esc = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/`/g, "'");
const count = (lvl) => findings.filter((f) => f.severity === lvl).length;
const out = ['### healguard: AI test-fix audit', ''];
if (findings.length === 0) {
  out.push('No findings: no test in this change was made to pass by checking less.');
} else {
  out.push(`${findings.length} findings (${count('high')} high, ${count('medium')} medium, ${count('low')} low).`, '');
  out.push('| File | Line | Severity | Rule | What changed |', '| --- | ---: | --- | --- | --- |');
  for (const f of findings) {
    out.push(`| ${esc(f.file)} | ${f.line ?? ''} | ${esc(f.severity)} | ${esc(f.rule)} | ${esc(f.message)} |`);
  }
}
out.push('', 'Rules: https://github.com/SuneetMalhotra/healguard/blob/main/docs/AUDIT.md', '');
process.stdout.write(out.join('\n'));
