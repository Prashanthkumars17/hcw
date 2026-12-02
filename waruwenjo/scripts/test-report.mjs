#!/usr/bin/env node
/**
 * Runs every website spec file on its own (headless Chrome) and writes a proof-of-run report:
 *   test-reports/website-test-report.md   (for people)
 *   test-reports/website-test-report.json (for tools / other AIs)
 *
 * Run from waruwenjo/:   node scripts/test-report.mjs
 * It then runs the whole suite once more, so the report also holds the full-suite result and exit code.
 * Needs no database. Exit code 0 only when every spec passed (skipped tests are listed, not hidden).
 *
 * A report is a snapshot: it says what the code did at the commit and time written inside it.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const appDir = path.join(root, 'src', 'app');
const outDir = path.join(root, 'test-reports');
const COMMAND = 'npx ng test --watch=false --browsers=ChromeHeadless --no-progress';

const strip = (s) => s.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');
const sh = (cmd, args, opts = {}) => spawnSync(cmd, args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28, ...opts });
const line = (cmd, args) => (sh(cmd, args).stdout || '').trim().split('\n')[0] || 'unknown';

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) yield* walk(full);
    else if (name.endsWith('.spec.ts')) yield full;
  }
}

/** Reads Karma's last "Executed N of M (skipped S) (F FAILED)" line and the names of failed tests. */
function parse(output) {
  const text = strip(output);
  const execs = [...text.matchAll(/Executed (\d+) of (\d+)(?: \((?:skipped (\d+))?(?:,? ?(\d+) FAILED)?\))?/g)];
  const last = execs[execs.length - 1];
  const executed = last ? Number(last[1]) : 0;
  const total = last ? Number(last[2]) : 0;
  const skipped = last && last[3] ? Number(last[3]) : 0;
  const failed = last && last[4] ? Number(last[4]) : 0;
  const failedNames = [...new Set([...text.matchAll(/^Chrome Headless [^)]*\) (.+?) FAILED$/gm)].map((m) => m[1]))];
  const compileError = /\[ERROR\]|error TS\d+/.test(text) && executed === 0;
  return { executed, total, skipped, failed, passed: Math.max(0, executed - failed), failedNames, compileError };
}

const specs = [...walk(appDir)].sort();
const rows = [];
for (const file of specs) {
  const rel = path.relative(root, file).split(path.sep).join('/');
  process.stdout.write(`running ${rel} ... `);
  const r = sh('npx', ['ng', 'test', '--watch=false', '--browsers=ChromeHeadless', '--no-progress', '--include', rel], { timeout: 900_000 });
  const res = parse((r.stdout || '') + (r.stderr || ''));
  const ok = r.status === 0 && !res.compileError;
  rows.push({ file: rel, exitCode: r.status, ok, ...res });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${res.passed} passed, ${res.failed} failed, ${res.skipped} skipped`);
}

process.stdout.write('running the whole suite ... ');
const all = sh('npx', ['ng', 'test', '--watch=false', '--browsers=ChromeHeadless', '--no-progress'], { timeout: 1_500_000 });
const full = parse((all.stdout || '') + (all.stderr || ''));
const fullOk = all.status === 0 && !full.compileError;
console.log(`${fullOk ? 'PASS' : 'FAIL'}  ${full.passed} passed, ${full.failed} failed, ${full.skipped} skipped`);

const when = new Date().toISOString();
const meta = {
  generatedAt: when,
  gitCommit: line('git', ['rev-parse', '--short', 'HEAD']),
  uncommittedChanges: (sh('git', ['status', '--porcelain']).stdout || '').trim() !== '',
  node: process.version,
  angularCli: line('npx', ['ng', 'version']).includes('Angular CLI') ? line('npx', ['ng', 'version']) : (sh('npx', ['ng', 'version']).stdout.match(/Angular CLI: ([\d.]+)/) || [])[0] || 'unknown',
  browser: line('google-chrome', ['--version']),
  command: COMMAND,
};
const totals = rows.reduce((t, r) => ({ files: t.files + 1, passed: t.passed + r.passed, failed: t.failed + r.failed, skipped: t.skipped + r.skipped, filesFailing: t.filesFailing + (r.ok ? 0 : 1) }), { files: 0, passed: 0, failed: 0, skipped: 0, filesFailing: 0 });

mkdirSync(outDir, { recursive: true });
writeFileSync(path.join(outDir, 'website-test-report.json'), JSON.stringify({ meta, fullSuite: { exitCode: all.status, ok: fullOk, ...full }, totals, files: rows }, null, 2) + '\n');

const md = [];
md.push('# Website test report', '');
md.push(`**Result: ${fullOk && !totals.filesFailing ? 'ALL PASSED' : 'FAILURES PRESENT'}**  `);
md.push(`Whole suite: ${full.passed} passed, ${full.failed} failed, ${full.skipped} skipped (exit code ${all.status}).`, '');
md.push('| | |', '|---|---|');
md.push(`| Written | ${when} |`, `| Code version | commit \`${meta.gitCommit}\`${meta.uncommittedChanges ? ' plus uncommitted changes' : ''} |`);
md.push(`| Browser | ${meta.browser} |`, `| Node | ${meta.node} |`, `| Command | \`${meta.command}\` (each file also run alone with \`--include <file>\`) |`, '');
md.push('This is a snapshot of one run. Re-run `node scripts/test-report.mjs` (from `waruwenjo/`) to refresh it; a result is only proof for the commit and time above.', '');
md.push('## Per spec file', '', '| Spec file | Result | Passed | Failed | Skipped |', '|---|---|---|---|---|');
for (const r of rows) md.push(`| \`${r.file.replace('src/app/', '')}\` | ${r.ok ? 'PASS' : 'FAIL'} | ${r.passed} | ${r.failed} | ${r.skipped} |`);
md.push(`| **Total (${totals.files} files)** | **${totals.filesFailing ? totals.filesFailing + ' failing' : 'PASS'}** | **${totals.passed}** | **${totals.failed}** | **${totals.skipped}** |`, '');
const failing = rows.filter((r) => !r.ok);
if (failing.length) {
  md.push('## Failing', '');
  for (const r of failing) md.push(`- \`${r.file}\`${r.compileError ? ' (does not compile)' : ''}: ${r.failedNames.join('; ') || 'see run output'}`);
  md.push('');
}
md.push('## Not covered by this report', '', 'Pages and components with **no spec file** have no tests, so nothing is claimed for them. See the list in `test-reports/README.md`.', '');
writeFileSync(path.join(outDir, 'website-test-report.md'), md.join('\n'));
console.log(`\nWrote test-reports/website-test-report.md and .json`);
process.exit(fullOk && !totals.filesFailing ? 0 : 1);
