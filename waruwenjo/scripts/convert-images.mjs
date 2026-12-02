#!/usr/bin/env node
/**
 * Creates an AVIF copy next to every WebP / PNG / JPG in public/images.
 * The original file stays in place and is the fallback for browsers without AVIF support
 * (pages use <picture>: AVIF first, original second).
 *
 * It runs by itself before `npm start` and `npm run build` (see package.json), so normally you never call it.
 *
 * Usage (from waruwenjo/):
 *   npm run images                  convert new or changed images only
 *   npm run images -- --force       convert everything again
 *   npm run images -- --quality=60  change quality (1-100, default 55)
 *   npm run check:images            only check; exits with an error if any image has no up-to-date AVIF
 *
 * "Changed" is decided by a fingerprint of the file content (scripts/avif-manifest.json, commit it),
 * not by file dates, so a fresh git checkout in a pipeline does not trigger a full re-conversion.
 */
import { createHash } from 'node:crypto';
import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', 'public', 'images');
const manifestPath = path.join(here, 'avif-manifest.json');

const args = process.argv.slice(2);
const force = args.includes('--force');
const checkOnly = args.includes('--check');
const quality = Number((args.find((a) => a.startsWith('--quality=')) ?? '').split('=')[1]) || 55;
const effort = 5; // 0 (fast) to 9 (slowest, smallest)

// Loaded from script into a WebGL canvas (About page), so these must stay exactly as they are.
const SKIP = [/story-alive-/];
const SOURCE = /\.(webp|png|jpe?g)$/i;

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else yield full;
  }
}

const exists = (p) => stat(p).then(() => true, () => false);
const kb = (n) => Math.round(n / 1024);
const fingerprint = async (file) => createHash('sha1').update(await readFile(file)).digest('hex');

const manifest = (await readFile(manifestPath, 'utf8').then(JSON.parse, () => ({})));
const rows = [];
const seen = new Set();
const problems = [];
let failed = 0;
let sharp;

for await (const file of walk(root)) {
  if (!SOURCE.test(file) || SKIP.some((re) => re.test(file))) continue;
  const out = file.replace(SOURCE, '.avif');
  const rel = path.relative(root, file).split(path.sep).join('/');
  seen.add(rel);
  const hash = await fingerprint(file);
  const haveAvif = await exists(out);

  // An AVIF that exists but was never recorded is adopted as up to date (first run after this script was added).
  if (haveAvif && !manifest[rel] && !force && !checkOnly) { manifest[rel] = hash; continue; }
  const upToDate = haveAvif && manifest[rel] === hash && !force;
  if (upToDate) continue;

  if (checkOnly) { problems.push(`${rel}: ${haveAvif ? 'changed since its AVIF was made' : 'no AVIF copy'}`); continue; }

  try {
    if (!sharp) {
      try { sharp = (await import('sharp')).default; }
      catch { console.error('The "sharp" package is not installed. Run: npm install'); process.exit(1); }
    }
    const before = (await stat(file)).size;
    await sharp(file).avif({ quality, effort, chromaSubsampling: '4:2:0' }).toFile(out);
    manifest[rel] = hash;
    rows.push({ rel, from: before, to: (await stat(out)).size });
  } catch (err) {
    failed++;
    console.error(`FAILED ${rel}: ${err.message}`);
  }
}

if (checkOnly) {
  if (problems.length) {
    console.error('Images without an up-to-date AVIF copy:\n  ' + problems.join('\n  ') + '\nRun: npm run images');
    process.exit(1);
  }
  console.log('Every image has an up-to-date AVIF copy.');
  process.exit(0);
}

const kept = Object.entries(manifest).filter(([k]) => seen.has(k)).sort(([a], [b]) => a.localeCompare(b));
await writeFile(manifestPath, JSON.stringify(Object.fromEntries(kept), null, 2) + '\n');

if (!rows.length && !failed) {
  console.log('Images: every image already has an up-to-date AVIF copy.');
} else {
  for (const r of rows) console.log(`${r.rel.padEnd(58)} ${String(kb(r.from)).padStart(5)} KB -> ${String(kb(r.to)).padStart(5)} KB  (${Math.round((100 * r.to) / r.from)}%)`);
  const from = rows.reduce((s, r) => s + r.from, 0);
  const to = rows.reduce((s, r) => s + r.to, 0);
  console.log(`\n${rows.length} converted at quality ${quality}: ${kb(from)} KB -> ${kb(to)} KB (${from ? Math.round((100 * to) / from) : 0}% of the original size)`);
}
process.exit(failed ? 1 : 0);
