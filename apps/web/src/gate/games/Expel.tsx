// «الطرد الكامل» — fake browser pages (static layers, never a security warning
// asking to call a number or download anything — only crash / unreachable /
// redirect pages). Shown only to a flagged exploiter, never to an innocent
// visitor. Everything reversible: closing the tab or the cooldown ending
// restores the site.
import { useEffect } from 'react';
import { appealUrl } from '../expel';
import { playBrowserError } from './sounds';

/** Chrome «Aw, Snap!» crash page, mimicked precisely (icon + text + fake Reload). */
export function CrashPage({ onReload, fp }: { onReload: () => void; fp: string }) {
  useEffect(() => { playBrowserError(); }, []);
  return (
    <div className="gm-crash" dir="ltr" lang="en">
      <div className="gm-crash-inner">
        <svg className="gm-crash-icon" width="72" height="72" viewBox="0 0 72 72" aria-hidden="true">
          <path d="M14 8h32l12 12v44H14z" fill="none" stroke="#5f6368" strokeWidth="3" />
          <path d="M46 8v12h12" fill="none" stroke="#5f6368" strokeWidth="3" />
          <path d="M28 40l16 12M44 40L28 52" stroke="#5f6368" strokeWidth="3" strokeLinecap="round" />
        </svg>
        <h1 className="gm-crash-h">Aw, Snap!</h1>
        <p className="gm-crash-p">Something went wrong while displaying this webpage.</p>
        <button type="button" className="gm-crash-btn" onClick={onReload}>Reload</button>
        <p className="gm-crash-appeal">
          <a href={appealUrl(fp)} target="_blank" rel="noreferrer">أنا مش روبوت — قدّم تظلم</a>
        </p>
      </div>
    </div>
  );
}

/** Chrome «This site can't be reached» (DNS_PROBE_FINISHED_NXDOMAIN), mimicked. */
export function NxDomainPage({ fp }: { fp: string }) {
  useEffect(() => { playBrowserError(); }, []);
  return (
    <div className="gm-crash" dir="ltr" lang="en">
      <div className="gm-crash-inner gm-nx">
        <svg className="gm-crash-icon" width="72" height="72" viewBox="0 0 72 72" aria-hidden="true">
          <circle cx="36" cy="36" r="26" fill="none" stroke="#5f6368" strokeWidth="3" />
          <path d="M14 36h44M36 10c8 8 8 44 0 52M36 10c-8 8-8 44 0 52" fill="none" stroke="#5f6368" strokeWidth="2" />
          <path d="M50 50l12 12M62 50L50 62" stroke="#5f6368" strokeWidth="3" strokeLinecap="round" />
        </svg>
        <h1 className="gm-crash-h">This site can&rsquo;t be reached</h1>
        <p className="gm-crash-p"><b>safqaeg.pages.dev</b>&rsquo;s server IP address could not be found.</p>
        <p className="gm-crash-err">DNS_PROBE_FINISHED_NXDOMAIN</p>
        <button type="button" className="gm-crash-btn" onClick={() => location.reload()}>Reload</button>
        <p className="gm-crash-appeal">
          <a href={appealUrl(fp)} target="_blank" rel="noreferrer">أنا مش روبوت — قدّم تظلم</a>
        </p>
      </div>
    </div>
  );
}
