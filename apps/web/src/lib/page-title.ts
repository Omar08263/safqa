// Per-route <title> for the SPA (2026-12-09 audit: every client route shared one title, which hurts tabs, history,
// bookmarks and search snippets). Routes that set their own title (product pages, /news, /roadmap) are not listed.
const T: Record<string, [string, string]> = {
  '/hot': ['الصفقات السخنة', 'Hot deals'],
  '/drops': ['نزول الأسعار', 'Price drops'],
  '/coupons': ['الكوبونات', 'Coupons'],
  '/search': ['البحث', 'Search'],
  '/compare': ['مقارنة المنتجات', 'Compare products'],
  '/toolbox': ['صندوق الأدوات', 'Toolbox'],
  '/smart': ['الذكاء والإشعارات', 'Smart alerts'],
  '/live': ['مجتمع صفقة', 'Community'],
  '/plans': ['الباقات', 'Plans'],
  '/pay': ['الدفع', 'Payment'],
  '/app': ['التطبيق', 'The app'],
  '/ai': ['مساعد صفقة', 'Safqa assistant'],
  '/lens': ['عدسة صفقة', 'Safqa Lens'],
  '/whats-new': ['الجديد في صفقة', "What's new"],
  '/stores': ['المتاجر', 'Stores'],
  '/categories': ['الأقسام', 'Categories'],
  '/calendar': ['تقويم العروض', 'Deals calendar'],
  '/insights': ['تحليلات الأسعار', 'Price insights'],
  '/rules': ['القواعد', 'Rules'],
  '/agents': ['وكلاء صفقة', 'Agents'],
  '/help': ['المساعدة', 'Help'],
  '/about': ['عن صفقة', 'About Safqa'],
  '/sources': ['المصادر', 'Sources'],
  '/add': ['أضف منتجًا', 'Add a product'],
  '/status': ['حالة الخدمة', 'Service status'],
  '/login': ['تسجيل الدخول', 'Sign in'],
  '/privacy': ['سياسة الخصوصية', 'Privacy Policy'],
  '/terms': ['الشروط والأحكام', 'Terms'],
};
export const BASE_TITLE = 'صفقة Safqa — ذكاء الأسعار في مصر';

/** Title for a pathname, or null when the route manages its own (or is unknown). */
export function titleFor(path: string, ar: boolean): string | null {
  const t = T[path.replace(/\/+$/, '') || '/'];
  return t ? `${ar ? t[0] : t[1]} — ${ar ? 'صفقة' : 'Safqa'}` : null;
}
