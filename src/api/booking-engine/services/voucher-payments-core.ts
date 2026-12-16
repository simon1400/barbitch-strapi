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

// ── s329 / s331: tištěný voucher (PAPER_VOUCHER_PROMPT.md, PAPER_VOUCHER_V2_PROMPT.md) ──────────
// Forma (e-mail | tištěný) a doprava tištěného jsou dvě volby. Doplatek = tisk + doprava; nominál
// (`sum`, `price`) se nemění nikdy: doplatek je zvláštní pole a zvláštní výnos.
// Ceny = tarify 12/2026 — musí sedět s client/src/lib/vouchers.ts (hlídá test). Server počítá sám.
/** Tisk na růžový papír a obálka DL. */
export const PAPER_FEE = 30;
/** Doprava tištěného voucheru. s331: AlzaBox (odeslání přes Alzu, 54 Kč) místo Zásilkovny — rozhodnutí majitele 09.12.2026. */
export const DELIVERY_FEE = {
  pickup: 0,
  handover: 0,
  post: 36,
  post_registered: 88,
  alzabox: 54,
} as const;
export const VOUCHER_FORMS = ['email', 'paper'] as const;
export type VoucherForm = (typeof VOUCHER_FORMS)[number];
/**
 * `deliveryMethod` voucheru: `email` = forma e-mail; ostatní = tištěný + způsob předání.
 * Etapa A: pickup | handover (stejné hodnoty platí dál), s331: + post | post_registered | alzabox (Zásilkovna zrušena).
 */
export const DELIVERY_METHODS = ['email', 'pickup', 'post', 'post_registered', 'alzabox', 'handover'] as const;
export type DeliveryMethod = (typeof DELIVERY_METHODS)[number];
export type PaperDelivery = Exclude<DeliveryMethod, 'email'>;
/** Doprava tištěného na webu (handover = „předáno hned“ existuje jen v salonu). */
export const WEB_DELIVERY_METHODS: PaperDelivery[] = ['pickup', 'post', 'post_registered', 'alzabox'];
export const SALON_DELIVERY_METHODS: PaperDelivery[] = ['handover', 'pickup', 'post', 'post_registered', 'alzabox'];
/** Česká pošta — adresa povinná. */
export const POSTAL_DELIVERY: PaperDelivery[] = ['post', 'post_registered'];
/** Odesílané (krok „Odesláno“): pošta i AlzaBox. */
export const SHIPPED_DELIVERY: PaperDelivery[] = ['post', 'post_registered', 'alzabox'];
/** Číslo zásilky povinné u „Odesláno“ (obyčejné psaní žádné nemá; u AlzaBoxu nepovinné — kód pošle Alza příjemci sama). */
export const TRACKED_DELIVERY: PaperDelivery[] = ['post_registered'];
export const DELIVERY_SURCHARGE: Record<DeliveryMethod, number> = {
  email: 0,
  pickup: PAPER_FEE + DELIVERY_FEE.pickup,
  post: PAPER_FEE + DELIVERY_FEE.post,
  post_registered: PAPER_FEE + DELIVERY_FEE.post_registered,
  alzabox: PAPER_FEE + DELIVERY_FEE.alzabox,
  handover: PAPER_FEE + DELIVERY_FEE.handover,
};
export const DELIVERY_LABEL: Record<DeliveryMethod, string> = {
  email: 'e-mailem (PDF)',
  pickup: 'tištěný · vyzvednutí v salonu',
  post: 'tištěný · Česká pošta, obyčejné psaní',
  post_registered: 'tištěný · Česká pošta, doporučeně',
  alzabox: 'tištěný · AlzaBox',
  handover: 'tištěný · předán hned v salonu',
};
export const isDeliveryMethod = (v: unknown): v is DeliveryMethod =>
  (DELIVERY_METHODS as readonly string[]).includes(String(v));
/** Tištěný voucher — PDF e-mailem nedostane nikdy (invariant 3). Prázdné = staré vouchery = e-mail. */
export const isPaperDelivery = (v: unknown) => isDeliveryMethod(v) && v !== 'email';
export const isPostal = (v: unknown) => (POSTAL_DELIVERY as string[]).includes(String(v));
/** Částka platby = nominál + doplatek (to jde do Comgate a to se ověřuje). */
export const chargedOf = (p: { price: number; surcharge?: number | null }) => Number(p.price) + (Number(p.surcharge) || 0);

/**
 * Rozpad doplatku na tisk a dopravu. Nové vouchery mají `paperFee`/`deliveryFee` uložené; zakázky
 * etapy A (jen `surcharge`) se čtou tak, že prvních 30 Kč je tisk a zbytek doprava.
 */
export const surchargeSplit = (v: {
  deliveryMethod?: string | null;
  surcharge?: number | null;
  paperFee?: number | null;
  deliveryFee?: number | null;
}) => {
  const surcharge = Number(v.surcharge) || 0;
  if (v.paperFee !== null && v.paperFee !== undefined) {
    return { paperFee: Number(v.paperFee) || 0, deliveryFee: Number(v.deliveryFee) || 0 };
  }
  if (!isPaperDelivery(v.deliveryMethod) || surcharge <= 0) return { paperFee: 0, deliveryFee: 0 };
  const paperFee = Math.min(PAPER_FEE, surcharge);
  return { paperFee, deliveryFee: surcharge - paperFee };
};

/** s331: AlzaBox — název nebo adresa boxu, jak ho zákazník našel na mapě alza.cz/alzabox (widget Alza nemá). */
export interface PickupPoint {
  name: string;
  street?: string;
  city?: string;
  zip?: string;
}

export const checkPickupPoint = (v: any): PickupPoint | null => {
  if (!v || typeof v !== 'object') return null;
  const name = text(v.name, 120);
  return name.length >= 3 ? { name } : null;
};

/** Jedním řádkem do e-mailu, Telegramu a adminu. */
export const pickupPointLine = (p: Partial<PickupPoint> | null | undefined) =>
  p ? [p.name, p.street, [p.zip, p.city].filter(Boolean).join(' ')].map((x) => String(x || '').trim()).filter(Boolean).join(', ') : '';

export interface PostalAddress {
  street: string;
  city: string;
  /** „602 00“ */
  zip: string;
}
/** PSČ: 5 číslic (mezera libovolně) → „602 00“; jinak null. */
export const normalizeZip = (v: unknown) => {
  const d = String(v ?? '').replace(/\s+/g, '');
  return /^\d{5}$/.test(d) ? `${d.slice(0, 3)} ${d.slice(3)}` : null;
};
/** Adresa adresáta jedním řádkem (Telegram, admin, e-mail). */
export const addressLine = (a: { addressStreet?: string | null; addressCity?: string | null; addressZip?: string | null } | null | undefined) =>
  a ? [a.addressStreet, [a.addressZip, a.addressCity].filter(Boolean).join(' ')].map((x) => String(x || '').trim()).filter(Boolean).join(', ') : '';

/** Telefon příjemce pro AlzaBox (Alza na něj pošle kód k vyzvednutí): aspoň 9 číslic. */
const checkPhone = (v: unknown) => {
  const phone = text(v, 30);
  return phone.replace(/\D/g, '').length >= 9 ? phone : null;
};
/** Jméno a příjmení adresáta / příjemce (podle něj se doručuje / vydává — není to `for` na voucheru). */
const checkRecipient = (v: unknown) => {
  const name = text(v, 80);
  return name.length >= 3 && name.includes(' ') ? name : null;
};

interface DeliveryData {
  form: VoucherForm;
  delivery: DeliveryMethod;
  /** Celý doplatek = paperFee + deliveryFee. */
  surcharge: number;
  paperFee: number;
  deliveryFee: number;
  recipientName: string | null;
  pickupPoint: PickupPoint | null;
  address: PostalAddress | null;
}
type DeliveryField =
  | 'form'
  | 'delivery'
  | 'recipientName'
  | 'addressStreet'
  | 'addressCity'
  | 'addressZip'
  | 'phone'
  | 'pickupPoint';

const emptyStr = (v: unknown) => v === undefined || v === null || String(v).trim() === '';

/**
 * Forma + doprava z formuláře. `form` chybí (web etapy A, starý admin) → podle `delivery`:
 * prázdné / `email` = e-mail, jinak tištěný. S `form: 'email'` nesmí přijít doprava.
 */
const checkDelivery = (
  b: any,
  allowed: readonly PaperDelivery[],
): { ok: true; data: DeliveryData; phone: string | null } | { ok: false; field: DeliveryField } => {
  let delivery: string;
  if (emptyStr(b.form)) {
    delivery = emptyStr(b.delivery) ? 'email' : String(b.delivery);
  } else if (b.form === 'email') {
    if (!emptyStr(b.delivery) && b.delivery !== 'email') return { ok: false, field: 'delivery' };
    delivery = 'email';
  } else if (b.form === 'paper') {
    delivery = String(b.delivery ?? '');
    if (delivery === 'email') return { ok: false, field: 'delivery' };
  } else {
    return { ok: false, field: 'form' };
  }
  const none = { recipientName: null, pickupPoint: null, address: null };
  if (delivery === 'email') {
    return { ok: true, data: { form: 'email', delivery: 'email', surcharge: 0, paperFee: 0, deliveryFee: 0, ...none }, phone: null };
  }
  if (!isDeliveryMethod(delivery) || !(allowed as string[]).includes(delivery)) return { ok: false, field: 'delivery' };
  const d = delivery as PaperDelivery;
  const fees = { form: 'paper' as const, delivery: d, surcharge: DELIVERY_SURCHARGE[d], paperFee: PAPER_FEE, deliveryFee: DELIVERY_FEE[d] };

  if (d === 'alzabox') {
    const phone = checkPhone(b.phone);
    if (!phone) return { ok: false, field: 'phone' };
    const pickupPoint = checkPickupPoint(b.pickupPoint);
    if (!pickupPoint) return { ok: false, field: 'pickupPoint' };
    const recipientName = checkRecipient(b.recipientName);
    if (!recipientName) return { ok: false, field: 'recipientName' };
    return { ok: true, data: { ...fees, ...none, recipientName, pickupPoint }, phone };
  }
  if (isPostal(d)) {
    const recipientName = checkRecipient(b.recipientName);
    if (!recipientName) return { ok: false, field: 'recipientName' };
    const street = text(b.addressStreet, 120);
    // „Ulice a číslo popisné“ — i obec bez ulic má číslo („Lhota 12“)
    if (street.length < 3 || !/\d/.test(street)) return { ok: false, field: 'addressStreet' };
    const city = text(b.addressCity, 60);
    if (city.length < 2) return { ok: false, field: 'addressCity' };
    const zip = normalizeZip(b.addressZip);
    if (!zip) return { ok: false, field: 'addressZip' };
    return { ok: true, data: { ...fees, ...none, recipientName, address: { street, city, zip } }, phone: null };
  }
  return { ok: true, data: { ...fees, ...none }, phone: null };
};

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
  | { ok: true; data: { item: CatalogItem; forName: string; email: string; phone: string | null } & DeliveryData }
  | { ok: false; field: 'voucherId' | 'forName' | 'email' | 'consent' | DeliveryField };

/**
 * Formulář objednávky z webu. Cenu i doplatek bere z katalogu a konstant, nikdy z prohlížeče.
 * Pořadí chyb = pořadí formuláře. Bez `form` a `delivery` (starý web) = e-mail.
 * s331: pole „Od koho“ na webu není — `fromName` se ignoruje (kupujícího zná jen e-mail).
 */
export const checkCheckout = (body: any, catalog: CatalogItem[]): CheckoutCheck => {
  const b = body && typeof body === 'object' ? body : {};
  const item = catalog.find((i) => i.id === String(b.voucherId ?? ''));
  if (!item || !(item.price > 0)) return { ok: false, field: 'voucherId' };
  const forName = text(b.forName, FOR_NAME_MAX);
  if (forName.length < 2) return { ok: false, field: 'forName' };
  const email = String(b.email ?? '').trim();
  if (email.length > EMAIL_MAX || !EMAIL_RE.test(email)) return { ok: false, field: 'email' };
  const d = checkDelivery(b, WEB_DELIVERY_METHODS);
  // bez strictNullChecks se `ok` jako diskriminant nezúží
  if (d.ok === false) return { ok: false, field: (d as { field: DeliveryField }).field };
  const dd = d as { data: DeliveryData; phone: string | null };
  if (b.consent !== true && b.consent !== 'true') return { ok: false, field: 'consent' };
  const phone = dd.phone ?? (text(b.phone, 30) || null);
  return { ok: true, data: { item, forName, email, phone, ...dd.data } };
};

/**
 * Jméno kupujícího pro `voucher.name` (povinné pole) a výpisy: zadané jméno (salon), jinak adresát
 * zásilky, jinak e-mail. Do oslovení v e-mailu jde jen skutečné jméno — viz `greetingName`.
 */
export const buyerNameFor = (p: { fromName?: string | null; recipientName?: string | null; email?: string | null }) =>
  String(p.fromName || '').trim() || String(p.recipientName || '').trim() || String(p.email || '').trim() || '—';
/**
 * Oslovení v e-mailu: jen jméno kupujícího — ne e-mail, pomlčka ani adresát zásilky (ten bývá
 * obdarovaná). Jinak prázdné = neutrální pozdrav.
 */
export const greetingName = (name: unknown, recipientName?: unknown) => {
  const n = String(name ?? '').trim();
  if (!n || n === '—' || n.includes('@')) return '';
  return n === String(recipientName ?? '').trim() ? '' : n;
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
        /** s331: nepovinné — prázdné = '' */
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
 * s331: forma (e-mail | tištěný), u tištěného doprava — předán hned (handover), vyzvedne později,
 * pošta obyčejně / doporučeně (adresa), AlzaBox (název / adresa boxu).
 * E-mail je povinný kromě `handover`; kupující nepovinný.
 */
export const checkSalonSale = (body: any, catalog: CatalogItem[]): SalonSaleCheck => {
  const b = body && typeof body === 'object' ? body : {};
  if (!SALON_REQUEST_RE.test(String(b.requestId ?? ''))) return { ok: false, field: 'requestId' };
  const item = catalog.find((i) => i.id === String(b.voucherId ?? ''));
  if (!item || !(item.price > 0)) return { ok: false, field: 'voucherId' };
  const forName = text(b.forName, SALON_NAME_MAX);
  if (forName.length < 2) return { ok: false, field: 'forName' };
  // s331: kupující nepovinný; když je vyplněný, tak aspoň 2 znaky
  const fromName = text(b.fromName, SALON_NAME_MAX);
  if (fromName.length === 1) return { ok: false, field: 'fromName' };
  const d = checkDelivery(b, SALON_DELIVERY_METHODS);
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
  /** s329: tištěný voucher (vyzvednutí / pošta / AlzaBox) — fyzické doručení. */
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
 * s329: kolik vrátit. Do odeslání (pošta, AlzaBox) / vydání (vyzvednutí) celou platbu; potom jen
 * nominál — doplatek za tisk a dopravu propadá (rozhodnutí majitele 08.12.2026, s331 i pro poštu).
 */
export const SURCHARGE_KEPT_FROM: FulfillmentStatus[] = ['shipped', 'done'];
export const refundAmountFor = (
  payment: { price: number; surcharge?: number | null },
  /** `shippedAt` — dopis už jednou odešel (i když se po „Odeslat znovu“ zakázka vrátila do „vytištěno“) */
  voucher: { fulfillmentStatus?: string | null; shippedAt?: string | Date | null } | null
) => {
  const surcharge = Number(payment.surcharge) || 0;
  const keep =
    surcharge > 0 && (SURCHARGE_KEPT_FROM.includes(voucher?.fulfillmentStatus as FulfillmentStatus) || Boolean(voucher?.shippedAt));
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

/** s329/s331: řádky o formě voucheru do Telegramu (u e-mailu žádné — jako dřív). */
const deliveryTelegram = (p: {
  deliveryMethod?: string | null;
  surcharge?: number | null;
  paperFee?: number | null;
  deliveryFee?: number | null;
  pickupPoint?: any;
  recipientName?: string | null;
  addressStreet?: string | null;
  addressCity?: string | null;
  addressZip?: string | null;
}) => {
  if (!isPaperDelivery(p.deliveryMethod)) return [];
  const d = p.deliveryMethod as DeliveryMethod;
  const { paperFee, deliveryFee } = surchargeSplit(p);
  const fees = `tisk +${kcTg(paperFee)}${deliveryFee ? ` · doprava +${kcTg(deliveryFee)}` : ''}`;
  const head = `${d === 'alzabox' ? '📦' : isPostal(d) ? '✉️' : '📮'} <b>${DELIVERY_LABEL[d]}</b> (${fees})`;
  const where =
    d === 'alzabox'
      ? [`📍 ${escTg(pickupPointLine(p.pickupPoint))} · pro ${escTg(p.recipientName || '—')}`]
      : isPostal(d)
        ? [`📍 ${escTg(p.recipientName || '—')}, ${escTg(addressLine(p) || '—')}`]
        : [];
  const todo = d === 'handover' ? [] : ['➡️ Vouchery → Tištěné vouchery – k vyřízení'];
  return [head, ...where, ...todo];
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
    paperFee?: number | null;
    deliveryFee?: number | null;
    pickupPoint?: any;
    recipientName?: string | null;
    addressStreet?: string | null;
    addressCity?: string | null;
    addressZip?: string | null;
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
    `👤 ${p.buyerName ? `${escTg(p.buyerName)} → ` : 'pro '}${escTg(p.forName || '—')}`,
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

// ── s329/s331: fronta tištěných voucherů ────────────────────────────────────────────
// new → printed → ready (vyzvednutí) / shipped (pošta, AlzaBox) → done; cancelled při vrácení peněz.
// Stav se nastaví na `new` až po zaplacení (web: settle → paid; salon: hned). Handover = rovnou done.
// s331: obyčejné psaní, které nedorazilo: „Odeslat znovu“ (resend) vrátí zakázku do `printed`.
export const FULFILLMENT_STATUSES = ['new', 'printed', 'ready', 'shipped', 'done', 'cancelled'] as const;
export type FulfillmentStatus = (typeof FULFILLMENT_STATUSES)[number];
export const FULFILLMENT_ACTIONS = ['printed', 'ready', 'shipped', 'done', 'resend'] as const;
export type FulfillmentAction = (typeof FULFILLMENT_ACTIONS)[number];
export const isFulfillmentAction = (v: unknown): v is FulfillmentAction =>
  (FULFILLMENT_ACTIONS as readonly string[]).includes(String(v));
/** Otevřené zakázky (blok v adminu, „Сегодня“, souhrn). */
export const FULFILLMENT_OPEN: FulfillmentStatus[] = ['new', 'printed', 'ready', 'shipped'];
/** Stav po kroku (resend = zpět k odeslání). */
export const FULFILLMENT_TARGET: Record<FulfillmentAction, FulfillmentStatus> = {
  printed: 'printed',
  ready: 'ready',
  shipped: 'shipped',
  done: 'done',
  resend: 'printed',
};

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
  if ((SHIPPED_DELIVERY as string[]).includes(String(delivery))) {
    if (action === 'printed') return ['new'];
    if (action === 'shipped') return ['new', 'printed'];
    if (action === 'done') return ['shipped'];
    // jen obyčejné psaní (bez sledování): „nedorazilo“ → pošleme znovu zdarma
    if (action === 'resend' && delivery === 'post') return ['shipped', 'done'];
  }
  return [];
};

/** Který e-mail krok posílá (jednou; chyba stav nevrací zpět). */
export const FULFILLMENT_MAIL: Partial<Record<FulfillmentAction, 'ready' | 'shipped'>> = { ready: 'ready', shipped: 'shipped' };
export type FulfillmentMailKind = 'paid' | 'ready' | 'shipped';

/**
 * Číslo zásilky: mezery a pomlčky pryč, velká písmena. Česká pošta (doporučené psaní) — podací číslo
 * „RR123456789CZ“ (2 písmena, 9–10 číslic, 1–2 písmena); AlzaBox — číslo z aplikace Alza (nepovinné).
 * Obyčejné psaní číslo nemá (null bez chyby řeší volající).
 */
export const normalizeTracking = (v: unknown, delivery: unknown = 'alzabox') => {
  const t = String(v ?? '').replace(/[\s-]+/g, '').toUpperCase();
  if (delivery === 'post_registered') return /^[A-Z]{2}\d{9,10}[A-Z]{1,2}$/.test(t) ? t : null;
  return /^[A-Z0-9]{6,20}$/.test(t) ? t : null;
};
/**
 * Sledování zásilky. Česká pošta: postaonline.cz/trackandtrace (ověřeno 09.12.2026 — parametr parcelNumbers).
 * AlzaBox: veřejný odkaz na sledování nemáme — kód k vyzvednutí posílá příjemci Alza (SMS / e-mail).
 */
export const trackingUrl = (tracking: string, delivery: unknown = 'post_registered') =>
  delivery === 'post_registered'
    ? `https://www.postaonline.cz/trackandtrace/-/zasilka/cislo?parcelNumbers=${encodeURIComponent(tracking)}`
    : null;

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

/**
 * s345: задача администраторке «распечатать и упаковать» по оплаченному бумажному ваучеру
 * (voucher-fulfillment.createPrintTask). `duty` — имя из графика, если задача ушла всем.
 */
export const printTaskText = (
  v: {
    idVoucher?: unknown;
    sum?: unknown;
    serviceName?: string | null;
    for?: string | null;
    deliveryMethod?: string | null;
    recipientName?: string | null;
    addressStreet?: string | null;
    addressCity?: string | null;
    addressZip?: string | null;
    pickupPoint?: Partial<PickupPoint> | null;
  },
  { duty = '' }: { duty?: string } = {}
) => {
  const what = v.serviceName ? String(v.serviceName) : `${Number(v.sum) || 0} Kč`;
  const how =
    v.deliveryMethod === 'pickup'
      ? 'vyzvednutí v salonu'
      : v.deliveryMethod === 'alzabox'
        ? 'do AlzaBoxu'
        : isPostal(v.deliveryMethod)
          ? 'poslat poštou'
          : DELIVERY_LABEL[v.deliveryMethod as DeliveryMethod] || '';
  const title = `Vytisknout a zabalit voucher ${v.idVoucher ?? ''} · ${what}${how ? ` · ${how}` : ''}`.replace(/\s+/g, ' ').trim();
  const lines = [
    `Na webu byl zaplacen tištěný voucher č. ${v.idVoucher ?? '—'} (${what}).`,
    v.for ? `Pro: ${v.for}` : '',
    `Doručení: ${DELIVERY_LABEL[v.deliveryMethod as DeliveryMethod] || v.deliveryMethod || '—'}`,
    v.recipientName ? `Adresát: ${v.recipientName}` : '',
    addressLine(v) ? `Adresa: ${addressLine(v)}` : '',
    v.deliveryMethod === 'alzabox' && pickupPointLine(v.pickupPoint) ? `AlzaBox: ${pickupPointLine(v.pickupPoint)}` : '',
    '',
    'Postup: Vouchery → „Tištěné vouchery – k vyřízení“ → „🖨 Vytisknout voucher“ (růžový papír), složit a zabalit, pak „Označit jako vytištěný“. Úkol se tím uzavře sám.',
    duty ? `Podle rozpisu má směnu: ${duty}.` : '',
  ];
  return { title, description: lines.filter((l, i, a) => l || (i > 0 && a[i - 1])).join('\n').trim() };
};
