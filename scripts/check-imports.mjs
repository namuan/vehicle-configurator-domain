#!/usr/bin/env node
/**
 * Import-path gate: rejects relative imports that point at an `index` file
 * explicitly, e.g. `from '../src/index'`.
 *
 * Node's CJS resolution (moduleResolution: Node16) resolves the directory
 * itself, so the `/index` suffix is redundant:
 *
 *   from '../src/index'  →  from '../src'
 *
 * Usage: node scripts/check-imports.mjs
 * Runs as part of `npm run verify` and CI.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function collectTsFiles(dir, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectTsFiles(full, out);
    else if (entry.name.endsWith('.ts')) out.push(full);
  }
}

const files = [];
collectTsFiles(path.join(root, 'src'), files);
collectTsFiles(path.join(root, 'tests'), files);
files.push(path.join(root, 'demo.ts'));

const indexImport = /from\s+['"]([^'"]*\/index)['"]/g;

let violations = 0;
for (const file of files) {
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  for (let i = 0; i < lines.length; i++) {
    indexImport.lastIndex = 0;
    const match = indexImport.exec(lines[i]);
    if (match) {
      console.log(
        `${path.relative(root, file)}:${i + 1}  import from '${match[1]}' — drop the /index suffix (use the directory path)`,
      );
      violations += 1;
    }
  }
}

if (violations > 0) {
  console.error(
    `\n✗ ${violations} explicit /index import(s) — shorten them (e.g. '../src/index' → '../src')`,
  );
  process.exit(1);
}
console.log('✓ no explicit /index imports');
