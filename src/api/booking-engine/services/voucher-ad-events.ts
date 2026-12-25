// @ts-nocheck
/**
 * Purchase za voucher do Meta a Google ze serveru (s354).
 *
 * Dřív událost posílala jen stránka „Děkujeme“: kdo se z Comgate nevrátil (nebo se vrátil
 * v jiném prohlížeči), v reklamních účtech chyběl. Teď ji posílá server po potvrzení platby.
 *
 *  - Web pošle s objednávkou `tracking` (consent, fbp, fbc, externalId, gclid…) JEN se souhlasem
 *    s cookies; souhlas se uloží k platbě (`adConsent`), údaje + IP a prohlížeč do `adTracking`.
 *    Bez `adConsent === true` se neposílá nic.
 *  - Bez souhlasu, bez env, mimo ostrý web nebo u testovací platby se údaje neukládají a
 *    `serverPurchase` ve stavu objednávky chybí → událost případně pošle stránka (souhlas až po
 *    objednávce). Přes CAPI nikdy obě strany: Meta slučuje podle ID jen dvojici prohlížeč + server,
 *    dvě serverové události se stejným ID počítá dvakrát.
 *  - Výsledek zvlášť pro Meta a Google v `adEvents`:
 *      { meta:   { sentAt, eventId, fbtraceId } | { error, status, attempts, lastTryAt },
 *        google: { sentAt, transactionId, requestId, validateOnly } | { error, … } }
 *    `requestId` = číslo dávky v Data Manager API; 200 od Googlu znamená jen „přijato
 *    ke zpracování“, konečný výsledek se dá zjistit právě podle něj (requestStatus:retrieve).
 *  - Co neprošlo, opakuje cron každých 15 min nejvýš 3 dny; odmítnutá data (HTTP 400) 3×.
 *    Vypršel-li čas až po odeslání (`unsure`), neopakuje se: událost mohla dojít a podruhé by se
 *    započítala znovu.
 *  - ID události = ID objednávky (documentId platby): Meta `event_id`, Google `transactionId`,
 *    a stejné ID má i stránka „Děkujeme“ (`orderId` ve stavu objednávky).
 *  - `adTracking` (IP, prohlížeč, cookies) se smaže hned po odeslání, nejpozději po 7 dnech.
 */
import { buildPurchaseEvent, capiConfig, fbcOf, sendCapi } from '../../../utils/meta-capi';
import { clickIds, dmConfig, getAccessToken, hashHex, ingest, normalizeEmail, normalizePhone } from '../../../utils/google-ads-dm';
import { chargedOf } from './voucher-payments-core';

const UID = 'api::voucher-payment.voucher-payment';
const VOUCHER_UID = 'api::voucher.voucher';
const SITE_URL = (process.env.PUBLIC_SITE_URL || 'https://barbitch.cz').replace(/\/+$/, '');
const DAY = 86400_000;
const RETRY_DAYS = 3;
const KEEP_DAYS = 7;
const MAX_REJECTED = 3;
const TIMEOUT_MS = 15_000;

const KEYS = ['fbp', 'fbc', 'externalId', 'gclid', 'gbraid', 'wbraid'];
const str = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);

const configs = (env) => {
  const meta = capiConfig(env);
  const google = dmConfig(env);
  const actionId = env.GOOGLE_DM_CONVERSION_ACTION_PURCHASE;
  return meta && google && actionId ? { meta, google, actionId } : null;
};

/** Souhlas s cookies u objednávky — ukládá se k platbě. Jen výslovné `true`. */
export const consentOf = (raw) => raw?.consent === true;

/** Co uložit k platbě; null = server událost neposílá (zůstává na stránce „Děkujeme“). */
export function trackingFor({ raw, ip, userAgent, test, env = process.env }) {
  if (!consentOf(raw) || test || !configs(env)) return null;
  const out: Record<string, string> = {};
  for (const k of KEYS) {
    const v = str(raw[k], 500);
    if (v) out[k] = v;
  }
  const realIp = str(ip, 64);
  if (realIp && realIp !== 'unknown') out.ip = realIp;
  const ua = str(userAgent, 500);
  if (ua) out.userAgent = ua;
  return out;
}

/** Událost pro Google; null — není podle čeho spárovat. */
export function buildGooglePurchase({ id, paidAt, value, email, phone, tracking, attribution }) {
  const userIdentifiers = [];
  if (email?.trim()) userIdentifiers.push({ emailAddress: hashHex(normalizeEmail(email)) });
  if (phone?.trim()) userIdentifiers.push({ phoneNumber: hashHex(normalizePhone(phone)) });
  const fromCookies = clickIds({ last: tracking });
  const adIdentifiers = Object.keys(fromCookies).length ? fromCookies : clickIds(attribution);
  if (!userIdentifiers.length && !Object.keys(adIdentifiers).length) return null;
  return {
    destinationReferences: ['google-ads'],
    transactionId: id,
    eventTimestamp: paidAt.toISOString(),
    eventSource: 'WEB',
    conversionValue: value,
    currency: 'CZK',
    consent: { adUserData: 'CONSENT_GRANTED', adPersonalization: 'CONSENT_GRANTED' },
    ...(userIdentifiers.length && { userData: { userIdentifiers } }),
    ...(Object.keys(adIdentifiers).length && { adIdentifiers }),
  };
}

/** Hotovo = odesláno, není co poslat, nebo data třikrát odmítnuta. */
const finished = (r) => Boolean(r && (r.sentAt || r.skipped || r.unsure || (r.status === 400 && r.attempts >= MAX_REJECTED)));

const failure = (prev, now, status, message) => ({
  error: String(message || '?').slice(0, 300),
  ...(status && { status }),
  attempts: (Number(prev?.attempts) || 0) + 1,
  lastTryAt: now.toISOString(),
});

const isTimeout = (e) => e?.name === 'TimeoutError' || e?.name === 'AbortError';

// jeden PM2 proces: platba a cron neposílají stejnou událost naráz
const inFlight = new Set<number>();

export default {
  consentOf,
  trackingFor,

  /** Pošle, co ještě neodešlo. Nikdy nevyhazuje — platbu ani e-mail nesmí shodit. */
  async send(paymentId, { env = process.env, fetchImpl = fetch, now = new Date() } = {}) {
    if (inFlight.has(paymentId)) return null;
    inFlight.add(paymentId);
    try {
      const p = await strapi.db.query(UID).findOne({ where: { id: paymentId } });
      const cfg = configs(env);
      if (!cfg || p?.adConsent !== true || !p.adTracking || !p.paidAt || p.test) return null;
      const voucher = await strapi.db.query(VOUCHER_UID).findOne({ where: { documentId: p.voucherDocId }, select: ['phone'] });

      const prev = p.adEvents || {};
      const t = p.adTracking;
      const paidAt = new Date(p.paidAt);
      const base = { paidAt, value: chargedOf(p), email: p.email, phone: voucher?.phone };
      const timed = (url, init) => fetchImpl(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });

      const toMeta = async () => {
        if (finished(prev.meta)) return prev.meta;
        try {
          const event = buildPurchaseEvent({
            ...base,
            eventId: p.documentId,
            sourceUrl: `${SITE_URL}/darkovy-voucher`,
            fbp: t.fbp,
            fbc: fbcOf(t.fbc, p.attribution),
            externalId: t.externalId,
            ip: t.ip,
            userAgent: t.userAgent,
          });
          const r = await sendCapi(cfg.meta, event, timed);
          if (!r.ok) return failure(prev.meta, now, r.status, r.body?.error?.message || `HTTP ${r.status}`);
          return { sentAt: now.toISOString(), eventId: p.documentId, ...(r.body?.fbtrace_id && { fbtraceId: String(r.body.fbtrace_id) }) };
        } catch (e) {
          return { ...failure(prev.meta, now, null, e.message), ...(isTimeout(e) && { unsure: true }) };
        }
      };

      const toGoogle = async () => {
        if (finished(prev.google)) return prev.google;
        let posted = false;
        try {
          const event = buildGooglePurchase({ ...base, id: p.documentId, tracking: t, attribution: p.attribution });
          if (!event) return { skipped: 'no_identifiers' };
          const token = await getAccessToken(cfg.google, timed);
          posted = true;
          const r = await ingest(cfg.google, token, cfg.actionId, [event], timed);
          if (!r.ok) return failure(prev.google, now, r.status, r.body?.error?.message || `HTTP ${r.status}`);
          return {
            sentAt: now.toISOString(),
            transactionId: p.documentId,
            requestId: r.body?.requestId ? String(r.body.requestId) : null,
            validateOnly: cfg.google.validateOnly,
          };
        } catch (e) {
          return { ...failure(prev.google, now, null, e.message), ...(posted && isTimeout(e) && { unsure: true }) };
        }
      };

      const [meta, google] = await Promise.all([toMeta(), toGoogle()]);
      const done = finished(meta) && finished(google);
      await strapi.db.query(UID).update({
        where: { id: p.id },
        data: { adEvents: { meta, google }, ...(done && { adTracking: null }) },
      });
      for (const [name, r] of Object.entries({ Meta: meta, Google: google })) {
        if (r.error) strapi.log.error(`voucher-ad-events: ${name} · voucher ${p.idVoucher} · pokus ${r.attempts} — ${r.error}`);
      }
      if (done) {
        strapi.log.info(
          `voucher-ad-events: Purchase · voucher ${p.idVoucher} · Meta ${meta.sentAt ? 'OK' : '—'} · Google ${google.sentAt ? `OK, requestId ${google.requestId}` : '—'}`
        );
      }
      return { meta, google };
    } catch (e) {
      strapi.log.error(`voucher-ad-events: platba ${paymentId} — ${e.message}`);
      return null;
    } finally {
      inFlight.delete(paymentId);
    }
  },

  /** Cron: dopošle neodeslané (3 dny) a smaže uložené údaje prohlížeče starší 7 dní. */
  async retry(now = new Date()) {
    const rows = await strapi.db.query(UID).findMany({
      where: {
        paymentStatus: 'paid',
        adTracking: { $notNull: true },
        paidAt: { $gte: new Date(now.getTime() - RETRY_DAYS * DAY) },
      },
      select: ['id'],
      orderBy: { id: 'asc' },
      limit: 50,
    });
    for (const r of rows) await this.send(r.id, { now });
    await strapi.db.query(UID).updateMany({
      where: { adTracking: { $notNull: true }, createdAt: { $lt: new Date(now.getTime() - KEEP_DAYS * DAY) } },
      data: { adTracking: null },
    });
    return rows.length;
  },
};
