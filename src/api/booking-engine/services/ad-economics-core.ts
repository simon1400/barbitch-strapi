/**
 * «Экономика рекламы» (s338, docs/marketing/MARKETING_ECONOMICS_PROMPT.md) — чистый расчёт без БД.
 *
 * Алгоритм выручки — эталон владельца docs/marketing/pno-2026-12-12.md:
 *   • реклама = каналы `google_ads` и `meta_ads` по ПЕРВОМУ касанию брони;
 *   • бронь с меткой рекламы, созданная в периоде, принадлежит кампании своей метки;
 *   • новая клиентка принадлежит кампании своей первой брони-новой с рекламным каналом;
 *     остальные её последующие брони (любой канал, и после конца периода) — «повторные визиты»
 *     этой кампании;
 *   • коррекция — не повторный визит (решение владельца 13.12.2026): в «вернулись» и в числе
 *     повторных визитов её нет, деньги платной коррекции остаются;
 *   • каждая бронь в итоге ровно один раз; в деньги идут `checkedOut` (состоялись) и `active`
 *     (в календаре), цена — `total_price`, как в «Источниках броней».
 *
 * Маржа салона:
 *   • закрытый визит — по записи «Оказанная услуга»: доля салона − DPH с безналичной оплаты −
 *     материалы; это реальные деньги с учётом скидок и переносов доли при коррекции;
 *   • будущий визит или визит без записи — оценка: цена − доля мастера (ratePercent) − DPH по
 *     средней доле безнала − материалы.
 * Зарплаты администраторов, аренда и прочее постоянное в маржу не входят.
 */
import { CHANNEL_LABEL, bookingChannel, type Attribution, type ChannelKey, type Touch } from './attribution-core';

/** Источник броней пишется с этого дня (s200) — раньше считать нечего. */
export const START = '2026-09-19';
export const DPH_SHARE = 21 / 121;
export const MAX_DAYS = 400;

export type Platform = 'google' | 'meta';
export const PLATFORMS: Platform[] = ['google', 'meta'];

/** Кампании, которые были до подключения скрипта: имена для ручного ввода и для строк без расхода. */
export const KNOWN_GOOGLE: Record<string, string> = {
  '22886846316': 'PMax | Local',
  '22374474638': 'SEA | Řasy',
  '24332511740': 'SEA | Nehty a Salon',
  '24327287445': 'SEA | Obočí',
};

/**
 * Performance Max: в ссылке объявления (`gad_campaignid`) Google ставит НЕ номер кампании из
 * кабинета, а свой внутренний. Без этой пары расход и брони PMax — две разные строки (s338,
 * видно по первой загрузке скрипта). Ключ — номер из метки, значение — номер из кабинета.
 */
export const GAD_ALIAS: Record<string, string> = {
  '22886853540': '22886846316',
};
const cabinetId = (id: string) => GAD_ALIAS[id] || id;

export class AdEconomicsError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// ── даты ──

const YMD = /^\d{4}-\d{2}-\d{2}$/;
export const isYmd = (s: unknown): s is string => {
  if (typeof s !== 'string' || !YMD.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
export const addDays = (ymd: string, n: number): string => {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
const mondayOf = (ymd: string): string => {
  const dow = (new Date(`${ymd}T00:00:00Z`).getUTCDay() + 6) % 7;
  return addDays(ymd, -dow);
};
const monthEnd = (month: string): string => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};

// ── настройки ──

export interface VatRule {
  /** действует с этого дня */
  from: string;
  /** реальная стоимость рекламы = сумма кабинета × коэффициент */
  adCoef: number;
  /** салон — плательщик DPH: с безнала отдаём 21/121, затраты берём без DPH */
  vatPayer: boolean;
}

export interface Settings {
  vat: VatRule[];
  /** PNO, %: до grow — «наращивать», до hold — «держать», выше cut — «резать» */
  growPno: number;
  holdPno: number;
  cutPno: number;
  /** целевой коридор PNO, % */
  targetFrom: number;
  targetTo: number;
  /** пока кампания потратила меньше — светофор серый */
  minSpend: number;
}

export const DEFAULT_SETTINGS: Settings = {
  // Салон — плательщик DPH всегда: и ИП владельца, и Chunko s.r.o. с февраля 2027 (решение владельца 30.12.2026).
  // Список по датам оставлен: другое правило владелец добавит в настройках сам.
  vat: [{ from: '2000-01-01', adCoef: 1, vatPayer: true }],
  growPno: 20,
  holdPno: 35,
  cutPno: 40,
  targetFrom: 25,
  targetTo: 30,
  minSpend: 1000,
};

const bad = (message: string) => new AdEconomicsError(400, 'bad_settings', message);

/** Проверка того, что прислала форма настроек. */
export const normalizeSettings = (raw: any): Settings => {
  const num = (k: keyof Settings, min: number, max: number) => {
    const v = Number(raw?.[k]);
    if (raw?.[k] === '' || raw?.[k] == null || !Number.isFinite(v) || v < min || v > max) {
      throw bad(`Pole ${k}: číslo od ${min} do ${max}`);
    }
    return v;
  };
  const growPno = num('growPno', 1, 1000);
  const holdPno = num('holdPno', 1, 1000);
  const cutPno = num('cutPno', 1, 1000);
  if (!(growPno <= holdPno && holdPno <= cutPno)) throw bad('Prahy semaforu musí jít vzestupně');
  const targetFrom = num('targetFrom', 1, 1000);
  const targetTo = num('targetTo', 1, 1000);
  if (targetFrom > targetTo) throw bad('Cílové pásmo: „od“ je větší než „do“');
  const minSpend = num('minSpend', 0, 1000000);
  if (!Array.isArray(raw?.vat) || !raw.vat.length || raw.vat.length > 20) throw bad('Je potřeba alespoň jeden řádek DPH');
  const vat: VatRule[] = raw.vat.map((r: any) => {
    const adCoef = Number(r?.adCoef);
    if (!isYmd(r?.from)) throw bad('Datum platnosti DPH — ve formátu RRRR-MM-DD');
    if (!Number.isFinite(adCoef) || adCoef < 1 || adCoef > 2) throw bad('Koeficient reklamy — od 1 do 2');
    if (typeof r?.vatPayer !== 'boolean') throw bad('Uveďte, zda je salon plátce DPH');
    return { from: r.from, adCoef, vatPayer: r.vatPayer };
  });
  vat.sort((a, b) => a.from.localeCompare(b.from));
  if (new Set(vat.map((v) => v.from)).size !== vat.length) throw bad('Dva řádky DPH se stejným datem');
  return { vat, growPno, holdPno, cutPno, targetFrom, targetTo, minSpend };
};

/** Правило DPH на день: последнее вступившее в силу (раньше первого — первое). */
export const vatAt = (settings: Settings, ymd: string): VatRule => {
  let cur = settings.vat[0];
  for (const r of settings.vat) if (r.from <= ymd) cur = r;
  return cur;
};

// ── кампании ──

/** Имя для сопоставления «UTM ↔ объявление»: без регистра, диакритики и лишних пробелов. */
export const normName = (s: unknown): string =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

export interface SpendRow {
  date: string;
  platform: Platform;
  campaignId?: string | null;
  campaignName?: string | null;
  adName?: string | null;
  costKc: number;
  clicks?: number | null;
  impressions?: number | null;
}

export const spendKey = (s: Pick<SpendRow, 'platform' | 'campaignId' | 'campaignName' | 'adName'>): string =>
  s.platform === 'google' ? `google:${s.campaignId || normName(s.campaignName)}` : `meta:${normName(s.adName || s.campaignName)}`;

const isAd = (c: ChannelKey) => c === 'google_ads' || c === 'meta_ads';

/** Первое касание брони (нет first — last), как в отчёте «Источники броней» с touch=first. */
const firstTouch = (a: Attribution | null | undefined): Touch | undefined => a?.first || a?.last;

/** Последнее касание (нет last — first), как в «Источниках броней» с touch=last. */
const lastTouch = (a: Attribution | null | undefined): Touch | undefined => a?.last || a?.first;

/**
 * Рекламная кампания брони или покупки ваучера; null — не реклама.
 * По умолчанию по первому заходу (окупаемость), `touch: 'last'` — по последнему (s351, ваучеры).
 */
export const adCampaign = (
  origin: string,
  attribution: Attribution | null | undefined,
  googleNames: Map<string, string> = new Map(),
  touch: 'first' | 'last' = 'first'
): { key: string; platform: Platform; name: string } | null => {
  const channel = bookingChannel(origin, attribution, touch);
  if (!isAd(channel)) return null;
  const t = touch === 'first' ? firstTouch(attribution) : lastTouch(attribution);
  if (channel === 'google_ads') {
    const id = t?.gad_campaignid && cabinetId(t.gad_campaignid);
    if (id) return { key: `google:${id}`, platform: 'google', name: KNOWN_GOOGLE[id] || `Google kampaň #${id}` };
    const utm = t?.utm_campaign;
    if (utm) {
      // метка с номером или с именем кампании — та же строка, что и её расход
      const known = /^\d{6,}$/.test(utm) ? cabinetId(utm) : googleNames.get(normName(utm));
      return known
        ? { key: `google:${known}`, platform: 'google', name: KNOWN_GOOGLE[known] || utm }
        : { key: `google:${normName(utm)}`, platform: 'google', name: utm };
    }
    return { key: 'google:?', platform: 'google', name: 'Google — kampaň není určena' };
  }
  const utm = t?.utm_campaign;
  return utm
    ? { key: `meta:${normName(utm)}`, platform: 'meta', name: utm }
    : { key: 'meta:?', platform: 'meta', name: 'Meta — reklama není určena' };
};

// ── брони ──

export interface BookingRow {
  id: number;
  clientId: number | null;
  /** 'YYYY-MM-DD HH:MM:SS' по Праге */
  created: string;
  /** день визита */
  date: string;
  status: string;
  origin: string;
  price: number;
  attribution: Attribution | null;
  isNew: boolean;
  /** коррекция («Korekce do 5 dnů») — деньги считаем, но возвращением клиентки не считаем */
  korekce?: boolean;
  ratePercent: number | null;
  /** запись «Оказанная услуга»: доля мастера, доля салона, наличные */
  service?: { staff: number; salon: number; cash: boolean } | null;
}

export interface MarginContext {
  settings: Settings;
  /** материалы, доля оборота 0–1 */
  materials: number;
  /** доля безнала в обороте 0–1 */
  cardShare: number;
  /** средний % мастера — когда у брони мастер без ставки */
  avgRate: number;
}

export interface BookingMargin {
  /** остаётся салону: доля салона − dph − materials */
  margin: number;
  dph: number;
  materials: number;
  /** посчитано по ставке мастера, а не по закрытому визиту */
  estimated: boolean;
}

/** Маржа салона с одной брони, Kč, и что из доли салона вычтено (s362). */
export const bookingMargin = (b: BookingRow, ctx: MarginContext): BookingMargin => {
  const payer = vatAt(ctx.settings, b.date).vatPayer;
  const s = b.status === 'checkedOut' ? b.service : null;
  // пустая запись при ненулевой цене — суммы ещё не внесены, берём оценку
  if (s && (s.staff + s.salon !== 0 || b.price === 0)) {
    const paid = s.staff + s.salon;
    const dph = payer && !s.cash ? paid * DPH_SHARE : 0;
    const materials = paid * ctx.materials;
    return { margin: s.salon - dph - materials, dph, materials, estimated: false };
  }
  const rate = b.ratePercent != null && b.ratePercent > 0 ? b.ratePercent : ctx.avgRate;
  const dph = payer ? b.price * ctx.cardShare * DPH_SHARE : 0;
  const materials = b.price * ctx.materials;
  return { margin: b.price * (1 - rate / 100) - dph - materials, dph, materials, estimated: true };
};

// ── отчёт за период ──

export interface VoucherRow {
  /** день оплаты по Праге */
  date: string;
  price: number;
  attribution: Attribution | null;
}

interface Agg {
  spend: number;
  clicks: number;
  bookings: number;
  done: number;
  active: number;
  cancelled: number;
  noshow: number;
  newClients: number;
  returned: number;
  /** брони с меткой: состоялись / в календаре */
  revenueDone: number;
  revenueActive: number;
  /** повторные визиты новых клиенток, не попавшие в строки выше */
  repeatDone: number;
  repeatActive: number;
  repeatVisits: number;
  /** всё, что записали новые клиентки (первый и повторные визиты, с календарём) */
  newClientsRevenue: number;
  margin: number;
  /** вычтено из доли салона; доля салона = margin + dph + materials */
  dph: number;
  materials: number;
  estimatedRevenue: number;
  vouchers: number;
  vouchersSum: number;
}

const emptyAgg = (): Agg => ({
  spend: 0, clicks: 0, bookings: 0, done: 0, active: 0, cancelled: 0, noshow: 0, newClients: 0, returned: 0,
  revenueDone: 0, revenueActive: 0, repeatDone: 0, repeatActive: 0, repeatVisits: 0, newClientsRevenue: 0,
  margin: 0, dph: 0, materials: 0, estimatedRevenue: 0, vouchers: 0, vouchersSum: 0,
});

const ratio = (a: number, b: number): number | null => (b > 0 ? (a / b) * 100 : null);

export type Light = 'grow' | 'hold' | 'watch' | 'cut' | 'few' | 'none';

/** Светофор кампании. */
export const lightOf = (spend: number, revenue: number, s: Settings): Light => {
  if (spend <= 0) return 'none';
  if (spend < s.minSpend) return 'few';
  const pno = ratio(spend, revenue);
  if (pno == null || pno > s.cutPno) return 'cut';
  if (pno <= s.growPno) return 'grow';
  if (pno <= s.holdPno) return 'hold';
  return 'watch';
};

const finish = (a: Agg, settings: Settings) => {
  const revenue = a.revenueDone + a.revenueActive + a.repeatDone + a.repeatActive;
  return {
    ...a,
    revenue,
    result: a.margin - a.spend,
    /** PNO, %: только состоявшиеся с меткой → + календарь → + повторные (главный) */
    pnoDone: ratio(a.spend, a.revenueDone),
    pnoActive: ratio(a.spend, a.revenueDone + a.revenueActive),
    pno: ratio(a.spend, revenue),
    cac: a.newClients > 0 ? a.spend / a.newClients : null,
    ltv: a.newClients > 0 ? a.newClientsRevenue / a.newClients : null,
    light: lightOf(a.spend, revenue, settings),
  };
};

const alive = (b: BookingRow) => b.status === 'checkedOut' || b.status === 'active';
const byCreated = (a: BookingRow, b: BookingRow) => a.created.localeCompare(b.created) || a.id - b.id;

/** Клиентка → её первая бронь-новая из рекламы (за всё время с 19.09). */
export const acquisitions = (bookings: BookingRow[], names?: Map<string, string>) => {
  const out = new Map<number, { row: BookingRow; key: string }>();
  for (const b of [...bookings].sort(byCreated)) {
    if (!b.isNew || b.clientId == null || out.has(b.clientId)) continue;
    const c = adCampaign(b.origin, b.attribution, names);
    if (c) out.set(b.clientId, { row: b, key: c.key });
  }
  return out;
};

export const googleNamesOf = (spend: SpendRow[]): Map<string, string> => {
  const m = new Map(Object.entries(KNOWN_GOOGLE).map(([id, n]) => [normName(n), id]));
  for (const s of spend) if (s.platform === 'google' && s.campaignId && s.campaignName) m.set(normName(s.campaignName), s.campaignId);
  return m;
};

export interface PeriodInput {
  from: string;
  to: string;
  bookings: BookingRow[];
  spend: SpendRow[];
  vouchers: VoucherRow[];
  ctx: MarginContext;
}

/** Отчёт за период: строки по кампаниям, площадкам, неделям и итог. */
export const computePeriod = ({ from, to, bookings, spend, vouchers, ctx }: PeriodInput) => {
  const { settings } = ctx;
  const names = googleNamesOf(spend);
  const inPeriod = (ymd: string) => ymd >= from && ymd <= to;
  const rows = new Map<string, { key: string; platform: Platform; name: string; agg: Agg }>();
  const weeks = new Map<string, { spend: number; margin: number; revenue: number }>();
  for (let w = mondayOf(from); w <= to; w = addDays(w, 7)) weeks.set(w, { spend: 0, margin: 0, revenue: 0 });
  const week = (ymd: string) => weeks.get(mondayOf(ymd))!;
  const row = (c: { key: string; platform: Platform; name: string }) => {
    let r = rows.get(c.key);
    if (!r) rows.set(c.key, (r = { ...c, agg: emptyAgg() }));
    return r;
  };

  // 1) расход; имя кампании берём самое свежее из кабинета
  for (const s of [...spend].sort((a, b) => a.date.localeCompare(b.date))) {
    if (!inPeriod(s.date)) continue;
    const name = (s.platform === 'google' ? s.campaignName : s.adName || s.campaignName) || s.campaignId || '—';
    const r = row({ key: spendKey(s), platform: s.platform, name });
    r.name = name;
    const cost = s.costKc * vatAt(settings, s.date).adCoef;
    r.agg.spend += cost;
    r.agg.clicks += Number(s.clicks) || 0;
    week(s.date).spend += cost;
  }

  // 2) брони с меткой рекламы, созданные в периоде
  const money = (a: Agg, b: BookingRow, weekDay: string) => {
    const m = bookingMargin(b, ctx);
    a.margin += m.margin;
    a.dph += m.dph;
    a.materials += m.materials;
    if (m.estimated) a.estimatedRevenue += b.price;
    const w = week(weekDay);
    w.margin += m.margin;
    w.revenue += b.price;
  };
  const counted = new Set<number>();
  for (const b of bookings) {
    const day = b.created.slice(0, 10);
    if (!inPeriod(day)) continue;
    const c = adCampaign(b.origin, b.attribution, names);
    if (!c) continue;
    const a = row(c).agg;
    a.bookings += 1;
    if (b.status === 'cancelled') a.cancelled += 1;
    else if (b.status === 'noshow') a.noshow += 1;
    if (!alive(b)) continue;
    counted.add(b.id);
    if (b.status === 'checkedOut') {
      a.done += 1;
      a.revenueDone += b.price;
    } else {
      a.active += 1;
      a.revenueActive += b.price;
    }
    money(a, b, day);
  }

  // 3) новые клиентки периода и их последующие брони
  const acquired = acquisitions(bookings, names);
  const byClient = new Map<number, BookingRow[]>();
  for (const b of bookings) {
    if (b.clientId == null || !acquired.has(b.clientId)) continue;
    const list = byClient.get(b.clientId);
    if (list) list.push(b);
    else byClient.set(b.clientId, [b]);
  }
  for (const [clientId, acq] of acquired) {
    const day = acq.row.created.slice(0, 10);
    if (!inPeriod(day)) continue;
    const a = row(adCampaign(acq.row.origin, acq.row.attribution, names)!).agg;
    a.newClients += 1;
    if (alive(acq.row)) a.newClientsRevenue += acq.row.price;
    const later = byClient.get(clientId)!.filter((b) => alive(b) && byCreated(b, acq.row) > 0);
    if (later.some((b) => !b.korekce)) a.returned += 1;
    for (const b of later) {
      a.newClientsRevenue += b.price;
      if (counted.has(b.id)) continue;
      counted.add(b.id);
      if (!b.korekce) a.repeatVisits += 1;
      if (b.status === 'checkedOut') a.repeatDone += b.price;
      else a.repeatActive += b.price;
      money(a, b, day);
    }
  }

  // 4) покупки ваучеров на сайте — отдельно, в окупаемость не входят (визит по ваучеру даст свою бронь)
  // s351: рядом — разбивка по последнему заходу (в окупаемость кампаний идёт только первый)
  type VoucherChannel = { label: string; count: number; sum: number };
  const voucherChannels = new Map<string, VoucherChannel>();
  const voucherChannelsLast = new Map<string, VoucherChannel>();
  const addVoucher = (map: Map<string, VoucherChannel>, label: string, price: number) => {
    const x = map.get(label) || { label, count: 0, sum: 0 };
    x.count += 1;
    x.sum += price;
    map.set(label, x);
  };
  for (const v of vouchers) {
    if (!inPeriod(v.date)) continue;
    const c = adCampaign('site', v.attribution, names);
    if (c) {
      const a = row(c).agg;
      a.vouchers += 1;
      a.vouchersSum += v.price;
    }
    addVoucher(
      voucherChannels,
      c ? `Reklama: ${rows.get(c.key)!.name}` : CHANNEL_LABEL[bookingChannel('site', v.attribution, 'first')],
      v.price
    );
    // имя кампании — как у строки расхода, если она есть; кампания только последнего захода строку не заводит
    const l = adCampaign('site', v.attribution, names, 'last');
    addVoucher(
      voucherChannelsLast,
      l ? `Reklama: ${rows.get(l.key)?.name || l.name}` : CHANNEL_LABEL[bookingChannel('site', v.attribution, 'last')],
      v.price
    );
  }
  const byCount = (m: Map<string, VoucherChannel>) => [...m.values()].sort((a, b) => b.count - a.count);

  const sum = (list: Agg[]) => {
    const t = emptyAgg();
    for (const a of list) for (const k of Object.keys(t) as (keyof Agg)[]) t[k] += a[k];
    return t;
  };
  const all = [...rows.values()];
  return {
    from,
    to,
    campaigns: all
      .map((r) => ({ key: r.key, platform: r.platform, name: r.name, ...finish(r.agg, settings) }))
      .sort((a, b) => b.spend - a.spend || b.revenue - a.revenue),
    platforms: Object.fromEntries(
      PLATFORMS.map((p) => [p, finish(sum(all.filter((r) => r.platform === p).map((r) => r.agg)), settings)])
    ) as Record<Platform, ReturnType<typeof finish>>,
    totals: finish(sum(all.map((r) => r.agg)), settings),
    weeks: [...weeks].map(([w, v]) => ({ week: w, ...v, pno: ratio(v.spend, v.revenue) })),
    vouchers: byCount(voucherChannels),
    vouchersLast: byCount(voucherChannelsLast),
  };
};

// ── когорты ──

export const COHORT_DAYS = [30, 60, 90] as const;

/** Новые клиентки из рекламы по месяцу первой брони: вернулись и выручка на клиентку к N дням. */
export const computeCohorts = (bookings: BookingRow[], today: string, names?: Map<string, string>) => {
  const acquired = acquisitions(bookings, names);
  const months = new Map<string, { clients: number; returned: number; revenue: number; by: number[] }>();
  const later = new Map<number, BookingRow[]>();
  for (const b of bookings) {
    const acq = b.clientId != null ? acquired.get(b.clientId) : undefined;
    if (!acq || !alive(b) || byCreated(b, acq.row) < 0) continue;
    later.set(b.clientId!, [...(later.get(b.clientId!) || []), b]);
  }
  for (const [clientId, acq] of acquired) {
    const day = acq.row.created.slice(0, 10);
    const m = months.get(day.slice(0, 7)) || { clients: 0, returned: 0, revenue: 0, by: COHORT_DAYS.map(() => 0) };
    const list = later.get(clientId) || [];
    m.clients += 1;
    if (list.some((b) => b.id !== acq.row.id && !b.korekce)) m.returned += 1;
    for (const b of list) {
      if (b.status !== 'checkedOut') continue;
      m.revenue += b.price;
      COHORT_DAYS.forEach((n, i) => {
        if (daysBetween(day, b.date) <= n) m.by[i] += b.price;
      });
    }
    months.set(day.slice(0, 7), m);
  }
  return [...months]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, m]) => ({
      month,
      clients: m.clients,
      returned: m.returned,
      perClient: m.revenue / m.clients,
      // к N дням — только когда срок прошёл у всех клиенток месяца, иначе цифра занижена
      byDays: COHORT_DAYS.map((n, i) => ({ days: n, perClient: addDays(monthEnd(month), n) < today ? m.by[i] / m.clients : null })),
    }));
};

// ── затраты «Маркетинг» ──

/** Списания Google/Meta в «Затратах» (владелец всегда называет их «Google ADS» / «Meta ADS») — это
 *  тот же расход, что и в кабинетах; остальное в «Маркетинге» — агентство и подрядчики. */
export const isPlatformPayment = (name: unknown): boolean => /\b(google|meta|facebook|fb)\s*[-–]?\s*ads?\b/.test(normName(name));

// ── загрузка расхода ──

export const MAX_INGEST_ROWS = 5000;

export interface IngestRow {
  date: string;
  platform: Platform;
  campaignId: string;
  campaignName: string;
  adsetName: string | null;
  adId: string | null;
  adName: string | null;
  costKc: number;
  clicks: number;
  impressions: number;
  platformConversions: number | null;
}

const text = (v: unknown, max = 250): string => String(v ?? '').trim().slice(0, max);
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Проверка загрузки { from, to, rows } — целые дни; любая плохая строка отклоняет всё. */
export const checkIngest = (platform: Platform, body: any, today: string): { from: string; to: string; rows: IngestRow[] } => {
  const fail = (message: string) => new AdEconomicsError(400, 'bad_payload', message);
  const { from, to, rows } = body || {};
  if (!isYmd(from) || !isYmd(to) || from > to) throw fail('from/to: YYYY-MM-DD');
  if (to > today) throw fail('to is in the future');
  if (daysBetween(from, to) > MAX_DAYS) throw fail(`range is longer than ${MAX_DAYS} days`);
  if (!Array.isArray(rows)) throw fail('rows: array expected');
  if (rows.length > MAX_INGEST_ROWS) throw fail(`more than ${MAX_INGEST_ROWS} rows`);
  const merged = new Map<string, IngestRow>();
  rows.forEach((r: any, i: number) => {
    const n = (v: unknown, name: string) => {
      const x = v == null || v === '' ? 0 : Number(v);
      if (!Number.isFinite(x) || x < 0 || x > 1e9) throw fail(`rows[${i}].${name}`);
      return x;
    };
    if (!isYmd(r?.date) || r.date < from || r.date > to) throw fail(`rows[${i}].date`);
    const campaignId = text(r.campaignId, 60);
    const adId = platform === 'meta' ? text(r.adId, 60) : '';
    if (!campaignId || (platform === 'meta' && !adId)) throw fail(`rows[${i}]: campaignId / adId`);
    if (r.costKc == null || r.costKc === '') throw fail(`rows[${i}].costKc`);
    const costKc = round2(n(r.costKc, 'costKc'));
    const clean: IngestRow = {
      date: r.date,
      platform,
      campaignId,
      campaignName: text(r.campaignName),
      adsetName: text(r.adsetName) || null,
      adId: adId || null,
      adName: text(r.adName) || null,
      costKc,
      clicks: Math.round(n(r.clicks, 'clicks')),
      impressions: Math.round(n(r.impressions, 'impressions')),
      platformConversions: r.platformConversions == null ? null : round2(n(r.platformConversions, 'platformConversions')),
    };
    const key = `${clean.date}|${campaignId}|${adId}`;
    if (merged.has(key)) throw fail(`rows[${i}]: duplicate ${key}`);
    merged.set(key, clean);
  });
  return { from, to, rows: [...merged.values()] };
};

export interface ManualInput {
  platform: Platform;
  from: string;
  to: string;
  campaignId: string;
  campaignName: string;
  adName: string | null;
  sumKc: number;
}

/** Ручной ввод: сумма за день или за период (делится по дням поровну). */
export const checkManual = (body: any, today: string): ManualInput => {
  const fail = (message: string) => new AdEconomicsError(400, 'bad_manual', message);
  const platform = body?.platform;
  if (!PLATFORMS.includes(platform)) throw fail('Vyberte platformu');
  const from = body?.from;
  const to = body?.to || from;
  if (!isYmd(from) || !isYmd(to) || from > to) throw fail('Zkontrolujte data');
  if (from < START) throw fail('Výdaje lze zadat od 19.09.2026 — dříve se zdroj rezervací nezaznamenával');
  if (to > today) throw fail('Datum je v budoucnosti');
  if (daysBetween(from, to) > MAX_DAYS) throw fail('Příliš dlouhé období');
  const sumKc = round2(Number(String(body?.sumKc ?? '').replace(/\s/g, '').replace(',', '.')));
  if (!(sumKc > 0) || sumKc > 1000000) throw fail('Zkontrolujte částku');
  const name = text(body?.name);
  if (platform === 'google') {
    const campaignId = text(body?.campaignId, 60);
    if (!/^\d{6,}$/.test(campaignId)) throw fail('Vyberte kampaň Google');
    return { platform, from, to, sumKc, campaignId, campaignName: name || KNOWN_GOOGLE[campaignId] || campaignId, adName: null };
  }
  if (!name) throw fail('Uveďte název reklamy Meta');
  return { platform, from, to, sumKc, campaignId: 'manual', campaignName: 'Ruční zadání', adName: name };
};

/** Сумма по дням без потери хельеров: остаток — на последний день. */
export const spreadSum = (from: string, to: string, sumKc: number): { date: string; costKc: number }[] => {
  const n = daysBetween(from, to) + 1;
  const cents = Math.round(sumKc * 100);
  const each = Math.floor(cents / n);
  return Array.from({ length: n }, (_, i) => ({
    date: addDays(from, i),
    costKc: (i === n - 1 ? cents - each * (n - 1) : each) / 100,
  }));
};

export type Range = [string, string];

/** Загруженные диапазоны: добавить новый и склеить соседние. */
export const mergeRanges = (ranges: Range[], add: Range): Range[] => {
  const out: Range[] = [];
  for (const r of [...ranges, add].sort((a, b) => a[0].localeCompare(b[0]))) {
    const last = out[out.length - 1];
    if (last && r[0] <= addDays(last[1], 1)) last[1] = r[1] > last[1] ? r[1] : last[1];
    else out.push([r[0], r[1]]);
  }
  return out;
};

/** Дни периода (до вчера), за которые расход не загружен и не введён руками. */
export const missingDays = (from: string, to: string, today: string, ranges: Range[], haveDays: Set<string>): string[] => {
  const end = to < today ? to : addDays(today, -1);
  const out: string[] = [];
  for (let d = from; d <= end; d = addDays(d, 1)) {
    if (!haveDays.has(d) && !ranges.some(([a, b]) => d >= a && d <= b)) out.push(d);
  }
  return out;
};
