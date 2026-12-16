/**
 * s345: кто из администраторок дежурит по графику `shift` (свободный текст: «Вика», «Оля»,
 * «Viktoriia», «Вика/Оля», «-»). Связи графика с карточками нет — имя сопоставляется с
 * работающими администраторками (`staff-roster.findWorkingAdmins`) по имени, фамилии, логину,
 * кириллице в латиницу и уменьшительным («Вика» → Viktoriia).
 *
 * Правило: подходит ровно одна — она; ни одной или несколько (две на смене, опечатка, «Ремонт») —
 * null, и задача уходит «всем администраторкам» (так она не потеряется).
 * Чистые функции — tests/duty-admin.test.mjs.
 */

const CYR: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', ґ: 'g', д: 'd', е: 'e', ё: 'e', є: 'e', ж: 'zh', з: 'z', и: 'i', і: 'i', ї: 'i', й: 'i',
  к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch',
  ш: 'sh', щ: 'sh', ъ: '', ы: 'i', ь: '', э: 'e', ю: 'iu', я: 'ia',
};

/**
 * Имя → грубая латинская форма для сравнения: без диакритики, кириллица транслитом,
 * y/j → i, kh → h, ts → c, сдвоенные буквы — одна (Viktoriia, Viktoriya, Виктория → viktoria).
 */
export const looseName = (s: unknown): string => {
  const lower = String(s ?? '').toLowerCase();
  const latin = [...lower].map((ch) => (ch in CYR ? CYR[ch] : ch)).join('');
  return latin
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z]/g, '')
    .replace(/kh/g, 'h')
    .replace(/ts/g, 'c')
    .replace(/[yj]/g, 'i')
    .replace(/(.)\1+/g, '$1');
};

/**
 * Уменьшительное (в грубой форме) → начала полного имени (тоже в грубой форме).
 * Русские и украинские формы — так администраторки пишут график.
 */
const DIMINUTIVES: Record<string, string[]> = {
  vika: ['viktor'],
  ola: ['olg', 'olh'],
  olia: ['olg', 'olh'],
  nasta: ['anastas'],
  nastia: ['anastas'],
  kata: ['kater', 'katar', 'ekater', 'iekater', 'iekat'],
  katia: ['kater', 'katar', 'ekater', 'iekater', 'iekat'],
  masha: ['mari'],
  masa: ['mari'],
  dasha: ['dari'],
  dasa: ['dari'],
  iula: ['iuli', 'uli'],
  iulia: ['iuli', 'uli'],
  ania: ['ann', 'an'],
  ana: ['ann'],
  lena: ['olen', 'elen', 'helen', 'ielen'],
  natasha: ['natal'],
  natasa: ['natal'],
  tania: ['tetian', 'tatian'],
  tana: ['tetian', 'tatian'],
  ira: ['irin', 'iri'],
  sveta: ['svitl', 'svetl'],
  zhenia: ['ievgen', 'ievhen', 'evgen', 'evhen'],
  zena: ['ievgen', 'ievhen', 'evgen', 'evhen'],
  liza: ['ielizav', 'elizav', 'elisab', 'elisav', 'ieliz'],
  sona: ['sofi'],
  sonia: ['sofi'],
  ksiusha: ['ksen'],
  ksusa: ['ksen'],
  sasha: ['oleksand', 'aleksand', 'alexand'],
  sasa: ['oleksand', 'aleksand', 'alexand'],
  nadia: ['nadi', 'nadez'],
  luba: ['liub', 'lub'],
  liuba: ['liub', 'lub'],
  alona: ['alen', 'olen'],
  polina: ['polin'],
  dima: ['dmitr', 'dmytr'],
};

/** Пусто, прочерк, точки — день без дежурной. */
export const isEmptyDuty = (name: unknown): boolean => /^[\s\-–—.]*$/.test(String(name ?? ''));

/** Части записи графика: «Вика/Оля», «Вика + Оля», «Вика, Оля» → два имени; «Вика до 15» → «Вика». */
export const dutyParts = (name: unknown): string[] =>
  String(name ?? '')
    .split(/[/,+&]|\s+(?:a|i|и|і)\s+/i)
    .map((p) => p.trim().split(/\s+/)[0] || '')
    .map(looseName)
    .filter((p) => p.length >= 2);

const tokensOf = (person: { name?: unknown; login?: unknown }): string[] =>
  [...String(person?.name ?? '').split(/\s+/), ...String(person?.login ?? '').split(/[\s._-]+/)].map(looseName).filter((t) => t.length >= 2);

/** Подходит ли одно имя из графика человеку. */
export const nameFits = (part: string, person: { name?: unknown; login?: unknown }): boolean => {
  if (!part) return false;
  const tokens = tokensOf(person);
  if (tokens.some((t) => t === part)) return true;
  // начало полного имени: «Vikt» → Viktoriia (не короче 4 букв, чтобы «Ан» не ловило всех)
  if (part.length >= 4 && tokens.some((t) => t.startsWith(part))) return true;
  // начала в той же грубой форме, что и имена (Anna → «ana»: «ann» → «an»)
  const starts = (DIMINUTIVES[part] || []).map(looseName);
  return tokens.some((t) => starts.some((st) => t.startsWith(st)));
};

/**
 * Карточка дежурной по записи графика или null. Две части в записи («Вика/Оля») — null
 * (кому из двух — неизвестно, задача уходит всем).
 */
export const matchDutyAdmin = <T extends { documentId: string; name?: unknown; login?: unknown }>(dutyName: unknown, admins: T[]): T | null => {
  if (isEmptyDuty(dutyName)) return null;
  const parts = dutyParts(dutyName);
  if (parts.length !== 1) return null;
  const hits = (admins || []).filter((a) => nameFits(parts[0], a));
  return hits.length === 1 ? hits[0] : null;
};

// ── на какой день задача ─────────────────────────────────────────────────────

const DAY_KEYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const addDays = (ymd: string, n: number): string => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
const dowMon = (ymd: string) => (new Date(`${ymd}T12:00:00Z`).getUTCDay() + 6) % 7;
export const mondayOfYmd = (ymd: string) => addDays(ymd, -dowMon(ymd));
/** Сколько дней вперёд искать смену в графике. */
export const DUTY_LOOKAHEAD_DAYS = 7;
/** Конец дня, когда часов салона на дату нет. */
export const DEFAULT_CLOSE_MIN = 19 * 60;

/** Запись графика на дату (`weeks`: понедельник → компонент days). */
export const dutyNameOn = (weeks: Map<string, any>, ymd: string): string =>
  String(weeks.get(mondayOfYmd(ymd))?.[DAY_KEYS[dowMon(ymd)]] ?? '')
    .replace(/\s+/g, ' ')
    .trim();

/** Понедельники недель, которые нужны `pickDutyDay`. */
export const dutyMondays = (today: string): string[] =>
  [...new Set(Array.from({ length: DUTY_LOOKAHEAD_DAYS + 1 }, (_, i) => mondayOfYmd(addDays(today, i))))];

/**
 * Чья смена займётся заказом: сегодняшняя, если салон ещё работает (до закрытия по часам салона;
 * `closeMin` null — сегодня закрыто, undefined — часов нет → 19:00) и в графике кто-то есть;
 * иначе — ближайший день с записью в графике. Нет ни одного — завтра без имени (всем).
 */
export const pickDutyDay = (weeks: Map<string, any>, { today, nowMin, closeMin }: { today: string; nowMin: number; closeMin?: number | null }) => {
  const close = closeMin === undefined ? DEFAULT_CLOSE_MIN : closeMin;
  const todayName = dutyNameOn(weeks, today);
  if (close != null && nowMin < close && !isEmptyDuty(todayName)) return { date: today, name: todayName };
  for (let i = 1; i <= DUTY_LOOKAHEAD_DAYS; i += 1) {
    const d = addDays(today, i);
    const name = dutyNameOn(weeks, d);
    if (!isEmptyDuty(name)) return { date: d, name };
  }
  return { date: addDays(today, 1), name: '' };
};
