import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SESSION_KEY } from '../../gate/session';
import { LegendaryEmblem } from './LegendaryEmblem';
import { Invite3DExperience } from './Invite3DExperience';
import {
  GATE_TOKEN_KEY,
  extractInviteCode,
  fetchInviteCard,
  formatCairoExpiry,
  isInvitePath,
  redeemInviteCode,
} from './redeem';
import {
  INVITE_3D_THEMES,
  getThemeById,
  pickNextTheme,
  pickRandomTheme,
  resolveInitialTheme,
} from './themes';

function installMockStorage() {
  const store = new Map<string, string>();
  const ls = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
  };
  vi.stubGlobal('localStorage', ls);
  return store;
}

describe('Invite 3D Luxury Themes', () => {
  it('defines 4 genuinely distinct luxury 3D themes with unique geometry, particles & finale styles', () => {
    expect(INVITE_3D_THEMES).toHaveLength(4);
    expect(new Set(INVITE_3D_THEMES.map((t) => t.id)).size).toBe(4);
    expect(new Set(INVITE_3D_THEMES.map((t) => t.nameAr)).size).toBe(4);
    expect(new Set(INVITE_3D_THEMES.map((t) => t.beamGeometry)).size).toBe(4);
    expect(new Set(INVITE_3D_THEMES.map((t) => t.particleStyle)).size).toBe(4);
    expect(new Set(INVITE_3D_THEMES.map((t) => t.finaleStyle)).size).toBe(4);

    for (const theme of INVITE_3D_THEMES) {
      expect(theme.cloudLayers).toHaveLength(3);
      expect(theme.skyStops).toHaveLength(3);
      expect(theme.cssVars['--inv-accent']).toBeTruthy();
      expect(theme.cssVars['--inv-cta-from']).toBeTruthy();
    }
  });

  it('randomizes across all 4 themes, excludes current theme when asked, and cycles cleanly', () => {
    const picked = new Set([0, 0.26, 0.51, 0.88].map((r) => pickRandomTheme(undefined, () => r).id));
    expect(picked.size).toBe(4);

    const excluded = pickRandomTheme('royal-gold', () => 0);
    expect(excluded.id).not.toBe('royal-gold');

    const t0 = INVITE_3D_THEMES[0]!;
    const t1 = pickNextTheme(t0.id);
    const t2 = pickNextTheme(t1.id);
    const t3 = pickNextTheme(t2.id);
    const t4 = pickNextTheme(t3.id);
    expect(t1.id).not.toBe(t0.id);
    expect(t4.id).toBe(t0.id);
  });

  it('honors ?theme= preview override and falls back to random selection for unknown ids', () => {
    expect(resolveInitialTheme('?theme=celestial-sapphire').id).toBe('celestial-sapphire');
    expect(resolveInitialTheme('?theme=phoenix-ember').id).toBe('phoenix-ember');
    expect(getThemeById('imperial-emerald')?.nameAr).toBe('الختم الإمبراطوري الزمردي');
    expect(getThemeById('nonexistent')).toBeNull();
    expect(resolveInitialTheme('?theme=unknown', () => 0.99).id).toBe('phoenix-ember');
  });
});

describe('Invite 3D Code Parsing & Redemption Flow (Zero-D1 Regression)', () => {
  beforeEach(() => {
    installMockStorage();
  });

  it('extracts and sanitizes invite codes from /invite/:code paths and query params', () => {
    expect(isInvitePath('/invite/SAFQA-GFXZ-DCYV-G8V9')).toBe(true);
    expect(isInvitePath('/')).toBe(false);
    expect(isInvitePath('/community')).toBe(false);
    expect(extractInviteCode('/invite/safqa-gfxz-dcyv-g8v9')).toBe('SAFQA-GFXZ-DCYV-G8V9');
    expect(extractInviteCode('/invite.html', '?c=safqa-1234-abcd')).toBe('SAFQA-1234-ABCD');
    expect(formatCairoExpiry(Date.UTC(2026, 11, 18, 12, 0, 0))).toBeTruthy();
  });

  it('fetches valid named invite card metadata from /api/v6/invite-card', async () => {
    const mockFetch = vi.fn(async (url: string | URL | Request) => {
      expect(String(url)).toContain('/api/v6/invite-card?c=SAFQA-GFXZ-DCYV-G8V9');
      return new Response(
        JSON.stringify({
          ok: true,
          valid: true,
          style: 'classic',
          name: 'عمر',
          welcome: 'الباب ده مش مفتوح لأي حد — بس إنت مش أي حد.',
          mode: 'perm',
          expiresAt: null,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as unknown as typeof fetch;

    const card = await fetchInviteCard('SAFQA-GFXZ-DCYV-G8V9', mockFetch);
    expect(card.ok).toBe(true);
    expect(card.valid).toBe(true);
    expect(card.name).toBe('عمر');
    expect(card.mode).toBe('perm');
  });

  it('redeems invite code via /api/v6/access/verify and writes Gate token + temp session', async () => {
    const store = installMockStorage();
    const futureExp = Date.now() + 3600_000;
    const mockFetch = vi.fn(async (url: string | URL | Request) => {
      expect(String(url)).toContain('/api/v6/access/verify');
      return new Response(
        JSON.stringify({ token: 'tok_luxury_3d_123', expiresAt: futureExp, ttlMin: 60 }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as unknown as typeof fetch;

    const res = await redeemInviteCode('SAFQA-GFXZ-DCYV-G8V9', mockFetch);
    expect(res.ok).toBe(true);
    expect(res.token).toBe('tok_luxury_3d_123');
    expect(store.get(GATE_TOKEN_KEY)).toBe('tok_luxury_3d_123');
    const savedSession = JSON.parse(store.get(SESSION_KEY) ?? '{}');
    expect(savedSession.exp).toBe(futureExp);
    expect(savedSession.via).toBe('code');
  });

  it('falls back to /api/gate/redeem and recovers gracefully with clear Arabic error on failure', async () => {
    const store = installMockStorage();
    let calls = 0;
    const mockFetchFallbackOk = vi.fn(async (url: string | URL | Request) => {
      calls++;
      if (String(url).includes('/api/v6/access/verify')) {
        return new Response(JSON.stringify({ message: 'not in turso' }), { status: 404 });
      }
      return new Response(JSON.stringify({ token: 'legacy_tok_789' }), { status: 200 });
    }) as unknown as typeof fetch;

    const okRes = await redeemInviteCode('SAFQA-OLD1-2345', mockFetchFallbackOk);
    expect(calls).toBe(2);
    expect(okRes.ok).toBe(true);
    expect(store.get(GATE_TOKEN_KEY)).toBe('legacy_tok_789');

    const mockFetchFail = vi.fn(async () => {
      return new Response(JSON.stringify({ error: { message: 'الدعوة انتهت صلاحيتها' } }), { status: 403 });
    }) as unknown as typeof fetch;

    const errRes = await redeemInviteCode('SAFQA-DEAD-0000', mockFetchFail);
    expect(errRes.ok).toBe(false);
    expect(errRes.message).toContain('الدعوة انتهت صلاحيتها');
  });
});

describe('Legendary 3D Emblem & Invite3DExperience Markup', () => {
  it('renders multi-layered 3D crest, VIP code plaque, 3 prestige Arabic pills & glowing CTA', () => {
    const emblemHtml = renderToStaticMarkup(
      createElement(LegendaryEmblem, { theme: INVITE_3D_THEMES[0]!, ignited: false }),
    );
    expect(emblemHtml).toContain('inv3d-crest-ring-outer');
    expect(emblemHtml).toContain('inv3d-crest-orbit orbit-a');
    expect(emblemHtml).toContain('inv3d-crest-orbit orbit-b');
    expect(emblemHtml).toContain('/brand/safqa-mark-512.webp');

    const pageHtml = renderToStaticMarkup(
      createElement(Invite3DExperience, { code: 'SAFQA-GFXZ-DCYV-G8V9' }),
    );
    expect(pageHtml).toContain('دعوة شخصية خاصة · صفقة');
    expect(pageHtml).toContain('هذه الدعوة محجوزة باسمك شخصياً وتمنحك عبور فوري لبوابة صفقة الخاصة');
    expect(pageHtml).toContain('رادار الأسعار اللحظي في مصر');
    expect(pageHtml).toContain('مجتمع الصيادين الموثّق');
    expect(pageHtml).toContain('الحارس الذكي وتنبيهات الصفقات');
    expect(pageHtml).toContain('SAFQA-GFXZ-DCYV-G8V9');
    expect(pageHtml).toContain('دعوة شخصية موثّقة بالاسم');
    expect(pageHtml).toContain('✨ افتح الدعوة وادخل صفقة');
    expect(pageHtml).toContain('✨ تغيير المشهد');
  });
});
