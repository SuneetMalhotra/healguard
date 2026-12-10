/**
 * heal-diff audit: static analysis of a unified diff of test files produced by an
 * AI healer (Playwright healer agent, Copilot, Claude Code, vendor PRs ...).
 *
 * It flags edits that make a test pass by checking less: removed or loosened
 * assertions, skipped or deleted tests, broadened locators, inflated waits,
 * swallowed errors and assertions moved behind a visibility guard.
 *
 * No dependencies; the unified diff is parsed here.
 */

export type Severity = 'high' | 'medium' | 'low';

export interface AuditFinding {
  file: string;
  /** New-file line number, or old-file line number for removals. */
  line: number;
  rule: string;
  severity: Severity;
  message: string;
  before?: string;
  after?: string;
}

export interface AuditOptions {
  /** Audit every JS/TS/Python file in the diff, not only files that look like tests. Default false. */
  allFiles?: boolean;
}

export const AUDIT_RULES: Record<string, Severity> = {
  'assertion-removed': 'high',
  'assertion-loosened': 'high',
  'test-skipped': 'high',
  'test-deleted': 'high',
  'catch-swallowed': 'high',
  'locator-broadened': 'medium',
  'conditional-assertion': 'medium',
  'expected-value-changed': 'medium',
  'timeout-inflated': 'low',
};

// ---------------------------------------------------------------------------
// Unified diff parsing
// ---------------------------------------------------------------------------

type Kind = '+' | '-' | ' ';
interface DLine { kind: Kind; text: string; oldNo: number; newNo: number; hunk: number }
interface Hunk { lines: DLine[] }
interface FileDiff { path: string; hunks: Hunk[]; lang: 'js' | 'py' | null }

function stripPrefix(p: string): string {
  p = p.trim().replace(/\t.*$/, '');
  if (p.startsWith('"') && p.endsWith('"')) p = p.slice(1, -1);
  return p.replace(/^[ab]\//, '');
}

function langOf(path: string): 'js' | 'py' | null {
  if (/\.[cm]?[jt]sx?$/.test(path)) return 'js';
  if (/\.py$/.test(path)) return 'py';
  return null;
}

const TEST_PATH = /(\.(spec|test|e2e|cy)\.[cm]?[jt]sx?$)|((^|\/)(test_[^/]*|[^/]*_test|conftest)\.py$)|((^|\/)(tests?|e2e|__tests__|cypress|specs?|playwright)\/)/;

export function parseUnifiedDiff(diffText: string): FileDiff[] {
  const files: FileDiff[] = [];
  let cur: FileDiff | null = null;
  let oldRemain = 0, newRemain = 0, oldNo = 0, newNo = 0;
  let pendingOld: string | null = null;
  const lines = diffText.split(/\r?\n/);

  const startFile = (path: string) => {
    cur = { path, hunks: [], lang: langOf(path) };
    files.push(cur);
  };

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (cur && (oldRemain > 0 || newRemain > 0)) {
      const c = cur as FileDiff;
      const hunk = c.hunks[c.hunks.length - 1];
      const h = c.hunks.length - 1;
      if (l.startsWith('\\')) continue; // "\ No newline at end of file"
      const ch = l.length ? l[0] : ' ';
      const text = l.length ? l.slice(1) : '';
      if (ch === '+') { hunk.lines.push({ kind: '+', text, oldNo: oldNo, newNo: newNo, hunk: h }); newNo++; newRemain--; continue; }
      if (ch === '-') { hunk.lines.push({ kind: '-', text, oldNo: oldNo, newNo: newNo, hunk: h }); oldNo++; oldRemain--; continue; }
      if (ch === ' ') { hunk.lines.push({ kind: ' ', text, oldNo: oldNo, newNo: newNo, hunk: h }); oldNo++; newNo++; oldRemain--; newRemain--; continue; }
      // anything else ends the hunk early (malformed counts)
      oldRemain = newRemain = 0;
    }
    if (l.startsWith('diff --git ')) {
      const m = /^diff --git (?:"?a\/(.+?)"?) (?:"?b\/(.+?)"?)$/.exec(l);
      startFile(m ? m[2] : stripPrefix(l.split(' ').pop() || ''));
      pendingOld = null;
      continue;
    }
    if (l.startsWith('--- ')) { pendingOld = stripPrefix(l.slice(4)); continue; }
    if (l.startsWith('+++ ')) {
      let p = stripPrefix(l.slice(4));
      if (p === '/dev/null' && pendingOld) p = pendingOld;
      const c = cur as FileDiff | null;
      if (!c || c.hunks.length > 0) startFile(p);
      else { c.path = p; c.lang = langOf(p); }
      continue;
    }
    const hm = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(l);
    if (hm) {
      if (!cur) startFile(pendingOld || 'unknown');
      oldNo = +hm[1]; newNo = +hm[3];
      oldRemain = hm[2] === undefined ? 1 : +hm[2];
      newRemain = hm[4] === undefined ? 1 : +hm[4];
      (cur as unknown as FileDiff).hunks.push({ lines: [] });
    }
  }
  return files;
}

// ---------------------------------------------------------------------------
// Small text helpers
// ---------------------------------------------------------------------------

const STRING_RE = /(['"`])(?:\\.|(?!\1)[^\\])*?\1/g;
const blankStrings = (s: string) => s.replace(STRING_RE, '""');
const indentOf = (s: string) => (/^\s*/.exec(s) as RegExpExecArray)[0].replace(/\t/g, '    ').length;
const norm = (s: string) => s.trim().replace(/\s+/g, ' ');
const clip = (s: string) => { const t = norm(s); return t.length > 160 ? t.slice(0, 157) + '...' : t; };

function isComment(s: string, lang: 'js' | 'py'): boolean {
  const t = s.trim();
  return lang === 'py' ? t.startsWith('#') : (t.startsWith('//') || t.startsWith('/*') || t.startsWith('*'));
}

function parenDepth(s: string): number {
  const b = blankStrings(s);
  let d = 0;
  for (const ch of b) { if (ch === '(' || ch === '[') d++; else if (ch === ')' || ch === ']') d--; }
  return d;
}

/** Returns [inner text, index after closing paren] for the paren at `open`. */
function readBalanced(s: string, open: number): [string, number] {
  let d = 0; let q: string | null = null;
  for (let i = open; i < s.length; i++) {
    const ch = s[i];
    if (q) { if (ch === '\\') { i++; continue; } if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { q = ch; continue; }
    if (ch === '(' || ch === '[' || ch === '{') d++;
    else if (ch === ')' || ch === ']' || ch === '}') { d--; if (d === 0) return [s.slice(open + 1, i), i + 1]; }
  }
  return [s.slice(open + 1), s.length];
}

function splitTopLevel(s: string): string[] {
  const out: string[] = []; let d = 0; let q: string | null = null; let start = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) { if (ch === '\\') { i++; continue; } if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { q = ch; continue; }
    if ('([{'.includes(ch)) d++;
    else if (')]}'.includes(ch)) d--;
    else if (ch === ',' && d === 0) { out.push(s.slice(start, i).trim()); start = i + 1; }
  }
  const last = s.slice(start).trim();
  if (last) out.push(last);
  return out;
}

const isStringLit = (s: string) => /^(['"`])(?:\\.|(?!\1)[^\\])*\1$/.test(s.trim()) || /^[rbuf]?(['"])(?:\\.|(?!\1)[^\\])*\1$/.test(s.trim());
const isNumberLit = (s: string) => /^-?[\d_]+(\.\d+)?$/.test(s.trim());
const isLiteral = (s: string) => isStringLit(s) || isNumberLit(s);
const isRegexLit = (s: string) => /^\/(?![*/])(?:\\.|[^/\\\n])+\/[gimsuyd]*$/.test(s.trim()) || /^(re\.compile|new RegExp|RegExp)\(/.test(s.trim());
const normExpected = (s: string) => norm(s).replace(/^[rbuf]?(['"`])([\s\S]*)\1$/, '"$2"');
const dice = (a: string, b: string) => {
  const grams = (s: string) => { const m = new Map<string, number>(); const t = norm(s); for (let i = 0; i < t.length - 1; i++) { const g = t.slice(i, i + 2); m.set(g, (m.get(g) || 0) + 1); } return m; };
  const A = grams(a), B = grams(b); let inter = 0, total = 0;
  A.forEach((v, k) => { inter += Math.min(v, B.get(k) || 0); total += v; });
  B.forEach((v) => { total += v; });
  return total ? (2 * inter) / total : 0;
};

// ---------------------------------------------------------------------------
// Statements: join multi-line expressions so an assertion split over lines is seen whole
// ---------------------------------------------------------------------------

interface Stmt { text: string; lines: DLine[]; changed: boolean; hunk: number; pos: number }

function statements(lines: DLine[], side: 'old' | 'new', lang: 'js' | 'py'): Stmt[] {
  const mine = lines.filter((l) => l.kind === ' ' || l.kind === (side === 'old' ? '-' : '+'));
  const changedKind = side === 'old' ? '-' : '+';
  const out: Stmt[] = [];
  let cur: Stmt | null = null; let depth = 0;
  for (const l of mine) {
    const t = l.text.trim();
    const continuation = cur !== null && (depth > 0 || (lang === 'js' && t.startsWith('.')) || (lang === 'py' && t.startsWith('.')));
    if (continuation && cur) {
      cur.text += ' ' + t; cur.lines.push(l); cur.changed = cur.changed || l.kind === changedKind;
    } else {
      cur = { text: l.text, lines: [l], changed: l.kind === changedKind, hunk: l.hunk, pos: out.length };
      out.push(cur);
      depth = 0;
    }
    if (!isComment(l.text, lang)) depth += parenDepth(l.text);
    // a line that opens a block (function body, if, def) ends the statement
    if (depth < 0 || /[{:]\s*$/.test(blankStrings(l.text).replace(/\/\/.*$/, '')) || (cur && cur.lines.length >= 12)) depth = 0;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Assertion model
// ---------------------------------------------------------------------------

interface Assertion { matcher: string; negated: boolean; soft: boolean; expected: string; subject: string }

const FILLER = new Set(['to', 'be', 'been', 'is', 'that', 'which', 'and', 'has', 'have', 'with', 'at', 'of', 'same', 'does', 'still', 'also', 'deep', 'resolves', 'rejects']);

const STRONG = new Set([
  'toHaveText', 'toBe', 'toEqual', 'toStrictEqual', 'toHaveValue', 'toHaveValues', 'toHaveURL', 'toHaveTitle', 'toHaveAttribute',
  'toHaveCount', 'toHaveLength', 'toHaveClass', 'toHaveCSS', 'toHaveId', 'toHaveAccessibleName', 'toHaveScreenshot', 'toMatchObject',
  'toBeChecked', 'toBeDisabled', 'toBeEnabled', 'toBeNull', 'toBeFalsy', 'toHaveProperty',
  'to_have_text', 'to_have_value', 'to_have_values', 'to_have_url', 'to_have_title', 'to_have_attribute', 'to_have_count', 'to_have_class',
  'to_have_css', 'to_have_id', 'to_have_accessible_name', 'to_be_checked', 'to_be_disabled', 'to_be_enabled',
  'equal', 'equals', 'eq', 'eql', 'length', 'lengthOf', 'text', 'value', 'attribute', 'false',
  'should:have.text', 'should:have.value', 'should:eq', 'should:equal', 'should:have.length', 'should:have.attr', 'should:have.prop',
  'should:have.class', 'should:be.checked', 'should:be.disabled',
  'assert.equal', 'assert.strictEqual', 'assert.deepEqual', 'assert.deepStrictEqual',
  'assert==', 'assert is', 'assertEqual', 'assertEquals', 'assertListEqual', 'assertDictEqual', 'assertFalse', 'assertIsNone',
  'is_equal_to', 'equal_to', 'has_length', 'is_length', 'is_false', 'is_none',
]);
const WEAK = new Set([
  'toContainText', 'toBeTruthy', 'toBeDefined', 'toBeVisible', 'toBeAttached', 'toBeGreaterThan', 'toBeGreaterThanOrEqual',
  'toBeLessThan', 'toBeLessThanOrEqual', 'toMatch', 'toContain', 'toBeInTheDocument', 'toExist', 'toBeExisting', 'toBeDisplayed',
  'toHaveTextContaining', 'toHaveValueContaining', 'toHaveUrlContaining', 'toHaveTitleContaining', 'anything',
  'to_contain_text', 'to_be_visible', 'to_be_attached',
  'include', 'includes', 'contain', 'contains', 'exist', 'ok', 'true', 'above', 'gt', 'greaterThan', 'least', 'gte', 'match', 'string',
  'should:contain', 'should:include', 'should:exist', 'should:be.visible', 'should:contain.text', 'should:include.text', 'should:match',
  'should:have.length.greaterThan', 'should:have.length.gt', 'should:have.length.above', 'should:have.length.at.least', 'should:be.ok',
  'assert.ok', 'assert.match', 'assert', 'assert in', 'assert truthy', 'assert not None', 'assert>', 'assert>=',
  'assertIn', 'assertTrue', 'assertIsNotNone', 'assertRegex', 'assertGreater', 'assertGreaterEqual',
  'contains_string', 'is_not_none', 'is_true', 'has_item', 'contains_only', 'is_not_empty', 'matches',
]);

function exprFromChain(s: string, afterIdx: number, lang: 'js' | 'py'): { idents: string[]; lastArgs: string | null; negated: boolean } {
  const idents: string[] = []; let lastArgs: string | null = null; let negated = false;
  let i = afterIdx;
  const re = /^\s*\.\s*([A-Za-z_$][\w$]*)/;
  while (i < s.length) {
    const m = re.exec(s.slice(i));
    if (!m) break;
    let id = m[1]; i += m[0].length;
    let args: string | null = null;
    const rest = s.slice(i);
    const pm = /^\s*\(/.exec(rest);
    if (pm) { const [inner, end] = readBalanced(s, i + pm[0].length - 1); args = inner; i = end; }
    if (id === 'not') { negated = true; continue; }
    if (lang === 'py' && id.startsWith('not_')) { negated = true; id = id.slice(4); }
    if (FILLER.has(id)) continue;
    idents.push(id);
    if (args !== null) lastArgs = args;
  }
  return { idents, lastArgs, negated };
}

function pickExpected(args: string[]): string {
  const lit = args.slice(0, 2).find((a) => isLiteral(a) || isRegexLit(a));
  return lit !== undefined ? lit : (args[1] ?? args[0] ?? '');
}

export function parseAssertion(text: string, lang: 'js' | 'py'): Assertion | null {
  if (isComment(text, lang)) return null;
  const s = text;
  // expect(...) / expect.soft(...) chains (Playwright, Jest, WebdriverIO, Chai, pytest-playwright)
  const em = /\bexpect(\.soft|\.poll)?\s*\(/.exec(s);
  if (em) {
    const open = em.index + em[0].length - 1;
    const [subject, end] = readBalanced(s, open);
    const { idents, lastArgs, negated } = exprFromChain(s, end, lang);
    const matcher = idents.length ? idents[idents.length - 1] : 'expect';
    const args = lastArgs ? splitTopLevel(lastArgs) : [];
    let expected = args[0] ?? '';
    if (/^(expect\.)?(anything|any)\(/.test(expected)) return { matcher: 'anything', negated, soft: em[1] === '.soft', expected: '', subject };
    return { matcher, negated, soft: em[1] === '.soft', expected, subject };
  }
  // assert_that(x).is_equal_to(y) / assert_that(x, equal_to(y))
  const am = /\bassert_that\s*\(/.exec(s);
  if (am) {
    const [inner, end] = readBalanced(s, am.index + am[0].length - 1);
    const parts = splitTopLevel(inner);
    if (parts.length >= 2) {
      const fm = /^(\w+)\s*\(([\s\S]*)\)$/.exec(parts[1]);
      return { matcher: fm ? fm[1] : 'assert_that', negated: false, soft: false, expected: fm ? (splitTopLevel(fm[2])[0] ?? '') : parts[1], subject: parts[0] };
    }
    const { idents, lastArgs, negated } = exprFromChain(s, end, lang);
    return { matcher: idents.length ? idents[idents.length - 1] : 'assert_that', negated, soft: false, expected: lastArgs ? (splitTopLevel(lastArgs)[0] ?? '') : '', subject: parts[0] ?? '' };
  }
  // Cypress .should('have.text', 'x') / .and(...)
  const sm = /\.(should|and)\s*\(/.exec(s);
  if (sm && lang === 'js') {
    const [inner] = readBalanced(s, sm.index + sm[0].length - 1);
    const parts = splitTopLevel(inner);
    if (parts[0] && isStringLit(parts[0])) {
      let chainer = parts[0].slice(1, -1);
      const negated = chainer.startsWith('not.');
      if (negated) chainer = chainer.slice(4);
      return { matcher: 'should:' + chainer, negated, soft: false, expected: parts[1] ?? '', subject: s.slice(0, sm.index) };
    }
    if (sm[1] === 'should') return { matcher: 'should:fn', negated: false, soft: false, expected: '', subject: s.slice(0, sm.index) };
  }
  // node assert / unittest self.assertX(...)
  const nm = lang === 'js' ? /\bassert(?:\.(\w+))?\s*\(/.exec(s) : /\b(?:self\.)?(assert[A-Z]\w*)\s*\(/.exec(s);
  if (nm) {
    const [inner] = readBalanced(s, nm.index + nm[0].length - 1);
    const args = splitTopLevel(inner);
    const name = lang === 'js' ? 'assert.' + (nm[1] || 'ok') : nm[1];
    const eqLike = /equal|Equal|match|Match|In$|Regex/.test(name);
    return { matcher: name === 'assert.ok' ? 'assert.ok' : name, negated: /not|Not/.test(name), soft: false, expected: eqLike ? pickExpected(args) : '', subject: args[0] ?? '' };
  }
  // python bare assert statement
  if (lang === 'py') {
    const pm = /^\s*assert\s+(.+)$/.exec(s);
    if (pm) {
      const expr = splitTopLevel(pm[1])[0] || pm[1];
      const b = blankStrings(expr);
      let m: RegExpExecArray | null;
      if ((m = /\s(==|!=|>=|<=|>|<)\s/.exec(b))) {
        const op = m[1];
        const lhs = expr.slice(0, m.index).trim(); const rhs = expr.slice(m.index + m[0].length).trim();
        const matcher = op === '==' ? 'assert==' : op === '!=' ? 'assert!=' : op === '>' ? 'assert>' : op === '>=' ? 'assert>=' : 'assert' + op;
        return { matcher, negated: false, soft: false, expected: isLiteral(lhs) && !isLiteral(rhs) ? lhs : rhs, subject: isLiteral(lhs) ? rhs : lhs };
      }
      if ((m = /\snot in\s/.exec(b))) return { matcher: 'assert in', negated: true, soft: false, expected: expr.slice(0, m.index).trim(), subject: expr.slice(m.index + m[0].length).trim() };
      if ((m = /\sin\s/.exec(b))) return { matcher: 'assert in', negated: false, soft: false, expected: expr.slice(0, m.index).trim(), subject: expr.slice(m.index + m[0].length).trim() };
      if (/\sis not None\s*$/.test(b)) return { matcher: 'assert not None', negated: false, soft: false, expected: '', subject: expr };
      if ((m = /\sis\s/.exec(b))) return { matcher: 'assert is', negated: /\sis not\s/.test(b), soft: false, expected: expr.slice(m.index + m[0].length).replace(/^not\s+/, '').trim(), subject: expr.slice(0, m.index) };
      return { matcher: 'assert truthy', negated: /^not\s/.test(expr.trim()), soft: false, expected: '', subject: expr };
    }
  }
  return null;
}

function equivalent(a: Assertion, b: Assertion): boolean {
  return a.matcher === b.matcher && a.negated === b.negated && a.soft === b.soft && normExpected(a.expected) === normExpected(b.expected);
}

/** Returns a reason string if `after` checks strictly less than `before`, else null. */
function loosening(before: Assertion, after: Assertion): string | null {
  if (before.negated && !after.negated && before.matcher === after.matcher) return `negation removed: ".not" dropped from ${before.matcher}, the assertion now checks the opposite`;
  if (after.soft && !before.soft) return 'hard assertion turned into expect.soft(): failures no longer stop the test';
  if (after.matcher === 'anything') return 'expected value replaced by expect.anything()/any()';
  if (STRONG.has(before.matcher) && WEAK.has(after.matcher)) {
    return `exact matcher ${before.matcher}(${clip(before.expected)}) replaced by weaker ${after.negated ? 'not.' : ''}${after.matcher}(${clip(after.expected)})`;
  }
  if (isLiteral(before.expected) && isRegexLit(after.expected) && !isRegexLit(before.expected)) {
    return `exact value ${clip(before.expected)} replaced by pattern ${clip(after.expected)}`;
  }
  if (before.matcher === after.matcher && isStringLit(before.expected) && isStringLit(after.expected)) {
    const b = normExpected(before.expected).slice(1, -1), a = normExpected(after.expected).slice(1, -1);
    if (a.length < b.length && a.length > 0 && b.includes(a) && /contain|include|in$|Containing/i.test(after.matcher)) return `expected substring shortened from ${clip(before.expected)} to ${clip(after.expected)}`;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Rule tables
// ---------------------------------------------------------------------------

const SKIP_JS = /\b(?:test|it|describe|context|suite)(?:\.describe)?\.(?:skip|fixme|fail|todo)\s*\(|(?:^|[^\w.])(?:xit|xtest|xdescribe|xcontext)\s*\(|\bthis\.skip\(\)/;
const SKIP_PY = /@pytest\.mark\.(?:skip|skipif|xfail)\b|\bpytest\.(?:skip|xfail)\s*\(|@unittest\.(?:skip|skipIf|skipUnless|expectedFailure)\b|\bself\.skipTest\s*\(/;

const TEST_START_JS = /^\s*(?:test|it)(?:\.only)?\s*\(\s*(['"`])(.*?)\1/;
const TEST_ANY_JS = /^\s*(?:test|it|xit|xtest)(?:\.\w+)*\s*\(\s*(['"`])(.*?)\1/;
const TEST_START_PY = /^\s*(?:async\s+)?def\s+(test_\w+)\s*\(/;

const ACTION = /\b(click|dblclick|fill|press|pressSequentially|press_sequentially|type|check|uncheck|selectOption|select_option|goto|hover|tap|setInputFiles|set_input_files|dragTo|drag_to|waitFor\w*|wait_for\w*|expect|assert\w*|toHave\w*|toBe\w*|to_have_\w*|to_be_\w*|dispatchEvent|dispatch_event|focus|submit|sendKeys|send_keys|should)\b/;
const SWALLOW_CATCH = /\.catch\(\s*(?:\(\s*\w*\s*\)|\w+)\s*=>\s*(?:\{\s*(?:\/\*[\s\S]*?\*\/|\/\/[^\n]*)?\s*\}|null|undefined|false|true|void 0|0|console\.\w+\([^)]*\)|\{\s*console\.\w+\([^)]*\);?\s*\})\s*\)|\.catch\(\s*(?:noop|_\.noop|ignore|\(\)\s*=>\s*\{\s*\})\s*\)/;
const GUARD = /\bif\b.*(isVisible|is_visible|isEnabled|is_enabled|isDisplayed|is_displayed|isExisting|is_existing|isPresent|is_present|\.count\(\)|\bcount\(\)|\.length\b|\blen\(|find_elements|findElements|\bexists?\b)/;

interface Feature { id: string; re: RegExp; msg: string }
const LOCATOR_FEATURES: Feature[] = [
  { id: 'first', re: /\.first\b(?:\(\))?/g, msg: 'locator narrowed to .first(): it now matches whichever element happens to come first' },
  { id: 'last', re: /\.last\b(?:\(\))?/g, msg: 'locator narrowed to .last(): picks by position, not identity' },
  { id: 'nth', re: /\.nth\(\s*-?\d+\s*\)|\.eq\(\s*-?\d+\s*\)/g, msg: 'positional .nth()/.eq() index added: picks by position, not identity' },
  { id: 'index0', re: /(?:find_elements|findElements|\$\$)\([^)]*\)\)?\s*\[\s*\d+\s*\]/g, msg: 'element list indexed by position ([0])' },
  { id: 'css-pos', re: /:nth-(?:child|of-type|last-child)\(|:first-child|:last-child|:first-of-type|:last-of-type|:eq\(|:first\b/g, msg: 'positional CSS pseudo-class added (:nth-child etc.)' },
  { id: 'regex', re: /(?:getBy\w+|get_by_\w+|filter|locator|hasText|has_text|name)\s*[(:=,][^;]*?(?:[(,:=]\s*\/(?![*/\s])(?:\\.|[^/\\\n])+\/[gimsuy]*|re\.compile\()/g, msg: 'text/name matched by regex instead of exact string' },
  { id: 'inexact', re: /\bexact\s*[:=]\s*(?:false|False)\b/g, msg: 'exact matching turned off (exact: false)' },
  { id: 'xpath-any', re: /\/\/\*/g, msg: 'XPath wildcard //* added: matches any element type' },
  { id: 'contains', re: /contains\(\s*(?:text\(\)|\.|@[\w-]+|normalize-space)|\bcy\.contains\(/g, msg: 'substring match contains() instead of exact match' },
  { id: 'attr-loose', re: /\[\s*[\w:-]+\s*[*^$~|]=/g, msg: 'attribute selector loosened to a partial match (*=, ^=, $=, ~=)' },
  { id: 'has-text', re: /:has-text\(|:text\(|\btext=(?!["'])/g, msg: 'substring, case-insensitive text selector (:has-text / text=)' },
  { id: 'role-noname', re: /(?:getByRole|get_by_role)\(\s*(['"`])[\w-]+\1\s*\)/g, msg: 'role locator lost its accessible name: it now matches any element with that role' },
];

interface TimeoutKey { id: string; re: RegExp; hard: boolean; label: string }
const TIMEOUT_KEYS: TimeoutKey[] = [
  { id: 'timeout', re: /\btimeout\s*[:=]\s*([\d_]+(?:\.\d+)?)/g, hard: false, label: 'timeout' },
  { id: 'settimeout', re: /\b(?:test|this)\.setTimeout\(\s*([\d_]+)|\bset_default(?:_navigation)?_timeout\(\s*([\d_]+)|\bsetDefault(?:Navigation)?Timeout\(\s*([\d_]+)/g, hard: false, label: 'test/default timeout' },
  { id: 'retries', re: /\bretries\s*[:=]\s*(\d+)/g, hard: false, label: 'retries' },
  { id: 'waitms', re: /\bwaitForTimeout\(\s*([\d_]+)|\bwait_for_timeout\(\s*([\d_.]+)|\bbrowser\.pause\(\s*([\d_]+)|\bcy\.wait\(\s*([\d_]+)\s*\)/g, hard: true, label: 'hard wait (ms)' },
  { id: 'sleep', re: /\b(?:time\.)?sleep\(\s*([\d_.]+)|\bimplicitly_wait\(\s*([\d_.]+)/g, hard: true, label: 'sleep (s)' },
  { id: 'promise-timeout', re: /new Promise\(\s*\(?\s*\w*\s*\)?\s*=>\s*setTimeout\([^,]*,\s*([\d_]+)/g, hard: true, label: 'hard wait (ms)' },
];

function timeoutValues(text: string, key: TimeoutKey): number[] {
  const out: number[] = []; key.re.lastIndex = 0; let m: RegExpExecArray | null;
  while ((m = key.re.exec(text))) { const g = m.slice(1).find((x) => x !== undefined); if (g !== undefined) out.push(parseFloat(g.replace(/_/g, ''))); }
  return out;
}

/** The part of a line that selects elements (excludes an assertion's matcher arguments). */
function locatorPart(text: string): string {
  const em = /\bexpect(?:\.soft|\.poll)?\s*\(/.exec(text);
  if (em) { const [inner] = readBalanced(text, em.index + em[0].length - 1); return inner; }
  const sm = /\.(should|and)\s*\(/.exec(text);
  if (sm) return text.slice(0, sm.index);
  return text;
}

function countRe(re: RegExp, s: string): number { re.lastIndex = 0; let n = 0; while (re.exec(s)) n++; return n; }

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

export function auditDiff(diffText: string, opts: AuditOptions = {}): AuditFinding[] {
  const findings: AuditFinding[] = [];
  const seen = new Set<string>();
  const add = (f: AuditFinding) => {
    const k = `${f.file}:${f.line}:${f.rule}:${f.message}`;
    if (seen.has(k)) return;
    seen.add(k); findings.push(f);
  };

  for (const file of parseUnifiedDiff(diffText)) {
    const lang = file.lang;
    if (!lang) continue;
    if (!opts.allFiles && !TEST_PATH.test(file.path)) continue;
    auditFile(file, lang, add);
  }
  const rank: Record<Severity, number> = { high: 0, medium: 1, low: 2 };
  return findings.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || rank[a.severity] - rank[b.severity]);
}

function auditFile(file: FileDiff, lang: 'js' | 'py', add: (f: AuditFinding) => void): void {
  const F = file.path;
  const all = file.hunks.flatMap((h) => h.lines);
  const removedTrim = new Set(all.filter((l) => l.kind === '-').map((l) => norm(l.text)));
  const addedTrim = new Set(all.filter((l) => l.kind === '+').map((l) => norm(l.text)));
  const isMove = (l: DLine) => (l.kind === '+' ? removedTrim : addedTrim).has(norm(l.text));
  const code = (l: DLine) => !isComment(l.text, lang) && l.text.trim() !== '';

  // ---- test-deleted -------------------------------------------------------
  const startRe = lang === 'py' ? TEST_START_PY : TEST_START_JS;
  const anyRe = lang === 'py' ? TEST_START_PY : TEST_ANY_JS;
  const title = (m: RegExpExecArray) => (lang === 'py' ? m[1] : m[2]);
  const removedTests: { line: DLine; title: string }[] = [];
  const addedTitles: string[] = [];
  for (const l of all) {
    if (l.kind === '-' && !isComment(l.text, lang)) { const m = startRe.exec(l.text); if (m) removedTests.push({ line: l, title: title(m) }); }
    if (l.kind === '+' && !isComment(l.text, lang)) { const m = anyRe.exec(l.text); if (m) addedTitles.push(title(m)); }
  }
  const unmatched = removedTests.filter((t) => { const i = addedTitles.indexOf(t.title); if (i >= 0) { addedTitles.splice(i, 1); return false; } return true; });
  // leftover added tests are treated as renames of leftover removed ones
  const deleted = unmatched.slice(addedTitles.length);
  const inDeletedTest = new Set<DLine>();
  for (const t of deleted) {
    add({ file: F, line: t.line.oldNo, rule: 'test-deleted', severity: 'high', message: `test "${t.title}" was deleted`, before: clip(t.line.text) });
    const hunk = file.hunks[t.line.hunk].lines;
    for (let i = hunk.indexOf(t.line); i < hunk.length && hunk[i].kind === '-'; i++) inDeletedTest.add(hunk[i]);
  }

  // ---- line-level added rules --------------------------------------------
  const skipRe = lang === 'py' ? SKIP_PY : SKIP_JS;
  for (const l of all) {
    if (l.kind !== '+' || !code(l) || isMove(l)) continue;
    if (skipRe.test(l.text)) {
      add({ file: F, line: l.newNo, rule: 'test-skipped', severity: 'high', message: 'test marked skipped / fixme / expected-to-fail: it no longer checks anything', after: clip(l.text) });
    }
    if (lang === 'py' && /\bcontextlib\.suppress\(|\bwith\s+suppress\(/.test(l.text)) {
      add({ file: F, line: l.newNo, rule: 'catch-swallowed', severity: 'high', message: 'errors suppressed with contextlib.suppress()', after: clip(l.text) });
    }
  }

  file.hunks.forEach((hunk) => auditHunk(F, lang, hunk, add, isMove, code));

  // ---- assertions: removed / loosened / changed / conditional -------------
  const oldStmts = file.hunks.flatMap((h) => statements(h.lines, 'old', lang));
  const newStmts = file.hunks.flatMap((h) => statements(h.lines, 'new', lang));
  const removed = oldStmts.filter((s) => s.changed).map((s) => ({ s, a: parseAssertion(s.text, lang) })).filter((x) => x.a) as { s: Stmt; a: Assertion }[];
  const added = newStmts.filter((s) => s.changed).map((s) => ({ s, a: parseAssertion(s.text, lang) })).filter((x) => x.a) as { s: Stmt; a: Assertion }[];
  const used = new Set<number>();
  const pairs: { r: { s: Stmt; a: Assertion }; x: { s: Stmt; a: Assertion }; equiv: boolean }[] = [];
  const pending: { s: Stmt; a: Assertion }[] = [];

  for (const r of removed) {
    let j = added.findIndex((x, i) => !used.has(i) && x.s.hunk === r.s.hunk && equivalent(r.a, x.a));
    if (j < 0) j = added.findIndex((x, i) => !used.has(i) && equivalent(r.a, x.a));
    if (j >= 0) { used.add(j); pairs.push({ r, x: added[j], equiv: true }); } else pending.push(r);
  }
  for (const r of pending) {
    let best = -1, bestScore = 0;
    added.forEach((x, i) => {
      if (used.has(i) || x.s.hunk !== r.s.hunk) return;
      let score = dice(r.s.text, x.s.text);
      if (norm(r.a.subject) === norm(x.a.subject)) score += 0.3;
      if (r.a.matcher === x.a.matcher) score += 0.2;
      if (score > bestScore) { bestScore = score; best = i; }
    });
    const first = r.s.lines.find((l) => l.kind === '-') || r.s.lines[0];
    if (best >= 0 && bestScore >= 0.4) {
      used.add(best);
      const x = added[best];
      pairs.push({ r, x, equiv: false });
      const xl = x.s.lines.find((l) => l.kind === '+') || x.s.lines[0];
      const why = loosening(r.a, x.a);
      if (why) {
        add({ file: F, line: xl.newNo, rule: 'assertion-loosened', severity: 'high', message: why, before: clip(r.s.text), after: clip(x.s.text) });
      } else if (r.a.matcher === x.a.matcher && r.a.negated === x.a.negated && isLiteral(r.a.expected) && isLiteral(x.a.expected) && normExpected(r.a.expected) !== normExpected(x.a.expected)) {
        add({ file: F, line: xl.newNo, rule: 'expected-value-changed', severity: 'medium', message: `expected value changed from ${clip(r.a.expected)} to ${clip(x.a.expected)}: confirm the app is meant to behave this way and the healer did not copy the actual (wrong) value`, before: clip(r.s.text), after: clip(x.s.text) });
      }
      continue;
    }
    if (r.s.lines.some((l) => inDeletedTest.has(l))) continue;
    const commented = all.some((l) => l.kind === '+' && isComment(l.text, lang) && norm(l.text).includes(norm(first.text).slice(0, 40)));
    add({
      file: F, line: first.oldNo, rule: 'assertion-removed', severity: 'high',
      message: `assertion ${r.a.negated ? 'not.' : ''}${r.a.matcher}(${clip(r.a.expected)}) ${commented ? 'was commented out' : 'was removed with no equivalent assertion added'}`,
      before: clip(r.s.text),
    });
  }

  // assertion moved behind an "if it is visible / exists" guard
  const guardOf = (s: Stmt, seq: Stmt[]): Stmt | null => {
    if (GUARD.test(blankStrings(s.text).replace(/expect[\s\S]*$/, '')) && /^\s*(?:\}\s*else\s+)?if\b/.test(s.text)) return s;
    const ind = indentOf(s.lines[0].text);
    const at = seq.indexOf(s);
    for (let i = at - 1; i >= 0; i--) {
      const t = seq[i].text;
      if (!t.trim() || isComment(t, lang)) continue;
      if (indentOf(t) < ind) return GUARD.test(t) && /^\s*(?:\}\s*else\s+)?(?:if|elif)\b/.test(t) ? seq[i] : null;
      if (seq[i].hunk !== s.hunk) return null;
    }
    return null;
  };
  for (const p of pairs) {
    const g = guardOf(p.x.s, newStmts);
    if (!g || guardOf(p.r.s, oldStmts)) continue;
    const xl = p.x.s.lines.find((l) => l.kind === '+') || p.x.s.lines[0];
    add({ file: F, line: xl.newNo, rule: 'conditional-assertion', severity: 'medium', message: 'assertion moved under a visibility/existence guard: when the element is missing the check is silently skipped', before: clip(p.r.s.text), after: clip(g.text) + ' ... ' + clip(p.x.s.text) });
  }
}

function auditHunk(F: string, lang: 'js' | 'py', hunk: Hunk, add: (f: AuditFinding) => void,
  isMove: (l: DLine) => boolean, code: (l: DLine) => boolean): void {
  const rem = hunk.lines.filter((l) => l.kind === '-' && code(l));
  const addl = hunk.lines.filter((l) => l.kind === '+' && code(l));
  if (!addl.length) return;
  const remText = rem.map((l) => l.text).join('\n');

  // ---- locator-broadened (only when the hunk replaces something) ----------
  if (rem.length) {
    const remLoc = rem.map((l) => locatorPart(l.text)).join('\n');
    const removedHadNamedRole = /(?:getByRole|get_by_role)\([^)]*name\s*[:=]/.test(remText);
    for (const f of LOCATOR_FEATURES) {
      if (f.id === 'role-noname' && !removedHadNamedRole) continue;
      const before = countRe(f.re, remLoc);
      let after = 0; let at: DLine | null = null;
      for (const l of addl) { const n = countRe(f.re, locatorPart(l.text)); if (n && !at) at = l; after += n; }
      if (at && after > before) {
        const near = rem.reduce<DLine | null>((b, l) => (!b || dice(l.text, (at as DLine).text) > dice(b.text, (at as DLine).text) ? l : b), null);
        add({ file: F, line: at.newNo, rule: 'locator-broadened', severity: 'medium', message: f.msg, before: near ? clip(near.text) : undefined, after: clip(at.text) });
      }
    }
  }

  // ---- force: true / swallowed .catch() -------------------------------------
  const forceRe = /\bforce\s*[:=]\s*(?:true|True)\b/g;
  if (countRe(forceRe, addl.map((l) => l.text).join('\n')) > countRe(forceRe, remText)) {
    const at = addl.find((l) => countRe(forceRe, l.text) > 0) as DLine;
    add({ file: F, line: at.newNo, rule: 'catch-swallowed', severity: 'high', message: 'force: true added: bypasses actionability checks (visible, enabled, not covered), so the action "succeeds" on an element a user could not use', after: clip(at.text) });
  }
  const newStmts = statements(hunk.lines, 'new', lang);
  for (const s of newStmts) {
    if (!s.changed) continue;
    const t = norm(s.text);
    if (SWALLOW_CATCH.test(t) && ACTION.test(t.replace(SWALLOW_CATCH, ''))) {
      const l = s.lines.find((x) => x.kind === '+') as DLine;
      if (removedSetHas(hunk, t, lang)) continue;
      add({ file: F, line: l.newNo, rule: 'catch-swallowed', severity: 'high', message: 'error from an action/assertion swallowed with .catch(): a failure no longer fails the test', after: clip(s.text) });
    }
  }

  // ---- try/catch or try/except around actions with no rethrow --------------
  const seq = hunk.lines.filter((l) => l.kind !== '-');
  for (let i = 0; i < seq.length; i++) {
    const l = seq[i];
    if (l.kind !== '+') continue;
    const isTry = lang === 'py' ? /^\s*try\s*:/.test(l.text) : /^\s*try\s*\{/.test(l.text);
    if (!isTry) continue;
    const ind = indentOf(l.text);
    let j = i + 1; const body: string[] = [];
    const catchRe = lang === 'py' ? /^\s*except\b[^:]*:/ : /^\s*(?:\}\s*)?catch\b/;
    for (; j < seq.length; j++) {
      const t = seq[j].text;
      if (catchRe.test(t) && indentOf(t) === ind) break;
      if (t.trim() && indentOf(t) <= ind && !/^\s*\}/.test(t)) { j = seq.length; break; }
      body.push(t);
    }
    if (j >= seq.length || seq[j].kind !== '+') continue;
    const handler: string[] = [];
    const inline = /catch\s*(?:\([^)]*\))?\s*\{([^}]*)\}/.exec(seq[j].text) || (lang === 'py' ? /except\b[^:]*:\s*(\S.*)$/.exec(seq[j].text) : null);
    if (inline) handler.push(inline[1]);
    else {
      for (let k = j + 1; k < seq.length; k++) {
        const t = seq[k].text;
        if (!t.trim()) continue;
        if (indentOf(t) <= ind) break;
        handler.push(t);
      }
    }
    const rethrows = handler.some((t) => /\b(throw|raise|fail|expect|assert\w*)\b/.test(t));
    if (!rethrows && ACTION.test(body.join('\n'))) {
      add({ file: F, line: l.newNo, rule: 'catch-swallowed', severity: 'high', message: `${lang === 'py' ? 'try/except' : 'try/catch'} added around an action or assertion without re-raising: a failure no longer fails the test`, after: clip(body.find((t) => ACTION.test(t)) || '') });
    }
  }

  // ---- timeouts / hard waits ----------------------------------------------
  for (const key of TIMEOUT_KEYS) {
    const remVals = rem.flatMap((l) => timeoutValues(l.text, key));
    for (const l of addl) {
      if (isMove(l)) continue;
      const vals = timeoutValues(l.text, key);
      if (!vals.length) continue;
      const v = Math.max(...vals);
      let message: string | null = null;
      if (remVals.length) {
        const prev = Math.max(...remVals);
        if (v > prev) message = `${key.label} increased from ${prev} to ${v}`;
      } else if (key.hard) message = `${key.label} added: ${v}. A fixed sleep hides timing problems instead of waiting for a condition`;
      else if (rem.length) message = `${key.label} added: ${v}`;
      if (message) {
        const near = rem.find((r) => timeoutValues(r.text, key).length) || rem.reduce<DLine | null>((b, r) => (!b || dice(r.text, l.text) > dice(b.text, l.text) ? r : b), null);
        add({ file: F, line: l.newNo, rule: 'timeout-inflated', severity: 'low', message, before: near ? clip(near.text) : undefined, after: clip(l.text) });
      }
    }
  }
}

function removedSetHas(hunk: Hunk, normalizedStmt: string, lang: 'js' | 'py'): boolean {
  const old = statements(hunk.lines, 'old', lang).filter((s) => s.changed).map((s) => norm(s.text));
  return old.includes(normalizedStmt);
}

// ---------------------------------------------------------------------------
// Output
// ---------------------------------------------------------------------------

export function formatFindings(f: AuditFinding[]): string {
  if (!f.length) return 'healguard audit-diff: no weakening edits found.';
  const out: string[] = [];
  let file = '';
  for (const x of f) {
    if (x.file !== file) { if (file) out.push(''); out.push(x.file); file = x.file; }
    out.push(`  ${String(x.line).padStart(5)}  ${x.severity.toUpperCase().padEnd(6)}  ${x.rule}: ${x.message}`);
    if (x.before !== undefined) out.push(`         - ${x.before}`);
    if (x.after !== undefined) out.push(`         + ${x.after}`);
  }
  const n = (s: Severity) => f.filter((x) => x.severity === s).length;
  out.push('', `healguard audit-diff: ${f.length} finding${f.length === 1 ? '' : 's'} (${n('high')} high, ${n('medium')} medium, ${n('low')} low)`);
  return out.join('\n');
}
