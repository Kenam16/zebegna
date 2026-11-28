import { cookies, headers } from 'next/headers';
import { REASON_TEXT, type Reason } from '@zebegna/net-guard';
import { MORE } from './i18n-more';

export const LOCALES = ['en', 'am', 'om'] as const;
export type Locale = (typeof LOCALES)[number];
export const LOCALE_COOKIE = 'zb_locale';
export const LOCALE_NAMES: Record<Locale, string> = { en: 'English', am: 'አማርኛ', om: 'Afaan Oromoo' };

export const isLocale = (v: unknown): v is Locale => typeof v === 'string' && (LOCALES as readonly string[]).includes(v);

export async function getLocale(): Promise<Locale> {
  const fromCookie = (await cookies()).get(LOCALE_COOKIE)?.value;
  if (isLocale(fromCookie)) return fromCookie;
  const accept = ((await headers()).get('accept-language') ?? '').toLowerCase();
  if (accept.startsWith('am')) return 'am';
  if (accept.startsWith('om')) return 'om';
  return 'en';
}

const enBase = {
  brandTagline: 'Watches the journeys on your website, so your customers never meet a broken one.',
  heroLine: 'Record a journey once. Zebegna walks it in a real browser, on a schedule, and tells you the moment a step breaks.',
  signIn: 'Sign in',
  signUp: 'Create account',
  email: 'Email',
  password: 'Password',
  passwordHint: 'At least 8 characters.',
  displayName: 'Your name',
  haveAccount: 'Already have an account?',
  noAccount: 'New to Zebegna?',
  signOut: 'Sign out',
  language: 'Language',
  freePlan: 'Free plan',
  projects: 'Projects',
  projectsLead: 'Each project is one website. Its environments are the stations on its line.',
  newProject: 'New project',
  projectName: 'Project name',
  description: 'Description',
  optional: '(optional)',
  baseUrl: 'Website address',
  baseUrlHint: 'The public address of the live site, for example https://shop.example.com',
  create: 'Create project',
  noProjects: 'No projects yet. Add the website you want Zebegna to watch.',
  environments: 'Environments',
  environmentsLead: 'The same journeys can run against each environment. Production is where your customers are.',
  addEnvironment: 'Add environment',
  add: 'Add',
  envNames: { development: 'Development', staging: 'Staging', production: 'Production' },
  notSet: 'Not added yet',
  delete: 'Delete',
  deleteProject: 'Delete project',
  deleteProjectConfirm: 'This deletes the project and all its environments. Type the project name to confirm.',
  back: 'All projects',
  comingNext: 'Coming next',
  comingNextText: 'Record a journey on this site and watch it run in a real browser.',
  notices: { check_email: 'Check your email and open the link to confirm your account.', created: 'Project created.', env_added: 'Environment added.', env_deleted: 'Environment deleted.', project_deleted: 'Project deleted.' },
  errors: {
    invalid_credentials: 'That email and password don’t match an account.',
    email_not_confirmed: 'Confirm your email first. Check your inbox for the link.',
    invalid_email: 'Enter a valid email address.',
    weak_password: 'Use at least 8 characters for your password.',
    rate_limited: 'Too many attempts. Wait a minute and try again.',
    confirm_failed: 'That confirmation link has expired or was already used. Sign in, or create the account again.',
    generic: 'Something went wrong. Please try again.',
    name_required: 'Give the project a name (up to 80 characters).',
    name_taken: 'You already have a project with that name.',
    env_exists: 'That environment already exists in this project.',
    not_allowed: 'You don’t have permission to change this.',
    confirm_mismatch: 'The name you typed doesn’t match, so nothing was deleted.',
  },
};
type BaseDict = typeof enBase;
function merge(base: BaseDict, more: (typeof MORE)['en']) {
  return { ...base, ...more, errors: { ...base.errors, ...more.errors }, notices: { ...base.notices, ...more.notices } };
}
const en = merge(enBase, MORE.en);
export type Dict = ReturnType<typeof merge>;

const amBase: BaseDict = {
  brandTagline: 'ደንበኞችዎ የተበላሸ ገጽ እንዳይገጥማቸው ዘበኛ በድረ-ገጽዎ ላይ ያሉትን ጉዞዎች ይጠብቃል።',
  heroLine: 'ጉዞን አንድ ጊዜ ይመዝግቡ። ዘበኛ በእውነተኛ አሳሽ በየጊዜው ይጓዘዋል፤ አንድ እርምጃ በተበላሸበት ቅጽበት ያሳውቅዎታል።',
  signIn: 'ግባ',
  signUp: 'መለያ ፍጠር',
  email: 'ኢሜይል',
  password: 'የይለፍ ቃል',
  passwordHint: 'ቢያንስ 8 ፊደላት።',
  displayName: 'ስምዎ',
  haveAccount: 'መለያ አለዎት?',
  noAccount: 'ዘበኛን አዲስ ነዎት?',
  signOut: 'ውጣ',
  language: 'ቋንቋ',
  freePlan: 'ነጻ ዕቅድ',
  projects: 'ፕሮጀክቶች',
  projectsLead: 'እያንዳንዱ ፕሮጀክት አንድ ድረ-ገጽ ነው። አካባቢዎቹ በመስመሩ ላይ ያሉ ጣቢያዎች ናቸው።',
  newProject: 'አዲስ ፕሮጀክት',
  projectName: 'የፕሮጀክት ስም',
  description: 'መግለጫ',
  optional: '(አማራጭ)',
  baseUrl: 'የድረ-ገጽ አድራሻ',
  baseUrlHint: 'የቀጥታ ድረ-ገጹ ይፋዊ አድራሻ፤ ለምሳሌ https://shop.example.com',
  create: 'ፕሮጀክት ፍጠር',
  noProjects: 'እስካሁን ፕሮጀክት የለም። ዘበኛ እንዲጠብቀው የሚፈልጉትን ድረ-ገጽ ያክሉ።',
  environments: 'አካባቢዎች',
  environmentsLead: 'ተመሳሳይ ጉዞዎች በእያንዳንዱ አካባቢ ሊሄዱ ይችላሉ። ደንበኞችዎ ያሉት በዋናው (ፕሮዳክሽን) ላይ ነው።',
  addEnvironment: 'አካባቢ ጨምር',
  add: 'ጨምር',
  envNames: { development: 'ልማት', staging: 'ሙከራ (ስቴጂንግ)', production: 'ዋና (ፕሮዳክሽን)' },
  notSet: 'ገና አልተጨመረም',
  delete: 'ሰርዝ',
  deleteProject: 'ፕሮጀክቱን ሰርዝ',
  deleteProjectConfirm: 'ይህ ፕሮጀክቱንና ሁሉንም አካባቢዎቹን ይሰርዛል። ለማረጋገጥ የፕሮጀክቱን ስም ይጻፉ።',
  back: 'ሁሉም ፕሮጀክቶች',
  comingNext: 'ቀጣዩ',
  comingNextText: 'በዚህ ድረ-ገጽ ላይ ጉዞ ይመዝግቡና በእውነተኛ አሳሽ ሲሄድ ይመልከቱ።',
  notices: { check_email: 'መለያዎን ለማረጋገጥ ኢሜይልዎን ከፍተው የተላከውን ሊንክ ይክፈቱ።', created: 'ፕሮጀክቱ ተፈጥሯል።', env_added: 'አካባቢው ተጨምሯል።', env_deleted: 'አካባቢው ተሰርዟል።', project_deleted: 'ፕሮጀክቱ ተሰርዟል።' },
  errors: {
    invalid_credentials: 'ይህ ኢሜይልና የይለፍ ቃል ከማንኛውም መለያ ጋር አይዛመዱም።',
    email_not_confirmed: 'መጀመሪያ ኢሜይልዎን ያረጋግጡ። ሊንኩን በኢሜይል ሳጥንዎ ይፈልጉ።',
    invalid_email: 'ትክክለኛ የኢሜይል አድራሻ ያስገቡ።',
    weak_password: 'የይለፍ ቃልዎ ቢያንስ 8 ፊደላት ይኑሩት።',
    rate_limited: 'ብዙ ሙከራዎች ተደርገዋል። አንድ ደቂቃ ቆይተው እንደገና ይሞክሩ።',
    confirm_failed: 'ይህ የማረጋገጫ ሊንክ ጊዜው አልፏል ወይም ቀድሞ ጥቅም ላይ ውሏል። ይግቡ ወይም መለያውን እንደገና ይፍጠሩ።',
    generic: 'የሆነ ችግር ተፈጥሯል። እባክዎ እንደገና ይሞክሩ።',
    name_required: 'ለፕሮጀክቱ ስም ይስጡት (እስከ 80 ፊደላት)።',
    name_taken: 'በዚህ ስም ፕሮጀክት አስቀድመው አለዎት።',
    env_exists: 'ይህ አካባቢ በዚህ ፕሮጀክት ውስጥ አስቀድሞ አለ።',
    not_allowed: 'ይህን ለመቀየር ፈቃድ የለዎትም።',
    confirm_mismatch: 'የጻፉት ስም አይዛመድም፤ ስለዚህ ምንም አልተሰረዘም።',
  },
};

const omBase: BaseDict = {
  brandTagline: 'Zebegna imala marsariitii keessan irratti jiru ni eega, akka maamiltoonni keessan fuula cabe hin arganneef.',
  heroLine: 'Imala al tokko galmeessaa. Zebegna browser dhugaa keessatti yeroo yeroon ni deema, tarkaanfiin tokko yeroo cabu battalumatti isin beeksisa.',
  signIn: 'Seeni',
  signUp: 'Herrega uumi',
  email: 'Imeelii',
  password: 'Jecha icciitii',
  passwordHint: 'Yoo xiqqaate qubee 8.',
  displayName: 'Maqaa keessan',
  haveAccount: 'Herrega qabdaa?',
  noAccount: 'Zebegnaaf haaraa dha?',
  signOut: 'Ba’i',
  language: 'Afaan',
  freePlan: 'Karoora bilisaa',
  projects: 'Pirojektoota',
  projectsLead: 'Pirojektiin hundi marsariitii tokko. Naannoowwan isaa buufatawwan sarara isaa irraa ti.',
  newProject: 'Pirojektii haaraa',
  projectName: 'Maqaa pirojektii',
  description: 'Ibsa',
  optional: '(filannoo)',
  baseUrl: 'Teessoo marsariitii',
  baseUrlHint: 'Teessoo ummataa marsariitii hojii irra jiruu, fakkeenyaaf https://shop.example.com',
  create: 'Pirojektii uumi',
  noProjects: 'Ammaaf pirojektiin hin jiru. Marsariitii Zebegna akka eegu barbaaddan dabalaa.',
  environments: 'Naannoowwan',
  environmentsLead: 'Imaloonni wal fakkaatan naannoo hunda irratti hojjechuu danda’u. Maamiltoonni keessan kan jiran production irra.',
  addEnvironment: 'Naannoo dabali',
  add: 'Dabali',
  envNames: { development: 'Misooma (development)', staging: 'Qormaata (staging)', production: 'Hojii (production)' },
  notSet: 'Ammaaf hin dabalamne',
  delete: 'Haqi',
  deleteProject: 'Pirojektii haqi',
  deleteProjectConfirm: 'Kun pirojektichaa fi naannoowwan isaa hunda ni haqa. Mirkaneessuuf maqaa pirojektichaa barreessaa.',
  back: 'Pirojektoota hunda',
  comingNext: 'Itti aanu',
  comingNextText: 'Marsariitii kana irratti imala galmeessaatii browser dhugaa keessatti yoo deemu ilaalaa.',
  notices: { check_email: 'Herrega keessan mirkaneessuuf imeelii keessan banaatii liinkii ergame cuqaasaa.', created: 'Pirojektichi uumameera.', env_added: 'Naannoon dabalameera.', env_deleted: 'Naannoon haqameera.', project_deleted: 'Pirojektichi haqameera.' },
  errors: {
    invalid_credentials: 'Imeeliin fi jechi icciitii kun herrega kamiinuu wal hin simu.',
    email_not_confirmed: 'Dura imeelii keessan mirkaneessaa. Liinkii sanduuqa imeelii keessan keessatti barbaadaa.',
    invalid_email: 'Teessoo imeelii sirrii galchaa.',
    weak_password: 'Jechi icciitii yoo xiqqaate qubee 8 qabaachuu qaba.',
    rate_limited: 'Yaaliin baay’ateera. Daqiiqaa tokko eegaatii irra deebi’aa yaalaa.',
    confirm_failed: 'Liinkiin mirkaneessaa kun yeroon isaa darbeera ykn duraan itti fayyadamameera. Seenaa, ykn herrega irra deebi’aa uumaa.',
    generic: 'Rakkoon uumameera. Maaloo irra deebi’aa yaalaa.',
    name_required: 'Pirojektichaaf maqaa kennaa (hanga qubee 80).',
    name_taken: 'Maqaa kanaan pirojektii duraan qabdu.',
    env_exists: 'Naannoon kun pirojektii kana keessa duraan jira.',
    not_allowed: 'Kana jijjiiruuf hayyama hin qabdan.',
    confirm_mismatch: 'Maqaan barreessitan wal hin simu, kanaaf homtuu hin haqamne.',
  },
};

export const DICTS: Record<Locale, Dict> = { en, am: merge(amBase, MORE.am), om: merge(omBase, MORE.om) };

/** Fills {placeholders} in a dictionary string. */
export const fmt = (s: string, vars: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));

export async function getT() {
  const locale = await getLocale();
  return { locale, t: DICTS[locale] };
}

/** Only known codes are shown, so a crafted link can never put arbitrary text on the page. */
export function messageFor(locale: Locale, code: string | string[] | undefined): { kind: 'error' | 'notice'; text: string } | null {
  if (typeof code !== 'string') return null;
  const t = DICTS[locale];
  if (code.startsWith('url.')) {
    const reason = code.slice(4);
    const table = REASON_TEXT[locale] as Record<string, string>;
    return reason in table ? { kind: 'error', text: table[reason as Reason] } : null;
  }
  if (code in t.errors) return { kind: 'error', text: t.errors[code as keyof Dict['errors']] };
  if (code in t.notices) return { kind: 'notice', text: t.notices[code as keyof Dict['notices']] };
  return null;
}
