import type { ReactNode } from 'react';
import { FileText, Scale } from 'lucide-react';
import { Card, PageHeader } from '../fx/fx';
import { usePrefs } from '../lib/prefs';
import { useTr } from '../lib/tr';
import content from './legal-content.json';

type Section = { arTitle: string; enTitle: string; ar: string[]; en: string[] };

function LegalDoc({
  kicker,
  titleAr,
  titleEn,
  ledeAr,
  ledeEn,
  icon,
  sections,
  otherHref,
  otherAr,
  otherEn,
}: {
  kicker: string;
  titleAr: string;
  titleEn: string;
  ledeAr: string;
  ledeEn: string;
  icon: ReactNode;
  sections: Section[];
  otherHref: string;
  otherAr: string;
  otherEn: string;
}) {
  const tr = useTr();
  const { locale } = usePrefs();
  const ar = locale === 'ar';
  return (
    <div className="space-y-6">
      <PageHeader icon={icon} title={ar ? titleAr : titleEn} lede={ar ? ledeAr : ledeEn} kicker={kicker}>
        <p className="text-xs text-muted">{tr(`آخر تحديث: ${content.updated.ar}`, `Last updated: ${content.updated.en}`)}</p>
      </PageHeader>
      <div className="flex flex-wrap gap-3 text-sm">
        <a href={otherHref} className="font-semibold text-primary">
          {ar ? otherAr : otherEn}
        </a>
        <a href="/privacy.html" className="text-muted hover:text-foreground">
          {tr('النسخة الثابتة · /privacy.html', 'Stable page · /privacy.html')}
        </a>
        <a href="/terms.html" className="text-muted hover:text-foreground">
          {tr('النسخة الثابتة · /terms.html', 'Stable page · /terms.html')}
        </a>
      </div>
      {sections.map((s) => (
        <Card key={s.enTitle} className="p-6">
          <h2 className="text-lg font-bold">{ar ? s.arTitle : s.enTitle}</h2>
          <div className="mt-3 space-y-3 text-sm leading-7 text-muted">
            {(ar ? s.ar : s.en).map((p) => (
              <p key={p.slice(0, 48)}>{p}</p>
            ))}
          </div>
        </Card>
      ))}
      <Card className="p-6">
        <h2 className="text-lg font-bold">{tr('التواصل', 'Contact')}</h2>
        <p className="mt-2 text-sm text-muted">
          {tr('لأي استفسار حول هذه الصفحة راسلنا على', 'For questions about this page, email')}{' '}
          <a className="font-semibold text-primary" href="mailto:rxcc@agentmail.to">
            rxcc@agentmail.to
          </a>
        </p>
      </Card>
      <section lang={ar ? 'en' : 'ar'} dir={ar ? 'ltr' : 'rtl'} className="rounded-[1.5rem] border border-border bg-card/50 p-6">
        <p className="text-xs font-semibold text-primary">{ar ? 'English' : 'العربية'}</p>
        <h2 className="mt-1 text-xl font-bold">{ar ? titleEn : titleAr}</h2>
        <p className="mt-2 text-sm leading-7 text-muted">{ar ? ledeEn : ledeAr}</p>
        {sections.map((s) => (
          <div key={`alt-${s.enTitle}`} className="mt-5">
            <h3 className="font-semibold">{ar ? s.enTitle : s.arTitle}</h3>
            <div className="mt-2 space-y-2 text-sm leading-7 text-muted">
              {(ar ? s.en : s.ar).map((p) => (
                <p key={p.slice(0, 48)}>{p}</p>
              ))}
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}

const privacy = content.privacy.sections as Section[];
const terms = content.terms.sections as Section[];

export function PrivacyPage() {
  const tr = useTr();
  return (
    <LegalDoc
      kicker="صفقة Safqa"
      titleAr="سياسة الخصوصية"
      titleEn="Privacy Policy"
      ledeAr={content.privacy.ledeAr}
      ledeEn={content.privacy.ledeEn}
      icon={<FileText className="h-6 w-6" />}
      sections={privacy}
      otherHref="/terms"
      otherAr="الشروط والأحكام وقواعد المجتمع"
      otherEn="Terms of Service & community rules"
    />
  );
}

export function TermsPage() {
  return (
    <LegalDoc
      kicker="صفقة Safqa"
      titleAr="الشروط والأحكام وقواعد المجتمع"
      titleEn="Terms of Service & Community Rules"
      ledeAr={content.terms.ledeAr}
      ledeEn={content.terms.ledeEn}
      icon={<Scale className="h-6 w-6" />}
      sections={terms}
      otherHref="/privacy"
      otherAr="سياسة الخصوصية"
      otherEn="Privacy Policy"
    />
  );
}
