// Legacy `products` snapshot table (migration 0001) readers — snapshot/telegram/
// ai/autopilot/trust. In dual/d1 modes they read the D1 legacy table as before.
// In Turso-primary mode (permanent architecture 2026-12-04) the legacy table is
// NOT the service copy: the same shape is projected from Turso's `catalog` VIEW
// (title→title_en, med30→median30, low→min90, deal_score/discount derived from
// the real list-price discount). Never reads D1 for service in turso mode.
import type { Env } from '../util';
import { isTursoPrimary } from './tursodb';

const DISC = 'CASE WHEN list_price IS NOT NULL AND list_price > price THEN ROUND((list_price - price) * 100.0 / list_price) ELSE 0 END';

export const legacyFrom = (env: Env): string => (isTursoPrimary(env) ? 'catalog' : 'products');

export const legacyCols = (env: Env): string => (isTursoPrimary(env)
  ? `id, title_ar, title AS title_en, brand, category, price, store, ${DISC} AS deal_score, ${DISC} AS discount, offers, med30 AS median30, low AS min90`
  : 'id,title_ar,title_en,brand,category,price,store,deal_score,discount,offers,median30,min90');

export const legacySearchCol = (env: Env): string => (isTursoPrimary(env) ? "(title || ' ' || COALESCE(title_ar, ''))" : 'search');
