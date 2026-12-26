import { Link } from '@tanstack/react-router';
import {
  AlertTriangle,
  Bookmark,
  CheckCircle2,
  ExternalLink,
  Flag,
  Lock,
  MessageCircle,
  Pin,
  Plus,
  Share2,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '../ui/button';
import {
  c2Api,
  type ComplaintDraft,
  type DealEmbed,
  extractGuardAlert,
  type FeedPost,
  type GuardAlertPayload,
  type HunterTierState,
  type VerificationSummary,
} from '../../lib/community-v2';
import { VerifiedName } from './verified-name';

type FeedTab = 'trending' | 'latest' | 'following' | 'saved';

export function DealFeed({
  liveDeals,
  tier,
  verification,
  signedIn,
  onGuardAlert,
  onOpenRoadmap,
  onQuickReport,
}: {
  liveDeals: DealEmbed[];
  tier: HunterTierState | null;
  verification: VerificationSummary | null;
  signedIn: boolean;
  onGuardAlert: (alert: GuardAlertPayload) => void;
  onOpenRoadmap: () => void;
  onQuickReport?: (draft: ComplaintDraft) => void;
}) {
  const [tab, setTab] = useState<FeedTab>('trending');
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [loading, setLoading] = useState(false);
  const [openComments, setOpenComments] = useState<Record<string, boolean>>({});
  const [commentText, setCommentText] = useState<Record<string, string>>({});
  const [replyParent, setReplyParent] = useState<Record<string, string | null>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Composer modal
  const [composerOpen, setComposerOpen] = useState(false);
  const [caption, setCaption] = useState('');
  const [selectedDealId, setSelectedDealId] = useState('');
  const [customTitle, setCustomTitle] = useState('');
  const [customPrice, setCustomPrice] = useState('');
  const [customStore, setCustomStore] = useState('أمازون مصر');
  const [submitting, setSubmitting] = useState(false);

  const canPostFeed = Boolean(tier?.unlockedAbilities.includes('post_feed'));

  useEffect(() => {
    let alive = true;
    setLoading(true);
    c2Api
      .feed(tab)
      .then((res) => {
        if (alive) setPosts(res.items ?? []);
      })
      .catch(() => {
        if (alive) setPosts([]);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [tab]);

  async function verifyPrice(postId: string, verdict: 'accurate' | 'changed') {
    if (!signedIn) {
      onGuardAlert({ enforcement: 'warn', messageAr: 'سجّل دخولك الأول لتقييم صدق السعر.' });
      return;
    }
    try {
      const res = await c2Api.verifyPrice(postId, verdict);
      setPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, priceCheck: res.priceCheck } : p)));
    } catch (e) {
      onGuardAlert(extractGuardAlert(e));
    }
  }

  async function toggleBookmark(postId: string) {
    if (!signedIn) {
      onGuardAlert({ enforcement: 'warn', messageAr: 'سجّل دخولك الأول لحفظ الصفقات في «محفوظاتي».' });
      return;
    }
    try {
      const res = await c2Api.bookmarkPost(postId, 'محفوظاتي');
      setPosts((prev) =>
        prev.map((p) => (p.id === postId ? { ...p, bookmarked: res.bookmarked, collection: res.collection } : p)),
      );
    } catch (e) {
      onGuardAlert(extractGuardAlert(e));
    }
  }

  async function submitComment(postId: string) {
    const txt = (commentText[postId] ?? '').trim();
    if (!txt) return;
    if (!signedIn) {
      onGuardAlert({ enforcement: 'warn', messageAr: 'سجّل دخولك الأول لإضافة تعليق.' });
      return;
    }
    try {
      const res = await c2Api.addComment(postId, txt, replyParent[postId] ?? null);
      setPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, comments: [...p.comments, res.comment] } : p)));
      setCommentText((prev) => ({ ...prev, [postId]: '' }));
      setReplyParent((prev) => ({ ...prev, [postId]: null }));
    } catch (e) {
      onGuardAlert(extractGuardAlert(e));
    }
  }

  async function togglePinPost(p: FeedPost) {
    try {
      await c2Api.pinFeedPost(p.id, !p.pinned);
      setPosts((prev) => prev.map((x) => (x.id === p.id ? { ...x, pinned: !x.pinned } : x)));
    } catch (e) {
      onGuardAlert(extractGuardAlert(e));
    }
  }

  async function submitPost() {
    if (!caption.trim() || submitting) return;
    const picked = liveDeals.find((d) => d.id === selectedDealId);
    const deal: DealEmbed | null = picked
      ? picked
      : customTitle.trim() && Number(customPrice) > 0
        ? {
            id: `deal-${Date.now()}`,
            title: customTitle.trim(),
            price: Number(customPrice),
            store: customStore,
            storeAr: customStore,
          }
        : null;
    if (!deal) {
      onGuardAlert({ enforcement: 'warn', messageAr: 'اختر صفقة من صفقة أو أدخل اسم الصفقة والسعر الحقيقي.' });
      return;
    }
    setSubmitting(true);
    try {
      const res = await c2Api.createFeedPost({ channelSlug: 'flash', caption: caption.trim(), deal });
      setPosts((prev) => [res.post, ...prev]);
      setCaption('');
      setSelectedDealId('');
      setCustomTitle('');
      setCustomPrice('');
      setComposerOpen(false);
    } catch (e) {
      onGuardAlert(extractGuardAlert(e));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Smart Feed Tabs + New Deal Post CTA */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1 rounded-full bg-accent p-1 text-xs" role="tablist">
          {([
            ['trending', '🔥 الرائج الآن'],
            ['latest', '🆕 الأحدث'],
            ['following', '📡 قنواتي'],
            ['saved', '🔖 محفوظاتي'],
          ] as [FeedTab, string][]).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`rounded-full px-3.5 py-1.5 font-bold transition ${
                tab === id ? 'bg-card text-foreground shadow-sm' : 'text-muted hover:text-foreground'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <Button
          size="sm"
          onClick={() => {
            if (!signedIn) {
              onGuardAlert({ enforcement: 'warn', messageAr: 'سجّل دخولك الأول للنشر في فيد المجتمع.' });
              return;
            }
            if (!canPostFeed) {
              onOpenRoadmap();
              return;
            }
            setComposerOpen(true);
          }}
        >
          {canPostFeed ? <Plus className="h-4 w-4" /> : <Lock className="h-3.5 w-3.5" />}
          <span>انشر صفقة</span>
        </Button>
      </div>

      {/* Feed Cards Grid */}
      {loading ? <div className="skeleton h-64 rounded-3xl" /> : null}
      {!loading && posts.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-border bg-card/60 p-8 text-center text-sm text-muted">
          {tab === 'saved'
            ? 'لسه ماحفظتش أي صفقات في «محفوظاتي» — اضغط على أيقونة الحفظ في أي صفقة علشان ترجعلها بسرعة.'
            : 'مفيش منشورات هنا دلوقتي — كن أول من يشارك صفقة موثقة في مجتمع صفقة!'}
        </div>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2">
        {posts.map((p) => {
          const accCount = p.priceCheck?.accurate?.length ?? 0;
          const chgCount = p.priceCheck?.changed?.length ?? 0;
          const totalChecks = accCount + chgCount;
          const accPct = totalChecks > 0 ? Math.round((accCount / totalChecks) * 100) : 100;
          const commentsVisible = Boolean(openComments[p.id]);

          return (
            <article
              key={p.id}
              className={`flex flex-col overflow-hidden rounded-3xl border bg-card transition ${
                p.pinned ? 'border-amber-400/60 shadow-md' : 'border-border'
              }`}
            >
              {/* Author Header */}
              <div className="flex items-center justify-between gap-2 px-4 py-3">
                <div className="flex items-center gap-2 min-w-0">
                  <VerifiedName
                    name={p.authorName}
                    verification={p.authorVerification}
                    size="sm"
                    showRolePill
                  />
                  {p.official ? (
                    <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-bold text-amber-300">
                      إعلان صفقة الرسمي
                    </span>
                  ) : null}
                  {p.pinned ? (
                    <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-xs font-bold text-amber-300">
                      📌 مثبت من المؤسس
                    </span>
                  ) : null}
                </div>
                <div className="flex items-center gap-1">
                  {verification?.isFounder && !p.official ? (
                    <button
                      type="button"
                      onClick={() => togglePinPost(p)}
                      title={p.pinned ? 'إلغاء التثبيت' : 'تثبيت في الفيد'}
                      className="rounded-full p-1.5 text-muted hover:bg-accent hover:text-amber-400"
                    >
                      <Pin className="h-4 w-4" />
                    </button>
                  ) : null}
                  {!p.official && onQuickReport ? (
                    <button
                      type="button"
                      onClick={() =>
                        onQuickReport({
                          targetSafqaId: p.authorSafqaId || p.authorId,
                          targetUserId: p.authorId,
                          targetType: 'post',
                          targetId: p.id,
                          evidenceText: p.caption,
                        })
                      }
                      title="بلّغ عن المنشور"
                      className="rounded-full p-1.5 text-muted hover:bg-accent hover:text-amber-400"
                    >
                      <Flag className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => toggleBookmark(p.id)}
                    aria-label="حفظ في محفوظاتي"
                    className={`rounded-full p-1.5 transition ${
                      p.bookmarked ? 'bg-primary/15 text-primary' : 'text-muted hover:bg-accent'
                    }`}
                  >
                    <Bookmark className="h-4 w-4" fill={p.bookmarked ? 'currentColor' : 'none'} />
                  </button>
                </div>
              </div>

              {/* Visual Deal Preview */}
              <div className="relative mx-4 overflow-hidden rounded-2xl border border-border bg-accent/40 p-3">
                <div className="flex items-center gap-3">
                  {p.image || p.deal.image ? (
                    <img
                      src={p.image || p.deal.image || ''}
                      alt={p.deal.title}
                      loading="lazy"
                      className="h-20 w-20 shrink-0 rounded-xl bg-white/5 object-contain p-1" decoding="async"
                    />
                  ) : (
                    <div className="grid h-20 w-20 shrink-0 place-items-center rounded-xl bg-primary/10 text-2xl">
                      🏷️
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-full bg-primary/15 px-2 py-0.5 text-xs font-bold text-primary">
                        {p.deal.storeAr}
                      </span>
                      {p.deal.discountPct ? (
                        <span className="num rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs font-bold text-emerald-300">
                          خصم {p.deal.discountPct}%
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs font-bold">{p.deal.title}</p>
                    <div className="mt-1.5 flex items-baseline gap-2">
                      <span className="num text-base font-extrabold text-amber-300">
                        {p.deal.price.toLocaleString('en-US')} ج.م
                      </span>
                      {p.deal.wasPrice ? (
                        <span className="num text-xs text-muted line-through">
                          {p.deal.wasPrice.toLocaleString('en-US')}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>
              </div>

              {/* Caption */}
              <p className="px-4 pt-3 text-sm leading-relaxed">{p.caption}</p>

              {/* Live Community Price Verification Bar */}
              <div className="mx-4 mt-3 rounded-2xl border border-border/70 bg-accent/35 p-2.5">
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <span className="font-bold text-muted">تأكيد السعر المباشر من المجتمع</span>
                  <span className="num font-bold text-emerald-400">{accPct}% صادق</span>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => verifyPrice(p.id, 'accurate')}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 py-1.5 text-xs font-bold text-emerald-300 hover:bg-emerald-500/20"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>السعر صادق</span>
                    <span className="num">({accCount})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => verifyPrice(p.id, 'changed')}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 py-1.5 text-xs font-bold text-amber-300 hover:bg-amber-500/20"
                  >
                    <AlertTriangle className="h-3.5 w-3.5" />
                    <span>السعر اتغير</span>
                    <span className="num">({chgCount})</span>
                  </button>
                </div>
              </div>

              {/* Action Bar */}
              <div className="mt-3 flex items-center justify-between border-t border-border/70 px-4 py-2.5 text-xs">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setOpenComments((prev) => ({ ...prev, [p.id]: !prev[p.id] }))}
                    className="inline-flex items-center gap-1 font-semibold text-muted hover:text-foreground"
                  >
                    <MessageCircle className="h-4 w-4" />
                    <span className="num">{p.comments.length}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const shareUrl = `${window.location.origin}/product/${p.deal.id}`;
                      void navigator.clipboard?.writeText(shareUrl).then(() => {
                        setCopiedId(p.id);
                        setTimeout(() => setCopiedId(null), 1800);
                      }, () => {});
                    }}
                    className="inline-flex items-center gap-1 font-semibold text-muted hover:text-foreground"
                  >
                    <Share2 className="h-4 w-4" />
                    <span>{copiedId === p.id ? 'اتنسخ ✓' : 'مشاركة'}</span>
                  </button>
                </div>
                <Link
                  to="/product/$id"
                  params={{ id: p.deal.id }}
                  className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-3 py-1 font-bold text-primary hover:bg-primary/25"
                >
                  <span>افتح الصفقة</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </Link>
              </div>

              {/* Nested Comments Drawer */}
              {commentsVisible ? (
                <div className="border-t border-border bg-accent/25 px-4 py-3 space-y-2">
                  {p.comments.map((cm) => (
                    <div
                      key={cm.id}
                      className={`rounded-xl bg-card/80 px-3 py-2 text-xs ${cm.parentId ? 'ms-5 border-s-2 border-primary/40' : ''}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <VerifiedName name={cm.authorName} verification={cm.authorVerification} size="xs" showRolePill />
                        <button
                          type="button"
                          onClick={() => {
                            setReplyParent((prev) => ({ ...prev, [p.id]: cm.id }));
                            setCommentText((prev) => ({ ...prev, [p.id]: `@${cm.authorName} ` }));
                          }}
                          className="text-xs font-bold text-primary"
                        >
                          رد
                        </button>
                      </div>
                      <p className="mt-1 leading-relaxed">{cm.text}</p>
                    </div>
                  ))}
                  {!p.official ? (
                    <div className="flex gap-2 pt-1">
                      <input
                        value={commentText[p.id] ?? ''}
                        onChange={(e) => setCommentText((prev) => ({ ...prev, [p.id]: e.target.value }))}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void submitComment(p.id);
                        }}
                        placeholder="اكتب تعليقاً أو اذكر @اسم…"
                        className="h-9 flex-1 rounded-xl border border-border bg-card px-3 text-xs outline-none focus:border-primary"
                      />
                      <Button size="sm" onClick={() => submitComment(p.id)}>إرسال</Button>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </article>
          );
        })}
      </div>

      {/* Create Visual Deal Post Modal */}
      {composerOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl border border-border bg-card p-5 shadow-2xl space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">نشر صفقة في فيد المجتمع</h3>
              <button type="button" onClick={() => setComposerOpen(false)}><X className="h-4 w-4" /></button>
            </div>
            {liveDeals.length > 0 ? (
              <select
                value={selectedDealId}
                onChange={(e) => setSelectedDealId(e.target.value)}
                className="h-10 w-full rounded-xl border border-border bg-accent/50 px-3 text-xs outline-none"
              >
                <option value="">اختر صفقة من رادار صفقة (أو أدخلها يدوياً بالأسفل)</option>
                {liveDeals.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title.slice(0, 46)} — {d.price} ج.م ({d.storeAr})
                  </option>
                ))}
              </select>
            ) : null}
            {!selectedDealId ? (
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={customTitle}
                  onChange={(e) => setCustomTitle(e.target.value)}
                  placeholder="اسم المنتج"
                  className="col-span-2 h-10 rounded-xl border border-border bg-accent/50 px-3 text-xs outline-none"
                />
                <input
                  type="number"
                  value={customPrice}
                  onChange={(e) => setCustomPrice(e.target.value)}
                  placeholder="السعر (ج.م)"
                  className="h-10 rounded-xl border border-border bg-accent/50 px-3 text-xs outline-none"
                />
                <input
                  value={customStore}
                  onChange={(e) => setCustomStore(e.target.value)}
                  placeholder="المتجر"
                  className="h-10 rounded-xl border border-border bg-accent/50 px-3 text-xs outline-none"
                />
              </div>
            ) : null}
            <textarea
              rows={3}
              maxLength={600}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="ليه الصفقة دي تستاهل؟ اكتب ملاحظتك وتقييمك للسعر…"
              className="w-full rounded-2xl border border-border bg-accent/50 p-3 text-sm outline-none focus:border-primary"
            />
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="ghost" onClick={() => setComposerOpen(false)}>إلغاء</Button>
              <Button onClick={submitPost} disabled={!caption.trim() || submitting}>
                {submitting ? 'جاري النشر…' : 'نشر الصفقة 🔥'}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}