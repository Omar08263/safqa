// Renders the «الجديد» art hero (same look as the site player) to JPEGs for slides without a photo,
// so the app (which needs an image URL) gets them: apps/web/public/whats-new/art/<version>-<id>.jpg.
// node scripts/whats-new-art.cjs   (needs playwright; PW=/path/to/playwright to override). Skips existing files.
const fs = require('node:fs'); const path = require('node:path');
const { chromium } = require(process.env.PW || 'playwright');
const cl = require('../apps/web/src/features/changelog.json');
const out = path.join(__dirname, '../apps/web/public/whats-new/art');
fs.mkdirSync(out, { recursive: true });
const html = (c1, c2, emoji) => `<!doctype html><meta charset="utf-8"><style>
html,body{margin:0;width:800px;height:600px;overflow:hidden}
.a{position:absolute;inset:0;background:radial-gradient(90% 70% at 70% 20%,color-mix(in oklab,${c1} 55%,transparent),transparent 70%),radial-gradient(80% 60% at 15% 90%,color-mix(in oklab,${c2} 45%,transparent),transparent 70%),linear-gradient(160deg,#141133,#070a1a)}
i{position:absolute;border-radius:999px}
.o1{width:62%;aspect-ratio:1;right:-12%;top:-18%;background:radial-gradient(circle at 35% 35%,color-mix(in oklab,${c1} 80%,#fff),color-mix(in oklab,${c1} 30%,transparent) 60%,transparent 72%);filter:blur(2px)}
.o2{width:38%;aspect-ratio:1;left:6%;bottom:-10%;background:radial-gradient(circle at 40% 40%,color-mix(in oklab,${c2} 85%,#fff),transparent 70%);opacity:.75;filter:blur(2px)}
.o3{width:70%;aspect-ratio:1;left:15%;top:12%;border:1px solid color-mix(in oklab,${c1} 50%,transparent);opacity:.5}
.g{inset:0;border-radius:0;opacity:.18;background-image:linear-gradient(rgba(255,255,255,.35) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.35) 1px,transparent 1px);background-size:28px 28px;-webkit-mask-image:radial-gradient(70% 70% at 50% 50%,#000,transparent)}
b{position:absolute;inset:0;display:grid;place-items:center;font-size:200px;filter:drop-shadow(0 18px 36px rgba(0,0,0,.55))}
</style><div class="a"><i class="o1"></i><i class="o2"></i><i class="o3"></i><i class="g"></i><b>${emoji}</b></div>`;
(async () => {
  const b = await chromium.launch({ args: ['--no-sandbox'] });
  const p = await b.newPage({ viewport: { width: 800, height: 600 } });
  let n = 0;
  for (const r of cl.releases) for (const s of r.slides) {
    if (s.image) continue;
    const f = path.join(out, `${r.version}-${s.id}.jpg`);
    if (fs.existsSync(f)) continue;
    await p.setContent(html(s.color || r.accent, r.accent, s.emoji));
    await p.waitForTimeout(150);
    await p.screenshot({ path: f, type: 'jpeg', quality: 82 });
    n++;
  }
  await b.close();
  console.log(`rendered ${n} art image(s) → ${out}`);
})();
