// 🔒 الرسائل المشفّرة: member↔member DMs and member↔support, end-to-end encrypted in this browser.
// Live delivery over the conversation's Durable Object websocket (typing + read receipts); history from the DO.
import { Link } from '@tanstack/react-router';
import { CheckCheck, Check, Flag, Headset, Lock, MessageSquareReply, Scale, Send, ShieldCheck, SmilePlus } from 'lucide-react';
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PageHeader, useToast } from '../fx/fx';
import { EDGE_URL } from '../lib/auth-tokens';
import { type Device, type Envelope, loadDevice, open, type PeerDevice, safetyNumber, saveDeviceId, seal, forgetDevice, type WireMsg } from '../lib/e2e';
import { edge, signedInToBackend } from '../lib/edge';
import { play } from '../lib/sound';

type Conv = { id: string; kind: 'dm' | 'support'; a: string; b: string; other_name?: string; other_handle?: string; last_at?: string; created_at: string };
type Info = { id: string; kind: string; me: string; a: string; b: string; other: { id: string; name: string; handle?: string } | null; devices: PeerDevice[]; ws: string };
type Shown = WireMsg & { env: Envelope | null };
const REACTS = ['👍', '❤️', '😂', '🔥', '😮', '🙏'];
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' });

async function myDevice(meId: string): Promise<Device> {
  const d = await loadDevice(`u:${meId}`);
  if (!d.id) {
    const r = await edge<{ id: string; fp: string }>('/api/v2/e2e/devices', { body: { pub: d.pub, label: navigator.userAgent.includes('Android') ? 'Android' : navigator.platform || 'متصفح' } });
    await saveDeviceId(d, r.id, r.fp);
  }
  return d;
}

export function MessagesPage({ tab: tab0, appeal }: { tab?: string; appeal?: string }) {
  const toast = useToast();
  const [me, setMe] = useState<{ id: string; name: string } | null>(null);
  const [dev, setDev] = useState<Device | null>(null);
  const [tab, setTab] = useState(tab0 === 'penalties' ? 'penalties' : tab0 === 'support' ? 'support' : 'chats');
  const [convs, setConvs] = useState<Conv[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const signed = signedInToBackend();

  useEffect(() => {
    if (!signed) return;
    (async () => {
      try {
        const u = await edge<{ id: string; name: string }>('/api/auth/me');
        setMe(u);
        if (!('indexedDB' in window) || !crypto?.subtle) throw new Error('المتصفح ده مش بيدعم التشفير');
        setDev(await myDevice(u.id));
        const r = await edge<{ items: Conv[] }>('/api/v2/e2e/convs');
        setConvs(r.items);
      } catch (e) { setErr((e as Error).message); }
    })();
  }, [signed]);

  async function start(withId: string) {
    try {
      const r = await edge<{ id: string }>('/api/v2/e2e/convs', { body: { with: withId } });
      const list = await edge<{ items: Conv[] }>('/api/v2/e2e/convs');
      setConvs(list.items); setActive(r.id); play('pop');
    } catch (e) { toast((e as Error).message); play('error'); }
  }

  const header = (
    <PageHeader kicker="مشفّرة من طرف لطرف" title="الرسائل" lede="رسايلك الخاصة بتتشفّر على جهازك قبل ما تتبعت، ومحدش يقدر يقراها غيرك انت واللي بتكلمه، ولا حتى صفقة أو المشرفين." icon={<Lock className="h-6 w-6" />} />
  );
  if (!signed) return <div>{header}<div className="rounded-3xl border border-border p-6">لازم <Link to="/login" className="font-bold text-primary underline">تسجّل دخول</Link> الأول عشان تستخدم الرسائل المشفّرة.</div></div>;

  return (
    <div>
      {header}
      <div className="mb-4 flex flex-wrap gap-2" role="tablist">
        {[['chats', '💬 المحادثات'], ['support', '🎧 الدعم'], ['penalties', '⚖️ عقوباتي']].map(([id, ar]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => { setTab(id!); setActive(null); play('tap'); }} className={`h-10 rounded-full border px-4 text-sm font-semibold ${tab === id ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card'}`}>{ar}</button>
        ))}
      </div>
      {err ? <p className="mb-3 rounded-2xl bg-destructive/10 p-3 text-sm text-destructive">⚠️ {err}</p> : null}
      {tab === 'penalties' ? <Penalties appeal={appeal} /> : !me || !dev ? <div className="skeleton h-72 rounded-3xl" aria-busy="true" /> : tab === 'support' ? (
        <SupportBox me={me} dev={dev} convs={convs} onStart={() => start('support')} />
      ) : active ? (
        <ConvView key={active} id={active} me={me} dev={dev} onBack={() => setActive(null)} onDevice={setDev} />
      ) : (
        <ConvList convs={convs.filter((c) => c.kind === 'dm')} onOpen={setActive} onStart={start} />
      )}
      <Honest />
    </div>
  );
}

function ConvList({ convs, onOpen, onStart }: { convs: Conv[]; onOpen: (id: string) => void; onStart: (w: string) => void }) {
  const [who, setWho] = useState('');
  return (
    <div className="grid gap-3">
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (who.trim()) onStart(who.trim()); }}>
        <input value={who} onChange={(e) => setWho(e.target.value)} placeholder="اكتب اسم المستخدم (@handle) أو رقم العضو" aria-label="ابدأ محادثة" className="h-11 min-w-0 flex-1 rounded-full border border-border bg-card px-4 text-sm outline-none focus:border-primary" />
        <button type="submit" className="h-11 flex-none rounded-full bg-primary px-5 text-sm font-bold text-primary-foreground">ابدأ</button>
      </form>
      {convs.length ? convs.map((c) => (
        <button key={c.id} type="button" onClick={() => onOpen(c.id)} className="flex items-center gap-3 rounded-2xl border border-border bg-card p-3 text-start hover:border-primary">
          <span className="grid h-10 w-10 flex-none place-items-center rounded-full bg-accent"><Lock className="h-4 w-4" /></span>
          <span className="min-w-0 flex-1"><b className="block truncate">{c.other_name || 'عضو'}</b>{c.other_handle ? <span className="text-xs text-muted"><bdi dir="ltr">@{c.other_handle}</bdi></span> : null}</span>
          <span className="text-xs text-muted">{c.last_at ? timeOf(c.last_at) : 'جديدة'}</span>
        </button>
      )) : <p className="rounded-2xl border border-dashed border-border p-6 text-center text-sm text-muted">لسه مفيش محادثات. ابدأ واحدة باسم المستخدم بتاع أي عضو، أو من صفحته في المجتمع.</p>}
    </div>
  );
}

function SupportBox({ me, dev, convs, onStart }: { me: { id: string; name: string }; dev: Device; convs: Conv[]; onStart: () => void }) {
  const sup = convs.find((c) => c.kind === 'support');
  if (sup) return <ConvView id={sup.id} me={me} dev={dev} onBack={null} onDevice={() => undefined} />;
  return (
    <div className="rounded-3xl border border-border bg-card p-6 text-center">
      <Headset className="mx-auto h-10 w-10 text-primary" />
      <p className="mt-3 leading-7">كلّم فريق دعم صفقة في محادثة مشفّرة. محدش غيرك انت وصاحب الموقع يقدر يقرا الكلام.</p>
      <button type="button" onClick={onStart} className="mt-4 h-11 rounded-full bg-primary px-6 font-bold text-primary-foreground">افتح محادثة مع الدعم</button>
    </div>
  );
}

function ConvView({ id, me, dev, onBack, onDevice }: { id: string; me: { id: string; name: string }; dev: Device; onBack: (() => void) | null; onDevice: (d: Device) => void }) {
  const toast = useToast();
  const [info, setInfo] = useState<Info | null>(null);
  const [msgs, setMsgs] = useState<Shown[]>([]);
  const [text, setText] = useState('');
  const [reply, setReply] = useState<Shown | null>(null);
  const [typing, setTyping] = useState(false);
  const [readBy, setReadBy] = useState(0);
  const [live, setLive] = useState(false);
  const [sn, setSn] = useState<string | null>(null);
  const [showSn, setShowSn] = useState(false);
  const [report, setReport] = useState<Shown | null>(null);
  const [picker, setPicker] = useState<string | null>(null);
  const ws = useRef<WebSocket | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const infoRef = useRef<Info | null>(null);
  const lastSeq = useRef(0);

  const decrypt = useCallback(async (m: WireMsg) => {
    const i = infoRef.current;
    const sd = i?.devices.find((d) => d.id === m.dev);
    return { ...m, env: await open(dev, id, m, sd) } as Shown;
  }, [dev, id]);
  const add = useCallback(async (list: WireMsg[]) => {
    const out = await Promise.all(list.map(decrypt));
    setMsgs((prev) => { const seen = new Set(prev.map((x) => x.id)); const merged = [...prev, ...out.filter((x) => !seen.has(x.id))].sort((a, b) => a.seq - b.seq); lastSeq.current = merged.at(-1)?.seq ?? 0; return merged; });
  }, [decrypt]);

  const refreshInfo = useCallback(async () => {
    const i = await edge<Info>(`/api/v2/e2e/convs/${id}`);
    infoRef.current = i; setInfo(i);
    const mine = i.devices.filter((d) => d.owner === i.me && !d.revoked).map((d) => d.pub);
    const theirs = i.devices.filter((d) => d.owner !== i.me && !d.revoked).map((d) => d.pub);
    setSn(theirs.length ? await safetyNumber(mine, theirs) : null);
    return i;
  }, [id]);

  useEffect(() => {
    let dead = false;
    let poll: ReturnType<typeof setInterval> | null = null;
    let retry = 0;
    const connect = async (path: string) => {
      if (dead) return;
      const sock = new WebSocket(EDGE_URL.replace(/^http/, 'ws') + path);
      ws.current = sock;
      sock.onopen = () => { setLive(true); retry = 0; if (lastSeq.current) sock.send(`read:${lastSeq.current}`); };
      sock.onmessage = (e) => {
        try {
          const j = JSON.parse(String(e.data));
          if (j.t === 'msg') { void add([j.m]); if (j.m.sender !== infoRef.current?.me) { play('bubble'); if (document.visibilityState === 'visible') sock.send(`read:${j.m.seq}`); } }
          else if (j.t === 'typing') { setTyping(true); setTimeout(() => setTyping(false), 3000); }
          else if (j.t === 'read') setReadBy((r) => Math.max(r, j.seq));
          else if (j.t === 'hide') setMsgs((p) => p.filter((m) => m.id !== j.id));
        } catch { /* ignore */ }
      };
      sock.onclose = async () => {
        setLive(false);
        if (dead) return;
        retry++;
        setTimeout(async () => { try { const t = await edge<{ ws: string }>(`/api/v2/e2e/ws-ticket/${id}`, { method: 'POST', body: {} }); void connect(t.ws); } catch { /* polling continues */ } }, Math.min(30_000, 1000 * 2 ** retry));
      };
    };
    (async () => {
      try {
        const i = await refreshInfo();
        const h = await edge<{ items: WireMsg[]; reads: Record<string, number> }>(`/api/v2/e2e/convs/${id}/messages`);
        await add(h.items);
        const other = i.me === i.a ? i.b : i.a;
        setReadBy(h.reads?.[other] ?? 0);
        void connect(i.ws);
        // Safety net only when the socket is down: cheap DO read, no D1 involved.
        poll = setInterval(async () => { if (ws.current?.readyState === WebSocket.OPEN) return; const r = await edge<{ items: WireMsg[] }>(`/api/v2/e2e/convs/${id}/messages?after=${lastSeq.current}`).catch(() => null); if (r?.items.length) void add(r.items); }, 20_000);
      } catch (e) { toast((e as Error).message); }
    })();
    return () => { dead = true; ws.current?.close(); if (poll) clearInterval(poll); };
  }, [id, add, refreshInfo, toast]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll on new messages
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [msgs.length]);

  async function sendEnv(env: Omit<Envelope, 'v' | 'fk'>) {
    let i = infoRef.current ?? (await refreshInfo());
    const targets = i.devices.filter((d) => !d.revoked);
    if (!targets.some((d) => d.owner !== i.me)) { toast(i.kind === 'support' ? 'الدعم لسه مفتحش جهاز مشفّر — رسالتك هتتبعت أول ما يفتح. جرّب كمان شوية.' : 'الطرف التاني لسه مفتحش الرسائل المشفّرة ولو مرة — ابعتله يفتح صفحة الرسائل.'); return false; }
    try {
      const s = await seal(dev, id, i.me, targets, env);
      await edge(`/api/v2/e2e/convs/${id}/messages`, { body: s });
      return true;
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code === 'bad_device') { await forgetDevice(dev.scope); const d = await myDevice(me.id); onDevice(d); i = await refreshInfo(); toast('جهازك اتسجّل من جديد — ابعت تاني'); }
      else toast((e as Error).message);
      play('error');
      return false;
    }
  }
  async function onSend(e: FormEvent) {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    if (await sendEnv({ t, k: 'text', r: reply?.id ?? null })) { setText(''); setReply(null); play('whoosh'); }
  }
  const lastTyping = useRef(0);
  const onType = (v: string) => { setText(v); if (Date.now() - lastTyping.current > 2500 && ws.current?.readyState === WebSocket.OPEN) { ws.current.send('typing'); lastTyping.current = Date.now(); } };

  const textMsgs = msgs.filter((m) => m.env?.k !== 'reaction');
  const reactions = useMemo(() => {
    const map: Record<string, Record<string, string[]>> = {};
    for (const m of msgs) if (m.env?.k === 'reaction' && m.env.r && m.env.e) { const per = (map[m.env.r] ??= {}); for (const k of Object.keys(per)) per[k] = per[k]!.filter((w) => w !== m.sender); (per[m.env.e] ??= []).push(m.sender); }
    return map;
  }, [msgs]);
  const byId = useMemo(() => Object.fromEntries(textMsgs.map((m) => [m.id, m])), [textMsgs]);
  const otherName = info?.other?.name ?? (info?.kind === 'support' ? 'دعم صفقة' : 'عضو');

  return (
    <div className="flex h-[min(72svh,720px)] flex-col overflow-hidden rounded-3xl border border-border bg-card">
      <div className="flex items-center gap-2 border-b border-border px-3 py-2">
        {onBack ? <button type="button" onClick={onBack} className="h-9 rounded-full px-3 text-sm hover:bg-accent" aria-label="رجوع">→</button> : null}
        <span className="grid h-9 w-9 flex-none place-items-center rounded-full bg-accent">{info?.kind === 'support' ? <Headset className="h-4 w-4" /> : <Lock className="h-4 w-4" />}</span>
        <div className="min-w-0 flex-1"><b className="block truncate">{otherName}</b><span className="text-xs text-muted">{typing ? 'بيكتب…' : live ? '🔒 مشفّرة · متصل' : '🔒 مشفّرة'}</span></div>
        <button type="button" onClick={() => setShowSn((x) => !x)} className="flex h-9 items-center gap-1 rounded-full border border-border px-3 text-xs" aria-expanded={showSn}><ShieldCheck className="h-4 w-4" /> رقم الأمان</button>
      </div>
      {showSn ? <div className="border-b border-border bg-accent/40 p-3 text-sm leading-6">قارن الرقم ده مع {otherName} في مكالمة أو وش لوش. لو نفس الرقم عندكم الاتنين، يبقى محدش في النص.<div className="mt-1 font-mono text-base" dir="ltr">{sn ?? 'لسه الطرف التاني معندوش جهاز مشفّر'}</div></div> : null}
      <div className="flex-1 space-y-2 overflow-y-auto p-3" aria-live="polite">
        {textMsgs.map((m) => {
          const mine = m.sender === info?.me;
          const rep = m.env?.r ? byId[m.env.r] : null;
          const rx = reactions[m.id] ?? {};
          return (
            <div key={m.id} className={`group flex ${mine ? 'justify-start' : 'justify-end'}`}>
              <div className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm leading-6 ${mine ? 'bg-primary text-primary-foreground' : 'bg-accent'}`}>
                {rep ? <div className="mb-1 border-s-2 border-current ps-2 text-xs opacity-80 line-clamp-2">{rep.env?.t ?? '🔒'}</div> : null}
                {m.env ? <p className="whitespace-pre-wrap break-words">{m.env.t}</p> : <p className="text-xs opacity-80">🔒 الرسالة دي مش متشفّرة لجهازك ده (اتبعتت قبل ما تفتح من هنا)</p>}
                <div className="mt-1 flex items-center gap-2 text-[11px] opacity-75">
                  <bdi>{timeOf(m.at)}</bdi>{mine ? <span role="img" aria-label={m.seq <= readBy ? 'اتقرت' : 'اتبعتت'}>{m.seq <= readBy ? <CheckCheck className="h-3.5 w-3.5" /> : <Check className="h-3.5 w-3.5" />}</span> : null}
                  {Object.entries(rx).filter(([, w]) => w.length).map(([e, w]) => <span key={e} className="rounded-full bg-background/40 px-1.5">{e}<bdi>{w.length > 1 ? w.length : ''}</bdi></span>)}
                </div>
                {m.env ? (
                  <div className="mt-1 flex gap-1 opacity-70 hover:opacity-100 focus-within:opacity-100">
                    <button type="button" className="rounded-full p-1 hover:bg-background/30" aria-label="رد" onClick={() => setReply(m)}><MessageSquareReply className="h-3.5 w-3.5" /></button>
                    <button type="button" className="rounded-full p-1 hover:bg-background/30" aria-label="تفاعل" onClick={() => setPicker(picker === m.id ? null : m.id)}><SmilePlus className="h-3.5 w-3.5" /></button>
                    {!mine ? <button type="button" className="rounded-full p-1 hover:bg-background/30" aria-label="بلّغ" onClick={() => setReport(m)}><Flag className="h-3.5 w-3.5" /></button> : null}
                  </div>
                ) : null}
                {picker === m.id ? <div className="mt-1 flex gap-1">{REACTS.map((e) => <button key={e} type="button" className="rounded-full px-1 text-base hover:bg-background/30" onClick={() => { setPicker(null); void sendEnv({ t: e, k: 'reaction', r: m.id, e }); play('pop'); }}>{e}</button>)}</div> : null}
              </div>
            </div>
          );
        })}
        {!textMsgs.length ? <p className="py-10 text-center text-sm text-muted">ابدأ الكلام — الرسايل بتتشفّر على جهازك 🔒</p> : null}
        <div ref={end} />
      </div>
      {reply ? <div className="flex items-center gap-2 border-t border-border bg-accent/40 px-3 py-1.5 text-xs"><span className="min-w-0 flex-1 truncate">رد على: {reply.env?.t}</span><button type="button" onClick={() => setReply(null)} aria-label="إلغاء الرد">✕</button></div> : null}
      <form onSubmit={onSend} className="flex gap-2 border-t border-border p-2">
        <input value={text} onChange={(e) => onType(e.target.value)} maxLength={4000} placeholder="اكتب رسالة مشفّرة…" aria-label="رسالة" className="h-11 min-w-0 flex-1 rounded-full border border-border bg-background px-4 text-sm outline-none focus:border-primary" />
        <button type="submit" className="grid h-11 w-11 flex-none place-items-center rounded-full bg-primary text-primary-foreground" aria-label="ابعت"><Send className="h-4 w-4" /></button>
      </form>
      {report ? <ReportDialog conv={id} m={report} onClose={() => setReport(null)} /> : null}
    </div>
  );
}

function ReportDialog({ conv, m, onClose }: { conv: string; m: Shown; onClose: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    try {
      const r = await edge<{ note: string }>('/api/v2/e2e/report', { body: { conv, msgId: m.id, text: m.env?.t ?? '', fk: m.env?.fk ?? '', reason } });
      toast(r.note); play('success'); onClose();
    } catch (e) { toast((e as Error).message); play('error'); } finally { setBusy(false); }
  }
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-label="بلاغ">
      <div className="w-full max-w-md rounded-3xl bg-card p-5">
        <h3 className="flex items-center gap-2 text-lg font-bold"><Flag className="h-5 w-5" /> بلّغ عن الرسالة دي</h3>
        <p className="mt-2 text-sm leading-6 text-muted">البلاغ هيكشف نص الرسالة دي بس (مش باقي المحادثة) لوكيل الإشراف وصاحب الموقع. السيرفر بيتأكد إن النص هو نفس اللي اتبعت بالظبط، فمحدش يقدر يفبرك بلاغ.</p>
        <blockquote className="mt-3 rounded-2xl bg-accent p-3 text-sm">{m.env?.t}</blockquote>
        <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="السبب (اختياري): نصب، سبام، إساءة…" className="mt-3 h-11 w-full rounded-full border border-border bg-background px-4 text-sm" />
        <div className="mt-4 flex gap-2"><button type="button" disabled={busy} onClick={go} className="h-10 flex-1 rounded-full bg-destructive font-bold text-white">ابعت البلاغ</button><button type="button" onClick={onClose} className="h-10 rounded-full border border-border px-4">إلغاء</button></div>
      </div>
    </div>
  );
}

type Pen = { id: string; action: string; until: string | null; reason: string; evidence: string | null; agent_id: string | null; created_at: string; appeal_status: string | null; appeal_reply: string | null };
const PEN_AR: Record<string, string> = { warning: 'إنذار', mute: 'كتم مؤقت', slow: 'تبطيء', ban: 'إيقاف' };
function Penalties({ appeal }: { appeal?: string }) {
  const toast = useToast();
  const [items, setItems] = useState<Pen[] | null>(null);
  const [open, setOpen] = useState<string | null>(appeal ?? null);
  const [text, setText] = useState('');
  const load = useCallback(() => edge<{ items: Pen[] }>('/api/v2/me/penalties').then((r) => setItems(r.items)).catch(() => setItems([])), []);
  useEffect(() => { void load(); }, [load]);
  async function send(id: string) {
    try { await edge('/api/v2/moderation/appeals', { body: { penaltyId: id, text } }); toast('التظلم وصل — القاضية سلمى هتراجعه وصاحب الموقع يقدر يلغي أي عقوبة'); setOpen(null); setText(''); play('success'); void load(); }
    catch (e) { toast((e as Error).message); play('error'); }
  }
  if (!items) return <div className="skeleton h-40 rounded-3xl" />;
  if (!items.length) return <p className="rounded-3xl border border-border bg-card p-6 text-center">🎉 مفيش عليك أي عقوبات. شكرًا إنك محترم القوانين.</p>;
  return (
    <div className="grid gap-3">
      {items.map((p) => {
        const activeNow = p.until && Date.parse(p.until) > Date.now();
        return (
          <div key={p.id} className="rounded-2xl border border-border bg-card p-4">
            <div className="flex flex-wrap items-center gap-2"><Scale className="h-4 w-4" /><b>{PEN_AR[p.action] ?? p.action}</b>{activeNow ? <span className="rounded-full bg-destructive/10 px-2 text-xs text-destructive">سارية لحد <bdi>{new Date(p.until!).toLocaleString('ar-EG-u-nu-latn')}</bdi></span> : null}<span className="ms-auto text-xs text-muted"><bdi>{new Date(p.created_at).toLocaleDateString('ar-EG-u-nu-latn')}</bdi></span></div>
            <p className="mt-2 text-sm leading-6"><b>السبب:</b> {p.reason}</p>
            {p.evidence ? <p className="mt-1 rounded-xl bg-accent p-2 text-xs leading-5"><b>الدليل:</b> {p.evidence}</p> : null}
            {p.appeal_status ? <p className="mt-2 text-xs">{p.appeal_status === 'pending' ? '⏳ التظلم قيد المراجعة' : p.appeal_status === 'accepted' ? `✅ التظلم اتقبل — ${p.appeal_reply ?? ''}` : `❌ التظلم اترفض — ${p.appeal_reply ?? ''}`}</p> : open === p.id ? (
              <div className="mt-2 flex gap-2"><input value={text} onChange={(e) => setText(e.target.value)} placeholder="اشرح ليه شايف العقوبة غلط" className="h-10 min-w-0 flex-1 rounded-full border border-border bg-background px-3 text-sm" /><button type="button" onClick={() => send(p.id)} className="h-10 rounded-full bg-primary px-4 text-sm font-bold text-primary-foreground">ابعت</button></div>
            ) : <button type="button" onClick={() => setOpen(p.id)} className="mt-2 h-9 rounded-full border border-border px-4 text-sm font-semibold">✋ قدّم تظلم</button>}
          </div>
        );
      })}
    </div>
  );
}

function Honest() {
  return (
    <details className="mt-6 rounded-3xl border border-border bg-card p-4 text-sm leading-7">
      <summary className="cursor-pointer font-bold">🔐 إزاي التشفير شغال بالظبط (بصراحة)</summary>
      <ul className="mt-2 list-disc space-y-1 ps-5">
        <li>كل جهاز بيعمل مفتاح خاص (ECDH P-256) جوه المتصفح نفسه، ومينفعش يتنسخ أو يطلع منه. السيرفر بيشوف المفتاح العام بس.</li>
        <li>كل رسالة بتتشفّر بمفتاح AES-256-GCM جديد، والمفتاح ده بيتقفل لكل جهاز من أجهزتكم انتو الاتنين بس.</li>
        <li>صفقة والمشرفين والوكلاء مش بيقدروا يقروا رسايلك الخاصة. الإشراف هنا بالبلاغات بس، وفيها انت اللي بتكشف الرسالة اللي بتبلّغ عنها.</li>
        <li>السيرفر بيعرف مين كلّم مين وإمتى وحجم الرسايل، لكن مش بيعرف المحتوى.</li>
        <li>لو مسحت بيانات المتصفح أو فتحت من جهاز جديد، الرسايل القديمة مش هتتفتح هناك. ومفيش حماية للرسايل القديمة لو المفتاح الخاص اتسرق (يعني مفيش forward secrecy زي سيجنال).</li>
        <li>الغرف العامة في المجتمع مش مشفّرة، والوكلاء الأذكياء بيراقبوها عشان يمنعوا السبام والنصب.</li>
      </ul>
    </details>
  );
}
