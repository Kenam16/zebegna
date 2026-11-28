import 'server-only';
import nodemailer from 'nodemailer';

type Locale = 'en' | 'am' | 'om';

export function mailConfigured() {
  return Boolean(process.env.SMTP_USER && process.env.SMTP_PASS);
}

const TEXT: Record<Locale, { failed: (j: string, e: string) => string; recovered: (j: string, e: string) => string; open: string; why: string; footer: string }> = {
  en: {
    failed: (j, e) => `“${j}” failed on ${e}`,
    recovered: (j, e) => `“${j}” is working again on ${e}`,
    open: 'Open the run, with screenshots of every step',
    why: 'What went wrong',
    footer: 'You get this email because a Zebegna schedule watches this journey. You only hear from us when its result changes.',
  },
  am: {
    failed: (j, e) => `“${j}” በ${e} ላይ አልተሳካም`,
    recovered: (j, e) => `“${j}” በ${e} ላይ እንደገና እየሰራ ነው`,
    open: 'የእያንዳንዱን እርምጃ ቅጽበታዊ ገጽ እይታ የያዘውን ሙከራ ይክፈቱ',
    why: 'ምን ተበላሸ',
    footer: 'ይህን ኢሜይል የሚያገኙት የዘበኛ መርሐ-ግብር ይህን ጉዞ ስለሚጠብቅ ነው። የምናሳውቅዎት ውጤቱ ሲቀየር ብቻ ነው።',
  },
  om: {
    failed: (j, e) => `“${j}” ${e} irratti hin milkoofne`,
    recovered: (j, e) => `“${j}” ${e} irratti deebi’ee hojjechaa jira`,
    open: 'Qormaata suuraa tarkaanfii hundaa qabu bani',
    why: 'Maaltu dogoggore',
    footer: 'Imeelii kana kan argattan sagantaan Zebegna imala kana waan eeguuf. Kan isin beeksifnu yeroo bu’aan jijjiiramu qofa.',
  },
};

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export async function sendRunAlert(o: { to: string; locale: Locale; journey: string; environment: string; passed: boolean; error?: string | null; runUrl: string }) {
  if (!mailConfigured()) return false;
  const t = TEXT[o.locale] ?? TEXT.en;
  const subject = `${o.passed ? '✅' : '❌'} Zebegna: ${o.passed ? t.recovered(o.journey, o.environment) : t.failed(o.journey, o.environment)}`;
  const color = o.passed ? '#129c55' : '#e23d4b';
  const html = `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#10201f">
  <p style="font-size:13px;color:#5a6b69">Zebegna · ዘበኛ</p>
  <h2 style="border-left:6px solid ${color};padding-left:12px">${esc(o.passed ? t.recovered(o.journey, o.environment) : t.failed(o.journey, o.environment))}</h2>
  ${!o.passed && o.error ? `<p><b>${t.why}</b></p><p style="background:#fff6e3;padding:12px;border-radius:8px">${esc(o.error)}</p>` : ''}
  <p><a href="${esc(o.runUrl)}" style="background:#0a7c75;color:#fff;padding:10px 16px;border-radius:999px;text-decoration:none">${t.open}</a></p>
  <p style="font-size:12px;color:#5a6b69">${t.footer}</p></div>`;
  const transport = process.env.SMTP_HOST
    ? nodemailer.createTransport({ host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT ?? 465), secure: true, auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } })
    : nodemailer.createTransport({ service: 'gmail', auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } });
  await transport.sendMail({ from: `Zebegna <${process.env.SMTP_USER}>`, to: o.to, subject, html, text: `${subject}\n\n${o.error ?? ''}\n\n${o.runUrl}` });
  return true;
}
