// @ts-nocheck
/**
 * s329: tištěné dárkové vouchery — fronta „Tištěné vouchery – k vyřízení“ (docs/vouchers/PAPER_VOUCHER_PROMPT.md).
 *
 * Zakázka žije přímo na voucheru (`deliveryMethod` pickup|post|post_registered|alzabox|handover, `fulfillment*`): stejná
 * pro web (platba Comgate) i salon (bez záznamu platby). Stav `new` dostane až zaplacený voucher.
 *
 *   new → printed → ready (vyzvednutí, e-mail 2) → done
 *   new → printed → shipped (pošta / AlzaBox, e-mail 3) → done
 *   s331: číslo zásilky povinné u doporučeného psaní, u AlzaBoxu nepovinné, obyčejné psaní ho nemá;
 *   obyčejné psaní, které nedorazilo: resend → printed (zápis do historie), další „Odesláno“ = nový e-mail
 *   handover (předán hned v salonu) = rovnou done; vrácení peněz → cancelled
 *
 * Přechody jdou podmíněným UPDATE (jako `_claim` plateb): dvojí kliknutí = jeden přechod a jeden
 * e-mail. Chyba e-mailu stav nevrací — zapíše se do `fulfillmentMailError`, v adminu „Poslat znovu“.
 * E-maily a tiskové PDF dělá web (client-routy se serverovým tajemstvím CAMPAIGN_SEND_SECRET);
 * PDF voucheru se u tištěného voucheru e-mailem neposílá nikdy.
 *
 * s345: zaplacený tištěný voucher z webu → úkol „Vytisknout a zabalit“ administrátorce, která má
 * podle rozpisu směn (`shift`) službu (`createPrintTask`; po zavírací době — další směna; jméno
 * nejde jednoznačně přiřadit → úkol všem administrátorkám). Krok ve frontě (vytištěno / připraveno /
 * odesláno / vydáno) úkol uzavře, vrácení peněz ho zruší (`owner-tasks.closeBySource`).
 */

import {
  addressLine,
  DELIVERY_LABEL,
  DELIVERY_METHODS,
  FULFILLMENT_MAIL,
  FULFILLMENT_OPEN,
  FULFILLMENT_TARGET,
  fulfillmentFrom,
  greetingName,
  isFulfillmentAction,
  isPaperDelivery,
  normalizeTracking,
  pickupPointLine,
  printTaskText,
  SHIPPED_DELIVERY,
  surchargeSplit,
  TRACKED_DELIVERY,
  trackingUrl,
  validUntilOf,
} from './voucher-payments-core';
import { pragueDateOf, pragueMinOf } from './slots-core';
import { findWorkingAdmins } from '../../../utils/staff-roster';
import { dutyMondays, matchDutyAdmin, pickDutyDay } from '../../../utils/duty-admin';

/** Všechny tištěné formy (fronta). */
const PAPER_METHODS = DELIVERY_METHODS.filter((d) => d !== 'email');
/** Historie zakázky — posledních N zápisů. */
const HISTORY_MAX = 30;

const VOUCHER_UID = 'api::voucher.voucher';
const SHIFT_UID = 'api::shift.shift';
const SALON_HOUR_UID = 'api::salon-hour.salon-hour';
const tasksSvc = () => strapi.service('api::booking-engine.owner-tasks');
/** s345: `source` úkolu „vytisknout a zabalit“ (jeden na voucher). */
export const printTaskSource = (voucherDocId: string) => `voucher-print:${voucherDocId}`;
const CLIENT_URL = (process.env.PUBLIC_SITE_URL || 'https://barbitch.cz').replace(/\/+$/, '');
const DOC_ID = /^[a-z0-9]{20,40}$/;
/** Hotové a zrušené zakázky zůstávají v bloku ještě týden (kontrola, co se stalo). */
const RECENT_DAYS = 7;
/** Šablony tisku na částku (client public/vouchers/print-a4/voucher-<sum>.pdf). */
export const PRINT_AMOUNTS = [500, 1000, 1500, 2000];

export class FulfillmentError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const ACTION_MESSAGE = {
  printed: 'Voucher už není ve stavu „nový“ — obnovte seznam',
  ready: 'Voucher už je připravený nebo vydaný — obnovte seznam',
  shipped: 'Voucher už je odeslaný — obnovte seznam',
  done: 'Tento krok teď nejde — obnovte seznam',
  resend: 'Znovu poslat jde jen u odeslaného obyčejného psaní — obnovte seznam',
};

/** s345: text do historie úkolu, když ho uzavře krok ve frontě. */
const ACTION_DONE_TEXT = {
  printed: 'označeno jako vytištěné',
  ready: 'připraveno k vyzvednutí',
  shipped: 'odesláno',
  done: 'vydáno / hotovo',
};

const FIELDS = [
  'id',
  'documentId',
  'idVoucher',
  'name',
  'for',
  'sum',
  'serviceName',
  'email',
  'phone',
  'dateOrder',
  'datePay',
  'dateRealized',
  'paymentStatus',
  'deliveryMethod',
  'surcharge',
  'paperFee',
  'deliveryFee',
  'fulfillmentStatus',
  'recipientName',
  'addressStreet',
  'addressCity',
  'addressZip',
  'pickupPoint',
  'trackingNumber',
  'printedAt',
  'printedBy',
  'readyAt',
  'readyBy',
  'shippedAt',
  'shippedBy',
  'doneAt',
  'doneBy',
  'fulfillmentCancelledAt',
  'paidMailSentAt',
  'readyMailSentAt',
  'shippedMailSentAt',
  'fulfillmentMailError',
  'fulfillmentHistory',
  'commentAdmin',
  'createdAt',
];

/** HTML z CKEditoru (kontakt) → prostý text pro e-mail. */
const htmlToText = (html: unknown) =>
  String(html || '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join(', ');

const ymdOf = (v) => (v ? String(v instanceof Date ? v.toISOString() : v).slice(0, 10) : null);

export const mapPaper = (v, cardPaid: Set<string>) => ({
  documentId: v.documentId,
  idVoucher: v.idVoucher,
  sum: Number(v.sum) || 0,
  serviceName: v.serviceName || null,
  forName: v.for || '',
  // s331: `name` je povinné pole (adresát / e-mail, když kupující jméno nedal) — ukázat jen skutečné jméno
  buyerName: greetingName(v.name, v.recipientName),
  email: v.email || null,
  phone: v.phone || null,
  delivery: v.deliveryMethod,
  surcharge: Number(v.surcharge) || 0,
  ...surchargeSplit(v),
  status: v.fulfillmentStatus,
  recipientName: v.recipientName || null,
  address: v.addressStreet ? { street: v.addressStreet, city: v.addressCity || '', zip: v.addressZip || '' } : null,
  addressLine: addressLine(v),
  pickupPoint: v.pickupPoint || null,
  pickupPointLine: pickupPointLine(v.pickupPoint),
  trackingNumber: v.trackingNumber || null,
  trackingUrl: v.trackingNumber ? trackingUrl(v.trackingNumber, v.deliveryMethod) : null,
  datePay: ymdOf(v.datePay),
  validUntil: v.datePay ? validUntilOf(ymdOf(v.datePay)) : null,
  source: cardPaid.has(v.documentId) ? 'web' : 'salon',
  printedAt: v.printedAt || null,
  printedBy: v.printedBy || null,
  readyAt: v.readyAt || null,
  shippedAt: v.shippedAt || null,
  shippedBy: v.shippedBy || null,
  doneAt: v.doneAt || null,
  doneBy: v.doneBy || null,
  cancelledAt: v.fulfillmentCancelledAt || null,
  paidMailSentAt: v.paidMailSentAt || null,
  readyMailSentAt: v.readyMailSentAt || null,
  shippedMailSentAt: v.shippedMailSentAt || null,
  mailError: v.fulfillmentMailError || null,
  history: Array.isArray(v.fulfillmentHistory) ? v.fulfillmentHistory : [],
  paymentStatus: v.paymentStatus || null,
  used: Boolean(v.dateRealized),
  printable: Boolean(v.serviceName) || PRINT_AMOUNTS.includes(Number(v.sum)),
});

export default {
  /** Jedna verze voucheru (koncept nese vše, co publikovaná; po zaplacení jsou stejné). */
  async _find(documentId: string) {
    if (!DOC_ID.test(String(documentId || ''))) throw new FulfillmentError(404, 'not_found', 'Voucher nenalezen');
    const v = await strapi.db.query(VOUCHER_UID).findOne({
      where: { documentId, publishedAt: { $notNull: true } },
      select: FIELDS,
    });
    if (!v) throw new FulfillmentError(404, 'not_found', 'Voucher nenalezen');
    return v;
  },

  /** Zápis do obou verzí voucheru (koncept i publikovaná) — panel ani REST se nerozejdou. */
  async _set(documentId: string, data: any, where: any = {}) {
    const res = await strapi.db.query(VOUCHER_UID).updateMany({ where: { documentId, ...where }, data });
    return Number(res?.count) || 0;
  },

  /** Platby kartou (web) — podle nich se ukáže „web“ / „salon“. */
  async _cardPaid(docIds: string[]) {
    if (!docIds.length) return new Set<string>();
    const rows = await strapi.db
      .query('api::voucher-payment.voucher-payment')
      .findMany({ where: { voucherDocId: { $in: docIds } }, select: ['voucherDocId'] });
    return new Set(rows.map((r) => r.voucherDocId));
  },

  /** Admin: otevřené zakázky + hotové/zrušené za posledních 7 dní. Nejstarší nahoře. */
  async list() {
    const since = new Date(Date.now() - RECENT_DAYS * 86400_000);
    const rows = await strapi.db.query(VOUCHER_UID).findMany({
      where: {
        publishedAt: { $notNull: true },
        deliveryMethod: { $in: PAPER_METHODS },
        $or: [
          { fulfillmentStatus: { $in: FULFILLMENT_OPEN } },
          { fulfillmentStatus: 'done', doneAt: { $gte: since } },
          { fulfillmentStatus: 'cancelled', fulfillmentCancelledAt: { $gte: since } },
        ],
      },
      select: FIELDS,
      orderBy: [{ datePay: 'asc' }, { id: 'asc' }],
      limit: 200,
    });
    const card = await this._cardPaid(rows.map((r) => r.documentId));
    return { items: rows.map((r) => mapPaper(r, card)) };
  },

  /**
   * Admin: jeden krok zakázky. Číslo zásilky povinné u „odesláno“ doporučeně, u AlzaBoxu nepovinné.
   * `resend` (jen obyčejné psaní): zpět do „vytištěno“ + zápis do historie; e-mail o odeslání
   * odejde znovu při dalším „Odesláno“.
   */
  async action({ session, id, action, body }) {
    if (!isFulfillmentAction(action)) throw new FulfillmentError(400, 'invalid_action', 'Neznámý krok');
    const v = await this._find(id);
    if (!isPaperDelivery(v.deliveryMethod)) throw new FulfillmentError(409, 'not_paper', 'Voucher není tištěný');
    const from = fulfillmentFrom(action, v.deliveryMethod);
    if (!from.length) throw new FulfillmentError(409, 'invalid_action', 'Tento krok pro tento způsob doručení neexistuje');

    const by = String(session?.username || '?').slice(0, 100);
    const now = new Date();
    const to = FULFILLMENT_TARGET[action];
    const note = String(body?.note ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
    const data: any =
      action === 'resend'
        ? // shippedAt zůstává (doplatek po prvním odeslání nevracíme), e-mail „odesláno“ půjde znovu
          { fulfillmentStatus: to, shippedMailSentAt: null, fulfillmentMailError: null }
        : { fulfillmentStatus: to, [`${action}At`]: now, [`${action}By`]: by };
    if (action === 'shipped') {
      const raw = String(body?.trackingNumber ?? '').trim();
      if (TRACKED_DELIVERY.includes(v.deliveryMethod)) {
        const tracking = normalizeTracking(raw, v.deliveryMethod);
        if (!tracking) {
          throw new FulfillmentError(400, 'invalid_trackingNumber', 'Zadejte podací číslo z České pošty (např. RR123456789CZ)');
        }
        data.trackingNumber = tracking;
      } else if (v.deliveryMethod === 'alzabox' && raw) {
        // AlzaBox: číslo nepovinné (kód k vyzvednutí posílá příjemci Alza), když je — pro dohledání
        const tracking = normalizeTracking(raw, 'alzabox');
        if (!tracking) throw new FulfillmentError(400, 'invalid_trackingNumber', 'Číslo zásilky — jen písmena a číslice (6–20), nebo nechte prázdné');
        data.trackingNumber = tracking;
      } else {
        data.trackingNumber = null;
      }
    }
    // Vytištěno se nezapsalo (zakázka šla rovnou na „připraveno“ / „odesláno“) — doplnit kdy
    if (!['printed', 'done', 'resend'].includes(action) && !v.printedAt) {
      data.printedAt = now;
      data.printedBy = by;
    }
    const history = Array.isArray(v.fulfillmentHistory) ? v.fulfillmentHistory : [];
    data.fulfillmentHistory = [
      ...history,
      { at: now.toISOString(), by, action, ...(data.trackingNumber ? { tracking: data.trackingNumber } : {}), ...(note ? { note } : {}) },
    ].slice(-HISTORY_MAX);

    const won = await this._set(v.documentId, data, { fulfillmentStatus: { $in: from } });
    if (!won) throw new FulfillmentError(409, 'stale', ACTION_MESSAGE[action]);
    strapi.log.info(`voucher paper: ${v.idVoucher} → ${action} · ${by}`);

    // s345: krok ve frontě = voucher je vytištěný → úkol „vytisknout a zabalit“ je hotový
    if (action !== 'resend') await this._closePrintTask(v.documentId, 'done', { by, role: session?.role, text: `Ve frontě: ${ACTION_DONE_TEXT[action] || action}` });

    const kind = FULFILLMENT_MAIL[action];
    if (kind) await this.sendMail(kind, v.documentId);
    const fresh = await this._find(v.documentId);
    return mapPaper(fresh, await this._cardPaid([fresh.documentId]));
  },

  /**
   * Admin: „Poslat znovu“ — jen e-mail, který k aktuálnímu stavu patří a ještě neodešel.
   * s347: u „odesláno“ (AlzaBox / doporučeně) s ním jde doplnit nebo opravit číslo zásilky —
   * „Odesláno“ se kliklo dřív, než bylo číslo; po odeslání e-mailu už číslo neměníme.
   */
  async resendMail({ session = null, id, kind, trackingNumber = undefined }: any) {
    let v = await this._find(id);
    if (!isPaperDelivery(v.deliveryMethod) || !v.email) throw new FulfillmentError(409, 'no_email', 'Voucher nemá e-mail');
    const allowed =
      kind === 'paid'
        ? !v.paidMailSentAt && v.fulfillmentStatus !== 'cancelled'
        : kind === 'ready'
          ? !v.readyMailSentAt && ['ready', 'done'].includes(v.fulfillmentStatus) && v.deliveryMethod === 'pickup'
          : kind === 'shipped'
            ? !v.shippedMailSentAt && ['shipped', 'done'].includes(v.fulfillmentStatus) && SHIPPED_DELIVERY.includes(v.deliveryMethod)
            : false;
    if (!allowed) throw new FulfillmentError(409, 'mail_not_needed', 'Tento e-mail už odešel nebo teď nepatří');
    const raw = String(trackingNumber ?? '').trim();
    if (kind === 'shipped' && raw && (TRACKED_DELIVERY.includes(v.deliveryMethod) || v.deliveryMethod === 'alzabox')) {
      const tracking = normalizeTracking(raw, v.deliveryMethod);
      if (!tracking) {
        throw new FulfillmentError(
          400,
          'invalid_trackingNumber',
          v.deliveryMethod === 'alzabox' ? 'Číslo zásilky — jen písmena a číslice (6–20)' : 'Zadejte podací číslo z České pošty (např. RR123456789CZ)'
        );
      }
      if (tracking !== v.trackingNumber) {
        const by = String(session?.username || '?').slice(0, 100);
        const history = Array.isArray(v.fulfillmentHistory) ? v.fulfillmentHistory : [];
        const won = await this._set(
          v.documentId,
          {
            trackingNumber: tracking,
            fulfillmentHistory: [...history, { at: new Date().toISOString(), by, action: 'tracking', tracking }].slice(-HISTORY_MAX),
          },
          { shippedMailSentAt: { $null: true } }
        );
        if (!won) throw new FulfillmentError(409, 'mail_not_needed', 'Tento e-mail už odešel nebo teď nepatří');
        strapi.log.info(`voucher paper: ${v.idVoucher} → číslo zásilky ${tracking} · ${by}`);
        v = await this._find(v.documentId);
      }
    }
    const r = await this.sendMail(kind, v.documentId);
    if (!r.ok) throw new FulfillmentError(502, 'mail_failed', `E-mail neodešel: ${r.error}`);
    const fresh = await this._find(v.documentId);
    return mapPaper(fresh, await this._cardPaid([fresh.documentId]));
  },

  /** Adresa a otevírací doba salonu z CMS (Kontakt) — do e-mailů, ne natvrdo v kódu. */
  async _salonContact() {
    try {
      const c = await strapi.documents('api::contact.contact').findFirst({
        status: 'published',
        fields: ['address', 'openHours', 'openHoursShort', 'phone', 'linkToMap'],
      });
      return {
        address: htmlToText(c?.address),
        hours: String(c?.openHoursShort || '').trim() || htmlToText(c?.openHours),
        phone: String(c?.phone || '').trim(),
        mapUrl: String(c?.linkToMap || '').trim(),
      };
    } catch (e) {
      strapi.log.warn(`voucher paper: kontakt salonu se nenačetl — ${e.message}`);
      return { address: '', hours: '', phone: '', mapUrl: '' };
    }
  },

  /**
   * E-mail zakázky (1 = zaplaceno, připravujeme; 2 = připraveno k vyzvednutí; 3 = odesláno).
   * Odejde nejvýš jednou: `<kind>MailSentAt` se zapíše podmíněně až po úspěchu; chyba → `fulfillmentMailError`.
   * Nikdy nehází — vrací {ok, error}. PDF voucheru se nepřikládá (tištěný voucher).
   */
  async sendMail(kind: 'paid' | 'ready' | 'shipped', documentId: string) {
    const sentField = `${kind}MailSentAt`;
    try {
      const v = await this._find(documentId);
      if (v[sentField]) return { ok: true, already: true };
      if (!v.email) return { ok: false, error: 'bez e-mailu' };
      const secret = process.env.CAMPAIGN_SEND_SECRET;
      if (!secret) throw new Error('CAMPAIGN_SEND_SECRET není nastaven');
      const salon = await this._salonContact();
      const res = await fetch(`${CLIENT_URL}/api/send-voucher-fulfillment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-campaign-secret': secret },
        body: JSON.stringify({
          kind,
          email: v.email,
          // s331: oslovení jen jménem kupujícího ze salonu; web jméno nesbírá → neutrální pozdrav
          buyerName: greetingName(v.name, v.recipientName),
          forName: v.for || '',
          voucherId: v.idVoucher,
          sum: Number(v.sum) || 0,
          serviceName: v.serviceName || null,
          delivery: v.deliveryMethod,
          deliveryLabel: DELIVERY_LABEL[v.deliveryMethod] || '',
          surcharge: Number(v.surcharge) || 0,
          ...surchargeSplit(v),
          validUntil: v.datePay ? validUntilOf(ymdOf(v.datePay)) : '',
          recipientName: v.recipientName || '',
          address: v.addressStreet ? { street: v.addressStreet, city: v.addressCity || '', zip: v.addressZip || '' } : null,
          pickupPoint: v.pickupPoint || null,
          trackingNumber: v.trackingNumber || '',
          trackingUrl: (v.trackingNumber && trackingUrl(v.trackingNumber, v.deliveryMethod)) || '',
          // den odeslání (pošta: „kdyby do 5 pracovních dnů nedorazil…“)
          shippedDate: v.shippedAt
            ? new Intl.DateTimeFormat('cs-CZ', { timeZone: 'Europe/Prague', day: 'numeric', month: 'numeric', year: 'numeric' }).format(new Date(v.shippedAt))
            : '',
          // obyčejné psaní poslané podruhé (po „Odeslat znovu“)
          resent: Array.isArray(v.fulfillmentHistory) && v.fulfillmentHistory.some((h) => h?.action === 'resend'),
          salon,
        }),
        signal: AbortSignal.timeout(20_000),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
      await this._set(documentId, { [sentField]: new Date(), fulfillmentMailError: null }, { [sentField]: { $null: true } });
      strapi.log.info(`voucher paper: e-mail ${kind} k voucheru ${v.idVoucher} odeslán`);
      return { ok: true };
    } catch (e) {
      const error = String(e?.message || 'E-mail se nepodařilo odeslat').slice(0, 300);
      strapi.log.error(`voucher paper: e-mail ${kind} k voucheru ${documentId} neodešel — ${error}`);
      await this._set(documentId, { fulfillmentMailError: `${kind}: ${error}` }).catch(() => {});
      return { ok: false, error };
    }
  },

  /**
   * Tiskové PDF A4 (Pantum, růžový papír). Skládá ho web (pdf-lib, šablony print-a4) —
   * Strapi jen ověří sezení a voucher a PDF předá dál. Jen zaplacený, nevrácený voucher.
   */
  async printPdf({ id }) {
    const v = await this._find(id);
    if (!v.datePay) throw new FulfillmentError(409, 'not_paid', 'Voucher není zaplacený');
    if (v.paymentStatus === 'refunded') throw new FulfillmentError(409, 'refunded', 'Za voucher byly vráceny peníze — netisknout');
    if (!v.serviceName && !PRINT_AMOUNTS.includes(Number(v.sum))) {
      throw new FulfillmentError(
        409,
        'no_template',
        `Pro částku ${Number(v.sum)} Kč není tisková šablona (jen ${PRINT_AMOUNTS.join(' / ')} Kč nebo voucher na službu)`
      );
    }
    const secret = process.env.CAMPAIGN_SEND_SECRET;
    if (!secret) throw new FulfillmentError(503, 'not_configured', 'CAMPAIGN_SEND_SECRET není nastaven');
    const res = await fetch(`${CLIENT_URL}/api/voucher-print`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-campaign-secret': secret },
      body: JSON.stringify({
        amount: v.serviceName ? null : Number(v.sum),
        serviceTitle: v.serviceName || null,
        forName: v.for || '',
        validUntil: validUntilOf(ymdOf(v.datePay)),
        idVoucher: v.idVoucher,
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new FulfillmentError(502, 'print_failed', `PDF se nepodařilo vytvořit: ${data?.error || res.status}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    return { buffer: buf, filename: `voucher-${String(v.idVoucher).replace(/[^\w-]/g, '')}-tisk.pdf` };
  },

  /** Vrácení peněz (voucher-payments.refund): zakázka končí, nic se netiskne ani neposílá. */
  async cancel(documentId: string) {
    const won = await this._set(
      documentId,
      { fulfillmentStatus: 'cancelled', fulfillmentCancelledAt: new Date() },
      { fulfillmentStatus: { $in: ['new', 'printed', 'ready', 'shipped', 'done'] } }
    );
    await this._closePrintTask(documentId, 'cancel', { by: 'Systém', role: 'owner', text: 'Peníze vráceny — voucher se netiskne' });
    return won;
  },

  /**
   * s345: úkol „Vytisknout a zabalit“ po zaplacení tištěného voucheru na webu. Komu: administrátorka
   * ze směny (rozpis `shift`), která se zakázkou bude zabývat — dnes, když salon ještě má otevřeno,
   * jinak nejbližší další směna. Jméno z rozpisu nejde jednoznačně přiřadit → všem administrátorkám.
   * Nikdy nehází: chyba úkolu nesmí shodit platbu ani e-mail.
   */
  async createPrintTask(documentId: string, now = new Date()) {
    try {
      const v = await this._find(documentId);
      if (!isPaperDelivery(v.deliveryMethod) || v.deliveryMethod === 'handover' || v.fulfillmentStatus !== 'new') return null;
      const today = pragueDateOf(now);
      const [weeks, hours, admins] = await Promise.all([
        strapi.documents(SHIFT_UID).findMany({ status: 'draft', filters: { from: { $in: dutyMondays(today) } }, fields: ['from'], populate: { days: true }, limit: 10 }),
        strapi.documents(SALON_HOUR_UID).findMany({ filters: { date: { $eq: today } }, fields: ['closeMin'], limit: 1 }),
        findWorkingAdmins(strapi),
      ]);
      const duty = pickDutyDay(new Map(weeks.map((w) => [String(w.from).slice(0, 10), w.days || {}])), {
        today,
        nowMin: pragueMinOf(now),
        closeMin: hours.length ? (hours[0].closeMin ?? null) : undefined,
      });
      const person = matchDutyAdmin(duty.name, admins);
      const { title, description } = printTaskText(v, { duty: person ? '' : duty.name });
      const res = await tasksSvc().createSystem({ source: printTaskSource(v.documentId), title, description, dueDate: duty.date, personal: person?.documentId || null, now });
      strapi.log.info(`voucher paper: ${v.idVoucher} → úkol ${res.created ? 'vytvořen' : 'už existuje'} · ${duty.date} · ${person ? person.name : `všem (rozpis: ${duty.name || '—'})`}`);
      return res;
    } catch (e) {
      strapi.log.error(`voucher paper: úkol k voucheru ${documentId} se nepodařilo vytvořit — ${e?.message || e}`);
      return null;
    }
  },

  /** s345: uzavřít / zrušit úkol „Vytisknout a zabalit“. Chyba úkolu krok ve frontě neshodí. */
  async _closePrintTask(documentId: string, action: 'done' | 'cancel', { by, role, text }: { by: string; role?: string; text: string }) {
    try {
      await tasksSvc().closeBySource(printTaskSource(documentId), { action, by, role: role || 'owner', text });
    } catch (e) {
      strapi.log.error(`voucher paper: úkol k voucheru ${documentId} se nepodařilo uzavřít — ${e?.message || e}`);
    }
  },
};
