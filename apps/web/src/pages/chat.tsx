import { Link } from '@tanstack/react-router';
import {
  Ban,
  Bell,
  BellOff,
  Bot,
  CheckCheck,
  CornerUpRight,
  Flag,
  Hash,
  Lock,
  MessageSquare,
  Tag,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { AgentAvatar } from '../components/agent-avatar';
import { Composer, MemberAvatar, MemberName, quietSignals, ReactionBar, timeAgo, useCommunityBoot, useCommunityState, useGuard } from '../components/community-kit';
import { GuardFeedbackBanner } from '../components/community-v2/guard-feedback';
import { VerifiedName } from '../components/community-v2/verified-name';
import { Attachments } from '../components/uploader';
import { PageHeader, useToast } from '../fx/fx';
import { agentById, agents, moodOf, onShift, statusLabel, statusOf } from '../lib/agents';
import { modNotice, think } from '../lib/agent-brain';
import { logAgent } from '../lib/agent-log';
import { hasAny } from '../lib/arabic';
import { dmKey, ensureMember, grantBadge, grantXp, type Message, readCommunity, toggleReaction, writeCommunity, XP } from '../lib/community';
import { c2Api, extractGuardAlert, type GuardAlertPayload, type VerificationType } from '../lib/community-v2';
import { usePrefs } from '../lib/prefs';
import { useSession } from '../lib/session';
import { useTr } from '../lib/tr';
import type { Attachment } from '../lib/uploads';

type UpgradedMessage = Message & {
  replyTo?: { id: string; authorName: string; excerpt: string };
  status?: 'sent' | 'delivered';
  authorVerification?: VerificationType | null;
};

export function ChatPage({ dm }: { dm?: string }) {
  const tr = useTr();
  const { locale } = usePrefs();
  const toast = useToast();
  const { user } = useSession();
  const products = useCommunityBoot();
  const state = useCommunityState();
  const guard = useGuard();
  const meId = user ? `u:${user.email.toLowerCase()}` : null;
  const [room, setRoom] = useState<string>(dm && meId ? dmKey(meId, dm) : 'lobby');
  const [typing, setTyping] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<{ id: string; authorName: string; excerpt: string } | null>(null);
  const [attachProductId, setAttachProductId] = useState<string>('');
  const [mutedRooms, setMutedRooms] = useState<string[]>([]);
  const [blockedUsers, setBlockedUsers] = useState<string[]>([]);
  const [guardAlert, setGuardAlert] = useState<GuardAlertPayload | null>(null);
  const [myBadge, setMyBadge] = useState<VerificationType | null>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (dm && meId) setRoom(dmKey(meId, dm));
  }, [dm, meId]);

  useEffect(() => {
    if (!user) return;
    c2Api
      .myVerification()
      .then((res) => setMyBadge(res.primary ?? null))
      .catch(() => setMyBadge(null));
  }, [user?.email]);

  const msgs = ((state?.messages[room] ?? []) as UpgradedMessage[]).filter((m) => !blockedUsers.includes(m.authorId));
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll on new messages
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [msgs.length, typing]);

  if (!state) return <div className="skeleton h-96 rounded-3xl" />;
  const isDm = room.startsWith('dm:');
  const peerId = isDm && meId ? room.slice(3).split('|').find((x) => x !== meId) ?? '' : '';
  const peer = state.members[peerId];
  const roomDef = state.rooms.find((r) => r.id === room);
  const host = isDm ? (peer?.agent ? agentById(peer.agent) : null) : agentById(roomDef?.host ?? 'sherif');
  const responder = host && !onShift(host) ? agents.find((a) => a.team === host.team && onShift(a)) ?? host : host;
  const dms = meId ? Object.keys(state.messages).filter((k) => k.startsWith('dm:') && k.includes(meId)) : [];
  const isMuted = mutedRooms.includes(room);

  async function send(text: string, files: Attachment[]) {
    const v = await guard.check(text, files, isDm ? 'dm' : 'chat');
    if (!v.ok || !user) {
      if (v.penalty) {
        setGuardAlert({
          enforcement: v.penalty.action === 'warning' ? 'warn' : 'feature_lock',
          ruleId: v.penalty.rules[0],
          messageAr: `حارس القوانين: ${v.penalty.action} — المادة ${v.penalty.rules.join('، ')}`,
        });
      }
      if (v.penalty && !isDm) {
        const s = readCommunity();
        const a = agentById(v.penalty.agentId);
        if (s && a) {
          (s.messages[room] ??= []).push({
            id: crypto.randomUUID(),
            authorId: `agent:${a.id}`,
            text: modNotice(
              a,
              v.penalty.action === 'warning' ? 'إنذار' : v.penalty.action === 'mute' ? 'كتم' : 'حظر مؤقت',
              v.penalty.rules,
              v.penalty.until,
            ),
            attachments: [],
            at: new Date().toISOString(),
            reactions: {},
            system: true,
          });
          writeCommunity(s);
          logAgent({
            agentId: a.id,
            kind: 'moderation',
            ar: `${v.penalty.action} لـ ${v.penalty.memberName} — المادة ${v.penalty.rules.join('، ')}`,
            en: `${v.penalty.action} for ${v.penalty.memberName} — rule ${v.penalty.rules.join(', ')}`,
          });
        }
      }
      return false;
    }
    const s = readCommunity();
    if (!s) return false;
    const m = ensureMember(s, user);
    const msg: UpgradedMessage = {
      id: crypto.randomUUID(),
      authorId: m.id,
      text,
      attachments: files,
      at: new Date().toISOString(),
      reactions: {},
      productId: attachProductId || undefined,
      replyTo: replyTo ?? undefined,
      status: 'delivered',
      authorVerification: myBadge,
    };
    (s.messages[room] ??= []).push(msg);
    s.messages[room] = (s.messages[room] ?? []).slice(-300);
    grantXp(s, m.id, XP.chat, 'رسالة دردشة');
    if ((s.messages[room] ?? []).filter((x) => x.authorId === m.id).length >= 20) grantBadge(s, m.id, 'chatter');
    writeCommunity(s);
    setReplyTo(null);
    setAttachProductId('');

    const addressed = isDm
      ? Boolean(peer?.agent)
      : /[؟?]|@/.test(text) || hasAny(text, ['ارخص', 'احسن', 'بكام', 'سعر', 'اهلا', 'السلام', 'ازيك', 'مين', 'عرض', 'خصم', 'تحت']);
    if (responder && addressed) {
      setTyping(responder.name);
      const delay = 700 + Math.min(2200, text.length * 25);
      setTimeout(() => {
        const s2 = readCommunity();
        if (!s2) return;
        const r = think(responder, text, { products, mood: moodOf(responder, quietSignals), userName: m.name, seed: msg.id });
        (s2.messages[room] ??= []).push({
          id: crypto.randomUUID(),
          authorId: `agent:${responder.id}`,
          text: r.text,
          attachments: [],
          at: new Date().toISOString(),
          reactions: {},
          productId: r.productIds[0],
        });
        writeCommunity(s2);
        setTyping(null);
        logAgent({ agentId: responder.id, kind: 'chat', ar: `رد على ${m.name} في ${isDm ? 'رسالة خاصة' : roomDef?.name}`, en: `Replied to ${m.name}` });
      }, delay);
    }
    return true;
  }

  function react(msgId: string, emoji: string) {
    if (!user) return toast(tr('سجّل دخول الأول', 'Sign in first'), 'error');
    const s = readCommunity();
    if (!s) return;
    const m = ensureMember(s, user);
    const target = (s.messages[room] ?? []).find((x) => x.id === msgId);
    if (!target) return;
    toggleReaction(target.reactions, emoji, m.id);
    writeCommunity(s);
  }

  async function reportMsg(msgId: string) {
    try {
      await c2Api.report(msgId, 'chat_message', 'إبلاغ من محادثات صفقة');
      toast(tr('تم إرسال البلاغ لحارس القوانين فوراً 🛡️', 'Reported to Community Guard 🛡️'));
    } catch (e) {
      setGuardAlert(extractGuardAlert(e));
    }
  }

  async function blockAuthor(authorId: string) {
    setBlockedUsers((prev) => Array.from(new Set([...prev, authorId])));
    c2Api.blockUser(authorId, true).catch(() => undefined);
    toast(tr('تم حظر رسائل هذا العضو من محادثتك', 'User blocked in your chat'));
  }

  return (
    <div className="space-y-4">
      {guard.dialog}
      <PageHeader
        kicker={tr('محادثات صفقة المطورة', 'Safqa Upgraded Chats')}
        title={tr('الدردشة', 'Chat')}
        lede={tr(
          'ردود باقتباس، مشاركة بطاقات الصفقات داخل المحادثة، تفاعلات فورية، وحماية لحظية من حارس القوانين.',
          'Quote-replies, embedded Safqa deal cards, emoji reactions, and real-time rules protection.',
        )}
        icon={<MessageSquare className="h-6 w-6" />}
      />
      <GuardFeedbackBanner alert={guardAlert} onDismiss={() => setGuardAlert(null)} />

      <div className="grid min-h-[600px] overflow-hidden rounded-3xl border border-border bg-card shadow-card md:grid-cols-[260px_1fr] [&>*]:min-w-0">
        <aside className="flex flex-col border-b border-border bg-accent/35 p-3 md:border-b-0 md:border-e">
          <p className="px-2 text-[11px] font-bold uppercase tracking-wider text-muted">{tr('الغرف العامة', 'Rooms')}</p>
          <div className="mt-1 space-y-0.5">
            {state.rooms.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setRoom(r.id)}
                className={`flex w-full items-center gap-2 rounded-2xl px-3 py-2 text-start text-sm ${
                  room === r.id ? 'bg-primary/15 font-semibold text-primary' : 'hover:bg-accent'
                }`}
              >
                <span className="text-base">{r.emoji}</span>
                <span className="flex-1 truncate">{locale === 'ar' ? r.name : r.nameEn}</span>
                <span className="num text-[11px] text-muted">{(state.messages[r.id] ?? []).length}</span>
              </button>
            ))}
          </div>

          <p className="mt-4 px-2 text-[11px] font-bold uppercase tracking-wider text-muted">{tr('كلّم وكيل على الخاص', 'DM an agent')}</p>
          <div className="mt-1 space-y-0.5">
            {agents.map((a) => {
              const k = meId ? dmKey(meId, `agent:${a.id}`) : '';
              const st = statusOf(a, quietSignals);
              return (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => {
                    if (!meId) return toast(tr('سجّل دخول الأول', 'Sign in first'), 'error');
                    setRoom(k);
                  }}
                  className={`flex w-full items-center gap-2 rounded-2xl px-2.5 py-1.5 text-start text-xs ${
                    room === k ? 'bg-primary/15 font-semibold text-primary' : 'hover:bg-accent'
                  }`}
                >
                  <AgentAvatar agent={a} size={28} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{locale === 'ar' ? a.name : a.nameEn}</p>
                    <p className="truncate text-[10px] text-muted">{statusLabel[st][locale === 'ar' ? 0 : 1]}</p>
                  </div>
                </button>
              );
            })}
          </div>

          {dms.filter((k) => !k.includes('agent:')).length ? (
            <>
              <p className="mt-4 px-2 text-[11px] font-bold uppercase tracking-wider text-muted">{tr('الرسايل الخاصة', 'Direct messages')}</p>
              <div className="mt-1 space-y-0.5">
                {dms
                  .filter((k) => !k.includes('agent:'))
                  .map((k) => {
                    const otherId = k.slice(3).split('|').find((x) => x !== meId) ?? '';
                    const other = state.members[otherId];
                    return (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setRoom(k)}
                        className={`flex w-full items-center gap-2 rounded-2xl px-2.5 py-1.5 text-start text-xs ${
                          room === k ? 'bg-primary/15 font-semibold text-primary' : 'hover:bg-accent'
                        }`}
                      >
                        <MemberAvatar m={other} size={26} />
                        <span className="truncate">{other?.name ?? otherId}</span>
                      </button>
                    );
                  })}
              </div>
            </>
          ) : null}
        </aside>

        <section className="flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
            <div className="flex items-center gap-2.5">
              {isDm ? <MemberAvatar m={peer} size={36} /> : <span className="grid h-9 w-9 place-items-center rounded-xl bg-accent text-xl">{roomDef?.emoji ?? <Hash className="h-4 w-4" />}</span>}
              <div>
                <p className="font-bold">
                  {isDm ? peer?.name ?? tr('رسالة خاصة', 'Direct message') : locale === 'ar' ? roomDef?.name : roomDef?.nameEn}
                </p>
                <p className="text-xs text-muted">
                  {isDm ? (
                    <span className="inline-flex items-center gap-1">
                      <Lock className="h-3 w-3" />
                      {tr('محادثة خاصة محمية بحارس القوانين', 'Private chat protected by Guard')}
                    </span>
                  ) : (
                    roomDef?.topic
                  )}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  setMutedRooms((prev) => (prev.includes(room) ? prev.filter((r) => r !== room) : [...prev, room]))
                }
                title={isMuted ? 'إلغاء كتم الغرفة' : 'كتم الغرفة'}
                className="rounded-full border border-border p-1.5 text-muted hover:bg-accent hover:text-foreground"
              >
                {isMuted ? <BellOff className="h-4 w-4 text-amber-400" /> : <Bell className="h-4 w-4" />}
              </button>
              {host ? (
                <Link to="/agents/$id" params={{ id: host.id }} className="flex items-center gap-1.5 rounded-full bg-accent px-2.5 py-1 text-xs">
                  <AgentAvatar agent={host} size={20} />
                  <span>{locale === 'ar' ? host.name : host.nameEn}</span>
                </Link>
              ) : null}
            </div>
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto p-4 max-h-[540px]">
            {msgs.length === 0 ? (
              <p className="py-16 text-center text-sm text-muted">
                {tr('ابدأ الكلام! اسأل عن منتج أو شارك صفقة أو اكتب رسالة.', 'Say hi! Ask about a product, share a deal, or start chatting.')}
              </p>
            ) : null}
            {msgs.map((m) => {
              const author = state.members[m.authorId];
              const mine = m.authorId === meId;
              const embeddedProduct = m.productId ? products.find((p) => p.id === m.productId) : null;
              return (
                <div
                  key={m.id}
                  className={`group flex items-start gap-2.5 ${
                    m.system ? 'rounded-2xl bg-danger/10 p-3' : mine ? 'flex-row-reverse' : ''
                  }`}
                >
                  <MemberAvatar m={author} size={34} />
                  <div className={`max-w-[82%] min-w-0 flex-1 rounded-2xl border px-3.5 py-2.5 ${mine ? 'border-primary/35 bg-primary/10' : 'border-border/70 bg-accent/40'}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5">
                        {m.authorVerification ? (
                          <VerifiedName name={author?.name ?? m.authorId} verification={m.authorVerification} size="xs" showRolePill />
                        ) : (
                          <MemberName m={author} />
                        )}
                        <span className="text-[11px] text-muted">{timeAgo(m.at, locale)}</span>
                        {mine ? <CheckCheck className="h-3.5 w-3.5 text-primary" aria-label="تم التسليم" /> : null}
                      </div>
                      <div className="flex items-center gap-1 opacity-75 group-hover:opacity-100">
                        <button
                          type="button"
                          onClick={() => setReplyTo({ id: m.id, authorName: author?.name ?? 'عضو', excerpt: m.text.slice(0, 75) })}
                          title="رد باقتباس"
                          className="rounded-md p-1 text-muted hover:bg-card hover:text-foreground"
                        >
                          <CornerUpRight className="h-3.5 w-3.5" />
                        </button>
                        {!mine && !m.authorId.startsWith('agent:') ? (
                          <>
                            <button
                              type="button"
                              onClick={() => reportMsg(m.id)}
                              title="إبلاغ"
                              className="rounded-md p-1 text-muted hover:bg-card hover:text-amber-400"
                            >
                              <Flag className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => blockAuthor(m.authorId)}
                              title="حظر العضو"
                              className="rounded-md p-1 text-muted hover:bg-card hover:text-red-400"
                            >
                              <Ban className="h-3.5 w-3.5" />
                            </button>
                          </>
                        ) : null}
                      </div>
                    </div>

                    {m.replyTo ? (
                      <div className="mt-1.5 rounded-xl border-s-2 border-primary bg-black/20 px-2.5 py-1 text-[11px] text-muted">
                        <span className="font-bold text-foreground">{m.replyTo.authorName}: </span>
                        <span>{m.replyTo.excerpt}</span>
                      </div>
                    ) : null}

                    <p className="mt-1 whitespace-pre-line text-sm leading-6" dir="auto">{m.text}</p>
                    <Attachments items={m.attachments} size={120} />

                    {embeddedProduct ? (
                      <Link
                        to="/product/$id"
                        params={{ id: embeddedProduct.id }}
                        className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2 text-xs hover:border-primary/50"
                      >
                        <div className="min-w-0">
                          <span className="text-[10px] font-bold text-primary">{embeddedProduct.bestOffer?.store?.nameAr ?? 'صفقة'}</span>
                          <p className="truncate font-bold">{embeddedProduct.titleAr || embeddedProduct.titleEn}</p>
                        </div>
                        <span className="num shrink-0 font-extrabold text-amber-300">
                          {(embeddedProduct.lowestPriceEgp ?? embeddedProduct.bestOffer?.priceEgp ?? 0).toLocaleString('en-US')} ج.م
                        </span>
                      </Link>
                    ) : m.productId ? (
                      <Link to="/product/$id" params={{ id: m.productId }} className="mt-1 inline-block text-xs font-semibold text-primary">
                        {tr('افتح المنتج ←', 'Open product →')}
                      </Link>
                    ) : null}

                    <div className="mt-1.5">
                      <ReactionBar reactions={m.reactions} me={meId} onToggle={(e) => react(m.id, e)} />
                    </div>
                  </div>
                </div>
              );
            })}
            {typing ? (
              <p className="flex items-center gap-2 text-xs text-muted">
                <Bot className="h-4 w-4 animate-pulse" />
                {typing} {tr('بيكتب…', 'is typing…')}
              </p>
            ) : null}
            <div ref={end} />
          </div>

          <div className="border-t border-border p-3 space-y-2">
            {replyTo ? (
              <div className="flex items-center justify-between rounded-xl bg-primary/10 px-3 py-1.5 text-xs">
                <span className="truncate">
                  الرد على <strong>{replyTo.authorName}</strong>: {replyTo.excerpt}
                </span>
                <button type="button" onClick={() => setReplyTo(null)}>
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : null}

            {user && products.length > 0 ? (
              <div className="flex items-center gap-2">
                <Tag className="h-3.5 w-3.5 text-primary shrink-0" />
                <select
                  aria-label="إرفاق صفقة في المحادثة"
                  value={attachProductId}
                  onChange={(e) => setAttachProductId(e.target.value)}
                  className="h-8 flex-1 rounded-xl border border-border bg-accent/50 px-2.5 text-[11px] outline-none"
                >
                  <option value="">إرفاق بطاقة صفقة داخل الرسالة (اختياري)</option>
                  {products.slice(0, 15).map((p) => (
                    <option key={p.id} value={p.id}>
                      {(p.titleAr || p.titleEn).slice(0, 46)} — {(p.lowestPriceEgp ?? p.bestOffer?.priceEgp ?? 0).toLocaleString('en-US')} ج.م
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            {user ? (
              <Composer compact placeholder={tr('اكتب رسالة… (Enter للإرسال)', 'Message… (Enter to send)')} onSubmit={send} />
            ) : (
              <p className="text-center text-sm">
                <Link to="/login" className="font-semibold text-primary">
                  {tr('سجّل دخول', 'Sign in')}
                </Link>{' '}
                {tr('علشان تشارك في الدردشة', 'to chat')}
              </p>
            )}
          </div>
        </section>
      </div>
      <p className="flex items-center gap-1 text-[11px] text-muted">
        <Users className="h-3 w-3" />
        {tr('محادثات صفقة محمية لحظياً بحارس القوانين وتدعم الاقتباس ومشاركة بطاقات الصفقات الحقيقية.', 'Safqa chats are protected in real time with quote-replies and real deal card embeds.')}
      </p>
    </div>
  );
}
