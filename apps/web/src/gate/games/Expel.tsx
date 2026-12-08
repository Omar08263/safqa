// Honest restriction page (2026-12-09): replaces the fake Chrome crash /
// NXDOMAIN pages. Clear Arabic: access is restricted, the general reason,
// when it ends (Cairo time), and the appeal button. Nothing fake.
import { appealUrl, fmtUntil, type Restriction } from '../expel';

export function RestrictedPage({ fp, restriction }: { fp: string; restriction: Restriction | null }) {
  const until = restriction?.until ?? null;
  return (
    <main className="gm-ban" dir="rtl" lang="ar" role="main" aria-labelledby="gm-ban-h">
      <div className="gm-ban-card">
        <div className="gm-ban-icon" aria-hidden="true">⛔</div>
        <h1 id="gm-ban-h" className="gm-ban-h">الدخول لصفقة مقيّد مؤقتًا</h1>
        <p className="gm-ban-p">نظام الحماية لاحظ نشاط من الجهاز أو الشبكة دي مخالف لقواعد البوابة، فاتقيّد الدخول مؤقتًا. ده مش عطل في الموقع.</p>
        {restriction?.reason && <p className="gm-ban-p"><b>السبب العام:</b> {restriction.reason}</p>}
        <p className="gm-ban-p">
          {until
            ? <>ينتهي التقييد تلقائيًا: <b>{fmtUntil(until)}</b> (بتوقيت القاهرة)</>
            : 'التقييد ده مستمر لحد ما فريق صفقة يراجع حالتك — قدّم تظلم تحت.'}
        </p>
        <p className="gm-ban-muted">لو إنت مش السبب (مثلاً بتستخدم نفس شبكة موبايل مع ناس تانية)، ابعت تظلم وهنراجعه بنفسنا.</p>
        <a className="gm-ban-btn" href={appealUrl(fp)} target="_blank" rel="noreferrer">أنا مش روبوت — قدّم تظلم</a>
        <a className="gm-ban-link" href="/privacy">إزاي بنحمي بياناتك؟</a>
      </div>
    </main>
  );
}
