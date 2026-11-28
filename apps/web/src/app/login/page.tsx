import type { Metadata } from 'next';
import Link from 'next/link';
import { signIn, signUp } from '@/app/actions';
import { Brand, LocaleSwitch, Message } from '@/components/ui';
import { getT } from '@/lib/i18n';

export const metadata: Metadata = { title: 'Sign in' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { locale, t } = await getT();
  const sp = await searchParams;
  const signup = sp.mode === 'signup';

  return (
    <main className="login">
      <section className="login-art" aria-hidden="true">
        <svg viewBox="0 0 520 360" className="route">
          <path className="route-rail" d="M30 290 H150 L230 210 H330 L400 140 H490" />
          <path className="route-line" d="M30 290 H150 L230 210 H330 L400 140 H490" />
          {[
            [30, 290],
            [150, 290],
            [230, 210],
            [330, 210],
            [400, 140],
            [490, 140],
          ].map(([x, y], i) => (
            <circle key={i} className="route-stop" cx={x} cy={y} r="9" style={{ ['--i' as string]: i }} />
          ))}
          <circle className="route-train" r="7" />
        </svg>
      </section>

      <section className="login-panel">
        <header className="login-top">
          <Brand href="/login" />
          <LocaleSwitch current={locale} label={t.language} />
        </header>
        <h1 className="login-title">{signup ? t.signUp : t.signIn}</h1>
        <p className="lead">{t.heroLine}</p>
        <Message locale={locale} code={sp.m} />

        <form action={signup ? signUp : signIn} className="card form" key={signup ? 'up' : 'in'}>
          {signup ? (
            <label>
              <span>{t.displayName} <em>{t.optional}</em></span>
              <input name="display_name" autoComplete="name" maxLength={60} />
            </label>
          ) : null}
          <label>
            <span>{t.email}</span>
            <input name="email" type="email" autoComplete="email" required maxLength={254} />
          </label>
          <label>
            <span>{t.password}</span>
            <input name="password" type="password" autoComplete={signup ? 'new-password' : 'current-password'} required minLength={8} maxLength={72} />
            {signup ? <small>{t.passwordHint}</small> : null}
          </label>
          <button className="btn btn-primary">{signup ? t.signUp : t.signIn}</button>
        </form>

        <p className="switch">
          {signup ? t.haveAccount : t.noAccount}{' '}
          <Link href={signup ? '/login' : '/login?mode=signup'}>{signup ? t.signIn : t.signUp}</Link>
        </p>
      </section>
    </main>
  );
}
