import { redirect } from 'next/navigation';
import { signOut } from '@/app/actions';
import { Brand, LocaleSwitch } from '@/components/ui';
import { getT } from '@/lib/i18n';
import { supabaseServer } from '@/lib/supabase';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { locale, t } = await getT();
  const supabase = await supabaseServer();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect('/login');
  const { data: org } = await supabase.from('organizations').select('name, plan').limit(1).maybeSingle();

  return (
    <div className="shell">
      <header className="topbar">
        <Brand />
        {org ? (
          <span className="org">
            {org.name} <span className="chip">{t.freePlan}</span>
          </span>
        ) : null}
        <span className="grow" />
        <LocaleSwitch current={locale} label={t.language} />
        <form action={signOut}>
          <button className="btn btn-ghost">{t.signOut}</button>
        </form>
      </header>
      <main className="page">{children}</main>
    </div>
  );
}
