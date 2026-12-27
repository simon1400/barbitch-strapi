// @ts-nocheck
// Отправка маркетинговых кампаний (win-back, birthday; письма «дозапись в окно» удалены в s197).
//
// ЗАЧЕМ ЭТОТ СЛОЙ (s175). Раньше админка ходила напрямую в client-роут
// POST /api/send-bulk-email, который был открыт в интернет без авторизации:
// кто угодно мог слать до 100 писем за запрос от имени info@barbitch.cz на
// произвольные адреса. Спам с нашего верифицированного домена убивает
// доставляемость ВСЕХ писем салона — включая подтверждения броней.
// Плюс ни один из трёх путей отправки не проверял отписку: клиент, ответивший
// NEZASÍLAT, всё равно получал письмо со скидкой.
//
// Схема теперь: админка → ЭТА ручка (JWT владельца) → client-роут (серверный
// секрет CAMPAIGN_SEND_SECRET, в браузер он не попадает) → Resend.
// Фильтрация живёт ЗДЕСЬ, а не в UI: обойти её из браузера нельзя.
//
// Правовая модель (Чехия/ЕС, ZoEK §7): существующим клиентам можно писать про
// похожие услуги без предварительного согласия, если адрес получен в связи с
// оказанием услуги и в каждом письме есть простой отказ. Поэтому по умолчанию
// действует opt-out: режем reminderOptOut / blacklisted. Строгий режим
// (только явное marketingConsent) включается env CAMPAIGN_REQUIRE_CONSENT=true —
// сейчас согласие отметили 3 клиента из 1908, так что строгий режим означал бы
// фактическую остановку рассылок; выбор осознанно оставлен владельцу.

import { refusedInCabinet, unsubscribeLinks } from '../../../utils/unsubscribe-token';

const CLIENT_UID = 'api::client.client';

// Белый список шаблонов = имена файлов в client/src/app/api/email-templates/.
// Нужен не только для порядка: client-роут подставляет имя в path.join, т.е.
// без списка «шаблон» вида ../../../secret читал бы посторонние .html с диска.
export const TEMPLATES = new Set([
  'win-back',
  'birthday-discount',
  // s323: декабрьские рассылки (отложенные кампании, services/scheduled.ts)
  'xmas-termine',
  'xmas-voucher',
  'silvestr',
  'pf-2027',
]);

const MAX_RECIPIENTS = 1000;

// Тот же критерий валидности адреса, что в review-request: «есть собака» мало,
// в базе лежат заглушки и опечатки с пробелом, а bounce бьёт по репутации домена.
// Только ASCII: Resend отклоняет адрес с «á»/кириллицей (422 validation_error) —
// и вместе с ним ВСЮ пачку из 100 писем (8.12: 2 таких адреса → 200 не ушло).
export const EMAIL_RE = /^[!-?A-~]+@[!-?A-~]+\.[A-Za-z]{2,}$/;

const CLIENT_URL = process.env.PUBLIC_SITE_URL || 'https://barbitch.cz';

export class CampaignError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

// Все клиенты с почтой одной выборкой → карта lower(email) → флаги.
// Полный проход (≈1900 строк, 4 поля) вместо фильтра $in намеренно: $in в
// Postgres регистрозависим, а в базе адреса записаны вперемешку («Lenka.S@…»),
// и точечный запрос молча не нашёл бы часть клиентов — то есть пропустил бы
// отписавшихся. Кампании отправляются штучно, лишний запрос тут не жалко.
export const loadClientFlags = async () => {
  const map = new Map();
  const PAGE = 500;
  for (let start = 0; ; start += PAGE) {
    const rows = await strapi.documents(CLIENT_UID).findMany({
      fields: ['name', 'email', 'blacklisted', 'reminderOptOut', 'marketingConsent', 'marketingConsentAt'],
      start,
      limit: PAGE,
    });
    for (const c of rows) {
      const key = String(c.email || '').trim().toLowerCase();
      if (!key) continue;
      const prev = map.get(key);
      // одна почта может быть у нескольких карточек (дубли клиентов) —
      // берём СТРОГИЙ вариант: любой запрет по любой карточке запрещает
      map.set(key, {
        // карточка для ссылки отписки (s271): отписка по ней снимает и все дубли с этой почтой
        docId: prev?.docId || c.documentId,
        name: prev?.name || c.name || '',
        blacklisted: Boolean(prev?.blacklisted) || Boolean(c.blacklisted),
        reminderOptOut: Boolean(prev?.reminderOptOut) || Boolean(c.reminderOptOut) || refusedInCabinet(c),
        marketingConsent: Boolean(prev?.marketingConsent) || Boolean(c.marketingConsent),
      });
    }
    if (rows.length < PAGE) break;
  }
  return map;
};

export default {
  // recipients: [{ email, variables? }]; session — проверенная сессия владельца
  async send({ template, subject, recipients, source = 'admin' }, session) {
    if (!TEMPLATES.has(String(template || ''))) {
      throw new CampaignError(400, 'unknown_template', `Neznámá šablona: ${template}`);
    }
    if (!subject || typeof subject !== 'string') {
      throw new CampaignError(400, 'no_subject', 'Chybí předmět e-mailu');
    }
    if (!Array.isArray(recipients) || recipients.length === 0) {
      throw new CampaignError(400, 'no_recipients', 'Chybí příjemci');
    }
    if (recipients.length > MAX_RECIPIENTS) {
      throw new CampaignError(400, 'too_many', `Najednou lze odeslat max. ${MAX_RECIPIENTS} e-mailů`);
    }

    const out = await this.deliver({ template, subject, recipients });
    strapi.log.info(
      `campaign send by ${session?.username || '?'}: ${template} → ${out.successful}/${out.acceptedEmails.length} sent, ` +
      `skipped ${JSON.stringify(out.skipped)} (source ${source})`
    );
    // sentEmails нужны админке: в журнал «Psáno» идут только ушедшие письма (s362)
    const { failedEmails: _f, quotaExceeded: _q, ...rest } = out;
    return rest;
  },

  // s323: фильтры + отправка без HTTP-сессии — общая для ручки владельца и
  // отложенных кампаний (cron). Шаблон/тему проверяет вызывающий.
  // flags можно передать готовыми (cron шлёт пачками и не хочет каждый раз
  // перечитывать базу), но по умолчанию читаем свежие — отписка во время
  // рассылки должна сработать.
  async deliver({ template, subject, recipients, flags: givenFlags = null }) {
    const secret = process.env.CAMPAIGN_SEND_SECRET;
    if (!secret) {
      throw new CampaignError(503, 'not_configured', 'CAMPAIGN_SEND_SECRET není nastaven');
    }

    const requireConsent = process.env.CAMPAIGN_REQUIRE_CONSENT === 'true';
    const flags = givenFlags || (await loadClientFlags());

    const skipped = { invalid: 0, duplicate: 0, optOut: 0, blacklisted: 0, noConsent: 0 };
    // почему конкретный адрес не получил письмо — показываем владельцу в UI
    const skippedDetail = [];
    const seen = new Set();
    const accepted = [];

    for (const r of recipients) {
      const email = String(r?.email || '').trim();
      const key = email.toLowerCase();
      if (!EMAIL_RE.test(email)) { skipped.invalid += 1; skippedDetail.push({ email, reason: 'invalid' }); continue; }
      if (seen.has(key)) { skipped.duplicate += 1; continue; }
      seen.add(key);

      const f = flags.get(key);
      if (f?.blacklisted) { skipped.blacklisted += 1; skippedDetail.push({ email, reason: 'blacklisted' }); continue; }
      if (f?.reminderOptOut) { skipped.optOut += 1; skippedDetail.push({ email, reason: 'optOut' }); continue; }
      // строгий режим: нужен явный marketingConsent (адрес не из базы — тоже мимо)
      if (requireConsent && !f?.marketingConsent) {
        skipped.noConsent += 1;
        skippedDetail.push({ email, reason: 'noConsent' });
        continue;
      }
      // Ссылка отписки и List-Unsubscribe (s271) — только у адресов из базы клиентов.
      // Ставится ПОСЛЕ переменных из админки: подменить её из браузера нельзя.
      // Адрес не из базы или нет секрета → client-роут оставит прежнюю отписку письмом.
      const links = f?.docId ? unsubscribeLinks(f.docId, 'campaign') : null;
      const { unsubscribeUrl: _fromBrowser, ...vars } = r?.variables || {};
      accepted.push({
        email,
        variables: { ...vars, ...(links ? { unsubscribeUrl: links.pageUrl } : {}) },
        ...(links ? { headers: links.headers } : {}),
      });
    }

    if (accepted.length === 0) {
      return {
        total: recipients.length,
        successful: 0,
        failed: 0,
        skipped,
        skippedDetail,
        acceptedEmails: [],
        sentEmails: [],
        failedEmails: [],
        quotaExceeded: null,
        requireConsent,
      };
    }

    const res = await fetch(`${CLIENT_URL}/api/send-bulk-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-campaign-secret': secret },
      body: JSON.stringify({ template, subject, recipients: accepted }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new CampaignError(res.status === 403 ? 500 : res.status || 500,
        'send_failed', data?.error || `Odeslání selhalo (${res.status})`);
    }

    // s323: кому письмо реально ушло — по ответу client-роута (results по порядку адресов)
    const results = Array.isArray(data.results) ? data.results : [];
    const sentEmails = [];
    const failedEmails = [];
    accepted.forEach((a, i) => {
      if (results[i]?.status === 'fulfilled') sentEmails.push(a.email);
      else failedEmails.push(a.email);
    });

    return {
      total: recipients.length,
      successful: data.successful ?? 0,
      failed: data.failed ?? 0,
      skipped,
      skippedDetail,
      acceptedEmails: accepted.map((a) => a.email),
      sentEmails,
      failedEmails,
      quotaExceeded: data.quotaExceeded || null,
      requireConsent,
    };
  },


  // Письмо «voucher zaplacen» одному покупателю (страница «Potvrzení voucheru»).
  // Тот же прокси, что у рассылок: браузер сюда, отсюда — в client-роут с
  // серверным секретом. Отписка/чёрный список тут НЕ проверяются намеренно:
  // это транзакционное письмо об оплаченном покупателем ваучере, а не маркетинг.
  async sendVoucherConfirmation(payload, session) {
    const { email, buyerName, recipientName, voucherId, validUntil, serviceName, attachPdfSum } = payload || {};
    const addr = String(email || '').trim();
    if (!EMAIL_RE.test(addr)) {
      throw new CampaignError(400, 'invalid_email', 'Neplatná e-mailová adresa');
    }
    // s331: jméno kupujícího nepovinné (web ho nesbírá) — client pak osloví neutrálně
    for (const [key, value] of Object.entries({ recipientName, voucherId, validUntil })) {
      if (!String(value || '').trim()) {
        throw new CampaignError(400, 'missing_field', `Chybí pole ${key}`);
      }
    }

    const secret = process.env.CAMPAIGN_SEND_SECRET;
    if (!secret) {
      throw new CampaignError(503, 'not_configured', 'CAMPAIGN_SEND_SECRET není nastaven');
    }

    const res = await fetch(`${CLIENT_URL}/api/send-confirmation-voucher`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-campaign-secret': secret },
      body: JSON.stringify({
        email: addr,
        buyerName: String(buyerName ?? '').trim(),
        recipientName: String(recipientName).trim(),
        voucherId: String(voucherId).trim(),
        validUntil: String(validUntil).trim(),
        // s274: voucher na konkrétní službu — jiná pravidla v e-mailu (nepovinné)
        ...(String(serviceName || '').trim() ? { serviceName: String(serviceName).trim().slice(0, 200) } : {}),
        // s275: platba kartou — e-mail rovnou s PDF voucheru (částka = šablona, u služby se nepoužije)
        ...(Number(attachPdfSum) > 0 ? { attachPdf: true, sum: Number(attachPdfSum) } : {}),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new CampaignError(
        res.status === 403 ? 500 : res.status || 500,
        'send_failed',
        data?.error || `Odeslání selhalo (${res.status})`
      );
    }

    strapi.log.info(
      `voucher confirmation by ${session?.username || '?'}: ${String(voucherId).trim()} → ${addr}`
    );
    return { success: true };
  },
};
