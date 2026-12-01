// Design-system «new» marker. <NewBadge/> is purely visual; <NewFor to="/x"/> is the data-aware wrapper that hides itself
// once the user opened that feature (localStorage + account flag, see lib/news.ts).
import type { ReactNode } from 'react';
import { type Badge, useNewFor } from '../lib/news';
import './new-badge.css';

const LATIN: Record<Badge, string> = { جديد: 'NEW', حصري: 'EXCLUSIVE', تحديث: 'UPDATE' };
export type NewVariant = 'chip' | 'inline' | 'dot' | 'ribbon' | 'count';

export function NewBadge({ label = 'جديد', variant = 'chip', latin = false, delay = 0, size, count, className = '' }: { label?: Badge; variant?: NewVariant; latin?: boolean; delay?: number; size?: 'lg'; count?: number; className?: string }) {
  const style = delay ? ({ ['--nb-delay' as string]: `${delay}s` } as React.CSSProperties) : undefined;
  if (variant === 'dot') return <span className={`nb-dot ${className}`} role="img" aria-label={label} style={style} />;
  if (variant === 'count') return <span className={`nb-count ${className}`} role="img" aria-label={`${count ?? ''} ${label}`}>{count}</span>;
  if (variant === 'ribbon') {
    return (
      <span className={`nb-ribbon ${className}`} style={style} role="img" aria-label={label}>
        <span className="nb-ribbon__body">{label}{latin ? <span className="nb-lat" aria-hidden="true">{LATIN[label]}</span> : null}</span>
      </span>
    );
  }
  return (
    <span className={`nb ${size === 'lg' ? 'nb--lg' : ''} ${variant === 'inline' ? 'nb--inline' : ''} ${className}`} style={style} role="img" aria-label={label}>
      {label}{latin ? <span className="nb-lat" aria-hidden="true">{LATIN[label]}</span> : null}
    </span>
  );
}

/** Renders the badge for the feature behind `to` while it is fresh and unseen; otherwise nothing. */
export function NewFor({ to, variant = 'inline', latin, className, children }: { to: string; variant?: NewVariant; latin?: boolean; className?: string; children?: ReactNode }) {
  const e = useNewFor(to);
  if (!e) return <>{children}</>;
  return <>{children}<NewBadge label={e.badge} variant={variant} latin={latin} className={className} /></>;
}
