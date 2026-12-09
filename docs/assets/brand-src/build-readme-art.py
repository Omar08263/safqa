#!/usr/bin/env python3
"""Builds the README art: docs/assets/hero.svg (animated), typing.svg (self-hosted typing effect)
and social-preview.png. Text is rasterised with Cairo/Alexandria/Inter (2x) and embedded as data URIs, so the
SVGs render the same everywhere (GitHub shows SVGs in <img>, where web fonts cannot load).
Needs: rsvg-convert, ImageMagick `convert`, fonts Alexandria + Inter. Run from repo root."""
import base64, subprocess, tempfile, os, pathlib, html

ROOT = pathlib.Path(__file__).resolve().parents[3]
OUT = ROOT / "docs/assets"
MARK = ROOT / "apps/web/public/brand/safqa-mark-512.webp"
BG = "#0A0908"

def b64(path, mime):
    return f"data:{mime};base64," + base64.b64encode(pathlib.Path(path).read_bytes()).decode()

def text_png(text, size, fill, family, weight=700, scale=2, anchor="start", gradient=None, w=None, h=None):
    """Render one line of text to a transparent PNG via rsvg; returns (data_uri, width, height) at 1x."""
    w = w or 1200; h = h or int(size * 1.7)
    x = {"start": 4, "middle": w / 2, "end": w - 4}[anchor]
    defs = ""
    if gradient:
        defs = f'<defs><linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="{gradient[0]}"/><stop offset=".5" stop-color="{gradient[1]}"/><stop offset="1" stop-color="{gradient[0]}"/></linearGradient></defs>'
        fill = "url(#g)"
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}">{defs}'
           f'<text x="{x}" y="{size * 1.15}" font-family="{family}" font-size="{size}" font-weight="{weight}" '
           f'fill="{fill}" text-anchor="{anchor}">{html.escape(text)}</text></svg>')
    with tempfile.TemporaryDirectory() as d:
        s = pathlib.Path(d) / "t.svg"; p = pathlib.Path(d) / "t.png"; q = pathlib.Path(d) / "t2.png"
        s.write_text(svg)
        subprocess.run(["rsvg-convert", "-z", str(scale), str(s), "-o", str(p)], check=True)
        subprocess.run(["convert", str(p), "-trim", "+repage", "-bordercolor", "none", "-border", "4", str(q)], check=True)
        out = subprocess.run(["identify", "-format", "%w %h", str(q)], capture_output=True, text=True).stdout.split()
        return b64(q, "image/png"), int(out[0]) / scale, int(out[1]) / scale

def hero():
    W, H = 1280, 480
    mark = b64(MARK, "image/webp") if False else None
    subprocess.run(["convert", str(MARK), "-resize", "380x380", "-quality", "86", "/tmp/_mark.webp"], check=True)
    mark = b64("/tmp/_mark.webp", "image/webp")
    title, tw, th = text_png("صفقة", 150, "#f0b429", "Alexandria", 800, gradient=("#f0b429", "#ffe08a"))
    sub, sw, sh = text_png("اعرف السعر العادل قبل ما تدفع جنيه", 34, "#f6f0e6", "Alexandria", 500)
    en, ew, eh = text_png("SAFQA  ·  Know a fair price before you pay", 22, "#c9840a", "Inter", 600)
    chips = ["أكتر من 70 ألف منتج", "27 متجر مصري", "4 وكلاء تشغيل", "تطبيق أندرويد + Hub"]
    chip_svg = ""; cx = 0
    chip_imgs = []
    for c in chips:
        uri, cw, ch = text_png(c, 20, "#f6f0e6", "Alexandria", 500)
        chip_imgs.append((uri, cw, ch))
    # chips laid out right-aligned from x=1200
    x = 1200; y = 392
    for i, (uri, cw, ch) in enumerate(chip_imgs):
        bw = cw + 34
        x -= bw
        chip_svg += (f'<g class="chip" style="animation-delay:{0.9 + i * 0.18:.2f}s"><rect x="{x}" y="{y}" width="{bw}" height="44" rx="22" fill="#f0b429" fill-opacity=".09" stroke="#f0b429" stroke-opacity=".45"/>'
                     f'<image x="{x + 17}" y="{y + 22 - ch / 2:.1f}" width="{cw:.1f}" height="{ch:.1f}" href="{uri}"/></g>')
        x -= 12
    embers = ""
    import random
    random.seed(7)
    for i in range(22):
        ex = random.randint(60, 560); dur = random.uniform(4.5, 9); dl = random.uniform(0, 7); r = random.uniform(1.2, 3.2)
        embers += f'<circle class="ember" cx="{ex}" cy="470" r="{r:.1f}" style="animation-duration:{dur:.1f}s;animation-delay:-{dl:.1f}s"/>'
    # price line (a believable drop, drawn on loop) – decorative
    pts = [(640, 276), (700, 282), (760, 274), (820, 296), (880, 290), (940, 312), (1000, 306), (1060, 330), (1120, 322), (1180, 346), (1240, 338)]
    d = "M" + " L".join(f"{a},{b}" for a, b in pts)
    ty = 56 + 0
    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" role="img" aria-label="صفقة · Safqa — اعرف السعر العادل قبل ما تدفع جنيه">
<title>صفقة · Safqa</title>
<defs>
<radialGradient id="glow" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#f0b429" stop-opacity=".55"/><stop offset=".55" stop-color="#c9840a" stop-opacity=".16"/><stop offset="1" stop-color="#c9840a" stop-opacity="0"/></radialGradient>
<radialGradient id="glow2" cx="100%" cy="0%" r="75%"><stop offset="0" stop-color="#f0b429" stop-opacity=".16"/><stop offset="1" stop-color="#f0b429" stop-opacity="0"/></radialGradient>
<linearGradient id="line" x1="0" x2="1"><stop offset="0" stop-color="#c9840a" stop-opacity=".2"/><stop offset="1" stop-color="#ffd166"/></linearGradient>
<linearGradient id="area" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f0b429" stop-opacity=".22"/><stop offset="1" stop-color="#f0b429" stop-opacity="0"/></linearGradient>
<pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" fill="none" stroke="#f6f0e6" stroke-opacity=".045"/></pattern>
<clipPath id="card"><rect width="{W}" height="{H}" rx="28"/></clipPath>
<filter id="blur"><feGaussianBlur stdDeviation="14"/></filter>
</defs>
<style>
.ring{{transform-origin:240px 230px;animation:spin 38s linear infinite}}
.ring2{{transform-origin:240px 230px;animation:spin 60s linear infinite reverse}}
.phx{{animation:float 5.5s ease-in-out infinite}}
.halo{{transform-origin:240px 230px;animation:pulse 4s ease-in-out infinite}}
.ember{{fill:#ffb347;opacity:0;animation:rise linear infinite}}
.draw{{stroke-dasharray:900;stroke-dashoffset:900;animation:draw 6s ease-in-out infinite}}
.dot{{animation:dot 6s ease-in-out infinite}}
.fadein{{opacity:0;animation:fadein .9s .15s ease-out forwards}}
.fadein2{{opacity:0;animation:fadein .9s .45s ease-out forwards}}
.fadein3{{opacity:0;animation:fadein .9s .7s ease-out forwards}}
.chip{{opacity:0;animation:fadein .7s ease-out forwards}}
.sweep{{animation:sweep 5s ease-in-out 1.2s infinite}}
@keyframes spin{{to{{transform:rotate(360deg)}}}}
@keyframes float{{0%,100%{{transform:translateY(0)}}50%{{transform:translateY(-12px)}}}}
@keyframes pulse{{0%,100%{{opacity:.65;transform:scale(.94)}}50%{{opacity:1;transform:scale(1.06)}}}}
@keyframes rise{{0%{{transform:translate(0,0);opacity:0}}12%{{opacity:.9}}100%{{transform:translate(26px,-420px);opacity:0}}}}
@keyframes draw{{0%{{stroke-dashoffset:900}}55%,100%{{stroke-dashoffset:0}}}}
@keyframes dot{{0%,45%{{opacity:0}}60%,100%{{opacity:1}}}}
@keyframes fadein{{from{{opacity:0;transform:translateY(10px)}}to{{opacity:1;transform:none}}}}
@keyframes sweep{{0%{{transform:translateX(-300px)}}100%{{transform:translateX(900px)}}}}
@media (prefers-reduced-motion:reduce){{*{{animation:none!important}}.ember{{display:none}}.draw{{stroke-dashoffset:0}}.dot,.fadein,.fadein2,.fadein3,.chip{{opacity:1}}}}
</style>
<g clip-path="url(#card)">
<rect width="{W}" height="{H}" fill="{BG}"/>
<rect width="{W}" height="{H}" fill="url(#grid)"/>
<rect width="{W}" height="{H}" fill="url(#glow2)"/>
<circle class="halo" cx="240" cy="230" r="230" fill="url(#glow)"/>
<g class="ring" fill="none" stroke="#f0b429"><circle cx="240" cy="230" r="196" stroke-opacity=".35" stroke-dasharray="2 12" stroke-linecap="round" stroke-width="3"/></g>
<g class="ring2" fill="none" stroke="#c9840a"><circle cx="240" cy="230" r="214" stroke-opacity=".28" stroke-dasharray="40 26 6 26"/></g>
{embers}
<image class="phx" x="50" y="40" width="380" height="380" href="{mark}"/>
<path d="{d} L1240,360 L640,360 Z" fill="url(#area)" opacity=".9"/>
<path class="draw" d="{d}" fill="none" stroke="url(#line)" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" pathLength="900"/>
<circle class="dot" cx="1240" cy="338" r="6" fill="#ffd166"/><circle class="dot" cx="1240" cy="338" r="14" fill="#ffd166" fill-opacity=".25"/>
<image class="fadein" x="{1200 - tw:.1f}" y="62" width="{tw:.1f}" height="{th:.1f}" href="{title}"/>
<image class="fadein2" x="{1200 - sw:.1f}" y="{62 + th + 6:.1f}" width="{sw:.1f}" height="{sh:.1f}" href="{sub}"/>
<image class="fadein3" x="{1200 - ew:.1f}" y="{62 + th + 6 + sh + 4:.1f}" width="{ew:.1f}" height="{eh:.1f}" href="{en}"/>
<rect class="sweep" x="480" y="40" width="3" height="{th + 140:.0f}" fill="#ffe08a" opacity=".35" filter="url(#blur)"/>
{chip_svg}
<rect x="1" y="1" width="{W - 2}" height="{H - 2}" rx="27" fill="none" stroke="#f0b429" stroke-opacity=".35"/>
</g>
</svg>'''
    (OUT / "hero.svg").write_text(svg)
    return svg

def typing():
    lines = ["70K+ products · 27 Egyptian stores · live prices",
             "Best deals first: ranked by real, verified price drops",
             "4 AI ops agents check the site every 20 minutes",
             "Secret scans · OSV · zizmor · Scorecard · Trusted Types",
             "Android app + Hub app · Arabic first · free tier only"]
    W, H, per = 900, 56, 4.0
    dur = per * len(lines)
    body = ""
    for i, t in enumerate(lines):
        uri, w, h = text_png(t, 24, "#f0b429", "Inter", 600, w=1400)
        x0 = (W - w) / 2
        a, b, c, d = i / len(lines), (i + .55) / len(lines), (i + .88) / len(lines), (i + 1) / len(lines)
        kt = f"0;{a:.4f};{b:.4f};{c:.4f};{d:.4f};1"
        vals = f"0;0;{w:.1f};{w:.1f};0;0"
        body += (f'<clipPath id="c{i}"><rect y="0" height="{H}" x="{x0:.1f}" width="0"><animate attributeName="width" values="{vals}" keyTimes="{kt}" dur="{dur}s" repeatCount="indefinite"/></rect></clipPath>'
                 f'<g clip-path="url(#c{i})"><image x="{x0:.1f}" y="{(H - h) / 2:.1f}" width="{w:.1f}" height="{h:.1f}" href="{uri}"/></g>'
                 f'<rect y="{(H - 28) / 2}" width="3" height="28" fill="#ffd166"><animate attributeName="x" values="{x0:.1f};{x0:.1f};{x0 + w:.1f};{x0 + w:.1f};{x0:.1f};{x0:.1f}" keyTimes="{kt}" dur="{dur}s" repeatCount="indefinite"/><animate attributeName="opacity" values="0;0;1;1;0;0" keyTimes="{kt}" dur="{dur}s" repeatCount="indefinite"/></rect>')
    svg = f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" role="img" aria-label="Safqa highlights">{body}</svg>'
    (OUT / "typing-gold.svg").write_text(svg)

def social():
    # 1280x640 PNG for the repo social preview (upload manually in Settings)
    mark = ROOT / "apps/web/public/brand/safqa-mark-512.webp"
    title, tw, th = text_png("صفقة", 190, "#f0b429", "Alexandria", 800, gradient=("#f0b429", "#ffe08a"))
    sub, sw, sh = text_png("اعرف السعر العادل قبل ما تدفع جنيه", 40, "#f6f0e6", "Alexandria", 500)
    en, ew, eh = text_png("Safqa · Egypt's honest price tracker · 27 stores", 28, "#c9840a", "Inter", 600)
    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="640"><defs>
<radialGradient id="g" cx="25%" cy="50%" r="45%"><stop offset="0" stop-color="#f0b429" stop-opacity=".5"/><stop offset="1" stop-color="#f0b429" stop-opacity="0"/></radialGradient>
<pattern id="p" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" fill="none" stroke="#f6f0e6" stroke-opacity=".05"/></pattern></defs>
<rect width="1280" height="640" fill="{BG}"/><rect width="1280" height="640" fill="url(#p)"/><rect width="1280" height="640" fill="url(#g)"/>
<image x="70" y="110" width="420" height="420" href="{b64(MARK, 'image/webp')}"/>
<image x="{1210 - tw:.0f}" y="130" width="{tw:.0f}" height="{th:.0f}" href="{title}"/>
<image x="{1210 - sw:.0f}" y="{130 + th + 14:.0f}" width="{sw:.0f}" height="{sh:.0f}" href="{sub}"/>
<image x="{1210 - ew:.0f}" y="{130 + th + sh + 40:.0f}" width="{ew:.0f}" height="{eh:.0f}" href="{en}"/>
<rect x="6" y="6" width="1268" height="628" rx="22" fill="none" stroke="#f0b429" stroke-opacity=".4" stroke-width="2"/></svg>'''
    with tempfile.NamedTemporaryFile("w", suffix=".svg", delete=False) as f:
        f.write(svg); p = f.name
    # rsvg can't decode webp data uris on every build, so go through a PNG mark when needed
    r = subprocess.run(["rsvg-convert", p, "-o", str(OUT / "social-preview.png")])
    os.unlink(p)

if __name__ == "__main__":
    hero(); typing(); social()
    print("ok")
