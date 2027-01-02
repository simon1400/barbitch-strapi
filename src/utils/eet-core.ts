// EET 2.0 — чистая логика без Strapi и сети (план: docs/eet/EET_PLAN.md).
// Сервис — booking-engine/services/eet.ts, тесты — tests/eet-core.test.mjs.
//
// 🟥 EIČ у ИП = rodné číslo: только из env в момент отправки. Не логировать, не отдавать в API,
// не писать в базу — в записи тржбы лежит ключ плательщика (`osvc`, `chunko`).
// Деньги внутри — целые халеры.

import crypto from 'node:crypto';

// ── константы ──

export const EET_URLS = {
  playground: 'https://pg.trzbyeet.gov.cz/eet/services/EETServiceSOAP/v4',
  production: 'https://trzbyeet.gov.cz/eet/services/EETServiceSOAP/v4',
} as const;
export type EetEnv = keyof typeof EET_URLS;

export const SOAP_ACTION = 'http://fs.gov.cz/eet/OdeslaniTrzby';

/** Начало обязанности. Тржбы 2026 года (репетиция) FS не учитывает — их минус в 2027-м был бы настоящим. */
export const LEGAL_START = new Date('2027-01-01T00:00:00+01:00');

/** Визит закрыт позже, чем через столько минут после конца брони → время оплаты = конец брони (решение 30.12). */
export const LATE_CLOSE_MIN = 60;

// ── деньги ──

/** «1 250,50» → 125050. Мусор → 0 (строгая проверка ввода — в visit-close._validateMoney). */
export const toHal = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(',', '.').replace(/\s/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};

/** 125050 → «1250.50», −5 → «-0.05». */
export const formatHal = (hal: number): string => {
  const abs = Math.abs(Math.round(hal));
  return `${hal < 0 && abs > 0 ? '-' : ''}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
};

// ── время ──

/** ISO 8601 по Праге со смещением: процесс идёт в TZ=UTC. */
export const pragueIso = (d: Date): string => {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Prague',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
      timeZoneName: 'longOffset',
    })
      .formatToParts(d)
      .map((x) => [x.type, x.value])
  );
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}${p.timeZoneName.replace('GMT', '') || '+00:00'}`;
};

export const pragueDay = (d: Date): string => pragueIso(d).slice(0, 10);

/** Время оплаты визита. Единственное место правила «поздно закрыли → конец брони». */
export const datTrzbyFor = (now: Date, bookingEndsAt?: Date | string | null): Date => {
  const end = bookingEndsAt ? new Date(bookingEndsAt) : null;
  if (!end || Number.isNaN(end.getTime())) return now;
  return now.getTime() - end.getTime() > LATE_CLOSE_MIN * 60_000 ? end : now;
};

/**
 * Конец последней из броней клиентки, идущих подряд (перерыв до часа): за несколько услуг она
 * платит один раз, в конце. Без этого первая бронь выглядела бы «закрытой поздно».
 */
export const chainEnd = (
  bookingEndsAt: Date | string,
  sameDay: Array<{ startsAt?: Date | string | null; endsAt?: Date | string | null }>
): Date => {
  let end = new Date(bookingEndsAt).getTime();
  const rest = sameDay
    .map((b) => [b.startsAt ? new Date(b.startsAt).getTime() : NaN, b.endsAt ? new Date(b.endsAt).getTime() : NaN])
    .filter(([s, e]) => !Number.isNaN(s) && !Number.isNaN(e))
    .sort((a, b) => a[0] - b[0]);
  for (const [s, e] of rest) if (s <= end + LATE_CLOSE_MIN * 60_000 && e > end) end = e;
  return new Date(end);
};

/** Тржба 2026 года, о которой узнали уже в 2027-м: в FS ничего не шлём. */
export const isRehearsalLeftover = (datTrzby: Date, now: Date): boolean => datTrzby < LEGAL_START && now >= LEGAL_START;

// ── конфигурация ──

export interface EetPayer {
  key: string;
  /** YYYY-MM-DD по Праге — с какого дня плательщик принимает оплаты */
  from: string;
  eic: string;
  idJednotky: string;
  idPokl: string;
  keyPath: string;
  certPath: string;
}

export interface EetConfig {
  enabled: boolean;
  env: EetEnv;
  url: string;
  start: Date | null;
  payers: EetPayer[];
  /** Что не так с настройками (без значений — EIČ сюда попадать не должен) */
  problems: string[];
}

const PAYER_RULES: Array<[keyof EetPayer, RegExp]> = [
  ['key', /^[a-z0-9_-]{1,20}$/],
  ['from', /^\d{4}-\d{2}-\d{2}$/],
  ['eic', /^CZ[0-9]{8,10}$/],
  ['idJednotky', /^[1-9][0-9]{0,8}$/],
  ['idPokl', /^[0-9a-zA-Z.,:;/#\-_ ]{1,20}$/],
  ['keyPath', /^\/.+/],
  ['certPath', /^\/.+/],
];

export const eetConfig = (env: Record<string, string | undefined>): EetConfig => {
  const problems: string[] = [];
  const enabled = env.EET_ENABLED === 'true';

  // Боевой адрес — только при явном `production`; опечатка не должна отправить тест в FS и наоборот
  const mode: EetEnv = env.EET_ENV === 'production' ? 'production' : 'playground';
  if (env.EET_ENV && env.EET_ENV !== 'production' && env.EET_ENV !== 'playground') problems.push('EET_ENV');

  const start = env.EET_START
    ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(env.EET_START) ? `${env.EET_START}T00:00:00+01:00` : env.EET_START)
    : null;
  const startOk = Boolean(start && !Number.isNaN(start.getTime()));
  if (!startOk) problems.push('EET_START');

  let payers: EetPayer[] = [];
  try {
    const raw = JSON.parse(env.EET_PAYERS || '[]');
    if (!Array.isArray(raw) || !raw.length) problems.push('EET_PAYERS');
    else {
      raw.forEach((p, i) => {
        const payer = Object.fromEntries(PAYER_RULES.map(([f]) => [f, String(p?.[f] ?? '').trim()])) as unknown as EetPayer;
        const bad = PAYER_RULES.filter(([f, re]) => !re.test(payer[f])).map(([f]) => f);
        if (bad.length) problems.push(`EET_PAYERS[${i}]: ${bad.join(', ')}`);
        else payers.push(payer);
      });
    }
  } catch {
    problems.push('EET_PAYERS (JSON)');
  }
  payers = payers.sort((a, b) => a.from.localeCompare(b.from));
  if (new Set(payers.map((p) => p.key)).size !== payers.length) problems.push('EET_PAYERS: key');

  // Подмена адреса — только для проверок на тестовой среде
  const url = mode === 'playground' && env.EET_URL ? env.EET_URL : EET_URLS[mode];
  return { enabled, env: mode, url, start: startOk ? start : null, payers, problems };
};

/** Плательщик, чья дата действует в день оплаты. */
export const payerFor = (payers: EetPayer[], datTrzby: Date): EetPayer | null => {
  const day = pragueDay(datTrzby);
  return [...payers].reverse().find((p) => p.from <= day) ?? null;
};

// ── сумма визита ──

export interface EetAmounts {
  celk: number;
  /** погашенный ваучер на сумму */
  cerp?: number;
  /** проданный ваучер на сумму */
  urceno?: number;
}

export type NoSaleReason = 'internal' | 'korekce' | 'zero' | 'service_voucher';

export interface VisitMoney {
  staffSalaries?: unknown;
  salonSalaries?: unknown;
  internal?: unknown;
  korekce?: unknown;
  korekceStaffOutKc?: unknown;
  korekceSalonAdjKc?: unknown;
  voucher?: { sum?: unknown; serviceName?: string | null } | null;
  /** снапшот услуг брони */
  services?: unknown;
}

const asList = (v: unknown): any[] => {
  if (Array.isArray(v)) return v;
  if (typeof v !== 'string') return [];
  try {
    const p = JSON.parse(v);
    return Array.isArray(p) ? p : [];
  } catch {
    return [];
  }
};

const norm = (s: unknown) => String(s ?? '').trim().toLowerCase();

/**
 * Сколько закрывает ваучер на услугу. Он покрывает услугу целиком, даже если она подорожала:
 * услуга в брони без доплат → её цена. С доплатами цена в снапшоте общая, базу из неё не
 * выделить → берём номинал.
 */
const serviceVoucherHal = (voucher: { sum?: unknown; serviceName?: string | null }, services: unknown): number => {
  const nominal = toHal(voucher.sum);
  const item = asList(services).find((s) => norm(s?.base ?? s?.title) === norm(voucher.serviceName));
  const plain = item && !(Array.isArray(item.modifiers) && item.modifiers.length);
  return plain ? Math.max(nominal, toHal(item.price)) : nominal;
};

/**
 * Что получено за визит (решения 30.12 + методика 3.1.2–3.1.4). Чаевые не входят.
 *
 * 🟥 Перенос доли при бесплатной коррекции (s210) двигает staff/salon между записями, а деньги
 * клиентка заплатила один раз — на исходном визите. Поэтому запись коррекции в EET не идёт
 * (там доля мастера при оплате 0), а у исходной перенос прибавляется обратно.
 */
export const visitAmounts = (v: VisitMoney): { amounts: EetAmounts | null; reason: NoSaleReason | null } => {
  const none = (reason: NoSaleReason) => ({ amounts: null, reason });
  if (v.internal === true) return none('internal');

  let korekce: any = v.korekce;
  if (typeof korekce === 'string') {
    try {
      korekce = JSON.parse(korekce);
    } catch {
      korekce = null;
    }
  }
  if (korekce && ['record', 'payroll', 'same_master'].includes(String(korekce.mode))) return none('korekce');

  const received =
    toHal(v.staffSalaries) + toHal(v.salonSalaries) + toHal(v.korekceStaffOutKc) - toHal(v.korekceSalonAdjKc);
  if (received <= 0) return none('zero');
  if (!v.voucher) return { amounts: { celk: received }, reason: null };

  if (v.voucher.serviceName) {
    const extra = received - serviceVoucherHal(v.voucher, v.services);
    return extra > 0 ? { amounts: { celk: extra }, reason: null } : none('service_voucher');
  }
  // Ваучер одноразовый: погашается не больше стоимости визита, остаток номинала сгорает
  const cerp = Math.min(toHal(v.voucher.sum), received);
  return { amounts: cerp > 0 ? { celk: received, cerp } : { celk: received }, reason: null };
};

/** Продажа ваучера в салоне: номинал + печать + доставка; «určeno k čerpání» — только номинал ваучера на сумму. */
export const voucherSaleAmounts = (v: {
  sum?: unknown;
  paperFee?: unknown;
  deliveryFee?: unknown;
  serviceName?: string | null;
}): EetAmounts | null => {
  const nominal = toHal(v.sum);
  const celk = nominal + toHal(v.paperFee) + toHal(v.deliveryFee);
  if (celk <= 0) return null;
  return v.serviceName ? { celk } : { celk, urceno: nominal };
};

export const sameAmounts = (a: EetAmounts | null, b: EetAmounts | null): boolean =>
  (a?.celk ?? 0) === (b?.celk ?? 0) && (a?.cerp ?? 0) === (b?.cerp ?? 0) && (a?.urceno ?? 0) === (b?.urceno ?? 0);

export const negate = (a: EetAmounts): EetAmounts => ({
  celk: -a.celk,
  ...(a.cerp ? { cerp: -a.cerp } : {}),
  ...(a.urceno ? { urceno: -a.urceno } : {}),
});

// ── что делать при закрытии / правке / удалении ──

export type EetStatus = 'pending' | 'sent' | 'rejected' | 'skipped';

export interface LiveReceipt {
  eetStatus: EetStatus;
  datTrzby: Date;
  amounts: EetAmounts;
}

export interface EetPlan {
  /** текущая тржба источника больше не действует */
  release: boolean;
  /** отправить минус текущей */
  storno: boolean;
  /** создать новую: отправить или только записать («evidováno ručně») */
  create: 'pending' | 'skipped' | null;
}

const NOTHING: EetPlan = { release: false, storno: false, create: null };

/**
 * `next` — сколько должно быть в FS сейчас (null — ничего), `live` — что уже записано.
 * Отклонённую и ручную тржбу FS от нас не принимал → минус по ней не шлём.
 */
export const planChange = (p: {
  live: LiveReceipt | null;
  next: EetAmounts | null;
  manual?: boolean;
  now: Date;
}): EetPlan => {
  const { live, next, manual, now } = p;
  if (!live) return next ? { ...NOTHING, create: manual ? 'skipped' : 'pending' } : NOTHING;
  if (isRehearsalLeftover(live.datTrzby, now)) return NOTHING;

  if (live.eetStatus === 'skipped') {
    const stillManual = manual !== false;
    if (stillManual && sameAmounts(live.amounts, next)) return NOTHING;
    return { release: true, storno: false, create: next ? (stillManual ? 'skipped' : 'pending') : null };
  }
  if (live.eetStatus === 'rejected') {
    if (!manual && sameAmounts(live.amounts, next)) return NOTHING;
    return { release: true, storno: false, create: next ? (manual ? 'skipped' : 'pending') : null };
  }
  if (sameAmounts(live.amounts, next)) return NOTHING;
  return { release: true, storno: true, create: next ? 'pending' : null };
};

// ── сообщение ──

const NS = {
  soap: 'http://schemas.xmlsoap.org/soap/envelope/',
  eet: 'http://fs.gov.cz/eet/schema/v4',
  wsse: 'http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd',
  wsu: 'http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd',
  ds: 'http://www.w3.org/2000/09/xmldsig#',
};
const X509 = 'http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-x509-token-profile-1.0#X509v3';
const B64 = 'http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-soap-message-security-1.0#Base64Binary';
const C14N = 'http://www.w3.org/2001/10/xml-exc-c14n#';

export const sha256b64 = (s: string) => crypto.createHash('sha256').update(s, 'utf8').digest('base64');

const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

/** Атрибуты в каноническом порядке (по алфавиту), пустые опущены. */
const attrs = (o: Record<string, string | undefined>) =>
  Object.keys(o)
    .filter((k) => o[k] !== undefined && o[k] !== '')
    .sort()
    .map((k) => ` ${k}="${esc(o[k] as string)}"`)
    .join('');

export interface EetMessage {
  uuid: string;
  sentAt: Date;
  first: boolean;
  verify?: boolean;
  eic: string;
  idJednotky: string;
  idPokl: string;
  poradCis: string;
  datTrzby: Date;
  amounts: EetAmounts;
}

/** Элемент Trzba сразу в каноническом виде (exc-c14n): пустые элементы — парой тегов. */
export const buildTrzba = (m: EetMessage): string => {
  const head = attrs({
    uuid_zpravy: m.uuid,
    dat_odesl: pragueIso(m.sentAt),
    prvni_zaslani: String(m.first),
    overeni: m.verify ? 'true' : undefined,
  });
  const data = attrs({
    eic_popl: m.eic,
    id_jednotky: m.idJednotky,
    id_pokl: m.idPokl,
    porad_cis: m.poradCis,
    dat_trzby: pragueIso(m.datTrzby),
    celk_trzba: formatHal(m.amounts.celk),
    urceno_cerp_zuct: m.amounts.urceno ? formatHal(m.amounts.urceno) : undefined,
    cerp_zuct: m.amounts.cerp ? formatHal(m.amounts.cerp) : undefined,
  });
  return `<Trzba xmlns="${NS.eet}"><Hlavicka${head}></Hlavicka><Data${data}></Data></Trzba>`;
};

/** SOAP-конверт с подписью Body (WS-Security, RSA-SHA256). Ключ и сертификат — PEM. */
export const signSoap = (trzba: string, keyPem: string, certPem: string): string => {
  const certB64 = certPem
    .match(/-----BEGIN CERTIFICATE-----([\s\S]+?)-----END CERTIFICATE-----/)?.[1]
    .replace(/\s+/g, '');
  if (!certB64) throw new Error('certificate PEM not found');

  const bodyCanon = `<soap:Body xmlns:soap="${NS.soap}" xmlns:wsu="${NS.wsu}" wsu:Id="Body">${trzba}</soap:Body>`;
  const signedInfo =
    `<ds:CanonicalizationMethod Algorithm="${C14N}"></ds:CanonicalizationMethod>` +
    '<ds:SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#rsa-sha256"></ds:SignatureMethod>' +
    `<ds:Reference URI="#Body"><ds:Transforms><ds:Transform Algorithm="${C14N}"></ds:Transform></ds:Transforms>` +
    '<ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"></ds:DigestMethod>' +
    `<ds:DigestValue>${sha256b64(bodyCanon)}</ds:DigestValue></ds:Reference>`;
  const signature = crypto
    .createSign('RSA-SHA256')
    .update(`<ds:SignedInfo xmlns:ds="${NS.ds}">${signedInfo}</ds:SignedInfo>`, 'utf8')
    .sign(keyPem, 'base64');

  return (
    `<soap:Envelope xmlns:soap="${NS.soap}"><soap:Header>` +
    `<wsse:Security xmlns:wsse="${NS.wsse}" xmlns:wsu="${NS.wsu}" soap:mustUnderstand="1">` +
    `<wsse:BinarySecurityToken EncodingType="${B64}" ValueType="${X509}" wsu:Id="Cert">${certB64}</wsse:BinarySecurityToken>` +
    `<ds:Signature xmlns:ds="${NS.ds}"><ds:SignedInfo>${signedInfo}</ds:SignedInfo><ds:SignatureValue>${signature}</ds:SignatureValue>` +
    `<ds:KeyInfo><wsse:SecurityTokenReference><wsse:Reference URI="#Cert" ValueType="${X509}"></wsse:Reference></wsse:SecurityTokenReference></ds:KeyInfo>` +
    `</ds:Signature></wsse:Security></soap:Header><soap:Body xmlns:wsu="${NS.wsu}" wsu:Id="Body">${trzba}</soap:Body></soap:Envelope>`
  );
};

// ── ответ ──

export interface EetWarning {
  code: number;
  text: string;
}

export type EetReply =
  | { kind: 'ok'; pok: string; warnings: EetWarning[] }
  /** ответ на overeni=true без ошибок */
  | { kind: 'verified'; warnings: EetWarning[] }
  | { kind: 'rejected'; code: number; text: string }
  /** −1, сбой FS, непонятный ответ → досылать */
  | { kind: 'retry'; code: number | null; text: string };

const clean = (s: string) => s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
const attr = (tag: string, name: string) => tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`))?.[1];

export const parseResponse = (httpStatus: number, xml: string): EetReply => {
  const warnings = [...xml.matchAll(/<(?:\w+:)?Varovani\b([^>]*)>([\s\S]*?)<\/(?:\w+:)?Varovani>/g)].map((m) => ({
    code: Number(attr(m[1], 'kod_varov')) || 0,
    text: clean(m[2]),
  }));
  const pok = attr(xml.match(/<(?:\w+:)?Potvrzeni\b[^>]*>/)?.[0] ?? '', 'pok');
  if (pok) return { kind: 'ok', pok, warnings };

  const err = xml.match(/<(?:\w+:)?Chyba\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?Chyba>)/);
  const rawCode = err ? attr(err[1], 'kod') : undefined;
  if (err && rawCode !== undefined && /^-?\d+$/.test(rawCode)) {
    const code = Number(rawCode);
    const text = clean(err[2] ?? '');
    if (code === 0) return { kind: 'verified', warnings };
    return code < 0 ? { kind: 'retry', code, text } : { kind: 'rejected', code, text };
  }
  return { kind: 'retry', code: null, text: `HTTP ${httpStatus}` };
};

// ── сертификат ──

/** Срок сертификата и совпадает ли он с EIČ плательщика (сам EIČ не возвращаем). */
export const certInfo = (certPem: string, eic: string, now = new Date()) => {
  const cert = new crypto.X509Certificate(certPem);
  const validTo = new Date(cert.validTo);
  return {
    validTo: validTo.toISOString(),
    daysLeft: Math.floor((validTo.getTime() - now.getTime()) / 86_400_000),
    matchesPayer: cert.subject.split('\n').some((l) => l.trim() === `CN=${eic}`),
  };
};
