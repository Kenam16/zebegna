import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { JourneyBuilder } from '@/components/JourneyBuilder';
import { Message } from '@/components/ui';
import { getT } from '@/lib/i18n';
import { supabaseServer } from '@/lib/supabase';

export const metadata: Metadata = { title: 'New journey' };

export default async function NewJourneyPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const { locale, t } = await getT();
  const sp = await searchParams;
  const supabase = await supabaseServer();
  const { data: project } = await supabase.from('projects').select('id, name').eq('id', id).maybeSingle();
  if (!project) notFound();
  const { data: secrets } = await supabase.from('secrets').select('name').eq('project_id', id).order('name');
  return (
    <>
      <Link href={`/app/projects/${id}`} className="back">← {project.name}</Link>
      <div className="page-head">
        <h1>{t.j.newJourney}</h1>
        <p className="lead">{t.j.journeysLead}</p>
      </div>
      <Message locale={locale} code={sp.m} />
      <JourneyBuilder projectId={id} secrets={(secrets ?? []).map((s) => s.name)} t={t.b} optional={t.optional} />
    </>
  );
}
