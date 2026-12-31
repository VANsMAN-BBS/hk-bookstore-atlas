#!/usr/bin/env node
// Verify that a production build is valid for a GitHub Pages project site:
//  - every local asset URL in index.html is prefixed with the configured base
//  - every referenced file exists in dist/
//  - 404.html is an exact copy of index.html (SPA deep-link refresh fallback)
//  - .nojekyll exists so Vite's hashed asset folders are served
import { existsSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(rootDir, 'apps', 'web', 'dist');

function normalizeBase(raw) {
  const trimmed = (raw ?? '').trim();
  if (!trimmed || trimmed === '/') return '/';
  let base = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  if (!base.endsWith('/')) base += '/';
  return base;
}

const base = normalizeBase(process.env.VITE_BASE_PATH ?? '/hk-bookstore-atlas/');
const errors = [];

for (const required of ['index.html', '404.html', '.nojekyll']) {
  if (!existsSync(path.join(distDir, required))) {
    errors.push(`missing dist/${required}`);
  }
}

if (errors.length === 0) {
  const indexHtml = readFileSync(path.join(distDir, 'index.html'), 'utf8');
  const fallbackHtml = readFileSync(path.join(distDir, '404.html'), 'utf8');
  if (indexHtml !== fallbackHtml) {
    errors.push('dist/404.html is not an exact copy of dist/index.html');
  }

  const assetUrls = new Set();
  for (const match of indexHtml.matchAll(/(?:src|href)="([^"]+)"/g)) {
    const url = match[1];
    if (/^(https?:)?\/\//i.test(url) || url.startsWith('data:')) continue;
    assetUrls.add(url);
  }
  if (assetUrls.size < 2) {
    errors.push(
      `expected at least a JS and CSS asset in index.html, found: ${[...assetUrls].join(', ')}`,
    );
  }

  for (const url of assetUrls) {
    if (!url.startsWith(base)) {
      errors.push(`asset URL "${url}" does not start with base "${base}"`);
      continue;
    }
    const relative = url.slice(base.length).split(/[?#]/)[0];
    const filePath = path.join(distDir, relative);
    if (!existsSync(filePath) || !statSync(filePath).isFile()) {
      errors.push(`asset URL "${url}" has no file at ${path.relative(rootDir, filePath)}`);
    }
  }

  const jsFiles = [...assetUrls].filter((url) => url.endsWith('.js'));
  if (jsFiles.length === 0) {
    errors.push('no built JavaScript entry found in index.html');
  }
  const cssFiles = [...assetUrls].filter((url) => url.endsWith('.css'));
  if (cssFiles.length === 0) {
    errors.push('no built CSS asset found in index.html');
  }

  // Ensure the output does not ship obvious server-only variable names.
  // Built from segments so this scanner itself does not contain the literals.
  const serverRolePattern = new RegExp(
    ['VITE', 'SUPABASE', 'SERVICE', 'ROLE', 'KEY'].join('_') +
      '|' +
      ['SUPABASE', 'SERVICE', 'ROLE', 'KEY'].join('_') +
      '|' +
      ['service', 'role'].join('_'),
    'i',
  );
  for (const jsFile of jsFiles) {
    const relative = jsFile.slice(base.length);
    const content = readFileSync(path.join(distDir, relative), 'utf8');
    if (serverRolePattern.test(content)) {
      errors.push(`client bundle ${relative} references a service-role identifier`);
    }
  }
}

if (errors.length > 0) {
  console.error('GitHub Pages build verification FAILED:');
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}

console.log(`GitHub Pages build verification OK (base=${base}, deep-link 404 fallback present).`);
