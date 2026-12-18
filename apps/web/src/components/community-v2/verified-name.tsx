import './verification.css';
import type { VerificationType } from '../../lib/community-v2';

const LABELS: Record<VerificationType, string> = {
  founder: 'مؤسس ومالك صفقة',
  gold_hunter: 'الصائد الذهبي الموثق',
  price_analyst: 'محلل أسعار موثق',
  official_store: 'متجر رسمي موثق',
  community_guardian: 'حارس مجتمع موثق',
  early_pioneer: 'المبادر الأوائل OG',
};

export function VerificationBadge({
  type,
  size = 'sm',
  showLabel = false,
}: {
  type?: VerificationType | null;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  showLabel?: boolean;
}) {
  if (!type) return null;
  const px = size === 'lg' ? 28 : size === 'md' ? 22 : size === 'xs' ? 15 : 18;
  const label = LABELS[type];

  if (type === 'founder') {
    return (
      <span
        title={label}
        aria-label={label}
        className={`inline-flex items-center gap-1.5 align-middle ${showLabel ? 'safqa-founder-pill rounded-full px-2.5 py-0.5 text-[11px] font-extrabold' : ''}`}
      >
        <span className="safqa-founder-crest shrink-0" style={{ width: px, height: px }}>
          <svg viewBox="0 0 32 32" width={px - 4} height={px - 4} fill="none" aria-hidden="true">
            <defs>
              <linearGradient id="safqaGoldGrad" x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#fff7d6" />
                <stop offset="45%" stopColor="#fbbf24" />
                <stop offset="100%" stopColor="#b45309" />
              </linearGradient>
            </defs>
            {/* Luxury Crown + Phoenix Wing Crest */}
            <path
              d="M5 22L8 10L13 15L16 7L19 15L24 10L27 22H5Z"
              fill="url(#safqaGoldGrad)"
              stroke="#fef3c7"
              strokeWidth="1.2"
              strokeLinejoin="round"
            />
            <rect x="6" y="23.5" width="20" height="2.6" rx="1.3" fill="url(#safqaGoldGrad)" />
            <circle cx="16" cy="5.5" r="1.5" fill="#fffbeb" className="safqa-founder-glint" />
          </svg>
        </span>
        {showLabel ? <span>المؤسس</span> : null}
      </span>
    );
  }

  const badgeConfigs: Record<Exclude<VerificationType, 'founder'>, { bg: string; fg: string; path: string }> = {
    gold_hunter: {
      bg: 'linear-gradient(135deg,#f59e0b,#b45309)',
      fg: '#fffbeb',
      path: 'M16 4l3.2 6.5 7.2 1-5.2 5.1 1.2 7.2L16 20.4 9.6 23.8l1.2-7.2-5.2-5.1 7.2-1L16 4z',
    },
    price_analyst: {
      bg: 'linear-gradient(135deg,#10b981,#06b6d4)',
      fg: '#ecfdf5',
      path: 'M16 3l11 9-11 17L5 12l11-9zm-1.5 14.5l6-6-1.6-1.6-4.4 4.4-2.1-2.1-1.6 1.6 3.7 3.7z',
    },
    official_store: {
      bg: 'linear-gradient(135deg,#3b82f6,#1d4ed8)',
      fg: '#eff6ff',
      path: 'M16 3l3.3 2.5 4.1-.4 1.6 3.8 3.5 2.1-.8 4 1.7 3.7-3 2.8-.2 4.1-4.1.6-2.8 3-3.3-2.5-3.3 2.5-2.8-3-4.1-.6-.2-4.1-3-2.8 1.7-3.7-.8-4 3.5-2.1 1.6-3.8 4.1.4L16 3zm-1.6 16.2l6.4-6.4-1.7-1.7-4.7 4.7-2.2-2.2-1.7 1.7 3.9 3.9z',
    },
    community_guardian: {
      bg: 'linear-gradient(135deg,#a855f7,#6d28d9)',
      fg: '#f5f3ff',
      path: 'M16 3l11 4.5v7.8c0 6.8-4.7 12.1-11 13.7-6.3-1.6-11-6.9-11-13.7V7.5L16 3zm-1.4 16.2l6.2-6.2-1.6-1.6-4.6 4.6-2.2-2.2-1.6 1.6 3.8 3.8z',
    },
    early_pioneer: {
      bg: 'linear-gradient(135deg,#f59e0b,#9a3412)',
      fg: '#fff7ed',
      path: 'M17.5 3L8 17h7l-1.5 12L24 14h-7l.5-11z',
    },
  };

  const cfg = badgeConfigs[type];
  return (
    <span
      title={label}
      aria-label={label}
      className="inline-flex items-center gap-1 align-middle"
    >
      <span
        className="inline-grid shrink-0 place-items-center rounded-full shadow-sm"
        style={{ width: px, height: px, background: cfg.bg }}
      >
        <svg viewBox="0 0 32 32" width={px - 4} height={px - 4} fill={cfg.fg} aria-hidden="true">
          <path d={cfg.path} />
        </svg>
      </span>
      {showLabel ? <span className="text-[11px] font-bold text-muted">{label}</span> : null}
    </span>
  );
}

export function VerifiedName({
  name,
  verification,
  size = 'sm',
  showRolePill = false,
  className = '',
}: {
  name: string;
  verification?: VerificationType | null;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  showRolePill?: boolean;
  className?: string;
}) {
  const isFounder = verification === 'founder';
  return (
    <span className={`inline-flex flex-wrap items-center gap-1.5 ${className}`}>
      <span className={isFounder ? 'safqa-founder-name' : 'font-bold'}>{name}</span>
      {verification ? <VerificationBadge type={verification} size={size} showLabel={showRolePill && isFounder} /> : null}
      {showRolePill && verification === 'price_analyst' ? (
        <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
          تحليل موثق
        </span>
      ) : null}
      {showRolePill && verification === 'official_store' ? (
        <span className="rounded-full bg-blue-500/15 px-2 py-0.5 text-[10px] font-bold text-blue-300">
          متجر رسمي
        </span>
      ) : null}
    </span>
  );
}
