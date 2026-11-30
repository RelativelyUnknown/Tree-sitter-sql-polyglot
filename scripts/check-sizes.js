#!/usr/bin/env node
/**
 * Fails when a package or compressed blob is larger than its budget in tools/size-budget.json.
 *
 *   node scripts/check-sizes.js blobs [grammar...]     committed parser.c.br + node-types.json.br
 *                                                       (every grammar when none is named; "base" = root)
 *   node scripts/check-sizes.js crate  path/to/x.crate
 *   node scripts/check-sizes.js npm    path/to/x.tgz
 *   node scripts/check-sizes.js sdist  path/to/x.tar.gz
 *   node scripts/check-sizes.js wheel  path/to/x.whl [...]
 *
 * `blobs` budgets one grammar at a time: it is the number that grows with the grammar.
 */

import { existsSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { fileURLToPath } from 'url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const { budgets } = JSON.parse(readFileSync(join(ROOT, 'tools', 'size-budget.json'), 'utf8'));
const MiB = 1024 * 1024;

const [kind, ...targets] = process.argv.slice(2);
if (!kind || !(kind === 'blobs' || kind in budgets)) {
  console.error(`usage: check-sizes.js blobs [grammar...] | ${Object.keys(budgets).filter((k) => k !== 'blob').join('|')} <file...>`);
  process.exit(2);
}

function report(label, bytes, budget) {
  const over = bytes > budget;
  console.log(`${over ? 'OVER ' : 'ok   '} ${label}: ${(bytes / MiB).toFixed(2)} MiB of ${(budget / MiB).toFixed(2)} MiB`);
  return over;
}

let failed = false;

if (kind === 'blobs') {
  // Same source of truth as the rest of the repo: the grammars registered in tree-sitter.json.
  const registered = JSON.parse(readFileSync(join(ROOT, 'tree-sitter.json'), 'utf8')).grammars.map((g) => g.path);
  const names = targets.length ? targets : registered.map((p) => (p === '.' ? 'base' : p));
  for (const name of names) {
    const dir = name === 'base' ? join(ROOT, 'src') : join(ROOT, name, 'src');
    const files = ['parser.c.br', 'node-types.json.br'].map((f) => join(dir, f));
    const missing = files.filter((f) => !existsSync(f));
    if (missing.length) {
      console.error(`${name}: missing ${missing.join(', ')}`);
      failed = true;
      continue;
    }
    const bytes = files.reduce((sum, f) => sum + statSync(f).size, 0);
    failed = report(`${name} blobs`, bytes, budgets.blob) || failed;
  }
} else {
  if (!targets.length) {
    console.error(`${kind}: no file given`);
    process.exit(2);
  }
  for (const file of targets) {
    if (!existsSync(file)) {
      console.error(`${file}: not found`);
      failed = true;
      continue;
    }
    failed = report(`${kind} ${file}`, statSync(file).size, budgets[kind]) || failed;
  }
}

if (failed) {
  console.error('\nA size budget is exceeded. Shrink the grammar (tools/perf/glr_scan.py shows what blows up the table) or split the package; raise the budget in tools/size-budget.json only with a reason.');
  process.exit(1);
}
