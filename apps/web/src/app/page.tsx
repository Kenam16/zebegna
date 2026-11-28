import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Brand, LocaleSwitch } from '@/components/ui';
import { getT } from '@/lib/i18n';
import { supabaseServer } from '@/lib/supabase';

export const metadata: Metadata = { title: { absolute: 'Zebegna · ዘበኛ: automated website journey testing' } };

const DEMO_STEPS = ['/', 'Harar', 'Add', 'Cart', 'Pay', '✓'];

export default async function Landing() {
  let signedIn = false;
  try {
    const { data } = await (await supabaseServer()).auth.getUser();
    signedIn = Boolean(data.user);
  } catch {
    // Supabase not configured: show the landing page anyway
  }
  if (signedIn) redirect('/app');
  const { locale, t } = await getT();
  const L = t.land;
  const features = [
    ['🧩', L.f1t, L.f1], ['🚉', L.f2t, L.f2], ['✉️', L.f3t, L.f3],
    ['⚖️', L.f4t, L.f4], ['🛡', L.f5t, L.f5], ['🌍', L.f6t, L.f6],
  ];

  return (
    <div className="landing">
      <header className="land-top">
        <Brand href="/" />
        <span className="grow" />
        <LocaleSwitch current={locale} label={t.language} />
        <Link href="/login" className="btn btn-ghost">{L.signIn}</Link>
      </header>

      <section className="hero">
        <div className="hero-text">
          <p className="kicker">{L.kicker}</p>
          <h1>
            {L.h1a ? <>{L.h1a} </> : null}
            <span className="rot" aria-hidden="true">
              {L.words.map((w, i) => <span key={w} style={{ ['--i' as string]: i }}>{w}</span>)}
            </span>
            <span className="sr-only">{L.words[0]}</span> {L.h1b}
          </h1>
          <p className="lead hero-lead">{L.lead}</p>
          <div className="hero-cta">
            <Link href="/login?mode=signup" className="btn btn-primary btn-big">{L.start}</Link>
            <Link href="/demo/shop" className="btn btn-ghost btn-big">{L.demo}</Link>
          </div>
        </div>

        <div className="hero-art card" aria-hidden="true">
          <div className="hero-art-top">
            <span className="mono small">Find and buy a coffee · production</span>
            <span className="stamp mini st-passed landed">✓</span>
          </div>
          <ol className="track demo-track" style={{ ['--n' as string]: DEMO_STEPS.length }}>
            {DEMO_STEPS.map((s, i) => (
              <li key={i} className="station demo-station" style={{ ['--i' as string]: i }}>
                <span className="station-dot" />
                <span className="station-n">{s}</span>
              </li>
            ))}
            <li className="train demo-train" />
          </ol>
          <div className="demo-rows">
            {['goto /', 'fill “Search coffee”', 'click “Add Harar…”', 'click “Cart (1)”', 'click “Pay now”', 'expect “Order confirmed”'].map((r, i) => (
              <div key={r} className="demo-row" style={{ ['--i' as string]: i }}>
                <span className="mono">{r}</span>
                <span className="demo-ok">✓</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="features">
        {features.map(([icon, title, body], i) => (
          <article key={title} className="card feature rise" style={{ ['--i' as string]: i }}>
            <span className="feature-icon" aria-hidden="true">{icon}</span>
            <h2>{title}</h2>
            <p className="muted">{body}</p>
          </article>
        ))}
      </section>

      <footer className="land-foot">
        <span>Zebegna · ዘበኛ</span>
        <span className="muted">{L.foot}</span>
        <a href="https://github.com/Kenam16/zebegna" target="_blank" rel="noopener noreferrer">GitHub</a>
      </footer>
    </div>
  );
}
