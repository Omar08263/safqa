import { Link } from '@tanstack/react-router';
import { ChevronLeft, ChevronRight, ExternalLink, Lock, Plus, Sparkles, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '../ui/button';
import { VerifiedName } from './verified-name';
import {
  c2Api,
  type DealEmbed,
  type DealStory,
  extractGuardAlert,
  type GuardAlertPayload,
  type HunterTierState,
  tierBadgeOf,
} from '../../lib/community-v2';

const STORY_REACTIONS = ['🔥', '👏', '🤯', '💸'];
const ACCENTS = ['#f59e0b', '#38bdf8', '#34d399', '#f472b6', '#818cf8'];

export function StoriesBar({
  stories,
  liveDeals,
  tier,
  signedIn,
  onStoryCreated,
  onStoryReacted,
  onGuardAlert,
  onOpenRoadmap,
}: {
  stories: DealStory[];
  liveDeals: DealEmbed[];
  tier: HunterTierState | null;
  signedIn: boolean;
  onStoryCreated: (story: DealStory) => void;
  onStoryReacted: (storyId: string, reactions: Record<string, string[]>) => void;
  onGuardAlert: (alert: GuardAlertPayload) => void;
  onOpenRoadmap: () => void;
}) {
  const [viewerIdx, setViewerIdx] = useState<number | null>(null);
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);

  // Composer state
  const [caption, setCaption] = useState('');
  const [accent, setAccent] = useState(ACCENTS[0]);
  const [selectedDealId, setSelectedDealId] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);

  const canCreateStory = Boolean(tier?.unlockedAbilities.includes('create_story'));
  const activeStory = viewerIdx !== null ? stories[viewerIdx] ?? null : null;
  const touchStartX = useRef<number | null>(null);

  // Auto-advance progress bar while viewer is open and not paused
  useEffect(() => {
    if (viewerIdx === null || paused || !activeStory) return;
    setProgress(0);
    const stepMs = 60;
    const durationMs = 6000;
    const timer = window.setInterval(() => {
      setProgress((p) => {
        const next = p + (stepMs / durationMs) * 100;
        if (next >= 100) {
          if (viewerIdx + 1 < stories.length) {
            setViewerIdx(viewerIdx + 1);
          } else {
            setViewerIdx(null);
          }
          return 0;
        }
        return next;
      });
    }, stepMs);
    return () => window.clearInterval(timer);
  }, [viewerIdx, paused, activeStory?.id, stories.length]);

  async function handleReact(emoji: string) {
    if (!activeStory) return;
    if (!signedIn) {
      onGuardAlert({ enforcement: 'warn', messageAr: 'سجّل دخول الأول علشان تتفاعل مع ستوري الصفقات.' });
      return;
    }
    try {
      const res = await c2Api.reactStory(activeStory.id, emoji);
      onStoryReacted(activeStory.id, res.reactions);
    } catch (e) {
      onGuardAlert(extractGuardAlert(e));
    }
  }

  async function submitStory() {
    if (!caption.trim() || submitting) return;
    setSubmitting(true);
    try {
      const deal = liveDeals.find((d) => d.id === selectedDealId) ?? null;
      const res = await c2Api.createStory({ caption: caption.trim(), accent, deal });
      onStoryCreated(res.story);
      setCaption('');
      setSelectedDealId('');
      setComposerOpen(false);
    } catch (e) {
      onGuardAlert(extractGuardAlert(e));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section aria-label="ستوري الصفقات" className="rounded-3xl border border-border bg-card/80 p-3 sm:p-4">
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-bold">ستوري الصفقات</h2>
          <span className="rounded-full bg-primary/15 px-2 py-0.5 text-xs font-semibold text-primary">24 ساعة</span>
        </div>
        <button
          type="button"
          onClick={() => {
            if (!signedIn) {
              onGuardAlert({ enforcement: 'warn', messageAr: 'سجّل دخول الأول لإنشاء ستوري صفقات.' });
              return;
            }
            if (!canCreateStory) {
              onOpenRoadmap();
              return;
            }
            setComposerOpen(true);
          }}
          className="inline-flex items-center gap-1 rounded-full border border-border bg-accent px-3 py-1 text-xs font-semibold hover:border-primary/50"
        >
          {canCreateStory ? <Plus className="h-3.5 w-3.5 text-primary" /> : <Lock className="h-3 w-3 text-muted" />}
          <span>إنشاء ستوري</span>
        </button>
      </div>

      {/* Horizontal Story Rings */}
      <div className="flex gap-3 overflow-x-auto pb-1 [scrollbar-width:none]">
        {/* Add Story Tile */}
        <button
          type="button"
          onClick={() => {
            if (!signedIn) {
              onGuardAlert({ enforcement: 'warn', messageAr: 'سجّل دخول الأول لإنشاء ستوري صفقات.' });
              return;
            }
            if (!canCreateStory) {
              onOpenRoadmap();
              return;
            }
            setComposerOpen(true);
          }}
          className="flex w-[74px] shrink-0 flex-col items-center gap-1.5 text-center"
        >
          <span className="relative grid h-16 w-16 place-items-center rounded-full border-2 border-dashed border-primary/50 bg-accent transition hover:scale-105">
            {canCreateStory ? <Plus className="h-6 w-6 text-primary" /> : <Lock className="h-5 w-5 text-muted" />}
          </span>
          <span className="line-clamp-1 text-xs font-semibold text-muted">
            {canCreateStory ? 'ستوري جديد' : 'مستوى ٣'}
          </span>
        </button>

        {stories.map((s, idx) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setViewerIdx(idx)}
            className="flex w-[74px] shrink-0 flex-col items-center gap-1.5 text-center"
          >
            <span
              className={`grid h-16 w-16 place-items-center rounded-full p-[2.5px] transition hover:scale-105 ${
                s.founderStory || s.authorVerification === 'founder' ? 'safqa-founder-ring' : ''
              }`}
              style={
                s.founderStory || s.authorVerification === 'founder'
                  ? undefined
                  : {
                      background: s.official
                        ? 'linear-gradient(135deg, #f59e0b, #fb7185, #38bdf8)'
                        : `linear-gradient(135deg, ${s.accent}, #f59e0b)`,
                    }
              }
            >
              <span className="relative grid h-full w-full place-items-center overflow-hidden rounded-full bg-card text-lg font-bold">
                {s.image ? (
                  <img src={s.image} alt={s.authorName} className="h-full w-full object-cover" loading="lazy" decoding="async" />
                ) : (
                  <span>{s.official ? '⚡' : tierBadgeOf(s.authorTier)}</span>
                )}
                {s.deal?.discountPct ? (
                  <span className="num absolute bottom-0 inset-x-0 bg-black/75 py-0.5 text-xs font-bold text-amber-300">
                    -{s.deal.discountPct}%
                  </span>
                ) : null}
              </span>
            </span>
            <span className="line-clamp-1 w-full text-xs font-semibold">
              {s.official ? 'إعلان صفقة' : s.authorName}
            </span>
          </button>
        ))}

        {stories.length === 0 ? (
          <div className="flex flex-1 items-center rounded-2xl bg-accent/60 px-4 py-3 text-xs text-muted">
            مفيش ستوريز نشطة دلوقتي — أول ما صائد موثق ينشر ستوري أو ينزل عرض فلاش من رادار صفقة هيظهر هنا فوراً.
          </div>
        ) : null}
      </div>

      {/* Full-Screen Story Viewer */}
      {activeStory && viewerIdx !== null ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-2 backdrop-blur-md sm:p-6"
          onPointerDown={() => setPaused(true)}
          onPointerUp={() => setPaused(false)}
          onPointerCancel={() => setPaused(false)}
          onTouchStart={(e) => {
            touchStartX.current = e.touches[0]?.clientX ?? null;
          }}
          onTouchEnd={(e) => {
            if (touchStartX.current === null) return;
            const dx = (e.changedTouches[0]?.clientX ?? 0) - touchStartX.current;
            touchStartX.current = null;
            if (Math.abs(dx) > 45) {
              if (dx > 0 && viewerIdx > 0) setViewerIdx(viewerIdx - 1);
              else if (dx < 0 && viewerIdx + 1 < stories.length) setViewerIdx(viewerIdx + 1);
            }
          }}
        >
          <div
            className="relative flex h-full max-h-[720px] w-full max-w-[420px] flex-col overflow-hidden rounded-3xl border border-white/15 bg-zinc-950 text-white shadow-2xl"
            style={{
              backgroundImage: `radial-gradient(circle at top, ${activeStory.accent}33, transparent 58%)`,
            }}
          >
            {/* Progress Bars */}
            <div className="flex gap-1 px-3 pt-3">
              {stories.map((st, i) => (
                <div key={st.id} className="h-1 flex-1 overflow-hidden rounded-full bg-white/20">
                  <div
                    className="h-full bg-white transition-all duration-75"
                    style={{
                      width: i < viewerIdx ? '100%' : i === viewerIdx ? `${progress}%` : '0%',
                    }}
                  />
                </div>
              ))}
            </div>

            {/* Header */}
            <div className="flex items-center justify-between px-4 py-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/15 text-base">
                  {activeStory.official ? '⚡' : tierBadgeOf(activeStory.authorTier)}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold"><VerifiedName name={activeStory.authorName} verification={activeStory.authorVerification} size="xs" showRolePill /></p>
                  <p className="text-xs text-white/65">
                    {activeStory.official ? 'إعلان صفقة الرسمي · رادار الفلاش' : `صائد مستوى ${activeStory.authorTier}`}
                    {paused ? ' · متوقف مؤقتاً' : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setViewerIdx(null);
                }}
                aria-label="إغلاق الستوري"
                className="rounded-full bg-white/10 p-1.5 hover:bg-white/20"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Center Content + Tap Nav Zones */}
            <div className="relative flex flex-1 flex-col items-center justify-center px-5 text-center">
              <button
                type="button"
                aria-label="السابق"
                onClick={(e) => {
                  e.stopPropagation();
                  if (viewerIdx > 0) setViewerIdx(viewerIdx - 1);
                }}
                className="absolute inset-y-0 right-0 z-10 w-1/4 opacity-0 hover:opacity-100"
              >
                <ChevronRight className="mx-auto h-7 w-7 text-white/70" />
              </button>
              <button
                type="button"
                aria-label="التالي"
                onClick={(e) => {
                  e.stopPropagation();
                  if (viewerIdx + 1 < stories.length) setViewerIdx(viewerIdx + 1);
                  else setViewerIdx(null);
                }}
                className="absolute inset-y-0 left-0 z-10 w-1/4 opacity-0 hover:opacity-100"
              >
                <ChevronLeft className="mx-auto h-7 w-7 text-white/70" />
              </button>

              {activeStory.image ? (
                <img
                  src={activeStory.image}
                  alt={activeStory.caption}
                  className="mb-4 max-h-60 w-full rounded-2xl border border-white/10 bg-white/5 object-contain p-2" decoding="async"
                />
              ) : null}

              <p className="text-base font-bold leading-relaxed sm:text-lg">{activeStory.caption}</p>

              {/* Embedded Real Safqa Deal Card */}
              {activeStory.deal ? (
                <div className="mt-4 w-full rounded-2xl border border-white/15 bg-white/10 p-3 text-start backdrop-blur">
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 text-xs font-bold text-amber-300">
                      {activeStory.deal.storeAr}
                    </span>
                    {activeStory.deal.discountPct ? (
                      <span className="num rounded-full bg-emerald-500/20 px-2 py-0.5 text-xs font-bold text-emerald-300">
                        خصم {activeStory.deal.discountPct}%
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1.5 line-clamp-2 text-xs font-semibold text-white/95">{activeStory.deal.title}</p>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <div className="flex items-baseline gap-2">
                      <span className="num text-lg font-extrabold text-amber-300">
                        {activeStory.deal.price.toLocaleString('en-US')} ج.م
                      </span>
                      {activeStory.deal.wasPrice ? (
                        <span className="num text-xs text-white/50 line-through">
                          {activeStory.deal.wasPrice.toLocaleString('en-US')}
                        </span>
                      ) : null}
                    </div>
                    <Link
                      to="/product/$id"
                      params={{ id: activeStory.deal.id }}
                      onClick={(e) => {
                        e.stopPropagation();
                        setViewerIdx(null);
                      }}
                      className="inline-flex items-center gap-1 rounded-full bg-amber-400 px-3.5 py-1.5 text-xs font-extrabold text-zinc-950 hover:bg-amber-300"
                    >
                      <span>افتح الصفقة</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>
              ) : null}
            </div>

            {/* Quick Emoji Reactions */}
            <div
              className="flex items-center justify-center gap-2 border-t border-white/10 bg-black/40 px-4 py-3"
              onClick={(e) => e.stopPropagation()}
            >
              {STORY_REACTIONS.map((emoji) => {
                const count = activeStory.reactions?.[emoji]?.length ?? 0;
                return (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => handleReact(emoji)}
                    className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-sm transition hover:scale-110 hover:bg-white/20"
                  >
                    <span>{emoji}</span>
                    {count > 0 ? <span className="num text-xs font-bold">{count}</span> : null}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}

      {/* Create Story Modal */}
      {composerOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl border border-border bg-card p-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">إنشاء ستوري صفقات (24 ساعة)</h3>
              <button type="button" onClick={() => setComposerOpen(false)} className="rounded-full p-1 hover:bg-accent">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-3">
              <textarea
                rows={3}
                maxLength={280}
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder="شارك نزول سعر سريع أو لقطة صفقة لقيتها دلوقتي…"
                className="w-full rounded-2xl border border-border bg-accent/50 p-3 text-sm outline-none focus:border-primary"
              />
              {liveDeals.length > 0 ? (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-muted">إرفاق صفقة حقيقية من صفقة (اختياري)</label>
                  <select
                    value={selectedDealId}
                    onChange={(e) => setSelectedDealId(e.target.value)}
                    className="h-10 w-full rounded-xl border border-border bg-accent/50 px-3 text-xs outline-none"
                  >
                    <option value="">بدون إرفاق صفقة</option>
                    {liveDeals.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.title.slice(0, 50)} — {d.price.toLocaleString('en-US')} ج.م ({d.storeAr})
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted">لون الخلفية:</span>
                {ACCENTS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setAccent(c)}
                    className={`h-6 w-6 rounded-full border-2 ${accent === c ? 'border-white scale-110' : 'border-transparent'}`}
                    style={{ background: c }}
                  />
                ))}
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="ghost" onClick={() => setComposerOpen(false)}>إلغاء</Button>
                <Button onClick={submitStory} disabled={!caption.trim() || submitting}>
                  {submitting ? 'جاري النشر…' : 'نشر الستوري ⚡'}
                </Button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
