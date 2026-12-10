import { existsSync, readFileSync } from 'fs';

/** Summarise a heal ledger (.healguard/heals.jsonl) for humans: what was accepted, what needs review. */
export function healsReport(file = '.healguard/heals.jsonl'): string {
  if (!existsSync(file)) return `no heal ledger at ${file}`;
  // Parallel workers append to one ledger; a torn or partial line must not hide every other decision.
  let bad = 0;
  const rows = readFileSync(file, 'utf8').split('\n').filter(l => l.trim()).flatMap(l => {
    try { return [JSON.parse(l)]; } catch { bad++; return []; }
  });
  const by = (s: string) => rows.filter(r => r.status === s);
  const out: string[] = [];
  out.push(`${rows.length} heal decisions: ${by('accepted').length} accepted, ${by('abstained').length} need review, ${by('rejected').length} rejected${bad ? ` (${bad} unreadable line${bad > 1 ? 's' : ''} skipped)` : ''}`);
  if (by('accepted').length) {
    out.push('', 'Accepted (update the test to the durable locator so it stops healing):');
    for (const r of by('accepted')) out.push(`  ${r.key}: ${r.oldSelector ?? '(old selector not recorded)'}  ->  ${r.suggestedLocator}`);
  }
  if (by('abstained').length) {
    out.push('', 'Needs a human (healguard would not pick between these):');
    for (const r of by('abstained')) out.push(`  ${r.key}: ${r.explanation}`);
  }
  if (by('rejected').length) {
    out.push('', 'Rejected (every candidate was a different element; the UI may have removed or changed this feature):');
    for (const r of by('rejected')) out.push(`  ${r.key}: ${r.explanation}`);
  }
  return out.join('\n');
}
