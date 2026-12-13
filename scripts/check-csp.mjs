// Post-build security check: fails the build if dist/index.html has no strict CSP meta tag,
// contains any inline <script>/<style> or inline event handlers, or if bundled JS uses eval/new Function
// or references an external host.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// Usage: node scripts/check-csp.mjs [distDir] [basePath]
const DIST = process.argv[2] ?? new URL('../dist/', import.meta.url).pathname;
const BASE = process.argv[3] ?? '/Pixelartapp/';
const errors = [];
const html = readFileSync(join(DIST, 'index.html'), 'utf8');

// 1. CSP meta tag with all required directives.
const meta = html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"\s*\/?>/i);
if (!meta) {
  errors.push('dist/index.html has no Content-Security-Policy meta tag');
} else {
  // Browsers decode HTML entities in attribute values; Vite writes ' as &#39;.
  const policy = meta[1]
    .replaceAll('&#39;', "'")
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&');
  const directives = new Map(
    policy
      .split(';')
      .map((d) => d.trim())
      .filter(Boolean)
      .map((d) => {
        const [name, ...values] = d.split(/\s+/);
        return [name, values.join(' ')];
      }),
  );
  const required = {
    'default-src': "'self'",
    'script-src': "'self'",
    'worker-src': "'self'",
    'style-src': "'self'",
    'img-src': "'self' blob: data:",
    'connect-src': "'self'",
    'object-src': "'none'",
    'base-uri': "'self'",
    'form-action': "'none'",
  };
  for (const [name, value] of Object.entries(required)) {
    if (directives.get(name) !== value) {
      errors.push(
        `CSP directive "${name}" must be "${value}", got "${directives.get(name) ?? '(missing)'}"`,
      );
    }
  }
  for (const bad of ["'unsafe-inline'", "'unsafe-eval'", '*', 'http:', 'https:']) {
    if (policy.split(/[\s;]+/).includes(bad)) errors.push(`CSP must not contain ${bad}`);
  }
  if (html.indexOf(meta[0]) > html.search(/<script|<link/i)) {
    errors.push('CSP meta tag must come before any <script> or <link> tag');
  }
}

// 2. No inline scripts, styles or event-handler attributes.
for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
  if (!/\bsrc\s*=/.test(m[1]) || m[2].trim() !== '')
    errors.push(`inline <script> found: ${m[0].slice(0, 80)}`);
}
if (/<style\b/i.test(html)) errors.push('inline <style> found');
if (/\sstyle\s*=/i.test(html)) errors.push('inline style= attribute found');
if (/\son[a-z]+\s*=/i.test(html)) errors.push('inline event handler attribute found');
if (/(src|href)\s*=\s*"(https?:)?\/\//i.test(html))
  errors.push('remote script/style/link URL found');

// 3. Every root-relative URL must include the GitHub Pages base path.
for (const m of html.matchAll(/\s(?:src|href)\s*=\s*"(\/[^"]*)"/gi)) {
  if (!m[1].startsWith(BASE)) errors.push(`URL "${m[1]}" does not start with base path ${BASE}`);
}

// 4. No eval / new Function in bundled JavaScript.
const assets = join(DIST, 'assets');
for (const file of readdirSync(assets).filter((f) => f.endsWith('.js'))) {
  const code = readFileSync(join(assets, file), 'utf8');
  if (/(^|[^.\w$])eval\s*\(/.test(code)) errors.push(`${file} calls eval(`);
  if (/new\s+Function\s*\(/.test(code)) errors.push(`${file} uses new Function(`);
  // 5. No external hosts: only XML namespace strings and React's error-message links.
  for (const m of code.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)) {
    if (!['www.w3.org', 'react.dev'].includes(m[1].toLowerCase())) {
      errors.push(`${file} references external host ${m[1]}`);
    }
  }
}
for (const file of readdirSync(DIST).filter((f) => /\.(html|json|webmanifest)$/.test(f))) {
  if (/https?:\/\//i.test(readFileSync(join(DIST, file), 'utf8'))) {
    errors.push(`${file} references an external URL`);
  }
}

if (errors.length) {
  console.error('CSP check FAILED:\n - ' + errors.join('\n - '));
  process.exit(1);
}
console.log('CSP check passed: strict CSP meta tag present, no inline scripts/styles, no eval.');
