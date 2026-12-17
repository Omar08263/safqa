// Client for the 30-features endpoints (apps/edge/src/features30.ts). All aggregates are cached server-side.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { edge, EDGE_URL, signedInToBackend } from '../lib/edge';
import type { V5Card } from '../lib/v5';

export type FollowKind = 'user' | 'store' | 'brand';
export interface MemberCard { id: string; name: string; picture: string | null; handle: string | null; tier: string; xp: number; badges: string[]; joinedAt: string }
export interface LbRow { rank: number; points: number; member: MemberCard }
export interface Report { month: string; partial: boolean; drops: number; products: number; avgPct: number; items: { pct: number; old: number; low: number; drops: number; product: V5Card }[]; at: string }
export interface StoreAgg { store: string; n: number; delivery: number; returns: number; service: number }

const get = async <T,>(p: string): Promise<T> => { const r = await fetch(EDGE_URL + p); const j = await r.json().catch(() => null); if (!r.ok) throw new Error(j?.error?.message ?? r.statusText); return j as T; };

export const useLeaderboard = (period: 'week' | 'all') => useQuery({ queryKey: ['f30', 'lb', period], queryFn: () => get<{ items: LbRow[]; from?: string }>(`/api/v6/leaderboard?period=${period}`), staleTime: 300_000 });
export const useReport = (ym: string) => useQuery({ queryKey: ['f30', 'report', ym], queryFn: () => get<Report>(`/api/v6/report/${ym}`), staleTime: 600_000 });
export const useStoreRatings = () => useQuery({ queryKey: ['f30', 'sr'], queryFn: () => get<{ items: StoreAgg[] }>('/api/v6/stores/ratings'), staleTime: 300_000 });
export const useStoreReviews = (id: string, on = true) => useQuery({ queryKey: ['f30', 'srv', id], enabled: on, queryFn: () => get<{ items: { delivery: number; returns: number; service: number; text: string | null; at: string }[] }>(`/api/v6/stores/${id}/ratings`) });
export const useFollowCount = (kind: FollowKind, target: string, on = true) => useQuery({ queryKey: ['f30', 'fc', kind, target], queryFn: () => get<{ followers: number; following: number | null }>(`/api/v6/follow/count?kind=${kind}&target=${encodeURIComponent(target)}`), staleTime: 120_000, enabled: on && Boolean(target) });
export const useFollowCounts = (kind: FollowKind) => useQuery({ queryKey: ['f30', 'fcs', kind], queryFn: () => get<{ kind: string; counts: Record<string, number> }>(`/api/v6/follow/counts?kind=${kind}`), staleTime: 300_000 });
export const useMyFollows = () => useQuery({ queryKey: ['f30', 'mine'], enabled: signedInToBackend(), queryFn: () => edge<{ items: { kind: FollowKind; target: string; label: string; at: string }[] }>('/api/v6/follows'), staleTime: 60_000 });
export const useFollowingFeed = () => useQuery({ queryKey: ['f30', 'feed'], enabled: signedInToBackend(), queryFn: () => edge<{ groups: { kind: FollowKind; target: string; label: string; items: V5Card[] }[] }>('/api/v6/following/feed') });
export const useMember = (id: string) => useQuery({ queryKey: ['f30', 'member', id], queryFn: () => get<MemberCard & { bio?: string; city?: string; rank?: { level: number; name?: string; ar?: string }; posts: { id: string; text: string; created_at: string }[] }>(`/api/v2/members/${encodeURIComponent(id)}`) });

export function useToggleFollow() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (x: { kind: FollowKind; target: string }) => edge<{ following: boolean }>('/api/v6/follow', { body: x }),
    onSuccess: (_r, x) => { void qc.invalidateQueries({ queryKey: ['f30', 'mine'] }); void qc.invalidateQueries({ queryKey: ['f30', 'fc', x.kind, x.target] }); void qc.invalidateQueries({ queryKey: ['f30', 'feed'] }); },
  });
}
export const rateStore = (id: string, r: { delivery: number; returns: number; service: number; text?: string }) => edge<{ ok: boolean }>(`/api/v6/stores/${id}/rate`, { body: r });
export const lensPhoto = (image: string, mime: string) => edge<{ found: boolean; guess: { brand: string | null; model: string | null; queryEn: string; queryAr: string | null; confidence: number } | null; items: V5Card[] }>('/api/v6/lens/photo', { body: { image, mime } });
export const transcribe = (blob: Blob) => edge<{ text: string }>('/api/v6/voice', { raw: blob, headers: { 'content-type': blob.type || 'audio/webm' } });
/** CORS-clean copy of a store photo for the share-card canvas (allow-listed hosts only). */
export const proxiedImg = (u: string) => `${EDGE_URL}/api/v6/img?u=${encodeURIComponent(u)}`;
export const thisMonth = () => new Date(Date.now() + 2 * 3600_000).toISOString().slice(0, 7);
