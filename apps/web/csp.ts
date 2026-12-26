// Content-Security-Policy for the site, generated at build time: inline boot scripts
// in index.html are allowed by their SHA-256 hashes only — no 'unsafe-inline' scripts.
// Writes the policy into dist/_headers (placeholder __SAFQA_CSP__ from public/_headers).
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';

const API = 'https://safqa-api.safqaeg.workers.dev';
const sha = (s: string) => `'sha256-${createHash('sha256').update(s, 'utf8').digest('base64')}'`;

export function buildCsp(html: string): string {
  const scripts = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => sha(m[1]!));
  const handlers = [...html.matchAll(/\son[a-z]+="([^"]*)"/gi)].map((m) => sha(m[1]!));
  return [
    "default-src 'self'",
    `script-src 'self' ${scripts.join(' ')}${handlers.length ? ` 'unsafe-hashes' ${[...new Set(handlers)].join(' ')}` : ''} 'wasm-unsafe-eval' https://cdn.jsdelivr.net https://fastly.jsdelivr.net https://challenges.cloudflare.com`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https:",
    "media-src 'self' data: blob: https:",
    `connect-src 'self' ${API} wss://safqa-api.safqaeg.workers.dev https://huggingface.co https://*.huggingface.co https://*.hf.co https://cdn.jsdelivr.net https://fastly.jsdelivr.net https://raw.githubusercontent.com https://api.github.com https://open.er-api.com https://*.openfoodfacts.org https://api.upcitemdb.com https://overpass-api.de https://ntfy.sh https://accounts.google.com https://oauth2.googleapis.com https://fonts.googleapis.com https://fonts.gstatic.com https://challenges.cloudflare.com https://*.ingest.de.sentry.io`,
    "worker-src 'self' blob:",
    'frame-src https://accounts.google.com https://challenges.cloudflare.com',
    "frame-ancestors 'none'",
    "form-action 'self' https://accounts.google.com",
    "base-uri 'self'",
    "object-src 'none'",
    "manifest-src 'self'",
    'upgrade-insecure-requests',
    `report-uri ${API}/api/v2/csp-report`,
  ].join('; ');
}

/** Subresource Integrity for our own hashed bundles in index.html: if a CDN edge or a
 *  compromised cache ever served altered JS/CSS, the browser refuses to run it. */
export function addSri(html: string, read: (path: string) => Buffer | null): string {
  return html.replace(/<(script|link)\b([^>]*?)\s(src|href)="(\/assets\/[^"]+\.(?:js|css))"([^>]*)>/gi, (tag, el: string, pre: string, attr: string, path: string, post: string) => {
    if (/\sintegrity=/.test(tag)) return tag;
    if (el.toLowerCase() === 'link' && !/rel="(stylesheet|modulepreload)"/i.test(tag)) return tag;
    const buf = read(path);
    if (!buf) return tag;
    const integrity = `sha384-${createHash('sha384').update(buf).digest('base64')}`;
    const cors = /\scrossorigin\b/.test(tag) ? '' : ' crossorigin';
    return `<${el}${pre} ${attr}="${path}"${post.replace(/\s*\/?$/, '')} integrity="${integrity}"${cors}>`;
  });
}

/** Inline tiny boot script (appearance.js) and main Vite CSS bundle into index.html so
 *  first paint has zero render-blocking external round-trips (~1.5-1.8s faster on mobile).
 *  buildCsp() runs afterwards and hashes the inlined script automatically. */
export function inlineCritical(html: string, read: (path: string) => Buffer | null): string {
  let out = html.replace(/<script\s+src="(\/appearance\.js)"\s*><\/script>/i, (tag, p: string) => {
    const buf = read(p);
    if (!buf) return tag;
    const code = buf.toString('utf8').replace(/<\/script/gi, '<\\/script');
    return `<script>${code}</script>`;
  });
  out = out.replace(/<link\b[^>]*rel="stylesheet"[^>]*href="(\/assets\/[^"]+\.css)"[^>]*>/gi, (tag, p: string) => {
    const buf = read(p);
    if (!buf || buf.length > 150_000) return tag;
    const css = buf.toString('utf8').replace(/<\/style/gi, '<\\/style');
    return `<style>${css}</style>`;
  });
  return out;
}

export function cspHeaders(): Plugin {
  let outDir = 'dist';
  return {
    name: 'safqa-csp-headers',
    apply: 'build',
    configResolved(c) { outDir = c.build.outDir; },
    writeBundle() {
      const headers = join(outDir, '_headers');
      const index = join(outDir, 'index.html');
      if (!existsSync(headers) || !existsSync(index)) return;
      const read = (p: string) => { const f = join(outDir, p); return existsSync(f) ? readFileSync(f) : null; };
      const html = addSri(inlineCritical(readFileSync(index, 'utf8'), read), read);
      writeFileSync(index, html);
      const csp = buildCsp(html);
      writeFileSync(headers, readFileSync(headers, 'utf8').replace('__SAFQA_CSP__', csp));
    },
  };
}
