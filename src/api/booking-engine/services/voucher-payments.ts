// @ts-nocheck
/**
 * Platba dárkových voucherů kartou přes Comgate (s275) — web /darkovy-voucher.
 *
 * 1. POST /api/engine/vouchers/checkout (veřejná, rate-limit): cena z katalogu (karty
 *    „Voucher na službu“ ze Strapi + částky), číslo voucheru generuje server, voucher
 *    jako koncept (`paymentStatus: pending`), záznam `voucher-payment`, platba v Comgate
 *    → adresa platební brány. Návrat na /darkovy-voucher/dekujeme?t=<token>.
 * 2. POST /api/engine/payments/comgate/notify — push od Comgate: náš merchant+secret,
 *    pak se stav VŽDY ověří dotazem do Comgate (tělu pushe se nevěří). PAID → voucher
 *    `datePay` + publikace + e-mail „voucher je aktivní“ s PDF (jednou); CANCELLED → zrušeno.
 * 3. GET /api/engine/vouchers/checkout/:token — stránka výsledku; dokud čeká, sama
 *    se doptá Comgate (push se může zpozdit).
 * 4. Cron každých 15 min — objednávky starší 24 h: poslední dotaz, jinak zrušit.
 * 5. Vedení: seznam plateb; majitel vrací peníze (Comgate refund) — voucher `refunded`
 *    a uzavření návštěvy ho nepřijme.
 *
 * Bez env COMGATE_MERCHANT/COMGATE_SECRET je vše vypnuté (503). COMGATE_TEST — výchozí
 * true (testovací platby), na ostro až výslovně `false`. Čistá logika — voucher-payments-core.ts.
 */

import crypto from 'crypto';

import { makeIpLimiter } from '../../../utils/ip-limiter';
import { maskEmail } from '../../../utils/unsubscribe-token';
import { nextNotice, parseMarketing } from '../../../utils/marketing-notice';
import { sanitizeAttribution } from './attribution-core';
import {
  basicAuth,
  buildCatalog,
  buyerNameFor,
  checkCheckout,
  checkPush,
  checkSalonSale,
  chargedOf,
  comgateConfig,
  createPaymentBody,
  fromStatusesFor,
  greetingName,
  isExpired,
  isPaperDelivery,
  nextStatus,
  parseCreateResponse,
  publicStatus,
  refundAmountFor,
  refundBlock,
  refundBody,
  surchargeSplit,
  DELIVERY_LABEL,
  SALON_PAY_METHODS,
  statusVerdict,
  validUntilOf,
  voucherPaidTelegram,
} from './voucher-payments-core';

export class VoucherPaymentError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const UID = 'api::voucher-payment.voucher-payment';
const VOUCHER_UID = 'api::voucher.voucher';
const SITE_URL = (process.env.PUBLIC_SITE_URL || 'https://barbitch.cz').replace(/\/+$/, '');
const TOKEN_RE = /^[A-Za-z0-9_-]{32}$/;
const DOC_ID = /^[a-z0-9]{20,40}$/;
/** Stránka výsledku se doptává Comgate nejvýš jednou za 10 s. */
const RECHECK_MS = 10_000;

const FIELD_MESSAGE = {
  voucherId: 'Vybraný voucher už není v nabídce, obnovte prosím stránku',
  forName: 'Vyplňte jméno obdarované',
  email: 'Zadejte platný e-mail',
  consent: 'Potvrďte souhlas s obchodními podmínkami',
  form: 'Vyberte formu voucheru',
  delivery: 'Tento způsob doručení teď nejde vybrat, obnovte prosím stránku',
  recipientName: 'Vyplňte jméno a příjmení adresáta',
  addressStreet: 'Vyplňte ulici a číslo popisné',
  addressCity: 'Vyplňte město',
  addressZip: 'PSČ má 5 číslic',
  phone: 'Vyplňte telefon příjemce — Alza na něj pošle kód k vyzvednutí',
  pickupPoint: 'Napište, do kterého AlzaBoxu voucher poslat',
};

const REFUND_MESSAGE = {
  already_refunded: 'Peníze už byly vráceny',
  not_paid: 'Platba není zaplacená — není co vracet',
  voucher_used: 'Voucher už byl využit při návštěvě — peníze vrátit nejde',
};

// Založení platby = zápis do DB + volání Comgate → 10 objednávek za hodinu z jedné IP.
const allowCheckout = makeIpLimiter(60 * 60 * 1000, 10);

const pragueYmd = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague' }).format(d);

// Jeden PM2 proces: push, stránka výsledku i cron nad stejnou platbou jdou po sobě.
const locks = new Map<string, Promise<void>>();
const withLock = async <T>(key: string, fn: () => Promise<T>): Promise<T> => {
  const prev = locks.get(key) || Promise.resolve();
  let release: () => void;
  const mine = new Promise<void>((r) => (release = r));
  const chain = prev.then(() => mine);
  locks.set(key, chain);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (locks.get(key) === chain) locks.delete(key);
  }
};

const cfgOrThrow = () => {
  const cfg = comgateConfig(process.env);
  if (!cfg) throw new VoucherPaymentError(503, 'payments_not_configured', 'Platba kartou je dočasně nedostupná');
  return cfg;
};

const campaignSvc = () => strapi.service('api::campaign.campaign');
const fulfillmentSvc = () => strapi.service('api::booking-engine.voucher-fulfillment');
const adEventsSvc = () => strapi.service('api::booking-engine.voucher-ad-events');

// s328: prodej v salonu — requestId → výsledek (1 h). Dvojí kliknutí nebo „Zkusit znovu“
// po chybě e-mailu nevytvoří druhý voucher, jen dopošle e-mail. Jeden PM2 proces → stačí paměť.
const SALON_KEEP_MS = 60 * 60 * 1000;
const salonSales = new Map<string, any>();
const SALON_FIELD_MESSAGE = {
  requestId: 'Obnovte prosím stránku a zkuste to znovu',
  voucherId: 'Vyberte voucher',
  forName: 'Vyplňte jméno obdarované (aspoň 2 znaky)',
  fromName: 'Jméno kupujícího — aspoň 2 znaky, nebo nechte prázdné',
  email: 'Zadejte platný e-mail',
  payMethod: 'Vyberte, jak zákazník zaplatil',
  form: 'Vyberte formu voucheru',
  delivery: 'Vyberte dopravu tištěného voucheru',
  recipientName: 'Vyplňte jméno a příjmení adresáta / příjemce',
  addressStreet: 'Vyplňte ulici a číslo popisné',
  addressCity: 'Vyplňte město',
  addressZip: 'PSČ má 5 číslic',
  phone: 'Vyplňte telefon příjemce (AlzaBox)',
  pickupPoint: 'Vyplňte název nebo adresu AlzaBoxu',
};

export default {
  /** Volání Comgate REST v2.0. Vrací JSON odpovědi (i s chybovým `code`), síťová chyba = výjimka. */
  async _comgate(cfg, method: 'GET' | 'POST' | 'DELETE', path: string, body?: any) {
    const res = await fetch(`${cfg.apiUrl}/v2.0/${path}`, {
      method,
      headers: {
        Authorization: basicAuth(cfg),
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
    const data = await res.json().catch(() => null);
    if (!data) throw new Error(`Comgate ${method} ${path}: HTTP ${res.status}, bez JSON`);
    return data;
  },

  async _newIdVoucher() {
    for (let i = 0; i < 8; i++) {
      const id = String(crypto.randomInt(10_000_000, 100_000_000));
      const taken = await strapi.db.query(VOUCHER_UID).findOne({ where: { idVoucher: id }, select: ['id'] });
      if (!taken) return id;
    }
    throw new Error('voucher-payments: nepodařilo se vygenerovat volné číslo voucheru');
  },

  async _catalog() {
    const services = await strapi.service('api::vaucher-page.vaucher-page').serviceVouchers();
    return buildCatalog(services);
  },

  async _claim(id: number, to: string, data: any) {
    const res = await strapi.db
      .query(UID)
      .updateMany({ where: { id, paymentStatus: { $in: fromStatusesFor(to) } }, data: { ...data, paymentStatus: to } });
    return Boolean(res?.count);
  },

  /** Voucher (koncept) → nová data; `publish` = jako Save + Publish v panelu. */
  async _updateVoucher(documentId: string, data: any, publish: boolean) {
    await strapi.documents(VOUCHER_UID).update({ documentId, status: 'draft', data });
    if (publish) await strapi.documents(VOUCHER_UID).publish({ documentId });
  },

  /** s328: katalog pro formulář „Prodej v salonu“ — stejný jako na webu (ceny ze Strapi). */
  async salonCatalog() {
    return { items: await this._catalog() };
  },

  /**
   * s328: voucher prodaný v salonu (terminál / hotově). Zákazník už zaplatil — voucher se
   * rovnou zveřejní s datePay = dnes, číslo generuje server, cena z katalogu, pak e-mail s PDF
   * (stejný jako po platbě na webu) a zpráva do Telegramu. Chyba e-mailu voucher nezruší.
   */
  async salonSale({ session, body }) {
    const requestId = String(body?.requestId ?? '');
    return withLock(`salon:${requestId}`, async () => {
      const now = Date.now();
      for (const [k, v] of salonSales) if (now - v.at > SALON_KEEP_MS) salonSales.delete(k);

      const prev = salonSales.get(requestId);
      if (prev) {
        if (!prev.mailSent) await this._salonMail(prev, session);
        return this._salonResult(prev);
      }

      const check = checkSalonSale(body, await this._catalog());
      if (!check.ok) {
        throw new VoucherPaymentError(400, `invalid_${check.field}`, SALON_FIELD_MESSAGE[check.field] || 'Neplatný formulář');
      }
      const { item, forName, fromName, email, phone, payMethod, delivery, surcharge, paperFee, deliveryFee, recipientName, pickupPoint, address } =
        check.data;
      const paper = isPaperDelivery(delivery);
      const buyer = buyerNameFor({ fromName, recipientName, email });
      const by = String(session?.username || '?');
      const today = pragueYmd();
      const idVoucher = await this._newIdVoucher();

      const voucher = await strapi.documents(VOUCHER_UID).create({
        data: {
          name: buyer,
          for: forName,
          sum: item.price,
          dateOrder: today,
          datePay: today,
          email,
          phone,
          serviceName: item.serviceName,
          deliveryMethod: delivery,
          idVoucher,
          paymentStatus: 'manual',
          // s329: tištěný — doplatek zvlášť (nominál = sum), zakázka rovnou ve frontě (handover = hotovo)
          surcharge,
          ...(paper
            ? {
                paperFee,
                deliveryFee,
                fulfillmentStatus: delivery === 'handover' ? 'done' : 'new',
                recipientName,
                pickupPoint,
                addressStreet: address?.street ?? null,
                addressCity: address?.city ?? null,
                addressZip: address?.zip ?? null,
                ...(delivery === 'handover' ? { doneAt: new Date(), doneBy: by, printedAt: new Date(), printedBy: by } : {}),
              }
            : {}),
          commentAdmin: [
            `Prodáno v salonu ${today.split('-').reverse().join('.')}`,
            SALON_PAY_METHODS[payMethod],
            ...(paper
              ? [`${DELIVERY_LABEL[delivery]} +${surcharge} Kč (tisk ${paperFee} + doprava ${deliveryFee}; celkem ${item.price + surcharge} Kč)`]
              : []),
            by,
          ].join(' · '),
        },
      });
      await strapi.documents(VOUCHER_UID).publish({ documentId: voucher.documentId });

      const sale = {
        at: now,
        documentId: voucher.documentId,
        idVoucher,
        price: item.price,
        surcharge,
        paperFee,
        deliveryFee,
        total: item.price + surcharge,
        delivery,
        deliveryMethod: delivery,
        pickupPoint,
        recipientName,
        addressStreet: address?.street ?? null,
        addressCity: address?.city ?? null,
        addressZip: address?.zip ?? null,
        serviceName: item.serviceName,
        forName,
        // jen zadané jméno (Telegram, výsledek ve formuláři); prázdné = kupující neuveden
        buyerName: fromName || null,
        email,
        validUntil: validUntilOf(today),
        // handover bez e-mailu: nic se neposílá (voucher má zákaznice v ruce)
        mailSent: delivery === 'handover',
        mailError: null,
        eet: null,
      };
      salonSales.set(requestId, sale);
      // EET 2.0: zaplaceno na místě → tržba (nikdy nevyhazuje chybu; vypnuté EET = null)
      sale.eet = await strapi.service('api::booking-engine.eet').voucherSold(voucher.documentId, { payMethod, session });
      strapi.log.info(`voucher salon: ${idVoucher} · ${item.price} Kč${surcharge ? ` + ${surcharge} Kč (${delivery})` : ''} · ${payMethod} · ${by}`);

      void strapi
        .service('api::booking-engine.booking-notify')
        .sendTelegram(voucherPaidTelegram(sale, sale.validUntil, { by, payMethod }))
        .catch((e) => strapi.log.error(`voucher salon: Telegram k voucheru ${idVoucher} neodešel — ${e.message}`));

      await this._salonMail(sale, session);
      return this._salonResult(sale);
    });
  },

  async _salonMail(sale, session) {
    // s329: tištěný voucher — PDF e-mailem nikdy; k vyzvednutí / poštou / AlzaBoxem e-mail 1 „zaplaceno, připravujeme“
    if (isPaperDelivery(sale.delivery)) {
      if (sale.delivery === 'handover') return;
      const r = await fulfillmentSvc().sendMail('paid', sale.documentId);
      sale.mailSent = r.ok;
      sale.mailError = r.ok ? null : r.error;
      return;
    }
    try {
      await campaignSvc().sendVoucherConfirmation(
        {
          email: sale.email,
          buyerName: greetingName(sale.buyerName),
          recipientName: sale.forName,
          voucherId: sale.idVoucher,
          validUntil: sale.validUntil,
          serviceName: sale.serviceName,
          attachPdfSum: sale.price,
        },
        session
      );
      sale.mailSent = true;
      sale.mailError = null;
    } catch (e) {
      strapi.log.error(`voucher salon: e-mail k voucheru ${sale.idVoucher} neodešel — ${e.message}`);
      sale.mailError = String(e.message || 'E-mail se nepodařilo odeslat').slice(0, 300);
    }
  },

  _salonResult(sale) {
    const { at, ...rest } = sale;
    return rest;
  },

  async checkout({ body, ip, userAgent }) {
    const cfg = cfgOrThrow();
    if (!allowCheckout(String(ip || 'unknown'))) {
      throw new VoucherPaymentError(429, 'too_many', 'Příliš mnoho objednávek, zkuste to prosím později');
    }
    const check = checkCheckout(body, await this._catalog());
    if (!check.ok) {
      throw new VoucherPaymentError(400, `invalid_${check.field}`, FIELD_MESSAGE[check.field] || 'Neplatný formulář');
    }
    const { item, forName, email, phone, delivery, surcharge, paperFee, deliveryFee, recipientName, pickupPoint, address } = check.data;
    const amount = item.price + surcharge;
    const paper = isPaperDelivery(delivery);
    const notice = parseMarketing(body?.marketing);
    const idVoucher = await this._newIdVoucher();
    const token = crypto.randomBytes(24).toString('base64url');

    const voucher = await strapi.documents(VOUCHER_UID).create({
      data: {
        // s331: web jméno kupujícího nesbírá — `name` (povinné) = adresát zásilky, jinak e-mail
        name: buyerNameFor({ recipientName, email }),
        for: forName,
        sum: item.price,
        dateOrder: pragueYmd(),
        email,
        phone,
        serviceName: item.serviceName,
        deliveryMethod: delivery,
        surcharge,
        ...(paper ? { paperFee, deliveryFee } : {}),
        recipientName,
        pickupPoint,
        addressStreet: address?.street ?? null,
        addressCity: address?.city ?? null,
        addressZip: address?.zip ?? null,
        idVoucher,
        paymentStatus: 'pending',
      },
    });
    // documents(): vygeneruje documentId (db.query ho nevyplní)
    const payment = await strapi.documents(UID).create({
      data: {
        token,
        paymentStatus: 'pending',
        voucherDocId: voucher.documentId,
        idVoucher,
        catalogId: item.id,
        serviceName: item.serviceName,
        price: item.price,
        surcharge,
        deliveryMethod: delivery,
        email,
        // s331: web jméno kupujícího nesbírá (adresát zásilky je u voucheru, `recipientName`)
        buyerName: null,
        forName,
        test: cfg.test,
        // s338: odkud kupující přišel (stejně jako u rezervací, s200) — „Экономика рекламы“
        attribution: sanitizeAttribution(body?.attribution),
        // s354: souhlas s cookies + údaje pro Purchase ze serveru (jen se souhlasem, po odeslání se smažou)
        ...this._adFields({ raw: body?.tracking, ip, userAgent, test: cfg.test }),
        // s340: mohla kupující odmítnout nabídky a odmítla je? (kupující v databázi klientek není)
        marketingNotice: notice ? nextNotice(null, { ...notice, source: 'voucher', at: new Date().toISOString() }) : null,
      },
    });
    // odmítla a je zároveň klientkou salonu → odhlásit i tam; chyba objednávku neshodí
    if (notice?.optOut) {
      await strapi
        .service('api::unsubscribe.unsubscribe')
        .applyNotice({ email, source: 'voucher', entry: notice })
        .catch((e) => strapi.log.error(`marketing-notice voucher ${idVoucher}: ${e.message}`));
    }

    let created = null;
    let failure = '';
    try {
      const res = await this._comgate(
        cfg,
        'POST',
        'payment.json',
        createPaymentBody({
          cfg,
          amount,
          physical: paper,
          idVoucher,
          catalogId: item.id,
          email,
          // Comgate `fullName` je povinné (apidoc.comgate.cz/api/rest, 09.12.2026) — jméno kupujícího
          // web nesbírá: adresát zásilky, jinak obecné (kartu platí kdokoli, jméno se na ni neověřuje)
          fullName: recipientName || 'Zákazník Bar.Bitch',
          returnUrl: `${SITE_URL}/darkovy-voucher/dekujeme?t=${token}`,
        })
      );
      created = parseCreateResponse(res, cfg.apiUrl);
      if (!created) failure = `code ${res?.code}: ${res?.message || '?'}`;
    } catch (e) {
      failure = e.message;
    }
    if (!created) {
      strapi.log.error(`voucher-payments: Comgate nezaložil platbu ${idVoucher} — ${failure}`);
      await strapi.db.query(UID).update({
        where: { id: payment.id },
        data: { paymentStatus: 'cancelled', cancelledAt: new Date(), failReason: `create: ${failure}`.slice(0, 250) },
      });
      await this._updateVoucher(voucher.documentId, { paymentStatus: 'cancelled' }, false).catch(() => {});
      throw new VoucherPaymentError(502, 'gateway_unavailable', 'Platební bránu se nepodařilo otevřít, zkuste to prosím za chvíli');
    }

    await strapi.db.query(UID).update({ where: { id: payment.id }, data: { transId: created.transId } });
    strapi.log.info(
      `voucher-payments: platba ${created.transId} · voucher ${idVoucher} · ${amount} Kč${surcharge ? ` (${delivery})` : ''}${cfg.test ? ' (TEST)' : ''}`
    );
    return { redirect: created.redirect, token };
  },

  /**
   * Ověří stav u Comgate a provede přechod. Idempotentní: PAID podruhé nic nepošle.
   * Chyba sítě/DB propadne ven — push pak dostane 500 a Comgate ho zopakuje.
   */
  async settle(paymentId: number) {
    return withLock(`p${paymentId}`, async () => {
      const cfg = cfgOrThrow();
      const p = await strapi.db.query(UID).findOne({ where: { id: paymentId } });
      if (!p?.transId) return p;
      const res = await this._comgate(cfg, 'GET', `payment/transId/${encodeURIComponent(p.transId)}.json`);
      const verdict = statusVerdict(res, p);
      if (verdict.action === 'mismatch') {
        // Nesedí částka/refId/měna/test — nic neplatit ani nerušit; v adminu „zkontrolovat v portálu“.
        strapi.log.error(`voucher-payments: stav ${p.transId} nesedí (${verdict.reason}) — nic neměním`);
        await strapi.db
          .query(UID)
          .update({ where: { id: p.id }, data: { checkedAt: new Date(), failReason: `mismatch: ${verdict.reason}` } });
        return { ...p, failReason: `mismatch: ${verdict.reason}` };
      }
      await strapi.db.query(UID).update({ where: { id: p.id }, data: { checkedAt: new Date() } });
      const to = nextStatus(p.paymentStatus, verdict);
      if (!to) return p;

      if (to === 'paid') {
        const today = pragueYmd();
        // Nejdřív voucher (idempotentní), pak podmíněný přechod — e-mail jde jen jednou.
        // s329: tištěný voucher → zakázka `new` ve frontě (jen když tam ještě není)
        const paper = isPaperDelivery(p.deliveryMethod);
        await this._updateVoucher(p.voucherDocId, { datePay: today, paymentStatus: 'paid' }, true);
        if (paper) {
          await strapi.db
            .query(VOUCHER_UID)
            .updateMany({ where: { documentId: p.voucherDocId, fulfillmentStatus: { $null: true } }, data: { fulfillmentStatus: 'new' } });
        }
        const won = await this._claim(p.id, 'paid', { paidAt: new Date(), method: verdict.method, failReason: null });
        if (!won) return p;
        strapi.log.info(`voucher-payments: ZAPLACENO ${p.transId} · voucher ${p.idVoucher} · ${chargedOf(p)} Kč`);
        void this._notifyPaid(p, today);
        // s354: Purchase do Meta a Google; co neprojde, dopošle cron
        this._sendAdEvents(p.id);
        // s345: tištěný voucher → úkol „Vytisknout a zabalit“ administrátorce ze směny (chyba nic neshodí)
        if (paper) void fulfillmentSvc().createPrintTask(p.voucherDocId);
        await this._sendVoucherMail(p, today);
      } else if (to === 'cancelled') {
        const won = await this._claim(p.id, 'cancelled', {
          cancelledAt: new Date(),
          failReason: verdict.action === 'cancelled' ? verdict.reason : null,
        });
        if (won) await this._updateVoucher(p.voucherDocId, { paymentStatus: 'cancelled' }, false).catch(() => {});
      }
      return strapi.db.query(UID).findOne({ where: { id: p.id } });
    });
  },

  /** Měření nesmí shodit objednávku: chyba = objednávka bez údajů pro reklamu, jen záznam v logu. */
  _adFields({ raw, ip, userAgent, test }) {
    try {
      const svc = adEventsSvc();
      return { adConsent: svc.consentOf(raw), adTracking: svc.trackingFor({ raw, ip, userAgent, test }) };
    } catch (e) {
      strapi.log.error(`voucher-ad-events: údaje k objednávce — ${e.message}`);
      return {};
    }
  },

  /** Na odeslání se nečeká (Meta / Google mohou viset) a jeho chyba platbu ani e-mail nezastaví. */
  _sendAdEvents(paymentId: number) {
    Promise.resolve()
      .then(() => adEventsSvc().send(paymentId))
      .catch((e) => strapi.log.error(`voucher-ad-events: platba ${paymentId} — ${e.message}`));
  },

  /** E-mail „voucher je aktivní“ s PDF (Next-roude send-confirmation-voucher). Chyba se zapíše, platbu neshodí. */
  async _sendVoucherMail(p, payYmd: string) {
    // s329: tištěný voucher — bez PDF, jen e-mail 1 „zaplaceno, voucher připravujeme“.
    // `mailSentAt` platby = e-mail po zaplacení odešel (pro „Сегодня“ a seznam plateb).
    if (isPaperDelivery(p.deliveryMethod)) {
      const r = await fulfillmentSvc().sendMail('paid', p.voucherDocId);
      await strapi.db
        .query(UID)
        .update({ where: { id: p.id }, data: r.ok ? { mailSentAt: new Date(), mailError: null } : { mailError: String(r.error).slice(0, 500) } });
      return;
    }
    try {
      await campaignSvc().sendVoucherConfirmation(
        {
          email: p.email,
          // s331: oslovení jen skutečným jménem kupujícího (objednávky před s331); jinak neutrálně
          buyerName: greetingName(p.buyerName),
          recipientName: p.forName || '-',
          voucherId: p.idVoucher,
          validUntil: validUntilOf(payYmd),
          serviceName: p.serviceName,
          attachPdfSum: p.price,
        },
        { username: 'comgate' }
      );
      await strapi.db.query(UID).update({ where: { id: p.id }, data: { mailSentAt: new Date(), mailError: null } });
    } catch (e) {
      strapi.log.error(`voucher-payments: e-mail k voucheru ${p.idVoucher} neodešel — ${e.message}`);
      await strapi.db.query(UID).update({ where: { id: p.id }, data: { mailError: String(e.message).slice(0, 500) } });
    }
  },

  /** Telegram salonu (kanál rezervací). Běží mimo platbu: jeho chyba nesmí zastavit voucher ani e-mail. */
  async _notifyPaid(p, payYmd: string) {
    try {
      const v = isPaperDelivery(p.deliveryMethod)
        ? await strapi.db.query(VOUCHER_UID).findOne({
            where: { documentId: p.voucherDocId },
            select: ['pickupPoint', 'recipientName', 'paperFee', 'deliveryFee', 'addressStreet', 'addressCity', 'addressZip'],
          })
        : null;
      await strapi
        .service('api::booking-engine.booking-notify')
        // s331: z webu buyerName prázdné; adresát se v Telegramu neukazuje dvakrát
        .sendTelegram(voucherPaidTelegram({ ...p, ...(v || {}), buyerName: greetingName(p.buyerName, v?.recipientName) || null }, validUntilOf(payYmd)));
    } catch (e) {
      strapi.log.error(`voucher-payments: Telegram k voucheru ${p.idVoucher} neodešel — ${e.message}`);
    }
  },

  /** Push od Comgate. Vrací text odpovědi; chyba ověření = 403 (Comgate zkusí znovu, nevadí). */
  async notify({ body }) {
    const cfg = cfgOrThrow();
    const check = checkPush(body, cfg);
    if (!check.ok) {
      strapi.log.warn(`voucher-payments: odmítnutý push (${check.reason})`);
      throw new VoucherPaymentError(403, 'bad_push', 'Forbidden');
    }
    const p = await strapi.db.query(UID).findOne({ where: { transId: check.transId }, select: ['id'] });
    if (!p) {
      // Cizí platba stejného e-shopu (např. test z portálu) — potvrdit, ať ji Comgate neopakuje.
      strapi.log.warn(`voucher-payments: push k neznámé platbě ${check.transId}`);
      return 'OK';
    }
    await this.settle(p.id);
    return 'OK';
  },

  /** Stránka výsledku: stav podle tokenu; čekající platbu se sama doptá Comgate. */
  async checkoutStatus({ token }) {
    if (!TOKEN_RE.test(String(token || ''))) throw new VoucherPaymentError(404, 'not_found', 'Objednávka nenalezena');
    let p = await strapi.db.query(UID).findOne({ where: { token } });
    if (!p) throw new VoucherPaymentError(404, 'not_found', 'Objednávka nenalezena');
    const stale = !p.checkedAt || Date.now() - new Date(p.checkedAt).getTime() > RECHECK_MS;
    if (p.paymentStatus === 'pending' && p.transId && stale && comgateConfig(process.env)) {
      try {
        p = (await this.settle(p.id)) || p;
      } catch (e) {
        strapi.log.warn(`voucher-payments: dotaz na stav ${p.transId} selhal — ${e.message}`);
      }
    }
    // s354: Purchase posílá server → stránka „Děkujeme“ ji už neposílá
    const serverPurchase = Boolean(p.adTracking || p.adEvents);
    // `orderId` = ID události Purchase, stejné v Meta, Googlu i na stránce
    return { ...publicStatus(p, maskEmail(p.email)), orderId: p.documentId, ...(serverPurchase && { serverPurchase }) };
  },

  /** Cron: neuhrazené objednávky po 24 h — poslední dotaz, pak zrušit (i v Comgate). */
  async expireStale(now = new Date()) {
    const cfg = comgateConfig(process.env);
    if (!cfg) return 0;
    const cutoff = new Date(now.getTime() - 24 * 3600_000);
    const rows = await strapi.db
      .query(UID)
      .findMany({ where: { paymentStatus: 'pending', createdAt: { $lt: cutoff } }, orderBy: { id: 'asc' }, limit: 50 });
    let cancelled = 0;
    for (const row of rows) {
      if (!isExpired(row, now)) continue;
      try {
        const after = row.transId ? await this.settle(row.id) : row;
        if (after?.paymentStatus !== 'pending') continue;
        // Nesedí s Comgate — nerušit sami, ať to vedení zkontroluje v portálu.
        if (String(after.failReason || '').startsWith('mismatch')) continue;
        if (row.transId) {
          await this._comgate(cfg, 'DELETE', `payment/transId/${encodeURIComponent(row.transId)}.json`).catch(() => null);
        }
        const won = await this._claim(row.id, 'cancelled', { cancelledAt: now, failReason: 'expired' });
        if (won) {
          cancelled++;
          await this._updateVoucher(row.voucherDocId, { paymentStatus: 'cancelled' }, false).catch(() => {});
        }
      } catch (e) {
        strapi.log.error(`voucher-payments: vypršení ${row.idVoucher} selhalo — ${e.message}`);
      }
    }
    if (cancelled) strapi.log.info(`voucher-payments: zrušeno ${cancelled} neuhrazených objednávek`);
    return cancelled;
  },

  /** Využité vouchery (dateRealized) podle documentId — kterékoli verze. */
  async _usedVouchers(docIds: string[]) {
    if (!docIds.length) return new Set<string>();
    const rows = await strapi.db.query(VOUCHER_UID).findMany({
      where: { documentId: { $in: docIds }, dateRealized: { $notNull: true } },
      select: ['documentId'],
    });
    return new Set(rows.map((r) => r.documentId));
  },

  /** s329: stav zakázky tištěných voucherů podle documentId (+ kdy odešla — vrácení bez doplatku). */
  async _fulfillment(docIds: string[]) {
    if (!docIds.length) return new Map<string, { fulfillmentStatus: string; shippedAt: any; paperFee: number; deliveryFee: number }>();
    const rows = await strapi.db.query(VOUCHER_UID).findMany({
      where: { documentId: { $in: docIds }, fulfillmentStatus: { $notNull: true } },
      select: ['documentId', 'fulfillmentStatus', 'shippedAt', 'deliveryMethod', 'surcharge', 'paperFee', 'deliveryFee'],
    });
    return new Map(
      rows.map((r) => [r.documentId, { fulfillmentStatus: r.fulfillmentStatus, shippedAt: r.shippedAt || null, ...surchargeSplit(r) }])
    );
  },

  /** Vedení: platby kartou za posledních `days` dní, nejnovější nahoře. */
  async adminList({ days }) {
    const d = Math.min(Math.max(Number(days) || 90, 1), 400);
    const rows = await strapi.db.query(UID).findMany({
      where: { createdAt: { $gte: new Date(Date.now() - d * 86400_000) } },
      orderBy: { id: 'desc' },
      limit: 300,
    });
    const docIds = [...new Set(rows.map((r) => r.voucherDocId))];
    const used = await this._usedVouchers(docIds);
    const fulfillment = await this._fulfillment(docIds);
    const items = rows.map((r) => {
      const voucherUsed = used.has(r.voucherDocId);
      const f = fulfillment.get(r.voucherDocId) || null;
      const fs = f?.fulfillmentStatus || null;
      const refundNow = refundAmountFor(r, f);
      return {
        id: r.documentId,
        idVoucher: r.idVoucher,
        catalogId: r.catalogId,
        serviceName: r.serviceName || null,
        price: r.price,
        surcharge: Number(r.surcharge) || 0,
        // s331: rozpad doplatku (tisk / doprava) — potvrzení vrácení
        paperFee: f?.paperFee ?? 0,
        deliveryFee: f?.deliveryFee ?? 0,
        total: chargedOf(r),
        delivery: r.deliveryMethod || 'email',
        fulfillmentStatus: fs,
        refundAmount: r.refundAmount ?? null,
        // kolik by se vrátilo teď (po odeslání / vydání bez doplatku)
        refundNow: refundNow.amount,
        surchargeKept: refundNow.surchargeKept,
        email: r.email,
        // s331: web jméno kupujícího nesbírá — prázdné (admin ukáže e-mail)
        buyerName: r.buyerName || '',
        forName: r.forName,
        status: r.paymentStatus,
        method: r.method || null,
        test: Boolean(r.test),
        createdAt: r.createdAt,
        paidAt: r.paidAt,
        cancelledAt: r.cancelledAt,
        refundedAt: r.refundedAt,
        refundedBy: r.refundedBy || null,
        mailSentAt: r.mailSentAt,
        mailError: r.mailError || null,
        failReason: r.failReason || null,
        voucherUsed,
        canRefund: !refundBlock(r, { dateRealized: voucherUsed ? 'x' : null }),
      };
    });
    return { items, configured: Boolean(comgateConfig(process.env)) };
  },

  /**
   * Majitel: vrátit peníze přes Comgate; voucher pak neplatí. s329: u tištěného do odeslání /
   * vydání celou platbu, potom jen nominál (doplatek propadá) — částka podle `refundAmountFor`.
   * `expectAmount` z potvrzení v adminu: když se mezitím stav změnil, nevracet jinou částku.
   */
  async refund({ session, id, expectAmount }: { session: any; id: string; expectAmount?: number | null }) {
    const cfg = cfgOrThrow();
    if (!DOC_ID.test(String(id || ''))) throw new VoucherPaymentError(404, 'not_found', 'Platba nenalezena');
    const p0 = await strapi.db.query(UID).findOne({ where: { documentId: id }, select: ['id'] });
    if (!p0) throw new VoucherPaymentError(404, 'not_found', 'Platba nenalezena');
    return withLock(`p${p0.id}`, async () => {
      const p = await strapi.db.query(UID).findOne({ where: { id: p0.id } });
      const used = await this._usedVouchers([p.voucherDocId]);
      const block = refundBlock(p, { dateRealized: used.has(p.voucherDocId) ? 'x' : null });
      if (block) throw new VoucherPaymentError(409, block, REFUND_MESSAGE[block]);
      const f = (await this._fulfillment([p.voucherDocId])).get(p.voucherDocId) || null;
      const fs = f?.fulfillmentStatus || null;
      const { amount, surchargeKept } = refundAmountFor(p, f);
      if (expectAmount !== undefined && expectAmount !== null && Number(expectAmount) !== amount) {
        throw new VoucherPaymentError(409, 'amount_changed', `Částka k vrácení se mezitím změnila na ${amount} Kč — obnovte seznam`);
      }

      const res = await this._comgate(cfg, 'POST', 'refund.json', refundBody(p, amount));
      if (Number(res?.code) !== 0) {
        strapi.log.error(`voucher-payments: Comgate odmítl vrácení ${p.transId} — ${res?.code} ${res?.message}`);
        throw new VoucherPaymentError(502, 'refund_failed', `Comgate vrácení odmítl: ${res?.message || res?.code}`);
      }
      const who = String(session?.username || '?').slice(0, 100);
      await this._claim(p.id, 'refunded', { refundedAt: new Date(), refundedBy: who, refundAmount: amount });
      await this._updateVoucher(
        p.voucherDocId,
        { paymentStatus: 'refunded', ...(Number(p.surcharge) > 0 ? { surchargeRefunded: surchargeKept === 0 } : {}) },
        true
      );
      if (fs) await fulfillmentSvc().cancel(p.voucherDocId);
      strapi.log.info(`voucher-payments: VRÁCENO ${p.transId} · voucher ${p.idVoucher} · ${amount} Kč z ${chargedOf(p)} Kč · ${who}`);
      return { ok: true, amount };
    });
  },
};
