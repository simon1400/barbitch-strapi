// @ts-nocheck
// Отписка по ссылке из письма (s271).
//
// Флаг тот же, что и раньше — `client.reminderOptOut`: его проверяют напоминание
// «Čas na další návštěvu», просьба об отзыве и маркетинговые рассылки (campaign).
// Отписка одним кликом снимает клиента со ВСЕХ этих писем; транзакционные
// (подтверждение, напоминание о брони, отмена) идут как раньше.
//
// Дубли карточек: у одной почты бывает несколько клиентов. Флаг ставим/снимаем
// у всех карточек с этой почтой (сравнение без регистра, `$eqi`) — иначе письмо
// ушло бы по второй карточке. Campaign и так берёт строгий вариант по почте.
//
// Журнал — api::unsubscribe.unsubscribe-log: каждая смена статуса = строка;
// причина из опроса дописывается в последнюю строку «unsubscribe» этого клиента.
// Повторная отписка уже отписанного (кнопка почтовика жмётся дважды, сканер
// ссылок) — без новой строки.

import {
  verifyUnsubscribeToken,
  maskEmail,
  reasonOf,
  refusedInCabinet,
  UNSUBSCRIBE_COMMENT_MAX,
} from '../../../utils/unsubscribe-token';

import { nextNotice } from '../../../utils/marketing-notice';

const CLIENT_UID = 'api::client.client';
const LOG_UID = 'api::unsubscribe.unsubscribe-log';

// Odhlášená = příznak, nebo odmítnutí v kabinetu před s340 (viz refusedInCabinet).
const FLAG_FIELDS = ['name', 'email', 'reminderOptOut', 'marketingConsent', 'marketingConsentAt'];
const isOptedOut = (c) => Boolean(c?.reminderOptOut) || refusedInCabinet(c);

class UnsubscribeError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export default {
  async _client(token) {
    const docId = verifyUnsubscribeToken(token);
    if (!docId) throw new UnsubscribeError(404, 'invalid_token');
    const c = await strapi.documents(CLIENT_UID).findOne({
      documentId: docId,
      fields: FLAG_FIELDS,
    });
    if (!c) throw new UnsubscribeError(404, 'invalid_token');
    return c;
  },

  // Карточка из токена + все карточки с той же почтой (без регистра).
  async _sameEmail(c) {
    const email = String(c.email || '').trim();
    if (!email) return [c];
    const rows = await strapi.documents(CLIENT_UID).findMany({
      filters: { email: { $eqi: email } },
      fields: FLAG_FIELDS,
      limit: 50,
    });
    const all = new Map(rows.map((r) => [r.documentId, r]));
    all.set(c.documentId, c);
    return [...all.values()];
  },

  async _setFlag(c, value) {
    const cards = await this._sameEmail(c);
    for (const card of cards) {
      const clearRefusal = !value && refusedInCabinet(card);
      if (Boolean(card.reminderOptOut) === value && !clearRefusal) continue;
      await strapi.documents(CLIENT_UID).update({
        documentId: card.documentId,
        data: { reminderOptOut: value, ...(clearRefusal ? { marketingConsentAt: null } : {}) },
      });
    }
  },

  _view(c, optedOut) {
    return { email: maskEmail(c.email), optedOut };
  },

  async info(token) {
    const c = await this._client(token);
    return this._view(c, isOptedOut(c));
  },

  async unsubscribe(token, { via = 'link', origin = null } = {}) {
    const c = await this._client(token);
    if (c.reminderOptOut) {
      // уже отписана: дотягиваем дубли (если кто-то вернул одну из карточек), без строки журнала
      await this._setFlag(c, true);
      return this._view(c, true);
    }
    await this._setFlag(c, true);
    await strapi.documents(LOG_UID).create({
      data: {
        clientDocId: c.documentId,
        clientName: c.name || '',
        email: c.email || '',
        action: 'unsubscribe',
        via,
        origin,
      },
    });
    strapi.log.info(`unsubscribe: ${c.documentId} via ${via}${origin ? ` (${origin})` : ''}`);
    return this._view(c, true);
  },

  async resubscribe(token, { origin = null } = {}) {
    const c = await this._client(token);
    const wasOut = isOptedOut(c);
    await this._setFlag(c, false);
    if (!wasOut) return this._view(c, false);
    await strapi.documents(LOG_UID).create({
      data: {
        clientDocId: c.documentId,
        clientName: c.name || '',
        email: c.email || '',
        action: 'resubscribe',
        via: 'link',
        origin,
      },
    });
    strapi.log.info(`unsubscribe: ${c.documentId} resubscribed`);
    return this._view(c, false);
  },

  // ── s340: odmítnutí při zadání e-mailu (bez odkazu z e-mailu) ──

  async _log(c, data) {
    await strapi.documents(LOG_UID).create({
      data: { clientDocId: c.documentId, clientName: c.name || '', email: c.email || '', ...data },
    });
  },

  // Zaškrtávátko „Nepřeji si dostávat nabídky“ (rezervace, voucher, kalendář) nebo odeslané
  // potvrzení s odkazem na odhlášení. entry = { optOut, notice } z utils/marketing-notice.
  // optOut: true → odhlásit kartu i všechny karty se stejným e-mailem (z karty i zadaným).
  // optOut: false → jen doklad, že mohla odmítnout; dřívější odhlášení zůstává.
  async applyNotice({ clientDocId = null, email = null, source, entry }) {
    const cards = new Map();
    if (clientDocId) {
      const c = await strapi.documents(CLIENT_UID).findOne({
        documentId: clientDocId,
        fields: [...FLAG_FIELDS, 'marketingNotice'],
      });
      if (c) cards.set(c.documentId, c);
    }
    const typed = String(email || '').trim();
    if (typed) {
      const rows = await strapi.documents(CLIENT_UID).findMany({
        filters: { email: { $eqi: typed } },
        fields: [...FLAG_FIELDS, 'marketingNotice'],
        limit: 50,
      });
      for (const r of rows) if (!cards.has(r.documentId)) cards.set(r.documentId, r);
    }
    const stamp = { ...entry, source, at: new Date().toISOString() };
    for (const c of cards.values()) {
      // doklad patří jen kartě, jejíž e-mail v tu chvíli platil (karta rezervace, shodný e-mail)
      await strapi.documents(CLIENT_UID).update({
        documentId: c.documentId,
        data: { marketingNotice: nextNotice(c.marketingNotice, stamp) },
      });
      if (!entry.optOut) continue;
      if (!isOptedOut(c)) await this._log(c, { action: 'unsubscribe', via: 'form', origin: source });
      await this._setFlag(c, true);
    }
    return { cards: cards.size };
  },

  // Přihlášená klientka v kabinetu: odhlásit / znovu dostávat.
  async setFromCabinet(clientDocId, optOut) {
    const c = await strapi.documents(CLIENT_UID).findOne({ documentId: clientDocId, fields: FLAG_FIELDS });
    if (!c) return;
    const was = isOptedOut(c);
    await this._setFlag(c, optOut);
    if (was !== optOut) {
      await this._log(c, { action: optOut ? 'unsubscribe' : 'resubscribe', via: 'form', origin: 'cabinet' });
    }
  },

  // Опрос после отписки: причина обязательна, комментарий — нет. Только пока клиент
  // отписан — иначе «причина» повисла бы на старой отписке.
  async reason(token, { reason, comment } = {}) {
    const c = await this._client(token);
    const r = reasonOf(reason);
    if (!r) throw new UnsubscribeError(400, 'bad_reason');
    const text = typeof comment === 'string' ? comment.trim() : '';
    if (text.length > UNSUBSCRIBE_COMMENT_MAX) throw new UnsubscribeError(400, 'comment_too_long');
    if (!c.reminderOptOut) throw new UnsubscribeError(409, 'not_unsubscribed');
    const [last] = await strapi.documents(LOG_UID).findMany({
      filters: { clientDocId: c.documentId, action: 'unsubscribe' },
      sort: 'createdAt:desc',
      fields: ['reason'],
      limit: 1,
    });
    // отписали вручную (NEZASÍLAT) — строки журнала нет, заводим её с причиной
    if (!last) {
      await strapi.documents(LOG_UID).create({
        data: {
          clientDocId: c.documentId,
          clientName: c.name || '',
          email: c.email || '',
          action: 'unsubscribe',
          via: 'link',
          reason: r,
          comment: text || null,
        },
      });
    } else {
      await strapi.documents(LOG_UID).update({
        documentId: last.documentId,
        data: { reason: r, comment: text || null },
      });
    }
    return { ok: true };
  },
};
