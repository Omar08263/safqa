// 💠 Verified badges (/verify) and moderated uploads (/upload). Talks to the real edge API (trust/*, uploads/*).
import { Link } from '@tanstack/react-router';
import { Ban, CheckCircle2, CircleDashed, Clock, FileImage, Film, Globe, Loader2, Receipt, ShieldAlert, Sparkles, Upload as UploadIcon, XCircle } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { type BadgeTier, badgeLabel, invalidateBadges, SafqaSeal } from '../components/verified-badge';
import { Button } from '../components/ui/button';
import { Card, PageHeader, Reveal, useToast } from '../fx/fx';
import { edge, EdgeError, signedInToBackend } from '../lib/edge';
import { feedback } from '../lib/sound';
import { useTr } from '../lib/tr';
import '../styles-trust.css';

type Step = { id: string; name: string; status: 'pass' | 'warn' | 'fail' | 'skip'; detail: string[]; ms: number };
type Perks = { uploadsPerDay: number; maxImageBytes: number; video: boolean; maxVideoBytes: number; priority: boolean; highlight: boolean; earlyAccess: boolean; customTheme: boolean; filesPerPost: number };
type Info = { tiers: Record<BadgeTier, { ar: string; desc: string }>; themes: { id: string; ar: string; from: string; to: string }[]; pipeline: { id: string; ar: string }[]; ladder: { level: number; ar: string }[]; perks: Record<'none' | BadgeTier, Perks>; minAgeDays: number; minScore: number };
type Me = {
  eligible: boolean; score: number; criteria: { id: string; ar: string; ok: boolean; have: string; need: string }[]; tier: BadgeTier | null; perks: Perks;
  verification: { tier: BadgeTier; status: string; theme: string | null; domain: string | null; revokeReason: string | null; appealStatus: string | null; grantedAt: string | null } | null;
  strikes: { id: string; level: number; action: string; until: string | null; reason: string; appeal_status: string | null; created_at: string }[];
  uploads: { id: string; kind: string; title: string | null; price: number | null; status: string; reason: string | null; steps: Step[]; post_id: string | null; appeal_status: string | null; created_at: string }[];
  claims: { domain: string; token: string; status: string }[];
};

const fmtMB = (b: number) => `${(b / 1e6).toFixed(1)}\u00a0م.ب`;
const cairo = (iso: string | null) => (iso ? new Date(iso).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
function useInfo() {
  const [info, setInfo] = useState<Info | null>(null);
  useEffect(() => { edge<Info>('/api/v2/trust/info').then(setInfo).catch(() => setInfo(null)); }, []);
  return info;
}
function useMe() {
  const [me, setMe] = useState<Me | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = (fresh = false) => { if (!signedInToBackend()) { setErr('login'); return; } edge<Me>(`/api/v2/trust/me${fresh ? '?fresh=1' : ''}`).then((m) => { setMe(m); setErr(null); }).catch((e) => setErr(e instanceof EdgeError ? e.message : 'error')); };
  useEffect(() => load(), []);
  return { me, err, reload: load };
}
function LoginNeeded() {
  const tr = useTr();
  return <Card className="text-center"><p className="font-semibold">{tr('سجّل دخول الأول عشان تشوف حالتك وترفع عروض.', 'Sign in first.')}</p><Link to="/login" className="btn-primary mt-3 inline-flex">{tr('تسجيل الدخول', 'Sign in')}</Link></Card>;
}
const ICON: Record<Step['status'], ReactNode> = {
  pass: <CheckCircle2 className="h-5 w-5 text-emerald-500" />, warn: <Clock className="h-5 w-5 text-amber-500" />, fail: <XCircle className="h-5 w-5 text-red-500" />, skip: <CircleDashed className="h-5 w-5 text-muted" />,
};

// =====================================================================================================
export function VerifyPage() {
  const tr = useTr();
  const toast = useToast();
  const info = useInfo();
  const { me, err, reload } = useMe();
  const [domain, setDomain] = useState('');
  const [claim, setClaim] = useState<{ domain: string; token: string; file: { url: string } } | null>(null);
  const [appeal, setAppeal] = useState('');
  const [busy, setBusy] = useState('');
  const v = me?.verification;
  const act = async (k: string, fn: () => Promise<unknown>) => { setBusy(k); try { await fn(); } catch (e) { feedback('error', 'warning'); toast(e instanceof Error ? e.message : 'error'); } finally { setBusy(''); } };

  return (
    <div className="space-y-8 trust-page">
      <PageHeader kicker={tr('شارة صفقة', 'Safqa badge')} title={tr('التوثيق والامتيازات', 'Verification & perks')} lede={tr('شارة توثيق أصلية من صفقة — بتتاخد بالاستحقاق: حساب حقيقي، قديم، مشاركاته مفيدة ومن غير مخالفات. والمتاجر بتتوثّق بإثبات ملكية الدومين.', 'An original Safqa badge, earned by real, clean, helpful accounts.')}>
        <div className="seal-row flex items-end gap-3" aria-hidden="true">
          {(['user', 'store', 'official'] as BadgeTier[]).map((t, i) => <span key={t} className="seal-float" style={{ animationDelay: `${i * 0.4}s` }}><SafqaSeal tier={t} size={i === 1 ? 64 : 48} /></span>)}
        </div>
      </PageHeader>

      <div className="grid gap-4 sm:grid-cols-3 [&>*]:min-w-0">
        {(['user', 'store', 'official'] as BadgeTier[]).map((t, i) => (
          <Reveal key={t} delay={i * 80}>
            <Card className={`tier-card tier-${t} h-full`}>
              <div className="flex items-center gap-3"><span className="seal-pop"><SafqaSeal tier={t} size={40} /></span><div className="min-w-0"><h3 className="font-bold">{badgeLabel(t).ar}</h3><p className="text-xs text-muted">{t === 'user' ? tr('أزرق', 'Blue') : t === 'store' ? tr('دهبي', 'Gold') : tr('رمادي', 'Grey')}</p></div></div>
              <p className="mt-3 text-sm text-muted">{info?.tiers[t]?.desc}</p>
            </Card>
          </Reveal>
        ))}
      </div>

      {err === 'login' ? <LoginNeeded /> : err ? <Card className="flex items-center gap-3"><span className="text-sm text-muted">{tr('حالتك مش ظاهرة دلوقتي', 'Your status is not showing right now')}</span><Button variant="secondary" onClick={() => reload()}>{tr('جرّب تاني', 'Try again')}</Button></Card> : !me ? <Card className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" />{tr('بنحسب حالتك…', 'Checking…')}</Card> : (
        <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr] [&>*]:min-w-0">
          <Card>
            <div className="flex flex-wrap items-center gap-3">
              {me.tier ? <span className="seal-pop"><SafqaSeal tier={me.tier} size={52} /></span> : <span className="grid h-[52px] w-[52px] place-items-center rounded-2xl bg-accent"><CircleDashed className="h-6 w-6 text-muted" /></span>}
              <div className="min-w-0 flex-1">
                <h2 className="text-lg font-bold">{me.tier ? `${badgeLabel(me.tier).ar} ✨` : v?.status === 'revoked' ? tr('الشارة مسحوبة', 'Badge revoked') : tr('لسه مش موثّق', 'Not verified yet')}</h2>
                <p className="text-sm text-muted">{me.tier ? tr('الامتيازات مفعّلة على حسابك.', 'Perks are active.') : me.eligible ? tr('مستوفي الشروط — الشارة بتتفعّل تلقائيًا.', 'Eligible.') : tr('كمّل الشروط اللي تحت والشارة هتتفعّل لوحدها.', 'Meet the criteria below.')}</p>
              </div>
              <div className="score-ring" style={{ ['--p' as string]: `${me.score}` }}><bdi className="num">{me.score}</bdi></div>
            </div>
            <ul className="mt-4 space-y-2">
              {me.criteria.map((c) => (
                <li key={c.id} className={`crit flex items-start gap-3 rounded-2xl p-3 ${c.ok ? 'crit-ok' : 'bg-accent/60'}`}>
                  {c.ok ? <CheckCircle2 className="mt-0.5 h-5 w-5 flex-none text-emerald-500" /> : <CircleDashed className="mt-0.5 h-5 w-5 flex-none text-muted" />}
                  <div className="min-w-0 flex-1"><p className="font-semibold">{c.ar}</p><p className="text-xs text-muted">{tr('عندك', 'You')}: <bdi>{c.have}</bdi> · {tr('المطلوب', 'Need')}: <bdi>{c.need}</bdi></p></div>
                </li>
              ))}
            </ul>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button variant="secondary" disabled={busy === 'fresh'} onClick={() => act('fresh', async () => { reload(true); invalidateBadges(); feedback('magic'); })}>{tr('🔄 افحص تاني دلوقتي', 'Re-check now')}</Button>
              <Link to="/upload" className="btn-primary inline-flex items-center gap-1"><UploadIcon className="h-4 w-4" />{tr('ارفع عرض', 'Upload a deal')}</Link>
            </div>
            {v?.status === 'revoked' ? (
              <div className="mt-4 rounded-2xl border border-red-500/30 p-3">
                <p className="text-sm font-semibold text-red-500"><ShieldAlert className="me-1 inline h-4 w-4" />{tr('سبب السحب', 'Reason')}: {v.revokeReason}</p>
                {v.appealStatus === 'pending' ? <p className="mt-2 text-sm text-muted">{tr('التظلم بتاعك مستني رد الإدارة.', 'Appeal pending.')}</p> : (
                  <div className="mt-2 flex flex-col gap-2"><textarea className="input min-h-[80px]" value={appeal} onChange={(e) => setAppeal(e.target.value)} placeholder={tr('اشرح ليه شايف إن السحب غلط…', 'Why is this wrong?')} />
                    <Button disabled={busy === 'appeal' || appeal.trim().length < 10} onClick={() => act('appeal', async () => { const r = await edge<{ message: string }>('/api/v2/trust/appeal', { body: { text: appeal } }); toast(r.message); feedback('success'); reload(); })}>{tr('قدّم تظلم', 'Appeal')}</Button></div>
                )}
              </div>
            ) : null}
          </Card>

          <div className="space-y-6">
            <Card>
              <h3 className="font-bold">{tr('🎁 الامتيازات', 'Perks')}</h3>
              {info ? (
                <table className="perk-table mt-3 w-full text-sm">
                  <thead><tr><th className="text-start">{tr('الميزة', 'Perk')}</th><th>{tr('عادي', 'Basic')}</th><th><SafqaSeal tier="user" size={16} /></th><th><SafqaSeal tier="store" size={16} /></th></tr></thead>
                  <tbody>
                    <tr><td>{tr('رفع في اليوم', 'Uploads/day')}</td><td><bdi className="num">{info.perks.none.uploadsPerDay}</bdi></td><td><bdi className="num">{info.perks.user.uploadsPerDay}</bdi></td><td><bdi className="num">{info.perks.store.uploadsPerDay}</bdi></td></tr>
                    <tr><td>{tr('حجم الصورة', 'Image size')}</td><td><bdi>{fmtMB(info.perks.none.maxImageBytes)}</bdi></td><td><bdi>{fmtMB(info.perks.user.maxImageBytes)}</bdi></td><td><bdi>{fmtMB(info.perks.store.maxImageBytes)}</bdi></td></tr>
                    <tr><td>{tr('فيديو قصير', 'Short video')}</td><td>—</td><td>✓</td><td>✓</td></tr>
                    <tr><td>{tr('أولوية في المراجعة والنشر', 'Priority posting')}</td><td>—</td><td>✓</td><td>✓</td></tr>
                    <tr><td>{tr('تمييز البروفايل وثيم خاص', 'Profile highlight & theme')}</td><td>—</td><td>✓</td><td>✓</td></tr>
                    <tr><td>{tr('تجربة المميزات الجديدة بدري', 'Early access')}</td><td>—</td><td>✓</td><td>✓</td></tr>
                  </tbody>
                </table>
              ) : null}
            </Card>
            {me.tier && info ? (
              <Card>
                <h3 className="font-bold">{tr('🎨 ثيم البروفايل', 'Profile theme')}</h3>
                <div className="mt-3 grid grid-cols-3 gap-2">
                  {info.themes.map((t) => (
                    <button key={t.id} type="button" className={`theme-chip ${v?.theme === t.id ? 'on' : ''}`} style={{ background: `linear-gradient(135deg, ${t.from}, ${t.to})` }} onClick={() => act(`th-${t.id}`, async () => { await edge('/api/v2/trust/theme', { body: { theme: t.id } }); feedback('pop'); reload(); invalidateBadges(); })}>{t.ar}</button>
                  ))}
                </div>
              </Card>
            ) : null}
            <Card>
              <h3 className="flex items-center gap-2 font-bold"><Globe className="h-4 w-4" />{tr('توثيق متجر أو علامة تجارية', 'Verify a store')}</h3>
              <p className="mt-1 text-sm text-muted">{tr('اكتب دومين متجرك، وحط الكود اللي هيظهر في سجل TXT أو في ملف على موقعك، وبعدين اضغط «افحص».', 'Prove domain ownership via DNS TXT or a file.')}</p>
              <div className="mt-3 flex gap-2"><input className="input min-w-0 flex-1" dir="ltr" value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="mystore.com" />
                <Button variant="secondary" disabled={!domain || busy === 'claim'} onClick={() => act('claim', async () => { setClaim(await edge('/api/v2/trust/store/start', { body: { domain } })); feedback('tap'); })}>{tr('ابدأ', 'Start')}</Button></div>
              {claim ? (
                <div className="mt-3 space-y-2 rounded-2xl bg-accent/60 p-3 text-sm">
                  <p>{tr('1) سجل DNS من نوع TXT على', '1) DNS TXT on')} <code dir="ltr">{claim.domain}</code>:</p>
                  <code dir="ltr" className="block select-all break-all rounded-xl bg-card p-2">{claim.token}</code>
                  <p>{tr('2) أو ملف نصي فيه نفس الكود على', '2) or a text file at')}</p>
                  <code dir="ltr" className="block break-all rounded-xl bg-card p-2">{claim.file.url}</code>
                  <Button disabled={busy === 'check'} onClick={() => act('check', async () => { const r = await edge<{ ok: boolean; message: string }>('/api/v2/trust/store/check', { body: { domain: claim.domain } }); toast(r.message); feedback(r.ok ? 'success' : 'soft'); if (r.ok) { reload(true); invalidateBadges(); } })}>{tr('افحص', 'Check')}</Button>
                </div>
              ) : null}
            </Card>
          </div>
        </div>
      )}

      {info ? (
        <Card>
          <h3 className="font-bold">{tr('⚖️ العقوبات على الرفع المرفوض', 'Upload strikes')}</h3>
          <ol className="mt-3 grid gap-2 sm:grid-cols-5">
            {info.ladder.map((l) => <li key={l.level} className="ladder-step rounded-2xl bg-accent/60 p-3 text-sm"><span className="num font-bold text-primary">{l.level}</span> · {l.ar}</li>)}
          </ol>
          <p className="mt-2 text-xs text-muted">{tr('كل عقوبة ليها تظلم. الحظر النهائي ومسح البيانات مش أوتوماتيك أبدًا — بيستنوا موافقة صاحب الموقع.', 'Every strike can be appealed; permanent bans need the owner.')}</p>
        </Card>
      ) : null}
    </div>
  );
}

// =====================================================================================================
async function compress(file: File, max = 1600, q = 0.82): Promise<File> {
  const bmp = await createImageBitmap(file);
  try {
    const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    const webp: Blob | null = await new Promise((r) => c.toBlob(r, 'image/webp', q));
    const blob = webp && webp.type === 'image/webp' ? webp : ((await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', q))) as Blob);
    return new File([blob], file.name.replace(/\.\w+$/, blob.type === 'image/webp' ? '.webp' : '.jpg'), { type: blob.type });
  } finally {
    bmp.close();
  }
}
async function videoPoster(file: File): Promise<{ poster: File; duration: number }> {
  if (!file.type.startsWith('video/')) throw new Error('video');
  const url = URL.createObjectURL(file);
  try {
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto';
    const parsed = new URL(url);
    if (parsed.protocol !== 'blob:' || parsed.origin !== location.origin) throw new Error('video');
    v.setAttribute('src', parsed.href);
    await new Promise<void>((res, rej) => {
      const t = setTimeout(() => rej(new Error('timeout')), 8000);
      v.onloadeddata = () => { clearTimeout(t); res(); };
      v.onerror = () => { clearTimeout(t); rej(new Error('video')); };
    });
    v.currentTime = Math.min(1, (v.duration || 2) / 2);
    await new Promise<void>((res) => {
      const t = setTimeout(res, 1500);
      v.onseeked = () => { clearTimeout(t); res(); };
    });
    const c = document.createElement('canvas');
    const s = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight));
    c.width = Math.round(v.videoWidth * s); c.height = Math.round(v.videoHeight * s);
    c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
    const blob = (await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.8))) as Blob;
    return { poster: new File([blob], 'poster.jpg', { type: 'image/jpeg' }), duration: v.duration };
  } finally { URL.revokeObjectURL(url); }
}
type Picked = { file: File; preview: string; poster?: File; kind: 'image' | 'video' };
type Result = { ok: boolean; id: string; status: 'published' | 'held' | 'rejected'; reason: string; steps: Step[]; postId: string | null; strike: { level: number; action: string; messageAr: string; id: string } | null };

export function UploadPage() {
  const tr = useTr();
  const toast = useToast();
  const info = useInfo();
  const { me, err, reload } = useMe();
  const [kind, setKind] = useState<'deal' | 'receipt' | 'post'>('deal');
  const [f, setF] = useState({ title: '', price: '', store: '', url: '', text: '', productId: new URLSearchParams(location.search).get('product') ?? '' });
  const [files, setFiles] = useState<Picked[]>([]);
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState(-1);
  const [res, setRes] = useState<Result | null>(null);
  const [appeal, setAppeal] = useState<{ id: string; strike?: boolean } | null>(null);
  const [appealText, setAppealText] = useState('');
  const timer = useRef<number | null>(null);
  const perks = me?.perks;

  const pick = async (list: FileList | null) => {
    if (!list || !perks) return;
    const out: Picked[] = [...files];
    for (const file of Array.from(list)) {
      if (out.length >= perks.filesPerPost) { toast(tr(`أقصى عدد ${perks.filesPerPost} ملفات`, 'Too many files')); break; }
      try {
        if (file.type.startsWith('video/')) {
          if (!perks.video) { toast(tr('الفيديو للموثّقين بس', 'Video is for verified members')); continue; }
          if (file.size > perks.maxVideoBytes) { toast(tr(`الفيديو أكبر من ${fmtMB(perks.maxVideoBytes)}`, 'Video too large')); continue; }
          const { poster, duration } = await videoPoster(file);
          if (duration > 31) { toast(tr('الفيديو لازم يكون 30 ثانية أو أقل', 'Max 30 seconds')); continue; }
          out.push({ file, poster, preview: URL.createObjectURL(poster), kind: 'video' });
        } else if (file.type.startsWith('image/')) {
          const c = await compress(file);
          if (c.size > perks.maxImageBytes) { toast(tr('الصورة كبيرة حتى بعد الضغط', 'Image too large')); continue; }
          out.push({ file: c, preview: URL.createObjectURL(c), kind: 'image' });
        } else toast(tr('صور أو فيديو بس', 'Images or video only'));
      } catch { toast(tr('معرفناش نقرا الملف ده', 'Could not read file')); }
    }
    setFiles(out);
    feedback('shutter');
  };

  const submit = async () => {
    setBusy(true); setRes(null); setPhase(0); feedback('whoosh');
    timer.current = window.setInterval(() => setPhase((p) => Math.min(p + 1, 3)), 1400);
    try {
      const fd = new FormData();
      fd.set('kind', kind);
      for (const [k, val] of Object.entries(f)) if (val) fd.set(k, val);
      files.forEach((p, i) => { fd.append('files', p.file, p.file.name); if (p.poster) fd.set(`poster_${i}`, p.poster, 'poster.jpg'); });
      let r: Result;
      try { r = await edge<Result>('/api/v2/uploads', { raw: fd }); } catch (e) { if (e instanceof EdgeError && e.status === 422 && e.data) r = e.data as Result; else throw e; }
      setRes(r);
      feedback(r.status === 'published' ? 'deal' : r.status === 'held' ? 'chime' : 'error', r.status === 'rejected' ? 'warning' : 'success');
      if (r.status === 'published') { setFiles([]); setF((x) => ({ ...x, title: '', price: '', text: '', url: '' })); }
      reload();
    } catch (e) { toast(e instanceof Error ? e.message : 'error'); feedback('error', 'warning'); }
    finally { if (timer.current) clearInterval(timer.current); setPhase(-1); setBusy(false); }
  };
  const sendAppeal = async () => {
    if (!appeal) return;
    try {
      const r = await edge<{ message: string }>(appeal.strike ? `/api/v2/uploads/strikes/${appeal.id}/appeal` : `/api/v2/uploads/${appeal.id}/appeal`, { body: { text: appealText } });
      toast(r.message); feedback('success'); setAppeal(null); setAppealText(''); reload();
    } catch (e) { toast(e instanceof Error ? e.message : 'error'); }
  };
  const field = (k: keyof typeof f, label: string, opts: { dir?: 'ltr'; inputMode?: 'decimal'; ph?: string } = {}) => (
    <label className="flex min-w-0 flex-col gap-1 text-sm"><span className="font-semibold">{label}</span><input className="input" dir={opts.dir} inputMode={opts.inputMode} placeholder={opts.ph} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>
  );

  return (
    <div className="space-y-8 trust-page">
      <PageHeader kicker={tr('رفع آمن', 'Safe upload')} title={tr('ارفع عرض أو إيصال', 'Upload a deal')} lede={tr('أي حاجة بترفعها بتعدّي على فحص صارم من 5 خطوات قبل ما حد يشوفها. بيانات الموقع والكاميرا بتتمسح من الصور تلقائيًا.', 'Every upload passes a strict 5-step check before anyone sees it.')} icon={<UploadIcon className="h-6 w-6" />} />

      {err === 'login' ? <LoginNeeded /> : err || !me || !perks ? <Card className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" />…</Card> : (
        <div className="grid gap-6 lg:grid-cols-[1.25fr_1fr] [&>*]:min-w-0">
          <Card>
            <div className="mb-4 flex flex-wrap items-center gap-2">
              {([['deal', '🏷️', tr('عرض', 'Deal')], ['receipt', '🧾', tr('إيصال شراء', 'Receipt')], ['post', '💬', tr('منشور', 'Post')]] as const).map(([k, e, l]) => (
                <button key={k} type="button" className={`btn-chip ${kind === k ? 'on' : ''}`} onClick={() => { setKind(k); feedback('tap'); }}>{e} {l}</button>
              ))}
              <span className="ms-auto text-xs text-muted">{me.tier ? <><SafqaSeal tier={me.tier} size={14} /> </> : null}{tr('حدك النهارده', 'Daily limit')}: <bdi className="num">{perks.uploadsPerDay}</bdi></span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {field('title', tr('العنوان', 'Title'), { ph: tr('مثلاً: سماعة JBL بخصم حقيقي', 'e.g. JBL headphones') })}
              {field('price', tr('السعر (جنيه)', 'Price (EGP)'), { dir: 'ltr', inputMode: 'decimal', ph: '1299' })}
              {field('store', tr('المتجر', 'Store'), { ph: tr('أمازون، نون، بي تك…', 'Amazon, Noon…') })}
              {field('url', tr('رابط المنتج', 'Product link'), { dir: 'ltr', ph: 'https://' })}
            </div>
            <label className="mt-3 flex flex-col gap-1 text-sm"><span className="font-semibold">{tr('التفاصيل', 'Details')}</span><textarea className="input min-h-[96px]" value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} placeholder={tr('اكتب ليه العرض ده حلو…', 'Why is this a good deal?')} /></label>
            <div className="mt-3">
              <label className="drop-zone flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-border p-5 text-center text-sm hover:bg-accent/50">
                <span className="drop-ico flex gap-2"><FileImage className="h-6 w-6" />{perks.video ? <Film className="h-6 w-6" /> : null}<Receipt className="h-6 w-6" /></span>
                <span>{tr('اختار صور', 'Pick images')}{perks.video ? tr(' أو فيديو قصير (30 ثانية)', ' or a short video') : ''} · {tr('أقصى', 'max')} <bdi className="num">{perks.filesPerPost}</bdi></span>
                <span className="text-xs text-muted">{tr('الصور بتتضغط وبيتشال منها الموقع (GPS) على جهازك قبل الرفع', 'Compressed and stripped of GPS on your device')}</span>
                <input type="file" className="sr-only" multiple accept={perks.video ? 'image/jpeg,image/png,image/webp,video/mp4,video/webm' : 'image/jpeg,image/png,image/webp'} onChange={(e) => { pick(e.target.files); e.target.value = ''; }} />
              </label>
              {files.length ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  {files.map((p, i) => (
                    <div key={p.preview} className="thumb relative h-20 w-20 overflow-hidden rounded-xl border border-border">
                      <img src={p.preview} alt="" className="h-full w-full object-cover" decoding="async" />
                      {p.kind === 'video' ? <Film className="absolute bottom-1 start-1 h-4 w-4 text-white drop-shadow" /> : null}
                      <button type="button" className="absolute end-1 top-1 rounded-full bg-black/60 px-1.5 text-xs text-white" aria-label={tr('شيل', 'Remove')} onClick={() => setFiles(files.filter((_, j) => j !== i))}>×</button>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
            <Button className="mt-4 w-full" size="lg" disabled={busy || (!f.title && !f.text && !files.length)} onClick={submit}>{busy ? <><Loader2 className="h-4 w-4 animate-spin" /> {tr('بنفحص…', 'Checking…')}</> : <><Sparkles className="h-4 w-4" /> {tr('افحص وانشر', 'Check & publish')}</>}</Button>
          </Card>

          <div className="space-y-6">
            <Card>
              <h3 className="font-bold">{tr('🛡️ خطوات الفحص', 'Checks')}</h3>
              <ol className="mt-3 space-y-2">
                {(res?.steps ?? info?.pipeline.map((p) => ({ id: p.id, name: p.ar, status: 'skip' as const, detail: [], ms: 0 })) ?? []).map((s, i) => {
                  const running = busy && phase >= i && !res;
                  return (
                    <li key={s.id} className={`pipe-step flex gap-3 rounded-2xl p-3 ${res ? `st-${s.status}` : running ? 'st-run' : 'bg-accent/50'}`} style={{ animationDelay: `${i * 90}ms` }}>
                      <span className="pipe-ico flex-none">{res ? ICON[s.status] : running ? <Loader2 className="h-5 w-5 animate-spin text-primary" /> : <CircleDashed className="h-5 w-5 text-muted" />}</span>
                      <div className="min-w-0 flex-1"><p className="text-sm font-semibold">{s.name}</p>{res ? s.detail.slice(0, 4).map((d) => <p key={d} className="break-words text-xs text-muted">{d}</p>) : null}</div>
                    </li>
                  );
                })}
              </ol>
              {res ? (
                <div className={`result-box mt-4 rounded-2xl p-4 res-${res.status}`}>
                  <p className="font-bold">{res.status === 'published' ? tr('✅ اتنشر!', 'Published!') : res.status === 'held' ? tr('⏳ مستني مراجعة إنسان', 'Held for review') : tr('⛔ اترفض', 'Rejected')}</p>
                  <p className="mt-1 break-words text-sm">{res.reason}</p>
                  {res.strike ? <p className="mt-2 text-sm font-semibold">{res.strike.messageAr}</p> : null}
                  {res.status === 'published' ? <Link to="/community" className="btn-secondary mt-3 inline-flex">{tr('شوفه في المجتمع', 'See it')}</Link> : null}
                  {res.status === 'rejected' ? <Button variant="outline" className="mt-3" onClick={() => setAppeal({ id: res.id })}>{tr('قدّم تظلم', 'Appeal')}</Button> : null}
                </div>
              ) : null}
            </Card>

            {appeal ? (
              <Card>
                <h3 className="font-bold">{tr('تظلم', 'Appeal')}</h3>
                <textarea className="input mt-2 min-h-[90px] w-full" value={appealText} onChange={(e) => setAppealText(e.target.value)} placeholder={tr('اشرح ليه القرار غلط…', 'Explain…')} />
                <div className="mt-2 flex gap-2"><Button disabled={appealText.trim().length < 10} onClick={sendAppeal}>{tr('ابعت', 'Send')}</Button><Button variant="ghost" onClick={() => setAppeal(null)}>{tr('إلغاء', 'Cancel')}</Button></div>
              </Card>
            ) : null}

            {me.strikes.length ? (
              <Card>
                <h3 className="flex items-center gap-2 font-bold"><Ban className="h-4 w-4" />{tr('الإنذارات', 'Strikes')}</h3>
                <ul className="mt-2 space-y-2">{me.strikes.map((s) => (
                  <li key={s.id} className="rounded-2xl bg-accent/60 p-3 text-sm">
                    <p className="font-semibold">{tr('إنذار', 'Strike')} <bdi className="num">{s.level}</bdi> · {({ warning: 'إنذار', cooldown: 'إيقاف رفع', mute: 'كتم 24 ساعة', revoke: 'سحب الشارة' } as Record<string, string>)[s.action] ?? s.action}{s.until ? ` · ${tr('لحد', 'until')} ${cairo(s.until)}` : ''}</p>
                    <p className="break-words text-xs text-muted">{s.reason}</p>
                    {s.appeal_status ? <p className="mt-1 text-xs">{tr('التظلم', 'Appeal')}: {({ pending: 'مستني', accepted: 'اتقبل ✅', rejected: 'اترفض' } as Record<string, string>)[s.appeal_status] ?? s.appeal_status}</p> : <button type="button" className="mt-1 text-xs font-semibold text-primary underline" onClick={() => setAppeal({ id: s.id, strike: true })}>{tr('تظلم', 'Appeal')}</button>}
                  </li>
                ))}</ul>
              </Card>
            ) : null}

            <Card>
              <h3 className="font-bold">{tr('📦 اللي رفعته', 'My uploads')}</h3>
              {me.uploads.length ? <ul className="mt-2 space-y-2">{me.uploads.map((u) => (
                <li key={u.id} className="flex items-start gap-2 rounded-2xl bg-accent/50 p-3 text-sm">
                  <span className="flex-none">{u.status === 'published' ? ICON.pass : u.status === 'held' ? ICON.warn : ICON.fail}</span>
                  <div className="min-w-0 flex-1"><p className="font-semibold">{u.title || tr('(من غير عنوان)', '(untitled)')}</p><p className="break-words text-xs text-muted">{u.reason}</p><p className="text-xs text-muted">{cairo(u.created_at)}{u.appeal_status ? ` · ${tr('تظلم', 'appeal')}: ${u.appeal_status}` : ''}</p></div>
                  {u.status === 'rejected' && !u.appeal_status ? <button type="button" className="flex-none text-xs font-semibold text-primary underline" onClick={() => setAppeal({ id: u.id })}>{tr('تظلم', 'Appeal')}</button> : null}
                </li>
              ))}</ul> : <p className="mt-2 text-sm text-muted">{tr('لسه مرفعتش حاجة.', 'Nothing yet.')}</p>}
              <Link to="/verify" className="mt-3 inline-flex text-sm font-semibold text-primary">{tr('💠 التوثيق والامتيازات ←', 'Verification →')}</Link>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
