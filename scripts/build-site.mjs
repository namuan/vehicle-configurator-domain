#!/usr/bin/env node
/**
 * Assembles the self-contained `site/` folder for GitHub Pages.
 *
 * The browser bundle (site/app.js) is produced first by esbuild:
 *
 *   esbuild app/ui/main.ts --bundle --format=iife --outfile=site/app.js
 *
 * This script then writes `site/index.html` — a copy of the app shell whose
 * script src points at the co-located bundle (`./app.js`) instead of the
 * local-dev path (`../../dist/ui/app.js`). Everything in `site/` is generated
 * and git-ignored; CI builds it fresh on every deploy.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const siteDir = path.join(root, 'site');
const shell = path.join(root, 'app', 'ui', 'index.html');
const bundleRef = 'src="../../dist/ui/app.js"';
const bundleReplacement = 'src="./app.js"';

if (!fs.existsSync(shell)) {
  console.error(`Missing app shell: ${shell}`);
  process.exit(1);
}

fs.mkdirSync(siteDir, { recursive: true });

const html = fs.readFileSync(shell, 'utf8');
if (!html.includes(bundleRef)) {
  console.error(`App shell no longer references "${bundleRef}" — update scripts/build-site.mjs`);
  process.exit(1);
}
fs.writeFileSync(path.join(siteDir, 'index.html'), html.replace(bundleRef, bundleReplacement));
console.log(`site/index.html written (bundle path rewritten to ${bundleReplacement})`);
