import { Link } from '@tanstack/react-router';
import {
  BarChart3,
  Bell,
  BellOff,
  CornerUpRight,
  ExternalLink,
  Flag,
  Hash,
  Pin,
  Plus,
  Send,
  Tag,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '../ui/button';
import {
  c2Api,
  type ChannelItem,
  type ChannelMessage,
  type ChannelPoll,
  type ComplaintDraft,
  type DealEmbed,
  extractGuardAlert,
  type GuardAlertPayload,
  type HunterTierState,
  type VerificationSummary,
} from '../../lib/community-v2';
import { VerifiedName } from './verified-name';

const QUICK_EMOJIS = ['🔥', '❤️', '👏', '🤯', '💸'];

export function ChannelsView({
  channels,
  liveDeals,
  tier,
  verification,
  signedIn,
  onChannelsChange,
  onGuardAlert,
  onOpenRoadmap,
  onQuickReport,
}: {
  channels: ChannelItem[];
  liveDeals: DealEmbed[];
  tier: HunterTierState | null;
  verification: VerificationSummary | null;
  signedIn: boolean;
  onChannelsChange: (next: ChannelItem[]) => void;
  onGuardAlert: (alert: GuardAlertPayload) => void;
  onOpenRoadmap: () => void;
  onQuickReport?: (draft: ComplaintDraft) => void;
}) {
  const [activeSlug, setActiveSlug] = useState(channels[0]?.slug ?? 'flash');
  const [messages, setMessages] = useState<ChannelMessage[]>([]);
  const [polls, setPolls] = useState<ChannelPoll[]>([]);
  const [pinnedDeal, setPinnedDeal] = useState<DealEmbed | null>(null);
  const [loading, setLoading] = useState(false);

  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<ChannelMessage | null>(null);
  const [attachDealId, setAttachDealId] = useState('');
  const [sending, setSending] = useState(false);

  // Poll composer modal
  const [pollOpen, setPollOpen] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollDealId, setPollDealId] = useState('');

  // Temporary room modal (Tier 4)
  const [roomOpen, setRoomOpen] = useState(false);
  const [roomName, setRoomName] = useState('');
  const [roomDesc, setRoomDesc] = useState('');

  const activeChannel = channels.find((c) => c.slug === activeSlug) ?? channels[0];
  const canCreatePoll = Boolean(tier?.unlockedAbilities.includes('create_poll'));
  const canCreateRoom = Boolean(tier?.unlockedAbilities.includes('create_room'));
  const canPin = Boolean(verification?.isFounder || verification?.activeTypes.includes('community_guardian'));

  useEffect(() => {
    let alive = true;
    setLoading(true);
    c2Api
      .channelMessages(activeSlug)
      .then((res) => {
        if (!alive) return;
        setMessages(res.messages ?? []);
        setPolls(res.polls ?? []);
        setPinnedDeal(res.pinnedDeal ?? activeChannel?.pinnedDeal ?? null);
      })
      .catch(() => {
        if (!alive) return;
        setMessages([]);
        setPolls([]);
        setPinnedDeal(activeChannel?.pinnedDeal ?? null);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [activeSlug]);

  async function togglePref(slug: string, key: 'follow' | 'mute', value: boolean) {
    if (!signedIn) {
      onGuardAlert({ enforcement: 'warn', messageAr: 'سجّل دخولك الأول لحفظ تفضيلات القنوات.' });
      return;
    }
    try {
      await c2Api.setChannelPrefs(slug, { [key]: value });
      onChannelsChange(
        channels.map((c) => (c.slug === slug ? { ...c, [key === 'follow' ? 'followed' : 'muted']: value } : c)),
      );
    } catch (e) {
      onGuardAlert(extractGuardAlert(e));
    }
  }

  async function sendMessage() {
    if (!text.trim() || sending) return;
    if (!signedIn) {
      onGuardAlert({ enforcement: 'warn', messageAr: 'سجّل دخولك الأول للمشاركة في قنوات الصفقات.' });
      return;
    }
    setSending(true);
    try {
      const deal = liveDeals.find((d) => d.id === attachDealId) ?? null;
      const res = await c2Api.postChannelMessage(activeSlug, {
        text: text.trim(),
        replyToId: replyTo?.id,
        deal,
      });
      setMessages((prev) => [...prev, res.message]);
      setText('');
      setReplyTo(null);
      setAttachDealId('');
    } catch (e) {
      onGuardAlert(extractGuardAlert(e));
    } finally {
      setSending(false);
    }
  }

  async function createPoll() {
    if (!pollQuestion.trim()) return;
    try {
      const deal = liveDeals.find((d) => d.id === pollDealId) ?? null;
      const res = await c2Api.createPoll(activeSlug, {
        question: pollQuestion.trim(),
        options: ['تسوى جداً 🔥', 'سعرها عادي 😐', 'غالية / استنى ⏳'],
        deal,
      });
      setPolls((prev) => [res.poll, ...prev]);
      setPollQuestion('');
      setPollDealId('');
      setPollOpen(false);
    } catch (e) {
      onGuardAlert(extractGuardAlert(e));
    }
  }

  async function vote(pollId: string, optionId: string) {
    if (!signedIn) {
      onGuardAlert({ enforcement: 'warn', messageAr: 'سجّل دخولك الأول للتصويت في استطلاعات «تسوى ولا لأ؟».' });
      return;
    }
    try {
      const res = await c2Api.votePoll(activeSlug, pollId, optionId);
      setPolls((prev) => prev.map((p) => (p.id === pollId ? res.poll : p)));
    } catch (e) {
      onGuardAlert(extractGuardAlert(e));
    }
  }

  async function react(messageId: string, emoji: string) {
    if (!signedIn) {
      onGuardAlert({ enforcement: 'warn', messageAr: 'سجّل دخولك الأول للتفاعل.' });
      return;
    }
    try {
      const res = await c2Api.reactChannelMessage(activeSlug, messageId, emoji);
      setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, reactions: res.reactions } : m)));
    } catch (e) {
      onGuardAlert(extractGuardAlert(e));
    }
  }

  async function togglePin(m: ChannelMessage) {
    try {
      await c2Api.pinChannelMessage(activeSlug, m.id, !m.pinned);
      setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, pinned: !x.pinned } : x)));
    } catch (e) {
      onGuardAlert(extractGuardAlert(e));
    }
  }

  async function createTempRoom() {
    if (!roomName.trim()) return;
    try {
      const res = await c2Api.createRoom({
        nameAr: roomName.trim(),
        descriptionAr: roomDesc.trim() || 'غرفة صفقات مؤقتة لمدة 24 ساعة.',
      });
      onChannelsChange([...channels, res.room]);
      setActiveSlug(res.room.slug);
      setRoomName('');
      setRoomDesc('');
      setRoomOpen(false);
    } catch (e) {
      onGuardAlert(extractGuardAlert(e));
    }
  }

  const orderedMsgs = [...messages].sort((a, b) => (Boolean(b.pinned) ? 1 : 0) - (Boolean(a.pinned) ? 1 : 0));

  return (
    <div className="grid gap-4 lg:grid-cols-[260px_1fr] [&>*]:min-w-0">
      {/* Channels List (horizontal scroll on mobile, sidebar on desktop) */}
      <aside className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <span className="text-xs font-bold text-muted">قنوات وغرف صفقة</span>
          <button
            type="button"
            onClick={() => (canCreateRoom ? setRoomOpen(true) : onOpenRoadmap())}
            className="inline-flex items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-[11px] font-bold hover:text-primary"
          >
            <Plus className="h-3 w-3" /> غرفة مؤقتة
          </button>
        </div>

        <div className="flex gap-2 overflow-x-auto pb-1 lg:flex-col [scrollbar-width:none]">
          {channels.map((ch) => {
            const active = ch.slug === activeSlug;
            return (
              <button
                key={ch.slug}
                type="button"
                onClick={() => setActiveSlug(ch.slug)}
                className={`flex shrink-0 items-center gap-2.5 rounded-2xl border px-3 py-2 text-start transition lg:w-full ${
                  active
                    ? 'border-primary/50 bg-primary/15 text-foreground shadow-sm'
                    : 'border-border bg-card/70 hover:bg-accent'
                }`}
              >
                <span
                  className="grid h-8 w-8 shrink-0 place-items-center rounded-xl text-base"
                  style={{ background: `${ch.accent}22` }}
                >
                  {ch.emoji}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-bold">{ch.nameAr}</p>
                  <p className="hidden truncate text-[10px] text-muted lg:block">{ch.descriptionAr}</p>
                </div>
                {ch.temporary ? (
                  <span className="rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-300">24h</span>
                ) : null}
              </button>
            );
          })}
        </div>
      </aside>

      {/* Active Channel Room */}
      <div className="flex flex-col rounded-3xl border border-border bg-card overflow-hidden">
        {/* Room Header */}
        {activeChannel ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-accent/35 px-4 py-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="text-xl">{activeChannel.emoji}</span>
              <div className="min-w-0">
                <h3 className="truncate text-sm font-extrabold">{activeChannel.nameAr}</h3>
                <p className="truncate text-[11px] text-muted">{activeChannel.descriptionAr}</p>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                size="sm"
                variant={activeChannel.followed ? 'default' : 'outline'}
                onClick={() => togglePref(activeChannel.slug, 'follow', !activeChannel.followed)}
              >
                {activeChannel.followed ? 'متابَع ✓' : 'متابعة'}
              </Button>
              <button
                type="button"
                aria-label={activeChannel.muted ? 'إلغاء كتم القناة' : 'كتم القناة'}
                onClick={() => togglePref(activeChannel.slug, 'mute', !activeChannel.muted)}
                className="rounded-full border border-border p-2 text-muted hover:bg-accent hover:text-foreground"
              >
                {activeChannel.muted ? <BellOff className="h-4 w-4 text-amber-400" /> : <Bell className="h-4 w-4" />}
              </button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => (canCreatePoll ? setPollOpen(true) : onOpenRoadmap())}
              >
                <BarChart3 className="h-3.5 w-3.5" /> تسوى ولا لأ؟
              </Button>
            </div>
          </div>
        ) : null}

        {/* Pinned Real Live Deal Drop */}
        {pinnedDeal ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-amber-500/10 px-4 py-2.5 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <Pin className="h-3.5 w-3.5 shrink-0 text-amber-400" />
              <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                صفقة مثبتة · {pinnedDeal.storeAr}
              </span>
              <span className="truncate font-semibold">{pinnedDeal.title}</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="num font-extrabold text-amber-300">{pinnedDeal.price.toLocaleString('en-US')} ج.م</span>
              <Link
                to="/product/$id"
                params={{ id: pinnedDeal.id }}
                className="inline-flex items-center gap-1 rounded-full bg-amber-400 px-2.5 py-1 text-[11px] font-extrabold text-zinc-950"
              >
                افتح <ExternalLink className="h-3 w-3" />
              </Link>
            </div>
          </div>
        ) : null}

        {/* Live Polls («تسوى ولا لأ؟») */}
        {polls.length > 0 ? (
          <div className="space-y-3 border-b border-border bg-accent/20 p-4">
            {polls.map((poll) => {
              const total = poll.options.reduce((n, o) => n + o.votes.length, 0);
              return (
                <div key={poll.id} className="rounded-2xl border border-primary/25 bg-card p-3.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-extrabold">📊 {poll.question}</span>
                    <span className="num text-[11px] text-muted">{total} صوت</span>
                  </div>
                  <div className="mt-2.5 space-y-2">
                    {poll.options.map((opt) => {
                      const pct = total > 0 ? Math.round((opt.votes.length / total) * 100) : 0;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => vote(poll.id, opt.id)}
                          className="relative w-full overflow-hidden rounded-xl border border-border bg-accent/40 px-3 py-2 text-start text-xs transition hover:border-primary/50"
                        >
                          <div
                            className="absolute inset-y-0 right-0 bg-primary/20 transition-all duration-300"
                            style={{ width: `${pct}%` }}
                          />
                          <div className="relative flex items-center justify-between gap-2">
                            <span className="font-semibold">{opt.label}</span>
                            <span className="num font-bold text-primary">{pct}%</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}

        {/* Messages Stream */}
        <div className="max-h-[460px] min-h-[260px] flex-1 space-y-3 overflow-y-auto p-4">
          {loading ? <div className="skeleton h-28 rounded-2xl" /> : null}
          {!loading && orderedMsgs.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-accent/30 p-6 text-center text-xs text-muted">
              <Hash className="mx-auto mb-2 h-6 w-6 opacity-60" />
              <p className="font-bold text-foreground">ابدأ النقاش في {activeChannel?.nameAr}</p>
              <p className="mt-1">شارك صفقة حقيقية، اسأل عن سعر، أو ابدأ استطلاع «تسوى ولا لأ؟».</p>
            </div>
          ) : null}

          {orderedMsgs.map((m) => (
            <div
              key={m.id}
              className={`rounded-2xl border p-3 ${
                m.pinned ? 'border-amber-400/50 bg-amber-500/10' : 'border-border/80 bg-accent/35'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <VerifiedName name={m.authorName} verification={m.authorVerification} size="xs" showRolePill />
                  {m.pinned ? (
                    <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                      📌 مثبت
                    </span>
                  ) : null}
                </div>
                <div className="flex items-center gap-1">
                  {onQuickReport ? (
                    <button
                      type="button"
                      onClick={() =>
                        onQuickReport({
                          targetSafqaId: m.authorSafqaId || m.authorId,
                          targetUserId: m.authorId,
                          targetType: 'channel_message',
                          targetId: m.id,
                          evidenceText: m.text,
                        })
                      }
                      title="بلّغ عن الرسالة"
                      className="rounded-lg p-1 text-muted hover:bg-accent hover:text-amber-400"
                    >
                      <Flag className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => setReplyTo(m)}
                    title="رد باقتباس"
                    className="rounded-lg p-1 text-muted hover:bg-accent hover:text-foreground"
                  >
                    <CornerUpRight className="h-3.5 w-3.5" />
                  </button>
                  {canPin ? (
                    <button
                      type="button"
                      onClick={() => togglePin(m)}
                      title={m.pinned ? 'إلغاء التثبيت' : 'تثبيت الرسالة'}
                      className="rounded-lg p-1 text-muted hover:bg-accent hover:text-amber-400"
                    >
                      <Pin className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
                </div>
              </div>

              {m.replyTo ? (
                <div className="mt-1.5 rounded-xl border-r-2 border-primary bg-black/20 px-2.5 py-1.5 text-[11px] text-muted">
                  <span className="font-bold text-foreground">{m.replyTo.authorName}: </span>
                  <span>{m.replyTo.excerpt}</span>
                </div>
              ) : null}

              <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed">{m.text}</p>

              {m.deal ? (
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2 text-xs">
                  <div className="min-w-0">
                    <span className="text-[10px] font-bold text-primary">{m.deal.storeAr}</span>
                    <p className="truncate font-semibold">{m.deal.title}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="num font-extrabold text-amber-300">{m.deal.price.toLocaleString('en-US')} ج.م</span>
                    <Link
                      to="/product/$id"
                      params={{ id: m.deal.id }}
                      className="rounded-full bg-primary/15 px-2.5 py-1 text-[11px] font-bold text-primary"
                    >
                      افتح الصفقة
                    </Link>
                  </div>
                </div>
              ) : null}

              <div className="mt-2 flex flex-wrap items-center gap-1">
                {QUICK_EMOJIS.map((em) => {
                  const cnt = m.reactions?.[em]?.length ?? 0;
                  return (
                    <button
                      key={em}
                      type="button"
                      onClick={() => react(m.id, em)}
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] transition ${
                        cnt > 0
                          ? 'border-primary/40 bg-primary/15 text-foreground'
                          : 'border-transparent bg-card/60 text-muted hover:border-border'
                      }`}
                    >
                      <span>{em}</span>
                      {cnt > 0 ? <span className="num font-bold">{cnt}</span> : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {/* Composer */}
        <div className="border-t border-border bg-accent/25 p-3 space-y-2">
          {replyTo ? (
            <div className="flex items-center justify-between rounded-xl bg-primary/10 px-3 py-1.5 text-xs">
              <span className="truncate">
                الرد على <strong>{replyTo.authorName}</strong>: {replyTo.text.slice(0, 60)}
              </span>
              <button type="button" onClick={() => setReplyTo(null)}>
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-2">
            {liveDeals.length > 0 ? (
              <select
                aria-label="إرفاق صفقة"
                value={attachDealId}
                onChange={(e) => setAttachDealId(e.target.value)}
                className="h-9 max-w-[200px] rounded-xl border border-border bg-card px-2.5 text-[11px] outline-none"
              >
                <option value="">🏷️ إرفاق صفقة (اختياري)</option>
                {liveDeals.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title.slice(0, 32)} ({d.price} ج.م)
                  </option>
                ))}
              </select>
            ) : null}
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void sendMessage();
                }
              }}
              placeholder={`اكتب رسالة في ${activeChannel?.nameAr ?? 'القناة'}…`}
              className="h-10 min-w-[180px] flex-1 rounded-2xl border border-border bg-card px-3.5 text-sm outline-none focus:border-primary"
            />
            <Button onClick={sendMessage} disabled={!text.trim() || sending}>
              <Send className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>

      {/* Create Poll Modal */}
      {pollOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl border border-border bg-card p-5 shadow-2xl space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">إنشاء استطلاع «تسوى ولا لأ؟»</h3>
              <button type="button" onClick={() => setPollOpen(false)}><X className="h-4 w-4" /></button>
            </div>
            <input
              value={pollQuestion}
              onChange={(e) => setPollQuestion(e.target.value)}
              placeholder="مثال: سماعة سوني بـ 1899 ج.م — تسوى ولا لأ؟"
              className="h-10 w-full rounded-xl border border-border bg-accent/50 px-3 text-sm outline-none"
            />
            {liveDeals.length > 0 ? (
              <select
                value={pollDealId}
                onChange={(e) => setPollDealId(e.target.value)}
                className="h-10 w-full rounded-xl border border-border bg-accent/50 px-3 text-xs outline-none"
              >
                <option value="">ربط الاستطلاع بصفقة حقيقية (اختياري)</option>
                {liveDeals.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title.slice(0, 48)} — {d.price} ج.م
                  </option>
                ))}
              </select>
            ) : null}
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={() => setPollOpen(false)}>إلغاء</Button>
              <Button onClick={createPoll} disabled={!pollQuestion.trim()}>نشر الاستطلاع 📊</Button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Create Temporary Room Modal (Tier 4) */}
      {roomOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl border border-border bg-card p-5 shadow-2xl space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">فتح غرفة صفقات مؤقتة (24 ساعة)</h3>
              <button type="button" onClick={() => setRoomOpen(false)}><X className="h-4 w-4" /></button>
            </div>
            <input
              value={roomName}
              onChange={(e) => setRoomName(e.target.value)}
              placeholder="اسم الغرفة (مثال: تصفيات الجمعة البيضاء)"
              className="h-10 w-full rounded-xl border border-border bg-accent/50 px-3 text-sm outline-none"
            />
            <input
              value={roomDesc}
              onChange={(e) => setRoomDesc(e.target.value)}
              placeholder="وصف قصير للغرفة…"
              className="h-10 w-full rounded-xl border border-border bg-accent/50 px-3 text-sm outline-none"
            />
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={() => setRoomOpen(false)}>إلغاء</Button>
              <Button onClick={createTempRoom} disabled={!roomName.trim()}>
                <Tag className="h-4 w-4" /> فتح الغرفة
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
