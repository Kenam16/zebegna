import Link from 'next/link';
import { setLocale } from '@/app/actions';
import { LOCALES, LOCALE_NAMES, type Locale, messageFor } from '@/lib/i18n';

/** The mark: a transit line with three stations that draws itself, and the name in two scripts. */
export function Brand({ href = '/app' }: { href?: string }) {
  return (
    <Link href={href} className="brand" aria-label="Zebegna">
      <svg viewBox="0 0 64 24" width="56" height="21" aria-hidden="true">
        <path className="brand-line" d="M4 16 H22 L30 8 H60" />
        <circle className="brand-stop" cx="4" cy="16" r="3.4" />
        <circle className="brand-stop s2" cx="30" cy="8" r="3.4" />
        <circle className="brand-stop s3" cx="60" cy="8" r="3.4" />
      </svg>
      <span className="brand-name">Zebegna</span>
      <span className="brand-eth" lang="am">ዘበኛ</span>
    </Link>
  );
}

export function LocaleSwitch({ current, label }: { current: Locale; label: string }) {
  return (
    <form action={setLocale} className="locale" aria-label={label}>
      {LOCALES.map((l) => (
        <button key={l} name="locale" value={l} aria-pressed={l === current} lang={l} title={LOCALE_NAMES[l]}>
          {l === 'en' ? 'EN' : l === 'am' ? 'አማ' : 'OM'}
        </button>
      ))}
    </form>
  );
}

/** Shows a known notice or error code from the URL; unknown codes show nothing. */
export function Message({ locale, code }: { locale: Locale; code: string | string[] | undefined }) {
  const m = messageFor(locale, code);
  if (!m) return null;
  return (
    <p className={`msg msg-${m.kind}`} role={m.kind === 'error' ? 'alert' : 'status'}>
      <span className="msg-dot" aria-hidden="true" />
      {m.text}
    </p>
  );
}

export const ENV_ORDER = ['development', 'staging', 'production'] as const;
export type EnvName = (typeof ENV_ORDER)[number];

/** A project's environments drawn as stations on one line. Filled stations exist; hollow ones don't yet. */
export function EnvLine({ have, labels, compact = false }: { have: Partial<Record<EnvName, string>>; labels: Record<EnvName, string>; compact?: boolean }) {
  return (
    <ol className={`envline${compact ? ' compact' : ''}`}>
      {ENV_ORDER.map((n, i) => (
        <li key={n} className={have[n] ? 'on' : 'off'} style={{ ['--i' as string]: i }}>
          <span className="stop" aria-hidden="true" />
          <span className="stop-name">{labels[n]}</span>
          {!compact && have[n] ? <span className="stop-url">{have[n]}</span> : null}
        </li>
      ))}
    </ol>
  );
}
