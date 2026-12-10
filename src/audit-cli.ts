#!/usr/bin/env node
/**
 * healguard audit-diff [file|-] [--git <range>] [--fail-on medium|high|none] [--json] [--all-files]
 */
import { readFileSync } from 'fs';
import { execFileSync } from 'child_process';
import { auditDiff, formatFindings, AuditFinding } from './audit';
import { healsReport } from './heals-report';

const USAGE = `usage: healguard audit-diff [file|-] [options]
       healguard heals [ledger.jsonl]   summarise heal decisions (default .healguard/heals.jsonl)

Audit a unified diff of test files written by an AI healer for edits that make
tests pass by checking less (removed/loosened assertions, skipped tests, ...).

  file | -              read the diff from a file, or from stdin ("-" or no argument)
  --git <range>          run: git diff <range> -- '*.spec.*' '*.test.*' 'test_*.py' '*_test.py'
  --fail-on <level>      exit 1 when a finding at or above this level exists: high (default), medium, low, none
  --json                 print findings as JSON
  --all-files            audit every JS/TS/Python file in the diff, not only test files
  -h, --help             show this help`;

function readStdin(): string {
  try { return readFileSync(0, 'utf8'); } catch { return ''; }
}

export function main(argv: string[]): number {
  const args = argv.slice();
  if (!args.length || args[0] === '-h' || args[0] === '--help') { console.log(USAGE); return args.length ? 0 : 2; }
  if (args[0] === 'heals') { console.log(healsReport(args[1])); return 0; }
  if (args[0] !== 'audit-diff') { console.error(`healguard: unknown command "${args[0]}"\n\n${USAGE}`); return 2; }
  args.shift();

  let input: string | null = null; let range: string | null = null; let failOn = 'high'; let json = false; let allFiles = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-h' || a === '--help') { console.log(USAGE); return 0; }
    else if (a === '--git') { range = args[++i] ?? null; if (!range) { console.error('healguard: --git needs a range, e.g. main...HEAD'); return 2; } }
    else if (a === '--fail-on') { failOn = args[++i] ?? ''; if (!['high', 'medium', 'low', 'none'].includes(failOn)) { console.error('healguard: --fail-on must be high, medium, low or none'); return 2; } }
    else if (a === '--json') json = true;
    else if (a === '--all-files') allFiles = true;
    else if (a.startsWith('--') ) { console.error(`healguard: unknown option ${a}`); return 2; }
    else input = a;
  }

  let diff: string;
  try {
    if (range) {
      diff = execFileSync('git', ['diff', range, '--', '*.spec.*', '*.test.*', 'test_*.py', '*/test_*.py', '*_test.py'], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
    } else if (input && input !== '-') {
      diff = readFileSync(input, 'utf8');
    } else {
      if (process.stdin.isTTY) { console.log(USAGE); return 2; }
      diff = readStdin();
    }
  } catch (e) {
    console.error(`healguard: ${(e as Error).message}`);
    return 2;
  }

  const findings: AuditFinding[] = auditDiff(diff, { allFiles });
  console.log(json ? JSON.stringify(findings, null, 2) : formatFindings(findings));
  const levels = failOn === 'none' ? [] : failOn === 'low' ? ['high', 'medium', 'low'] : failOn === 'medium' ? ['high', 'medium'] : ['high'];
  return findings.some((f) => levels.includes(f.severity)) ? 1 : 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
