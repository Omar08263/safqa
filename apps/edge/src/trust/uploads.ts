// Moderated uploads: deal posts with images / short video / receipts. Every file and every word passes a strict
// multi-step pipeline BEFORE anything is stored or shown:
//   (a) real type from magic bytes + size caps + EXIF/GPS stripping   (b) Workers AI vision: NSFW/violence + OCR
//   (c) rules check on text + OCR (heuristics + LLM) + URL reputation  (d) price claim vs. store data
//   (e) decision: publish / hold for human review / reject (reason shown, appeal, escalating strikes).
// Rejected bytes are never stored. Held/published bytes go to KV (R2 needs a card on this account).
import { aiBudgetLeft, allRules, extractJson, llm, logAgent, moderate, ruleById, textOf, track, type Finding } from '../ai';
import { legacyFrom } from '../infra/legacy-products';
import type { Authed } from '../auth';
import { activePenalty, ensureSeed, grantXp, XP } from '../community';
import { opsLog } from '../autopilot';
import * as Mod from '../moderation';
import { cairoDay, type Env, fail, nowIso, rateLimit, str, uid } from '../util';
import { activeTier, evaluateUser, revoke } from './badges';
import { looksExecutable, sniff, stillHasLocation, stripMetadata, dimensions, type Sniffed } from './media';
import { extractUrls, perksFor, personalData, priceCheck, strikeLevelFor, strikeStep, urlReputation, type UrlVerdict } from './policy';

export type StepStatus = 'pass' | 'warn' | 'fail' | 'skip';
export interface Step { id: 'a' | 'b' | 'c' | 'd' | 'e'; name: string; status: StepStatus; detail: string[]; ms: number }
export interface Decision { status: 'published' | 'held' | 'rejected'; reason: string; rules: string[]; severe: boolean }

const IMG = new Set(['image/jpeg', 'image/png', 'image/webp']);
const VID = new Set(['video/mp4', 'video/webm']);
const VISION_PROMPT = `You are a strict content-safety inspector for an Egyptian shopping-deals site. Look at the image and reply ONLY with JSON:
{"nsfw":bool,"violence":bool,"weapons_or_drugs":bool,"hate_symbol":bool,"personal_data_visible":bool,"shows_product_or_price":bool,"is_receipt":bool,"qr_code":bool,"ocr_text":"all readable text, max 400 chars","price_seen":number|null,"summary":"one short Arabic sentence","confidence":0.0-1.0}
nsfw = nudity, sexual content or underwear focus. personal_data_visible = readable phone numbers, national ID, full card numbers, faces of private people in a document. Be strict but do not invent things.`;

interface FileIn { name: string; type: Sniffed; bytes: Uint8Array; removed: string[]; w?: number; h?: number; poster?: boolean; forIndex?: number }
interface Vision { nsfw?: boolean; violence?: boolean; weapons_or_drugs?: boolean; hate_symbol?: boolean; personal_data_visible?: boolean; shows_product_or_price?: boolean; is_receipt?: boolean; qr_code?: boolean; ocr_text?: string; price_seen?: number | null; summary?: string; confidence?: number }

const t0 = () => Date.now();
export const cairoTime = (iso: string) => `${new Date(iso).toLocaleString('en-GB', { timeZone: 'Africa/Cairo', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })} بتوقيت القاهرة`;
function b64(bytes: Uint8Array) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function vision(env: Env, f: FileIn): Promise<Vision | null> {
  if ((await aiBudgetLeft(env)) <= 0) return null;
  for (let attempt = 0; attempt < 2; attempt++) try {
    const out = await env.AI.run(env.VISION_MODEL as keyof AiModels, {
      messages: [{ role: 'user', content: [{ type: 'text', text: VISION_PROMPT }, { type: 'image_url', image_url: { url: `data:${f.type};base64,${b64(f.bytes)}` } }] }],
      max_tokens: 380, temperature: 0,
    } as never);
    const v = extractJson<Vision>(textOf(out));
    await track(env, 'vision', Boolean(v));
    if (v) return v;
  } catch (e) { await track(env, 'vision', false); console.log('upload vision failed', String(e).slice(0, 160)); }
  return null;
}
/** Second opinion from a dedicated image classifier (ImageNet labels) — cheap and independent of the LLM. */
async function classify(env: Env, f: FileIn): Promise<{ label: string; score: number }[]> {
  try {
    const out = (await env.AI.run('@cf/microsoft/resnet-50' as keyof AiModels, { image: [...f.bytes] } as never)) as unknown as { label: string; score: number }[];
    return Array.isArray(out) ? out.slice(0, 3) : [];
  } catch { return []; }
}
const RISKY_LABELS = /(bikini|brassiere|swimming trunks|maillot|miniskirt|assault rifle|revolver|rifle|holster|syringe|pill bottle|guillotine)/i;

/** Offline heuristics + a dedicated strict LLM pass. Returns null when the LLM could not run (→ hold, never auto-publish). */
async function textRules(env: Env, text: string, ocr: string[], files: { name: string }[]): Promise<Finding[] | null> {
  const all = `${text}${ocr.length ? `\n[نص من الصور] ${ocr.join(' | ')}` : ''}`.trim();
  const heur = await moderate(env, all || '-', { files, useAi: false }).catch(() => [] as Finding[]);
  if (!all) return heur;
  if ((await aiBudgetLeft(env)) <= 0) return null;
  const rules = allRules.map((r) => `${r.id}: ${r.ar}`).join('\n');
  const out = await llm(env, 'upload-moderation', [
    { role: 'system', content: `You are the STRICT pre-publication reviewer for user-submitted deal posts on Safqa (Egyptian shopping site). Rules:\n${rules}\n\nFlag: scams (asking for deposits/transfers, too-good-to-be-true offers, fake giveaways), hate, sexual content, personal data, impersonating stores, misleading prices or fake discounts, illegal goods, spam. Normal deal descriptions, prices, store names and Egyptian slang are fine. Reply ONLY JSON: {"violations":[{"rule":"5.3","reason":"short Arabic reason","confidence":0.0-1.0}]}` },
    { role: 'user', content: all.slice(0, 2500) },
  ], 220, 0).catch(() => null);
  const j = out ? extractJson<{ violations?: { rule: string; reason?: string; confidence?: number }[] }>(out.text) : null;
  if (!j) return null;
  const found = [...heur];
  for (const v of j.violations ?? []) {
    if (!ruleById(v.rule) || (v.confidence ?? 0) < 0.7 || found.some((f) => f.rule === v.rule)) continue;
    found.push({ rule: v.rule, reason: String(v.reason ?? '').slice(0, 200), source: 'ai', confidence: Number(v.confidence ?? 0.7) });
  }
  return found;
}

export interface UploadInput { kind: 'deal' | 'receipt' | 'post'; text: string; title: string; price: number | null; store: string; url: string; productId: string; groupId: string; files: File[]; posters: Record<number, File> }

export async function parseUploadForm(req: Request): Promise<UploadInput> {
  const len = Number(req.headers.get('content-length') || 0);
  if (len > 13_000_000) fail(413, 'too_large', 'المرفقات أكبر من المسموح');
  const fd = await req.formData().catch(() => fail(400, 'bad_form', 'الطلب مش مفهوم'));
  const g = (k: string, n: number) => str(String(fd.get(k) ?? ''), n);
  const files = (fd.getAll('files') as unknown as (File | string)[]).filter((x): x is File => typeof x === 'object' && x !== null && 'arrayBuffer' in x);
  const posters: Record<number, File> = {};
  for (const [k, v] of (fd as unknown as { entries(): IterableIterator<[string, File | string]> }).entries()) { const m = /^poster_(\d+)$/.exec(k); if (m && typeof v === 'object') posters[Number(m[1])] = v as File; }
  const kind = (['deal', 'receipt', 'post'] as const).find((k) => k === g('kind', 10)) ?? 'deal';
  const price = Number(g('price', 12).replace(/[^\d.]/g, '')) || null;
  return { kind, text: g('text', 2000), title: g('title', 140), price, store: g('store', 60), url: g('url', 400), productId: g('productId', 80), groupId: g('groupId', 40) || 'deals', files, posters };
}

/** Gate checks that need no AI: mute, cooldown/revoke strikes, daily quota by badge tier. */
export async function uploadGate(env: Env, a: Authed) {
  const pen = await activePenalty(env, a.user.id);
  if (pen) fail(403, 'muted', `عليك ${pen.action === 'ban' ? 'حظر' : 'كتم'} لحد ${pen.until ? cairoTime(pen.until) : ''} — الرفع موقوف.`);
  const cool = await env.DB.prepare("SELECT action, until FROM upload_strikes WHERE user_id=? AND action IN ('cooldown','revoke') AND until > ? AND COALESCE(appeal_status,'')<>'accepted' ORDER BY until DESC LIMIT 1").bind(a.user.id, nowIso()).first<{ action: string; until: string }>();
  if (cool) fail(403, 'upload_cooldown', `الرفع موقوف لحد ${cairoTime(cool.until)} بسبب مخالفات سابقة. تقدر تتظلم من صفحة «رفع عرض».`);
  const tier = await activeTier(env, a.user.id);
  return { tier, perks: perksFor(tier) };
}

export async function runPipeline(env: Env, a: Authed, inp: UploadInput, tier: Awaited<ReturnType<typeof activeTier>>) {
  const perks = perksFor(tier);
  const steps: Step[] = [];
  const reject: { reason: string; rule: string; severe: boolean }[] = [];
  const hold: string[] = [];

  // ---------- (a) files ----------
  let s = t0();
  const A: Step = { id: 'a', name: 'فحص الملفات وإزالة البيانات المخفية', status: 'pass', detail: [], ms: 0 };
  const files: FileIn[] = [];
  if (inp.files.length > perks.filesPerPost) { reject.push({ reason: `أقصى عدد ملفات ليك ${perks.filesPerPost}`, rule: '', severe: false }); A.status = 'fail'; }
  const all: [File, boolean, number][] = [...inp.files.slice(0, perks.filesPerPost).map((f, i) => [f, false, i] as [File, boolean, number]), ...Object.entries(inp.posters).map(([i, f]) => [f, true, Number(i)] as [File, boolean, number])];
  for (const [f, poster, idx] of all) {
    const bytes = new Uint8Array(await f.arrayBuffer());
    const exe = looksExecutable(bytes);
    const type = sniff(bytes);
    const label = poster ? `غلاف الفيديو ${idx + 1}` : `«${f.name.slice(0, 40)}»`;
    if (exe) { reject.push({ reason: `${label}: ملف تنفيذي متنكر (${exe})`, rule: '2.3', severe: true }); A.status = 'fail'; continue; }
    if (!type || !(IMG.has(type) || VID.has(type))) { reject.push({ reason: `${label}: نوع الملف الحقيقي مش صورة JPG/PNG/WebP ولا فيديو MP4/WebM`, rule: '', severe: false }); A.status = 'fail'; continue; }
    if (f.type && f.type !== type && !(f.type === 'image/jpg' && type === 'image/jpeg')) A.detail.push(`${label}: الامتداد كان ${f.type} والحقيقي ${type} — اتعامل على إنه ${type}`);
    if (VID.has(type)) {
      if (poster) { reject.push({ reason: `${label}: الغلاف لازم يكون صورة`, rule: '', severe: false }); A.status = 'fail'; continue; }
      if (!perks.video) { reject.push({ reason: 'رفع الفيديو للأعضاء الموثّقين بس', rule: '', severe: false }); A.status = 'fail'; continue; }
      if (bytes.length > perks.maxVideoBytes) { reject.push({ reason: `${label}: أكبر من ${(perks.maxVideoBytes / 1e6).toFixed(0)} ميجا`, rule: '', severe: false }); A.status = 'fail'; continue; }
    } else if (bytes.length > perks.maxImageBytes) { reject.push({ reason: `${label}: أكبر من ${(perks.maxImageBytes / 1e6).toFixed(1)} ميجا`, rule: '', severe: false }); A.status = 'fail'; continue; }
    const st = stripMetadata(type, bytes);
    if (stillHasLocation(type, st.bytes)) { reject.push({ reason: `${label}: معرفناش نشيل بيانات الموقع منه`, rule: '2.1', severe: false }); A.status = 'fail'; continue; }
    const dim = dimensions(type, st.bytes);
    if (dim && (dim.w < 64 || dim.h < 64 || dim.w > 8000 || dim.h > 8000)) { reject.push({ reason: `${label}: أبعاد غريبة ${dim.w}×${dim.h}`, rule: '', severe: false }); A.status = 'fail'; continue; }
    files.push({ name: f.name.slice(0, 80), type, bytes: st.bytes, removed: st.removed, w: dim?.w, h: dim?.h, poster, forIndex: poster ? idx : undefined });
    A.detail.push(`${label}: ${type} · ${(st.bytes.length / 1024).toFixed(0)} ك.ب${st.removed.length ? ` · اتشال: ${st.removed.join('، ')}` : ' · مفيش بيانات مخفية'}`);
  }
  const videos = files.filter((f) => VID.has(f.type!));
  for (const v of videos) {
    const i = inp.files.findIndex((x) => x.name.slice(0, 80) === v.name);
    if (!files.some((f) => f.poster && f.forIndex === i)) { reject.push({ reason: 'كل فيديو لازم يكون معاه صورة غلاف للفحص', rule: '', severe: false }); A.status = 'fail'; }
  }
  if (!inp.text && !inp.title && !files.length) { reject.push({ reason: 'المنشور فاضي', rule: '', severe: false }); A.status = 'fail'; }
  A.ms = Date.now() - s; steps.push(A);

  // ---------- (b) vision ----------
  s = t0();
  const B: Step = { id: 'b', name: 'فحص الصور بالذكاء الاصطناعي (محتوى + قراءة النص)', status: 'pass', detail: [], ms: 0 };
  const ocr: string[] = [];
  let priceSeen: number | null = null;
  const images = files.filter((f) => IMG.has(f.type!));
  if (!images.length) { B.status = 'skip'; B.detail.push('مفيش صور'); }
  if (reject.length) { B.status = 'skip'; B.detail.push('اتوقف بعد رفض الخطوة السابقة'); }
  else for (const f of images) {
    const [v, labels] = await Promise.all([vision(env, f), classify(env, f)]);
    const lbl = labels.map((l) => `${l.label} ${(l.score * 100).toFixed(0)}%`).join('، ');
    if (!v) { hold.push('فحص الصور بالذكاء الاصطناعي مش متاح دلوقتي — هيراجعه إنسان'); B.status = 'warn'; B.detail.push(`${f.name}: الذكاء الاصطناعي مردش${lbl ? ` · المصنّف: ${lbl}` : ''}`); continue; }
    const conf = Number(v.confidence ?? 0.8);
    if (v.nsfw) { (conf >= 0.6 ? reject : null)?.push({ reason: 'الصورة فيها محتوى جنسي أو غير لائق', rule: '5.1', severe: true }); if (conf < 0.6) hold.push('احتمال محتوى غير لائق'); }
    if (v.violence || v.weapons_or_drugs) { if (conf >= 0.7) reject.push({ reason: 'الصورة فيها عنف أو أسلحة أو ممنوعات', rule: v.weapons_or_drugs ? '5.2' : '5.1', severe: true }); else hold.push('احتمال عنف/ممنوعات'); }
    if (v.hate_symbol) { if (conf >= 0.7) reject.push({ reason: 'الصورة فيها رموز كراهية', rule: '1.3', severe: true }); else hold.push('احتمال رمز كراهية'); }
    if (v.personal_data_visible) hold.push(inp.kind === 'receipt' ? 'الإيصال باين فيه بيانات شخصية — خبّيها قبل النشر' : 'باين في الصورة بيانات شخصية');
    if (v.qr_code) hold.push('الصورة فيها QR — بنتأكد إنه مش بيودّي لموقع نصب');
    if (RISKY_LABELS.test(lbl) && !v.nsfw) hold.push(`المصنّف الثاني شاف «${labels[0]?.label}» — مراجعة إنسان`);
    if (v.ocr_text) ocr.push(String(v.ocr_text).slice(0, 400));
    if (typeof v.price_seen === 'number' && v.price_seen > 0) priceSeen = priceSeen ?? v.price_seen;
    B.detail.push(`${f.poster ? 'غلاف فيديو' : f.name}: ${String(v.summary ?? '').slice(0, 120)}${lbl ? ` · المصنّف: ${lbl}` : ''}${v.ocr_text ? ` · نص: «${String(v.ocr_text).slice(0, 60)}»` : ''}`);
  }
  if (videos.length && !reject.length) { hold.push('الفيديو بيتراجع من إنسان قبل النشر (بنفحص الغلاف بس آليًا)'); if (B.status === 'pass') B.status = 'warn'; }
  if (reject.some((r) => ['5.1', '5.2', '1.3'].includes(r.rule))) B.status = 'fail';
  else if (hold.length && B.status === 'pass') B.status = 'warn';
  B.ms = Date.now() - s; steps.push(B);

  // ---------- (c) text rules + URLs ----------
  s = t0();
  const C: Step = { id: 'c', name: 'مراجعة الكلام والروابط بالقوانين', status: 'pass', detail: [], ms: 0 };
  const pre = reject.length > 0;
  const fullText = [inp.title, inp.text, inp.store].filter(Boolean).join('\n');
  const findings = reject.length ? [] : await textRules(env, fullText, ocr, files.map((f) => ({ name: f.name })));
  if (findings === null) { hold.push('مراجعة الكلام بالذكاء الاصطناعي مش متاحة دلوقتي — هيراجعه إنسان'); C.status = 'warn'; C.detail.push('الذكاء الاصطناعي مردش — اتعمل الفحص الأوفلاين بس'); }
  for (const f of findings ?? []) {
    const r = ruleById(f.rule);
    const sev = (r?.severity ?? 1) >= 5;
    if ((r?.severity ?? 1) >= 2 || sev) reject.push({ reason: `${r?.ar ?? f.rule}: ${f.reason}`, rule: f.rule, severe: sev });
    else hold.push(`${r?.ar ?? f.rule}: ${f.reason}`);
    C.detail.push(`المادة ${f.rule}: ${f.reason}${f.source === 'ai' ? ' [AI]' : ''}`);
  }
  const pd = personalData(fullText);
  if (pd.length && !(findings ?? []).some((x) => x.rule === '2.1')) { reject.push({ reason: `ممنوع نشر بيانات شخصية (${pd.join('، ')})`, rule: '2.1', severe: false }); C.detail.push(`بيانات شخصية: ${pd.join('، ')}`); }
  const scan = Mod.scanLinks(`${fullText}\n${ocr.join(' ')}`);
  if (scan.scam) { reject.push({ reason: `نصب أو طلب فلوس/تواصل برّه الموقع: ${scan.reasons.join('، ')}`, rule: '5.3', severe: true }); C.detail.push(`حارس: ${scan.reasons.join('، ')}`); }
  else if (scan.bad.length) { hold.push(`حارس: ${scan.reasons.join('، ')}`); C.detail.push(`حارس: ${scan.reasons.join('، ')}`); }
  const urls: UrlVerdict[] = [...new Set([inp.url, ...extractUrls(fullText), ...extractUrls(ocr.join(' '))].filter(Boolean))].map(urlReputation);
  for (const u of urls) {
    C.detail.push(`رابط ${u.host}: ${({ trusted: 'متجر معروف ✓', unknown: 'مش معروف', suspicious: 'مريب', malicious: 'تصيّد/ضار' } as const)[u.verdict]}${u.reasons.length ? ` (${u.reasons.join('، ')})` : ''}`);
    if (u.verdict === 'malicious') reject.push({ reason: `رابط ضار أو تصيّد: ${u.host}`, rule: '2.2', severe: true });
    else if (u.verdict === 'suspicious') hold.push(`رابط مريب: ${u.host}`);
    else if (u.verdict === 'unknown' && !tier) hold.push(`رابط لموقع مش معروف من عضو غير موثّق: ${u.host}`);
  }
  if (urls.length > 3) reject.push({ reason: 'روابط كتير في منشور واحد', rule: '3.2', severe: false });
  if (reject.some((r) => r.rule && !['5.1', '5.2', '1.3', '2.3', ''].includes(r.rule))) C.status = 'fail';
  else if (C.status === 'pass' && (findings?.length || urls.some((u) => u.verdict !== 'trusted'))) C.status = urls.some((u) => u.verdict === 'suspicious') || findings?.length ? 'warn' : 'pass';
  if (pre) { C.status = 'skip'; C.detail.unshift('اتوقف بعد رفض خطوة سابقة'); }
  C.ms = Date.now() - s; steps.push(C);

  // ---------- (d) price claim ----------
  s = t0();
  const D: Step = { id: 'd', name: 'مراجعة السعر مع بيانات المتاجر', status: 'pass', detail: [], ms: 0 };
  const claim = inp.price ?? priceSeen;
  let ref: { price: number | null; min90: number | null; median30: number | null; title_ar?: string } | null = null;
  if (inp.productId) ref = await env.DB.prepare(`SELECT price, ${legacyFrom(env) === 'catalog' ? 'low AS min90, med30 AS median30' : 'min90, median30'}, title_ar FROM ${legacyFrom(env)} WHERE id=?`).bind(inp.productId).first<{ price: number | null; min90: number | null; median30: number | null; title_ar: string }>().catch(() => null);
  const pc = priceCheck(claim, ref);
  D.detail.push(pc.note);
  if (inp.price && priceSeen && Math.abs(inp.price - priceSeen) / Math.max(inp.price, priceSeen) > 0.25) { hold.push(`السعر المكتوب (${inp.price}) مختلف عن اللي في الصورة (${priceSeen})`); D.detail.push('السعر المكتوب مختلف عن الصورة'); D.status = 'warn'; }
  if (pc.verdict === 'fake') { reject.push({ reason: pc.note, rule: '4.1', severe: false }); D.status = 'fail'; }
  else if (pc.verdict === 'suspicious') { hold.push(pc.note); D.status = 'warn'; }
  else if (pc.verdict === 'unverified') D.status = claim ? 'warn' : 'skip';
  if (pre) D.status = 'skip';
  D.ms = Date.now() - s; steps.push(D);

  // ---------- (e) decision ----------
  const E: Step = { id: 'e', name: 'القرار', status: 'pass', detail: [], ms: 0 };
  let decision: Decision;
  if (reject.length) decision = { status: 'rejected', reason: [...new Set(reject.map((r) => r.reason))].join(' · '), rules: [...new Set(reject.map((r) => r.rule).filter(Boolean))], severe: reject.some((r) => r.severe) };
  else if (hold.length) decision = { status: 'held', reason: [...new Set(hold)].join(' · '), rules: [], severe: false };
  else decision = { status: 'published', reason: 'عدّى كل الفحوصات', rules: [], severe: false };
  E.status = decision.status === 'published' ? 'pass' : decision.status === 'held' ? 'warn' : 'fail';
  E.detail.push(decision.status === 'published' ? 'اتنشر ✅' : decision.status === 'held' ? `مستني مراجعة إنسان: ${decision.reason}` : `اترفض: ${decision.reason}`);
  steps.push(E);
  return { steps, decision, files };
}

/** Persist the outcome: bytes only for publish/hold, the full step log always, strikes on rejection. */
export async function commitUpload(env: Env, a: Authed, inp: UploadInput, tier: Awaited<ReturnType<typeof activeTier>>, r: Awaited<ReturnType<typeof runPipeline>>) {
  const id = uid('up_');
  const media: { id: string; name: string; type: string; size: number; url: string; poster?: boolean; w?: number; h?: number; stored?: false }[] = [];
  if (r.decision.status === 'rejected') for (const f of r.files) media.push({ id: '', name: f.name, type: f.type ?? '', size: f.bytes.length, url: '', poster: f.poster || undefined, stored: false });
  else {
    for (const f of r.files) {
      if (!(await rateLimit(env, `kvw:${cairoDay()}`, 700, 86400))) { r.decision = { status: 'held', reason: 'وصلنا لحد التخزين المجاني اليومي — المنشور هيتراجع ويتنشر بكرة', rules: [], severe: false }; break; }
      const mid = uid('um_');
      await env.KV.put(`umedia:${mid}`, f.bytes, { expirationTtl: 365 * 86400, metadata: { type: f.type, up: id } });
      media.push({ id: mid, name: f.name, type: f.type!, size: f.bytes.length, url: `/api/v2/uploads/media/${mid}`, poster: f.poster || undefined, w: f.w, h: f.h });
    }
  }
  let postId: string | null = null;
  if (r.decision.status === 'published') postId = await publish(env, a.user.id, id, inp, media);
  await env.DB.prepare('INSERT INTO uploads (id,user_id,kind,text,title,price,store,url,product_id,media,status,reason,steps,rules,priority,post_id,created_at,decided_by,decided_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(id, a.user.id, inp.kind, inp.text, inp.title || null, inp.price, inp.store || null, inp.url || null, inp.productId || null, JSON.stringify(media), r.decision.status, r.decision.reason.slice(0, 1000), JSON.stringify(r.steps).slice(0, 12000), JSON.stringify(r.decision.rules), tier ? 1 : 0, postId, nowIso(), r.decision.status === 'held' ? null : 'ai', r.decision.status === 'held' ? null : nowIso()).run();
  await logAgent(env, 'nabil', 'upload-moderation', `${inp.title} ${inp.text}`.slice(0, 300), `${r.decision.status}: ${r.decision.reason}`.slice(0, 600), env.VISION_MODEL, r.steps.reduce((s, x) => s + x.ms, 0), false).catch(() => undefined);
  let strike: Awaited<ReturnType<typeof applyStrike>> | null = null;
  if (r.decision.status === 'rejected' && (r.decision.rules.length || r.decision.severe)) strike = await applyStrike(env, a.user.id, id, r.decision.reason, r.decision.severe);
  if (r.decision.status === 'published') await evaluateUser(env, a.user, true).catch(() => undefined);
  return { id, postId, media, strike };
}

async function publish(env: Env, authorId: string, uploadId: string, inp: UploadInput | { text: string; title: string | null; price: number | null; store: string | null; url: string | null; productId: string | null; kind: string; groupId?: string }, media: { id: string; name: string; type: string; size: number; url: string; poster?: boolean }[]) {
  await ensureSeed(env);
  const postId = uid('p_');
  const head = [inp.title, inp.price ? `💰 ${Math.round(inp.price).toLocaleString('en-US')}\u00a0ج.م` : '', inp.store ? `🏬 ${inp.store}` : '', inp.url || ''].filter(Boolean).join('\n');
  const text = [head, inp.text].filter(Boolean).join('\n\n').slice(0, 4000);
  const att = media.filter((m) => !m.poster).map((m) => ({ id: m.id, name: m.name, type: m.type, size: m.size, url: m.url }));
  await env.DB.prepare('INSERT INTO posts (id,author_id,group_id,text,attachments,product_id,kind,created_at) VALUES (?,?,?,?,?,?,?,?)')
    .bind(postId, authorId, ('groupId' in inp && inp.groupId) || 'general', text, JSON.stringify(att), inp.productId || null, inp.kind === 'post' ? 'post' : 'deal', nowIso()).run();
  await grantXp(env, authorId, XP.post, `upload:${uploadId}`).catch(() => undefined);
  return postId;
}

/** Escalating strikes for rejected uploads: warning → 3-day upload cooldown → 24h mute → badge revoked (+30-day cooldown).
 *  From the 5th strike a PERMANENT BAN is only proposed to the owner (never automatic). All strikes are appealable. */
export async function applyStrike(env: Env, userId: string, uploadId: string | null, reason: string, severe: boolean) {
  const active = Number((await env.DB.prepare("SELECT COUNT(*) AS n FROM upload_strikes WHERE user_id=? AND created_at>? AND action<>'ban_proposal' AND COALESCE(appeal_status,'')<>'accepted'").bind(userId, new Date(Date.now() - 90 * 86400_000).toISOString()).first<{ n: number }>())?.n ?? 0);
  const step = strikeStep(strikeLevelFor(active, severe));
  const hours = step.action === 'revoke' ? 30 * 24 : step.hours;
  const until = hours ? new Date(Date.now() + hours * 3600_000).toISOString() : null;
  const id = uid('stk_');
  await env.DB.prepare('INSERT INTO upload_strikes (id,user_id,upload_id,level,action,until,reason,created_at) VALUES (?,?,?,?,?,?,?,?)').bind(id, userId, uploadId, step.level, step.action, until, reason.slice(0, 500), nowIso()).run();
  if (step.action === 'mute') {
    // Same path as the community moderator agents (T-17): penalties + mod_log + appeal link, capped at 24h.
    await Mod.applyAuto(env, { userId, action: 'mute', minutes: 24 * 60, reason: `مخالفات رفع متكررة (إنذار ${step.level}): ${reason}`.slice(0, 400), evidence: reason.slice(0, 200), where: 'upload', ref: uploadId, agent: 'nabil', by: 'upload-strike' });
    await grantXp(env, userId, XP.mute, 'upload-strike').catch(() => undefined);
  } else if (step.action === 'warning') await grantXp(env, userId, XP.warning, 'upload-strike').catch(() => undefined);
  let revoked = false;
  if (step.action === 'revoke') revoked = await revoke(env, userId, `مخالفات رفع متكررة: ${reason}`.slice(0, 300), 'auto:strike');
  let proposalId: string | null = null;
  if (step.proposeBan) {
    // Never automatic: a pending owner proposal in the Hub's moderation queue (mod_proposals).
    proposalId = await Mod.propose(env, { userId, action: 'ban', reason: `اقتراح حظر نهائي بعد ${step.level} مخالفات رفع: ${reason}`.slice(0, 600), evidence: reason.slice(0, 300), ref: uploadId, agent: 'nabil' });
    await opsLog(env, 'nabil', 'proposal', `⚖️ اقتراح حظر نهائي لعضو بعد ${step.level} مخالفات رفع (مستني موافقتك)`, { userId, uploadId, proposalId }, 'warn').catch(() => undefined);
  }
  await env.KV.delete(`trust:eval:${userId}`).catch(() => undefined);
  const messageAr = `⚖️ نبيل (🤖 وكيل الإشراف): ${step.ar}${until ? ` لحد ${cairoTime(until)}` : ''}. ${revoked ? 'شارة التوثيق اتسحبت. ' : ''}لو شايف إن ده غلط قدّم تظلم.`;
  return { id, level: step.level, action: step.action, until, revoked, proposeBan: step.proposeBan, proposalId, messageAr };
}

/** Owner decision on a held upload. */
export async function decideHeld(env: Env, who: string, id: string, approve: boolean, note: string) {
  const u = await env.DB.prepare('SELECT * FROM uploads WHERE id=?').bind(id).first<Record<string, any>>();
  if (!u) fail(404, 'not_found', 'مش موجود');
  if (u!.status !== 'held' && !(u!.status === 'rejected' && u!.appeal_status === 'pending')) return { ok: true, already: u!.status };
  if (approve) {
    const media = JSON.parse(u!.media || '[]') as { id: string; name: string; type: string; size: number; url: string; poster?: boolean; stored?: false }[];
    if (media.some((m) => m.stored === false)) {
      // Rejected files were never stored (privacy): accept the appeal, clear the strike, ask for a re-upload.
      await env.DB.prepare("UPDATE uploads SET appeal_status='accepted', decided_by=?, decided_at=?, reason=? WHERE id=?").bind(who, nowIso(), `التظلم اتقبل — الإنذار اتشال. ارفع المنشور تاني${note ? ` (${note})` : ''}`.slice(0, 500), id).run();
      await env.DB.prepare("UPDATE upload_strikes SET appeal_status='accepted' WHERE upload_id=?").bind(id).run();
      await env.KV.delete(`trust:eval:${u!.user_id}`).catch(() => undefined);
      return { ok: true, reupload: true };
    }
    const postId = await publish(env, u!.user_id, id, { text: u!.text, title: u!.title, price: u!.price, store: u!.store, url: u!.url, productId: u!.product_id, kind: u!.kind }, media);
    await env.DB.prepare("UPDATE uploads SET status='published', post_id=?, decided_by=?, decided_at=?, reason=?, appeal_status=CASE WHEN appeal_status='pending' THEN 'accepted' ELSE appeal_status END WHERE id=?").bind(postId, who, nowIso(), `وافق المراجع${note ? `: ${note}` : ''}`.slice(0, 500), id).run();
    if (u!.appeal_status === 'pending') await env.DB.prepare("UPDATE upload_strikes SET appeal_status='accepted' WHERE upload_id=?").bind(id).run();
    return { ok: true, postId };
  }
  await env.DB.prepare("UPDATE uploads SET status='rejected', decided_by=?, decided_at=?, reason=?, appeal_status=CASE WHEN appeal_status='pending' THEN 'rejected' ELSE appeal_status END WHERE id=?").bind(who, nowIso(), (note || u!.reason || 'رفض المراجع').slice(0, 500), id).run();
  for (const m of JSON.parse(u!.media || '[]') as { id: string }[]) await env.KV.delete(`umedia:${m.id}`).catch(() => undefined);
  return { ok: true };
}
