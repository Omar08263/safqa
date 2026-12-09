// Regenerates the STATIC legal pages (public/privacy.html, public/terms.html) from the single source of truth,
// src/pages/legal-content.json — the same file the in-app /privacy and /terms pages render, so the two can never
// drift apart again. Run: node apps/web/scripts/gen-legal-html.mjs   (keeps each file's head/CSS/header/footer).
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const content = JSON.parse(readFileSync(join(root, 'src/pages/legal-content.json'), 'utf8'));
const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const mail = (t) => t.replace(/rxcc@agentmail\.to/g, '<a href="mailto:rxcc@agentmail.to">rxcc@agentmail.to</a>');
const para = (t) => `      <p>${mail(esc(t))}</p>`;
const slug = { 'Gate protection and abuse prevention (device fingerprint and network address)': 'gate-protection' };
const sections = (list, lang) =>
  list.map((s) => `      <h2${slug[s.enTitle] ? ` id="${slug[s.enTitle]}"` : ''}>${esc(lang === 'ar' ? s.arTitle : s.enTitle)}</h2>\n${(lang === 'ar' ? s.ar : s.en).map(para).join('\n')}`).join('\n');

function build(file, doc) {
  const path = join(root, 'public', file);
  let html = readFileSync(path, 'utf8');
  const d = content[doc];
  html = html.replace(/(<meta name="description" content=")[^"]*(")/, `$1${esc(d.ledeAr)}$2`).replace(/(<meta property="og:description" content=")[^"]*(")/, `$1${esc(d.ledeAr)}$2`);
  const start = html.indexOf('<article>');
  const end = html.indexOf('</article>');
  if (start < 0 || end < 0) throw new Error(`${file}: no <article>`);
  const body = `<article>
        <p class="kicker">صفقة Safqa</p>
        <h1>${esc(d.titleAr)}</h1>
        <p class="lede">${esc(d.ledeAr)}</p>
        <p class="meta">آخر تحديث: ${content.updated.ar} · تسري من هذا التاريخ</p>
${sections(d.sections, 'ar')}
        <hr />
        <section class="en" lang="en" dir="ltr">
          <p class="kicker">Safqa</p>
          <h2 class="h1">${esc(d.titleEn)}</h2>
          <p class="lede">${esc(d.ledeEn)}</p>
          <p class="meta">Last updated: ${content.updated.en} · Effective as of this date</p>
${sections(d.sections, 'en')}
        </section>
      `;
  html = html.slice(0, start) + body + html.slice(end);
  writeFileSync(path, html);
  console.log(`${file}: ${d.sections.length} sections`);
}
build('privacy.html', 'privacy');
build('terms.html', 'terms');
