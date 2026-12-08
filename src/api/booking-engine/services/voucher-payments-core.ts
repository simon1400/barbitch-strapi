// Čistá logika plateb voucherů kartou přes Comgate (s275, bez Strapi a sítě).
// Služba: voucher-payments.ts; testy: tests/voucher-payments-core.test.mjs.
//
// Comgate REST API v2.0 (apidoc.comgate.cz, ověřeno 24.10.2026): JSON, Basic auth
// merchant:secret, částka v haléřích, label 1–16 znaků, push = POST se `secret`
// v těle, stav se vždy ověřuje dotazem GET /v2.0/payment/transId/{transId}.json.

/** Vouchery na částku — musí sedět s AMOUNT_VOUCHERS v client/src/lib/vouchers.ts (hlídá test). */
export const AMOUNT_VOUCHERS = [500, 1000, 1500, 2000] as const;

export const FOR_NAME_MAX = 18;
export const FROM_NAME_MAX = 24;
export const EMAIL_MAX = 120;
/** Neuhrazená objednávka: platba v Comgate i záznam u nás žije 24 h (rozhodnutí majitele 24.10). */
export const PAYMENT_EXPIRATION_HOURS = 24;
/** Comgate: label 1–16 znaků. */
export const PAYMENT_LABEL = 'Dárkový voucher';

export const PAYMENT_STATUSES = ['pending', 'paid', 'cancelled', 'refunded'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

const EMAIL_RE = /^[^\s@]+@[^\s@][^\s.@]*\.[^\s@]+$/;

// ── s329: tištěný voucher (PAPER_VOUCHER_PROMPT.md) ─────────────────────────────────
// Doplatky — musí sedět s client/src/lib/vouchers.ts (hlídá test). Nominál (`sum`, `price`)
// se nemění nikdy: doplatek je zvláštní pole a zvláštní výnos (doprava / materiál).
export const PICKUP_SURCHARGE = 30;
export const PACKETA_SURCHARGE = 100;
export const DELIVERY_METHODS = ['email', 'pickup', 'packeta', 'handover'] as const;
export type DeliveryMethod = (typeof DELIVERY_METHODS)[number];
/** Co jde vybrat na webu (handover = „předáno hned“ existuje jen v salonu). */
export const WEB_DELIVERY_METHODS: DeliveryMethod[] = ['email', 'pickup', 'packeta'];
export const DELIVERY_SURCHARGE: Record<DeliveryMethod, number> = {
  email: 0,
  pickup: PICKUP_SURCHARGE,
  packeta: PACKETA_SURCHARGE,
  handover: PICKUP_SURCHARGE,
};
export const DELIVERY_LABEL: Record<DeliveryMethod, string> = {
  email: 'e-mailem (PDF)',
  pickup: 'tištěný · vyzvednutí v salonu',
  packeta: 'tištěný · Zásilkovna',
  handover: 'tištěný · předán hned v salonu',
};
export const isDeliveryMethod = (v: unknown): v is DeliveryMethod =>
  (DELIVERY_METHODS as readonly string[]).includes(String(v));
/** Tištěný voucher — PDF e-mailem nedostane nikdy (invariant 3). Prázdné = staré vouchery = e-mail. */
export const isPaperDelivery = (v: unknown) => isDeliveryMethod(v) && v !== 'email';
/** Částka platby = nominál + doplatek (to jde do Comgate a to se ověřuje). */
export const chargedOf = (p: { price: number; surcharge?: number | null }) => Number(p.price) + (Number(p.surcharge) || 0);

export interface PickupPoint {
  id: string;
  name: string;
  street: string;
  city: string;
  zip: string;
  country: 'cz';
}

/** Výdejní místo / Z-BOX: z widgetu (etapa B) nebo ručně v salonu. Jen ČR. */
export const checkPickupPoint = (v: any): PickupPoint | null => {
  if (!v || typeof v !== 'object') return null;
  const id = text(v.id, 20);
  if (!/^\d{1,12}$/.test(id)) return null;
  const name = text(v.name, 120);
  if (name.length < 2) return null;
  if (String(v.country ?? 'cz').trim().toLowerCase() !== 'cz') return null;
  return { id, name, street: text(v.street, 120), city: text(v.city, 60), zip: text(v.zip, 10), country: 'cz' };
};

/** Jedním řádkem do e-mailu, Telegramu a adminu. */
export const pickupPointLine = (p: Partial<PickupPoint> | null | undefined) =>
  p ? [p.name, p.street, [p.zip, p.city].filter(Boolean).join(' ')].map((x) => String(x || '').trim()).filter(Boolean).join(', ') : '';

/** Telefon pro Zásilkovnu: aspoň 9 číslic. */
const checkPhone = (v: unknown) => {
  const phone = text(v, 30);
  return phone.replace(/\D/g, '').length >= 9 ? phone : null;
};
/** Jméno a příjmení příjemce zásilky (podle něj se vydává — není to `for` na voucheru). */
const checkRecipient = (v: unknown) => {
  const name = text(v, 80);
  return name.length >= 3 && name.includes(' ') ? name : null;
};

interface DeliveryData {
  delivery: DeliveryMethod;
  surcharge: number;
  recipientName: string | null;
  pickupPoint: PickupPoint | null;
}
type DeliveryField = 'delivery' | 'recipientName' | 'phone' | 'pickupPoint';

const checkDelivery = (
  b: any,
  allowed: readonly DeliveryMethod[],
  packetaEnabled: boolean
): { ok: true; data: DeliveryData; phone: string | null } | { ok: false; field: DeliveryField } => {
  const raw = b.delivery === undefined || b.delivery === null || b.delivery === '' ? 'email' : String(b.delivery);
  if (!isDeliveryMethod(raw) || !allowed.includes(raw)) return { ok: false, field: 'delivery' };
  if (raw !== 'packeta') {
    return { ok: true, data: { delivery: raw, surcharge: DELIVERY_SURCHARGE[raw], recipientName: null, pickupPoint: null }, phone: null };
  }
  if (!packetaEnabled) return { ok: false, field: 'delivery' };
  const recipientName = checkRecipient(b.recipientName);
  if (!recipientName) return { ok: false, field: 'recipientName' };
  const phone = checkPhone(b.phone);
  if (!phone) return { ok: false, field: 'phone' };
  const pickupPoint = checkPickupPoint(b.pickupPoint);
  if (!pickupPoint) return { ok: false, field: 'pickupPoint' };
  return { ok: true, data: { delivery: 'packeta', surcharge: PACKETA_SURCHARGE, recipientName, pickupPoint }, phone };
};

/** Zásilkovna na webu jen s klíčem widgetu (etapa B); bez něj server `packeta` odmítne. */
export const packetaWebEnabled = (env: Record<string, string | undefined>) => Boolean(String(env.PACKETA_API_KEY || '').trim());

export interface CatalogItem {
  /** `castka-1000` | `sluzba-<documentId služby>` — stejné id jako na webu. */
  id: string;
  kind: 'castka' | 'sluzba';
  price: number;
  /** Název služby (voucher na službu) — tiskne se do PDF a ukládá do `voucher.serviceName`. */
  serviceName: string | null;
}

/** Katalog = vouchery na službu ze Strapi (už s cenou) + částky. */
export const buildCatalog = (serviceVouchers: { id: string; name: string; price: number }[] | null | undefined): CatalogItem[] => [
  ...(serviceVouchers ?? []).map((s) => ({ id: s.id, kind: 'sluzba' as const, price: Number(s.price), serviceName: s.name })),
  ...AMOUNT_VOUCHERS.map((a) => ({ id: `castka-${a}`, kind: 'castka' as const, price: a, serviceName: null })),
];

const text = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

export type CheckoutCheck =
  | { ok: true; data: { item: CatalogItem; forName: string; fromName: string; email: string; phone: string | null } & DeliveryData }
  | { ok: false; field: 'voucherId' | 'forName' | 'fromName' | 'email' | 'consent' | DeliveryField };

/**
 * Formulář objednávky z webu. Cenu i doplatek bere z katalogu a konstant, nikdy z prohlížeče.
 * Pořadí chyb = pořadí formuláře. Bez `delivery` (starý web) = e-mail.
 */
export const checkCheckout = (body: any, catalog: CatalogItem[], opts: { packetaEnabled?: boolean } = {}): CheckoutCheck => {
  const b = body && typeof body === 'object' ? body : {};
  const item = catalog.find((i) => i.id === String(b.voucherId ?? ''));
  if (!item || !(item.price > 0)) return { ok: false, field: 'voucherId' };
  const forName = text(b.forName, FOR_NAME_MAX);
  if (forName.length < 2) return { ok: false, field: 'forName' };
  const fromName = text(b.fromName, FROM_NAME_MAX);
  if (fromName.length < 2) return { ok: false, field: 'fromName' };
  const email = String(b.email ?? '').trim();
  if (email.length > EMAIL_MAX || !EMAIL_RE.test(email)) return { ok: false, field: 'email' };
  const d = checkDelivery(b, WEB_DELIVERY_METHODS, Boolean(opts.packetaEnabled));
  // bez strictNullChecks se `ok` jako diskriminant nezúží
  if (d.ok === false) return { ok: false, field: (d as { field: DeliveryField }).field };
  const dd = d as { data: DeliveryData; phone: string | null };
  if (b.consent !== true && b.consent !== 'true') return { ok: false, field: 'consent' };
  const phone = dd.phone ?? (text(b.phone, 30) || null);
  return { ok: true, data: { item, forName, fromName, email, phone, ...dd.data } };
};

// ── s328: prodej voucheru v salonu (admin, platba terminálem / hotově) ──────────────
/** Jméno v salonu smí být delší než na webu — PDF ho zmenší / zalomí do dvou řádků (client voucherPdf). */
export const SALON_NAME_MAX = 40;
export const SALON_PAY_METHODS = { card: 'kartou (terminál)', cash: 'hotově' } as const;
export type SalonPayMethod = keyof typeof SALON_PAY_METHODS;
/** Klíč požadavku z admina — dvojí kliknutí / opakování po chybě nevytvoří druhý voucher. */
export const SALON_REQUEST_RE = /^[A-Za-z0-9_-]{8,64}$/;

export type SalonSaleCheck =
  | {
      ok: true;
      data: {
        item: CatalogItem;
        forName: string;
        fromName: string;
        /** Prázdný jen u `handover` (voucher předán hned, e-maily nejsou potřeba). */
        email: string | null;
        phone: string | null;
        payMethod: SalonPayMethod;
      } & DeliveryData;
    }
  | { ok: false; field: 'requestId' | 'voucherId' | 'forName' | 'fromName' | 'email' | 'payMethod' | DeliveryField };

/**
 * Formulář „Prodej v salonu“. Cena vždy z katalogu (jako web), souhlas s podmínkami se nežádá.
 * s329: čtyři formy — e-mail, tištěný hned (handover), tištěný k vyzvednutí, Zásilkovna (místo
 * zadané ručně). Zásilkovna i v salonu jen se smlouvou = s klíčem (`packetaWebEnabled`), do té doby
 * ji server odmítne (rozhodnutí majitele 08.12: etapa A jen vyzvednutí). E-mail je povinný kromě `handover`.
 */
export const checkSalonSale = (body: any, catalog: CatalogItem[], opts: { packetaEnabled?: boolean } = {}): SalonSaleCheck => {
  const b = body && typeof body === 'object' ? body : {};
  if (!SALON_REQUEST_RE.test(String(b.requestId ?? ''))) return { ok: false, field: 'requestId' };
  const item = catalog.find((i) => i.id === String(b.voucherId ?? ''));
  if (!item || !(item.price > 0)) return { ok: false, field: 'voucherId' };
  const forName = text(b.forName, SALON_NAME_MAX);
  if (forName.length < 2) return { ok: false, field: 'forName' };
  const fromName = text(b.fromName, SALON_NAME_MAX);
  if (fromName.length < 2) return { ok: false, field: 'fromName' };
  const d = checkDelivery(b, DELIVERY_METHODS, Boolean(opts.packetaEnabled));
  // bez strictNullChecks se `ok` jako diskriminant nezúží
  if (d.ok === false) return { ok: false, field: (d as { field: DeliveryField }).field };
  const dd = d as { data: DeliveryData; phone: string | null };
  const email = String(b.email ?? '').trim();
  const emailOptional = dd.data.delivery === 'handover' && email === '';
  // jen ASCII: adresu s diakritikou Resend odmítne (s326) — a voucher by už existoval bez e-mailu
  if (!emailOptional && (email.length > EMAIL_MAX || !EMAIL_RE.test(email) || !/^[!-~]+$/.test(email))) {
    return { ok: false, field: 'email' };
  }
  const payMethod = String(b.payMethod ?? '');
  if (!Object.prototype.hasOwnProperty.call(SALON_PAY_METHODS, payMethod)) return { ok: false, field: 'payMethod' };
  const phone = dd.phone ?? (text(b.phone, 30) || null);
  return {
    ok: true,
    data: { item, forName, fromName, email: email || null, phone, payMethod: payMethod as SalonPayMethod, ...dd.data },
  };
};

export interface ComgateConfig {
  merchant: string;
  secret: string;
  test: boolean;
  apiUrl: string;
}

/** Env → konfigurace; bez merchant/secret = platby vypnuté (null). */
export const comgateConfig = (env: Record<string, string | undefined>): ComgateConfig | null => {
  const merchant = String(env.COMGATE_MERCHANT || '').trim();
  const secret = String(env.COMGATE_SECRET || '').trim();
  if (!merchant || !secret) return null;
  return {
    merchant,
    secret,
    // Bezpečné výchozí: dokud není COMGATE_TEST=false výslovně, jsou platby testovací.
    test: String(env.COMGATE_TEST ?? 'true').trim().toLowerCase() !== 'false',
    apiUrl: String(env.COMGATE_API_URL || 'https://payments.comgate.cz').replace(/\/+$/, ''),
  };
};

export const basicAuth = (cfg: Pick<ComgateConfig, 'merchant' | 'secret'>) =>
  `Basic ${Buffer.from(`${cfg.merchant}:${cfg.secret}`).toString('base64')}`;

/** Tělo POST /v2.0/payment.json. `returnUrl` = stránka výsledku s naším tokenem. `amount` = `chargedOf` (s329). */
export const createPaymentBody = (p: {
  cfg: ComgateConfig;
  /** Kč k zaplacení = nominál + doplatek za tištěný voucher. */
  amount: number;
  idVoucher: string;
  catalogId: string;
  email: string;
  fullName: string;
  returnUrl: string;
  /** s329: tištěný voucher (vyzvednutí / Zásilkovna) — fyzické doručení. */
  physical?: boolean;
}) => ({
  price: Math.round(p.amount * 100),
  curr: 'CZK',
  label: PAYMENT_LABEL,
  refId: p.idVoucher,
  method: 'ALL',
  email: p.email,
  fullName: p.fullName,
  test: p.cfg.test,
  country: 'CZ',
  lang: 'cs',
  expirationTime: `${PAYMENT_EXPIRATION_HOURS}h`,
  delivery: p.physical ? 'PICKUP' : 'ELECTRONIC_DELIVERY',
  category: 'OTHER',
  name: p.catalogId.slice(0, 64),
  url_paid: p.returnUrl,
  url_cancelled: p.returnUrl,
  url_pending: p.returnUrl,
});

/** Odpověď na založení platby → {transId, redirect} nebo null. Adresa jen https (nebo na `apiUrl` — stend). */
export const parseCreateResponse = (res: any, apiUrl = ''): { transId: string; redirect: string } | null => {
  if (!res || Number(res.code) !== 0) return null;
  const transId = String(res.transId || '').trim();
  const redirect = String(res.redirect || '').trim();
  const allowed = /^https:\/\//.test(redirect) || (apiUrl !== '' && redirect.startsWith(`${apiUrl}/`));
  if (!transId || !allowed) return null;
  return { transId, redirect };
};

export interface StoredPayment {
  transId: string;
  idVoucher: string;
  /** Nominál voucheru. */
  price: number;
  /** s329: doplatek za tištěný voucher (Kč); v Comgate je price + surcharge. */
  surcharge?: number | null;
  /** Ne `status`: ve Strapi 5 je to vyhrazené jméno stavu dokumentu a panel pole neukáže. */
  paymentStatus: PaymentStatus;
  test: boolean;
}

export type StatusVerdict =
  | { action: 'paid'; method: string | null }
  | { action: 'cancelled'; reason: string | null }
  | { action: 'pending' }
  | { action: 'mismatch'; reason: string };

/**
 * Odpověď Comgate na dotaz stavu → co udělat. Push samotnému se nevěří: rozhoduje
 * jen tato odpověď a musí sedět transakce, refId, částka, měna i testovací režim.
 */
export const statusVerdict = (res: any, payment: StoredPayment): StatusVerdict => {
  if (!res || Number(res.code) !== 0) return { action: 'mismatch', reason: `code ${res?.code ?? '?'}` };
  if (String(res.transId) !== payment.transId) return { action: 'mismatch', reason: 'transId' };
  if (String(res.refId) !== payment.idVoucher) return { action: 'mismatch', reason: 'refId' };
  if (String(res.curr) !== 'CZK') return { action: 'mismatch', reason: 'curr' };
  if (Number(res.price) !== Math.round(chargedOf(payment) * 100)) return { action: 'mismatch', reason: 'price' };
  const resTest = res.test === true || String(res.test) === 'true';
  if (resTest !== payment.test) return { action: 'mismatch', reason: 'test' };
  const status = String(res.status || '').toUpperCase();
  if (status === 'PAID') return { action: 'paid', method: res.method ? String(res.method) : null };
  if (status === 'CANCELLED') return { action: 'cancelled', reason: res.paymentErrorReason ? String(res.paymentErrorReason) : null };
  // PENDING; AUTHORIZED nepoužíváme (bez předautorizace) — čeká se dál
  return { action: 'pending' };
};

/**
 * Přechod stavu u nás. `paid` vyhrává i nad naším `cancelled` (pozdní platba po
 * vypršení — peníze odešly, voucher platí). `refunded` je konečný.
 */
export const nextStatus = (current: PaymentStatus, verdict: StatusVerdict): PaymentStatus | null => {
  if (current === 'refunded' || current === 'paid') return null;
  if (verdict.action === 'paid') return 'paid';
  if (verdict.action === 'cancelled' && current === 'pending') return 'cancelled';
  return null;
};

/** Stav, ze kterého je přechod povolen (podmínka podmíněného UPDATE). */
export const fromStatusesFor = (to: PaymentStatus): PaymentStatus[] =>
  to === 'paid' ? ['pending', 'cancelled'] : to === 'cancelled' ? ['pending'] : to === 'refunded' ? ['paid'] : [];

const safeEqual = (a: string, b: string) => {
  const A = Buffer.from(a);
  const B = Buffer.from(b);
  if (A.length !== B.length) return false;
  let diff = 0;
  for (let i = 0; i < A.length; i++) diff |= A[i] ^ B[i];
  return diff === 0;
};

/** Push od Comgate: náš merchant + náš secret (porovnání v konstantním čase) + transId. */
export const checkPush = (body: any, cfg: ComgateConfig): { ok: true; transId: string } | { ok: false; reason: string } => {
  const b = body && typeof body === 'object' ? body : {};
  if (String(b.merchant ?? '') !== cfg.merchant) return { ok: false, reason: 'merchant' };
  if (!safeEqual(String(b.secret ?? ''), cfg.secret)) return { ok: false, reason: 'secret' };
  const transId = String(b.transId ?? '').trim();
  if (!transId || transId.length > 64) return { ok: false, reason: 'transId' };
  return { ok: true, transId };
};

/** Vypršelá neuhrazená objednávka (cron): pending a starší než 24 h + 15 min rezerva. */
export const isExpired = (payment: { paymentStatus: PaymentStatus; createdAt: string | Date }, now: Date) =>
  payment.paymentStatus === 'pending' &&
  now.getTime() - new Date(payment.createdAt).getTime() > PAYMENT_EXPIRATION_HOURS * 3600_000 + 15 * 60_000;

/** Vrácení peněz z adminu: jen zaplacená platba a voucher ještě nevyužitý. */
export const refundBlock = (payment: { paymentStatus: PaymentStatus }, voucher: { dateRealized?: string | null } | null) => {
  if (payment.paymentStatus === 'refunded') return 'already_refunded';
  if (payment.paymentStatus !== 'paid') return 'not_paid';
  if (voucher?.dateRealized) return 'voucher_used';
  return null;
};

/**
 * s329: kolik vrátit. Do odeslání (Zásilkovna) / vydání (vyzvednutí) celou platbu; potom jen
 * nominál — doplatek za tisk a dopravu propadá (rozhodnutí majitele 08.12.2026).
 */
export const SURCHARGE_KEPT_FROM: FulfillmentStatus[] = ['shipped', 'done'];
export const refundAmountFor = (
  payment: { price: number; surcharge?: number | null },
  voucher: { fulfillmentStatus?: string | null } | null
) => {
  const surcharge = Number(payment.surcharge) || 0;
  const keep = surcharge > 0 && SURCHARGE_KEPT_FROM.includes(voucher?.fulfillmentStatus as FulfillmentStatus);
  return { amount: Number(payment.price) + (keep ? 0 : surcharge), surchargeKept: keep ? surcharge : 0 };
};

/**
 * Tělo POST /v2.0/refund.json. Comgate bere i částečnou refundaci (amount < platba;
 * apidoc.comgate.cz/api/rest, ověřeno 08.12.2026). Bez `amount` = celá platba.
 */
export const refundBody = (payment: StoredPayment, amountKc = chargedOf(payment)) => ({
  transId: payment.transId,
  amount: Math.round(amountKc * 100),
  test: payment.test,
  refId: payment.idVoucher,
});

/** Poslední den platnosti „YYYY-MM-DD“ — 6 měsíců od dne platby (stejně jako PDF na webu). */
export const VOUCHER_VALID_MONTHS = 6;
export const voucherValidUntilYmd = (ymd: string) => {
  const [y, m, d] = ymd.slice(0, 10).split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + VOUCHER_VALID_MONTHS, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  const day = Math.min(d, lastDay);
  return `${target.getUTCFullYear()}-${String(target.getUTCMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
};
/** Totéž pro e-mail a hlášky: „dd.MM.yyyy“. */
export const validUntilOf = (ymd: string) => voucherValidUntilYmd(ymd).split('-').reverse().join('.');

const escTg = (v: unknown) =>
  String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const kcTg = (n: number) => `${n.toLocaleString('cs-CZ')} Kč`;

/** s329: řádek o formě voucheru do Telegramu (u e-mailu žádný — jako dřív). */
const deliveryTelegram = (p: { deliveryMethod?: string | null; surcharge?: number | null; pickupPoint?: any; recipientName?: string | null }) => {
  if (!isPaperDelivery(p.deliveryMethod)) return [];
  const d = p.deliveryMethod as DeliveryMethod;
  const head = `${d === 'packeta' ? '📦' : '📮'} <b>${DELIVERY_LABEL[d]}</b> (+${kcTg(Number(p.surcharge) || 0)})`;
  const point = d === 'packeta' ? [`📍 ${escTg(pickupPointLine(p.pickupPoint))} · pro ${escTg(p.recipientName || '—')}`] : [];
  const todo = d === 'handover' ? [] : ['➡️ Vouchery → Tištěné vouchery – k vyřízení'];
  return [head, ...point, ...todo];
};

/** Zpráva do Telegramu salonu po zaplacení. Jména píše zákazník, proto se escapují (parse_mode HTML). */
export const voucherPaidTelegram = (
  p: {
    idVoucher: string;
    price: number;
    serviceName?: string | null;
    buyerName?: string | null;
    forName?: string | null;
    test?: boolean;
    deliveryMethod?: string | null;
    surcharge?: number | null;
    pickupPoint?: any;
    recipientName?: string | null;
  },
  validUntil: string,
  /** s328: prodáno v salonu — kdo prodal a jak se platilo (jinak platba kartou na webu). */
  salon?: { by: string; payMethod: SalonPayMethod }
) =>
  [
    salon ? '🎁 <b>Voucher prodán v salonu</b>' : `🎁 <b>Nový voucher zaplacen</b>${p.test ? ' · 🧪 TEST' : ''}`,
    `${salon?.payMethod === 'cash' ? '💵' : '💳'} <b>${kcTg(Number(p.price))}</b>${
      Number(p.surcharge) > 0 ? ` + ${kcTg(Number(p.surcharge))} doplatek` : ''
    } · ${p.serviceName ? escTg(p.serviceName) : 'voucher na částku'}`,
    `👤 ${escTg(p.buyerName || '—')} → ${escTg(p.forName || '—')}`,
    `🎟 № ${escTg(p.idVoucher)} · platí do ${escTg(validUntil)}`,
    ...deliveryTelegram(p),
    ...(salon ? [`🏪 ${SALON_PAY_METHODS[salon.payMethod]} · prodal(a) ${escTg(salon.by)}`] : []),
  ].join('\n');

/**
 * Co vidí stránka výsledku (bez osobních údajů kromě zamaskovaného e-mailu).
 * `price` = zaplaceno celkem (i s doplatkem — hodnota konverze), `delivery` — jiný text u tištěného.
 */
export const publicStatus = (
  p: { paymentStatus: PaymentStatus; price: number; surcharge?: number | null; catalogId: string; deliveryMethod?: string | null },
  maskedEmail: string
) => ({
  status: p.paymentStatus,
  price: chargedOf(p),
  voucherId: p.catalogId,
  email: p.paymentStatus === 'paid' ? maskedEmail : null,
  delivery: isDeliveryMethod(p.deliveryMethod) ? p.deliveryMethod : 'email',
});

// ── s329: fronta tištěných voucherů ─────────────────────────────────────────────────
// new → printed → ready (vyzvednutí) / shipped (Zásilkovna) → done; cancelled při vrácení peněz.
// Stav se nastaví na `new` až po zaplacení (web: settle → paid; salon: hned). Handover = rovnou done.
export const FULFILLMENT_STATUSES = ['new', 'printed', 'ready', 'shipped', 'done', 'cancelled'] as const;
export type FulfillmentStatus = (typeof FULFILLMENT_STATUSES)[number];
export const FULFILLMENT_ACTIONS = ['printed', 'ready', 'shipped', 'done'] as const;
export type FulfillmentAction = (typeof FULFILLMENT_ACTIONS)[number];
export const isFulfillmentAction = (v: unknown): v is FulfillmentAction =>
  (FULFILLMENT_ACTIONS as readonly string[]).includes(String(v));
/** Otevřené zakázky (blok v adminu, „Сегодня“, souhrn). */
export const FULFILLMENT_OPEN: FulfillmentStatus[] = ['new', 'printed', 'ready', 'shipped'];

/**
 * Ze kterých stavů je krok povolen (podmínka podmíněného UPDATE — dvojí kliknutí = jeden přechod).
 * Prázdné pole = krok pro tuto formu neexistuje.
 */
export const fulfillmentFrom = (action: FulfillmentAction, delivery: unknown): FulfillmentStatus[] => {
  if (delivery === 'pickup') {
    if (action === 'printed') return ['new'];
    if (action === 'ready') return ['new', 'printed'];
    if (action === 'done') return ['new', 'printed', 'ready'];
  }
  if (delivery === 'packeta') {
    if (action === 'printed') return ['new'];
    if (action === 'shipped') return ['new', 'printed'];
    if (action === 'done') return ['shipped'];
  }
  return [];
};

/** Který e-mail krok posílá (jednou; chyba stav nevrací zpět). */
export const FULFILLMENT_MAIL: Partial<Record<FulfillmentAction, 'ready' | 'shipped'>> = { ready: 'ready', shipped: 'shipped' };
export type FulfillmentMailKind = 'paid' | 'ready' | 'shipped';

/** Číslo zásilky Zásilkovny („Z 123 4567 890“): mezery a pomlčky pryč, velká písmena. */
export const normalizeTracking = (v: unknown) => {
  const t = String(v ?? '').replace(/[\s-]+/g, '').toUpperCase();
  return /^[A-Z0-9]{6,20}$/.test(t) ? t : null;
};
/** Sledování zásilky (docs.packeta.com/docs/packet-tracking/tracking: /<jazyk>/?id=<číslo>). */
export const trackingUrl = (tracking: string) => `https://tracking.packeta.com/cs/?id=${encodeURIComponent(tracking)}`;

/** Pracovní dny (po–pá) od zaplacení do dneška — souhrn hlásí zakázky starší 1 pracovního dne. */
export const businessDaysSince = (fromYmd: string, todayYmd: string) => {
  const [fy, fm, fd] = String(fromYmd).slice(0, 10).split('-').map(Number);
  const [ty, tm, td] = String(todayYmd).slice(0, 10).split('-').map(Number);
  const end = Date.UTC(ty, tm - 1, td);
  let n = 0;
  for (let t = Date.UTC(fy, fm - 1, fd) + 86400_000; t <= end && n < 400; t += 86400_000) {
    const wd = new Date(t).getUTCDay();
    if (wd !== 0 && wd !== 6) n++;
  }
  return n;
};
