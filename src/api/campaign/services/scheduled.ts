// @ts-nocheck
// Отложенные кампании (s323, docs/marketing/XMAS_EMAILS_PROMPT.md §1).
//
// Запись api::scheduled-campaign = одно письмо на всю базу или сегмент в заданное
// время. Cron (config/cron-tasks.ts, `*/10 10-13 * * *`, Europe/Prague) зовёт run():
//   - за 24 ч до sendAt (один раз, previewSentAt) — счёт сегмента без отправки,
//     тестовое письмо владельцу (env CAMPAIGN_PREVIEW_EMAIL) и Telegram;
//   - sendAt наступил и статус planned → атомарно planned→sending (UPDATE … WHERE
//     campaign_status='planned'; не обновилось — кто-то уже взял), сегмент
//     собирается В ЭТОТ МОМЕНТ и замораживается в result.queue;
//   - каждый запуск шлёт следующую пачку (PACK, ~200) тем, кого ещё нет в
//     sent/failed/skipped; пачка под замком lockedUntil (двойной запуск и рестарт
//     PM2 не шлют одним и тем же дважды); список исчерпан → sent + email-campaign-log;
//   - planned, а sendAt старше 12 ч (сервер лежал) → failed, НЕ слать: письмо
//     «последние термины до Рождества» 25-го никому не нужно;
//   - Resend 429 daily/monthly_quota_exceeded → сразу failed, уже отправленные
//     сохранены, повторно не долбим (ключ только на отправку — квоту заранее не прочесть).
//
// Отправка — campaign.deliver(): те же фильтры отписки/blacklist/согласия и
// подписанные ссылки отписки, что у ручной рассылки владельца.

import { withoutInternal } from '../../booking-engine/services/booking-kind';
import { refusedInCabinet } from '../../../utils/unsubscribe-token';
import { EMAIL_RE, TEMPLATES, loadClientFlags } from './campaign';

const UID = 'api::scheduled-campaign.scheduled-campaign';
const CLIENT_UID = 'api::client.client';
const BOOKING_UID = 'api::booking.booking';
const LOG_UID = 'api::email-campaign-log.email-campaign-log';
const PAYMENT_UID = 'api::voucher-payment.voucher-payment';
const VOUCHER_UID = 'api::voucher.voucher';
const SALON_SALE_PREFIX = 'Prodáno v salonu'; // commentAdmin ваучера, проданного в салоне (s328)

const HOUR = 3600000;
const PACK = Math.max(1, Number(process.env.CAMPAIGN_PACK_SIZE) || 200);
const PREVIEW_BEFORE_MS = 24 * HOUR;
const STALE_MS = 12 * HOUR; // planned и опоздали больше чем на 12 ч — не слать
const GIVE_UP_MS = 36 * HOUR; // sending, но так и не дошли до конца — остановить
const LOCK_MS = 5 * 60000;
const MAX_PACK_ERRORS = 3;
const SEGMENT_MIN_DAYS = 21;
const SEGMENT_MAX_DAYS = 365; // s340: rok bez návštěvy a bez rezervace → neposílat (po 8. 12. se z 568 takových neobjednala žádná)
const STATS_DAYS = 7;

// Три декабрьские записи (решение владельца 06.12). Создаются при старте Strapi,
// если записи с таким шаблоном ещё нет и до отправки больше часа. Отменять —
// кнопкой «Zrušit» в админке, не удалением: удалённая до срока запись вернётся.
const SEED = [
  {
    name: 'Stihni to do Vánoc (poslední termíny)',
    template: 'xmas-termine',
    subject: 'Stihni to do Vánoc: poslední volné termíny',
    preheader: 'Nehty, řasy a obočí do 23. 12. Termín si vybereš online.',
    segment: 'no_future_booking_21d',
    sendAt: '2026-12-08T09:00:00.000Z', // 10:00 Praha (CET)
  },
  {
    name: 'Vánoční voucher',
    template: 'xmas-voucher',
    subject: 'Dárek, který si vybere sama: voucher do Bar.Bitch',
    preheader: 'Zaplatíš kartou, PDF máš v e-mailu hned.',
    segment: 'all',
    sendAt: '2026-12-15T09:00:00.000Z',
  },
  {
    name: 'Díky za rok 2026 (PF 2027)',
    template: 'pf-2027',
    subject: 'Díky za rok 2026! Volné termíny máme ještě letos',
    preheader: 'Otevřeno do 31. 12. A odměny z Bitchcard platí jen do konce roku.',
    segment: 'all',
    sendAt: '2026-12-27T09:00:00.000Z',
  },
];

// Снятые письма: planned-запись при старте отменяется (как кнопкой «Zrušit»).
// silvestr заменён письмом pf-2027 — оба стояли на 27.12 10:00 (решение владельца 26.12).
const WITHDRAWN = ['silvestr'];

const SEGMENT_LABEL = {
  all: 'klientky, které u nás byly nebo mají rezervaci',
  no_future_booking_21d: 'poslední návštěva před ≥ 21 dny a bez budoucí rezervace',
};

const pragueToday = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague' }).format(now);

const shiftDays = (dateStr, days) => {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const fmtWhen = (iso) =>
  new Intl.DateTimeFormat('cs-CZ', {
    timeZone: 'Europe/Prague',
    day: 'numeric',
    month: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
const lc = (e) => String(e || '').trim().toLowerCase();
const ms = (v) => (v ? new Date(v).getTime() : NaN);

const countsText = (c) => {
  if (!c) return '';
  const parts = [];
  if (c.optOut) parts.push(`odhlášené ${c.optOut}`);
  if (c.blacklisted) parts.push(`blacklist ${c.blacklisted}`);
  if (c.invalid) parts.push(`neplatný e-mail ${c.invalid}`);
  if (c.futureBooking) parts.push(`mají budoucí rezervaci ${c.futureBooking}`);
  if (c.recentVisit) parts.push(`byly u nás < ${SEGMENT_MIN_DAYS} dní ${c.recentVisit}`);
  if (c.noVisit) parts.push(`bez návštěvy ${c.noVisit}`);
  if (c.oldVisit) parts.push(`naposledy před více než rokem ${c.oldVisit}`);
  return parts.join(', ');
};

// Публичный вид записи для админки: без длинных списков адресов.
const publicView = (c) => {
  const r = c.result || {};
  return {
    documentId: c.documentId,
    name: c.name,
    template: c.template,
    subject: c.subject,
    preheader: c.preheader || '',
    segment: c.segment,
    segmentLabel: SEGMENT_LABEL[c.segment] || c.segment,
    sendAt: c.sendAt,
    campaignStatus: c.campaignStatus,
    previewSentAt: c.previewSentAt || null,
    sentAt: c.sentAt || null,
    result: {
      queued: Array.isArray(r.queue) ? r.queue.length : null,
      sent: Array.isArray(r.sent) ? r.sent.length : 0,
      failed: Array.isArray(r.failed) ? r.failed.length : 0,
      skipped: Array.isArray(r.skipped) ? r.skipped.length : 0,
      segmentCounts: r.segmentCounts || null,
      preview: r.preview || null,
      stopReason: r.stopReason || null,
      finishedAt: r.finishedAt || null,
    },
  };
};

export default {
  async ensureSeed(now = new Date()) {
    // сначала отмена: если создание новой записи упадёт, старое письмо всё равно не уйдёт
    const withdrawn = await strapi.db.query(UID).findMany({
      where: { template: { $in: WITHDRAWN }, campaignStatus: 'planned' },
    });
    for (const c of withdrawn) {
      const r = await this.cancel(c.documentId);
      strapi.log.info(`scheduled-campaign: ${c.template} withdrawn (${r.ok ? 'cancelled' : r.code})`);
    }
    for (const s of SEED) {
      if (!TEMPLATES.has(s.template)) continue;
      if (ms(s.sendAt) - now.getTime() < HOUR) continue;
      const exists = await strapi.db.query(UID).count({ where: { template: s.template } });
      if (exists) continue;
      await strapi.db.query(UID).create({ data: { ...s, campaignStatus: 'planned', result: {} } });
      strapi.log.info(`scheduled-campaign: seed ${s.template} @ ${s.sendAt}`);
    }
  },

  // Сегмент → [{email}] + почему остальные выпали. Один проход по клиентам и
  // броням; адреса сравниваются в нижнем регистре (в базе «Lenka.S@…» вперемешку,
  // $in по почте регистрозависим — см. loadClientFlags).
  // s340: `all` — только КЛИЕНТКИ: был завершённый визит или есть будущая бронь.
  // Исключение «свой клиент без согласия» (§ 7 odst. 3 zák. 480/2004) на тех, кто
  // только отменял, не пришёл или никогда не записывался, может не действовать.
  // Оба сегмента: последний визит старше года и нет будущей брони — не пишем.
  async buildSegment(segment, now = new Date()) {
    const byEmail = new Map(); // lc(email) → { email, docIds:Set, optOut, blacklisted }
    const counts = {
      clients: 0,
      invalid: 0,
      duplicate: 0,
      optOut: 0,
      blacklisted: 0,
      noVisit: 0,
      recentVisit: 0,
      oldVisit: 0,
      futureBooking: 0,
      total: 0,
    };
    const PAGE = 500;
    for (let start = 0; ; start += PAGE) {
      const rows = await strapi.documents(CLIENT_UID).findMany({
        fields: ['email', 'blacklisted', 'reminderOptOut', 'marketingConsent', 'marketingConsentAt'],
        start,
        limit: PAGE,
      });
      for (const c of rows) {
        counts.clients += 1;
        const email = String(c.email || '').trim();
        if (!email) continue;
        if (!EMAIL_RE.test(email)) { counts.invalid += 1; continue; }
        const key = email.toLowerCase();
        const prev = byEmail.get(key);
        if (prev) counts.duplicate += 1;
        const entry = prev || { email, docIds: new Set(), optOut: false, blacklisted: false };
        entry.docIds.add(c.documentId);
        // любой запрет по любой карточке с этой почтой запрещает (как в loadClientFlags)
        entry.optOut = entry.optOut || Boolean(c.reminderOptOut) || refusedInCabinet(c);
        entry.blacklisted = entry.blacklisted || Boolean(c.blacklisted);
        byEmail.set(key, entry);
      }
      if (rows.length < PAGE) break;
    }

    const visit = new Map(); // docId → { last: 'YYYY-MM-DD', future: bool }
    const today = pragueToday(now);
    for (let start = 0; ; start += 1000) {
      const rows = await strapi.documents(BOOKING_UID).findMany({
        filters: withoutInternal({
          $or: [{ status: 'checkedOut' }, { status: 'active', date: { $gte: today } }],
        }),
        fields: ['date', 'status'],
        populate: { client: { fields: ['documentId'] } },
        start,
        limit: 1000,
      });
      for (const b of rows) {
        const id = b.client?.documentId;
        if (!id || !b.date) continue;
        const v = visit.get(id) || { last: null, future: false };
        if (b.status === 'checkedOut') {
          if (!v.last || String(b.date) > v.last) v.last = String(b.date);
        } else {
          // активная бронь с датой ≥ сегодня (застрявшие прошлые active не считаются)
          v.future = true;
        }
        visit.set(id, v);
      }
      if (rows.length < 1000) break;
    }

    const cutoff = shiftDays(today, -SEGMENT_MIN_DAYS);
    const oldest = shiftDays(today, -SEGMENT_MAX_DAYS);
    const recipients = [];
    for (const e of byEmail.values()) {
      if (e.blacklisted) { counts.blacklisted += 1; continue; }
      if (e.optOut) { counts.optOut += 1; continue; }
      let last = null;
      let future = false;
      for (const id of e.docIds) {
        const v = visit.get(id);
        if (!v) continue;
        if (v.last && (!last || v.last > last)) last = v.last;
        future = future || v.future;
      }
      if (segment === 'all') {
        if (!last && !future) { counts.noVisit += 1; continue; }
        if (!future && last < oldest) { counts.oldVisit += 1; continue; }
      } else {
        if (future) { counts.futureBooking += 1; continue; }
        if (!last) { counts.noVisit += 1; continue; }
        if (last > cutoff) { counts.recentVisit += 1; continue; }
        if (last < oldest) { counts.oldVisit += 1; continue; }
      }
      recipients.push({ email: e.email });
    }
    counts.total = recipients.length;
    return { recipients, counts };
  },

  async _tg(text) {
    try {
      await strapi.service('api::booking-engine.booking-notify').sendTelegram(text);
    } catch (e) {
      strapi.log.error(`scheduled-campaign telegram: ${e.message}`);
    }
  },

  async _load(documentId) {
    return strapi.db.query(UID).findOne({ where: { documentId } });
  },

  async _save(id, data) {
    await strapi.db.query(UID).update({ where: { id }, data });
  },

  // Прогон cron. now — для тестов.
  async run({ now = new Date() } = {}) {
    const rows = await strapi.db.query(UID).findMany({
      where: { campaignStatus: { $in: ['planned', 'sending'] } },
      orderBy: { sendAt: 'asc' },
    });
    const t = now.getTime();
    const done = [];
    for (const c of rows) {
      try {
        const due = ms(c.sendAt);
        if (c.campaignStatus === 'planned') {
          if (t - due > STALE_MS) {
            const r = await strapi.db.query(UID).updateMany({
              where: { id: c.id, campaignStatus: 'planned' },
              data: { campaignStatus: 'failed', result: { ...(c.result || {}), stopReason: 'missed' } },
            });
            if (r?.count) {
              await this._tg(
                `⚠️ <b>Kampaň neodešla</b>: ${esc(c.name)}\nMěla jít ${esc(fmtWhen(c.sendAt))}, server ji nestihl o víc než 12 h — ` +
                  `nic se neposlalo. Pokud ji chceš poslat, napiš Claude Code.`
              );
              done.push({ template: c.template, action: 'missed' });
            }
          } else if (t >= due) {
            done.push({ template: c.template, action: 'start', ...(await this._start(c, now)) });
          } else if (t >= due - PREVIEW_BEFORE_MS && !c.previewSentAt) {
            await this.preview(c, { now });
            done.push({ template: c.template, action: 'preview' });
          }
        } else if (c.campaignStatus === 'sending') {
          if (t - ms(c.sentAt || c.sendAt) > GIVE_UP_MS) {
            await this._stop(c, 'timeout', now);
            done.push({ template: c.template, action: 'timeout' });
          } else {
            done.push({ template: c.template, action: 'pack', ...(await this._pack(c, now)) });
          }
        }
      } catch (e) {
        strapi.log.error(`scheduled-campaign ${c.template}: ${e.message}`);
      }
    }
    return done;
  },

  // Счёт сегмента + тестовое письмо владельцу + Telegram. Без отправки клиентам.
  // manual — кнопка «Poslat test mně» в админке (тоже ставит previewSentAt:
  // владелец уже видел письмо, cron повторно не шлёт).
  async preview(c, { now = new Date(), manual = false } = {}) {
    const seg = await this.buildSegment(c.segment, now);
    const to = String(process.env.CAMPAIGN_PREVIEW_EMAIL || '').trim();
    let test = { sent: false, to: to || null, reason: to ? null : 'no_env' };
    if (to) {
      try {
        const out = await strapi.service('api::campaign.campaign').deliver({
          template: c.template,
          subject: `[TEST] ${c.subject}`,
          recipients: [{ email: to }],
        });
        test = {
          sent: out.sentEmails.length > 0,
          to,
          reason: out.sentEmails.length ? null : out.skippedDetail?.[0]?.reason || out.quotaExceeded || 'failed',
        };
      } catch (e) {
        test = { sent: false, to, reason: e.message };
      }
    }
    const preview = { at: now.toISOString(), counts: seg.counts, test, manual };
    const fresh = (await this._load(c.documentId)) || c;
    await this._save(c.id, { previewSentAt: now, result: { ...(fresh.result || {}), preview } });

    const why = countsText(seg.counts);
    await this._tg(
      `📨 <b>Kampaň ${manual ? '— náhled' : 'zítra'}</b>: ${esc(c.name)}\n` +
        `Kdy: ${esc(fmtWhen(c.sendAt))}\nKomu: ${esc(SEGMENT_LABEL[c.segment] || c.segment)}\n` +
        `Příjemců teď: <b>${seg.counts.total}</b>${why ? `\nVyřazeno: ${esc(why)}` : ''}\n` +
        (test.sent ? `Testovací e-mail odešel na ${esc(to)}.` : `Testovací e-mail neodešel (${esc(test.reason)}).`) +
        `\nZrušit: admin → Email kampaň → Naplánované kampaně.`
    );
    return preview;
  },

  async _start(c, now) {
    const claimed = await strapi.db.query(UID).updateMany({
      where: { id: c.id, campaignStatus: 'planned' },
      data: { campaignStatus: 'sending', sentAt: now, lockedUntil: new Date(now.getTime() + LOCK_MS) },
    });
    if (!claimed?.count) return { claimed: false };
    let seg;
    try {
      seg = await this.buildSegment(c.segment, now);
    } catch (e) {
      await this._stop({ ...c, campaignStatus: 'sending' }, 'segment_error', now, e.message);
      return { claimed: true, error: e.message };
    }
    const fresh = (await this._load(c.documentId)) || c;
    const result = {
      ...(fresh.result || {}),
      queue: seg.recipients.map((r) => r.email),
      sent: [],
      failed: [],
      skipped: [],
      packs: 0,
      errors: 0,
      segmentCounts: seg.counts,
      startedAt: now.toISOString(),
    };
    await this._save(c.id, { result });
    const why = countsText(seg.counts);
    await this._tg(
      `▶️ <b>Kampaň se rozesílá</b>: ${esc(c.name)}\nPříjemců: <b>${seg.counts.total}</b>` +
        `${why ? `\nVyřazeno: ${esc(why)}` : ''}\nPo ${PACK} e-mailech každých 10 minut.`
    );
    if (seg.counts.total === 0) {
      await this._finish({ ...c, result }, now);
      return { claimed: true, total: 0 };
    }
    return { claimed: true, total: seg.counts.total, ...(await this._pack({ ...c, result }, now, true)) };
  },

  async _pack(c, now, locked = false) {
    if (!locked) {
      const claimed = await strapi.db.query(UID).updateMany({
        where: {
          id: c.id,
          campaignStatus: 'sending',
          $or: [{ lockedUntil: { $null: true } }, { lockedUntil: { $lt: now } }],
        },
        data: { lockedUntil: new Date(now.getTime() + LOCK_MS) },
      });
      if (!claimed?.count) return { locked: true };
    }
    const fresh = (await this._load(c.documentId)) || c;
    const r = { ...(fresh.result || {}) };
    const queue = Array.isArray(r.queue) ? r.queue : [];
    const handled = new Set([...(r.sent || []), ...(r.failed || []), ...(r.skipped || [])].map(lc));
    const todo = queue.filter((e) => !handled.has(lc(e))).slice(0, PACK);
    if (todo.length === 0) {
      await this._finish({ ...fresh, result: r }, now);
      return { finished: true };
    }

    let out;
    try {
      out = await strapi.service('api::campaign.campaign').deliver({
        template: fresh.template,
        subject: fresh.subject,
        recipients: todo.map((email) => ({ email })),
      });
    } catch (e) {
      // Ошибка до отправки (client-роут недоступен и т. п.): адреса не помечаем,
      // следующий запуск повторит эту же пачку. После MAX_PACK_ERRORS — стоп.
      r.errors = (r.errors || 0) + 1;
      r.lastError = String(e.message || e).slice(0, 300);
      await this._save(c.id, { result: r, lockedUntil: null });
      strapi.log.error(`scheduled-campaign ${fresh.template} pack: ${r.lastError}`);
      if (r.errors >= MAX_PACK_ERRORS) await this._stop({ ...fresh, result: r }, 'errors', now, r.lastError);
      return { error: r.lastError };
    }

    const accepted = new Set(out.acceptedEmails.map(lc));
    r.sent = [...(r.sent || []), ...out.sentEmails];
    if (out.quotaExceeded) {
      // письма из этой пачки, которые не ушли, НЕ помечаем отправленными — их
      // видно в «zbývá»; кампания стоит, повторно не долбим
      r.quotaExceeded = out.quotaExceeded;
    } else {
      r.failed = [...(r.failed || []), ...out.failedEmails];
    }
    r.skipped = [...(r.skipped || []), ...todo.filter((e) => !accepted.has(lc(e)))];
    r.packs = (r.packs || 0) + 1;
    r.lastPackAt = now.toISOString();
    await this._save(c.id, { result: r, lockedUntil: null });

    if (out.quotaExceeded) {
      await this._stop({ ...fresh, result: r }, 'quota', now, out.quotaExceeded);
      return { quota: out.quotaExceeded, sent: out.sentEmails.length };
    }
    const left = queue.length - new Set([...r.sent, ...r.failed, ...r.skipped].map(lc)).size;
    if (left <= 0) await this._finish({ ...fresh, result: r }, now);
    return { sent: out.sentEmails.length, failed: out.failedEmails.length, left: Math.max(0, left) };
  },

  async _writeLog(c, r, source) {
    const sent = Array.isArray(r.sent) ? r.sent : [];
    if (!sent.length) return;
    try {
      const flags = await loadClientFlags();
      await strapi.db.query(LOG_UID).create({
        data: {
          template: c.template,
          subject: c.subject,
          source,
          count: sent.length,
          recipients: sent.map((email) => {
            const f = flags.get(lc(email));
            return { email, customerId: f?.docId || '', name: f?.name || '' };
          }),
          filters: { segment: c.segment, scheduledCampaign: c.documentId },
        },
      });
    } catch (e) {
      strapi.log.error(`scheduled-campaign log ${c.template}: ${e.message}`);
    }
  },

  async _finish(c, now) {
    const r = { ...(c.result || {}), finishedAt: now.toISOString() };
    const upd = await strapi.db.query(UID).updateMany({
      where: { id: c.id, campaignStatus: 'sending' },
      data: { campaignStatus: 'sent', result: r, lockedUntil: null },
    });
    if (!upd?.count) return;
    await this._writeLog(c, r, 'scheduled');
    const sent = (r.sent || []).length;
    const failed = (r.failed || []).length;
    const skipped = (r.skipped || []).length;
    strapi.log.info(`scheduled-campaign ${c.template}: sent ${sent}, failed ${failed}, skipped ${skipped}`);
    await this._tg(
      `✅ <b>Kampaň odeslána</b>: ${esc(c.name)}\nOdešlo: <b>${sent}</b>` +
        (failed ? `, chyba odeslání: ${failed}` : '') +
        (skipped ? `, vyřazeno při odeslání (odhlášení/blacklist): ${skipped}` : '')
    );
  },

  async _stop(c, reason, now, detail = '') {
    const fresh = (await this._load(c.documentId)) || c;
    const r = { ...(fresh.result || {}), stopReason: reason, stopDetail: detail || null, finishedAt: now.toISOString() };
    const upd = await strapi.db.query(UID).updateMany({
      where: { id: c.id, campaignStatus: { $in: ['planned', 'sending'] } },
      data: { campaignStatus: 'failed', result: r, lockedUntil: null },
    });
    if (!upd?.count) return;
    await this._writeLog(fresh, r, 'scheduled-partial');
    const queue = Array.isArray(r.queue) ? r.queue.length : 0;
    const sent = (r.sent || []).length;
    const handled = new Set([...(r.sent || []), ...(r.failed || []), ...(r.skipped || [])].map(lc)).size;
    const why = {
      quota: `Resend: došla kvóta (${detail}). Zbytek kvóty: resend.com → tým Hard Art → Usage.`,
      timeout: 'Rozesílání se nedokončilo do 36 h.',
      errors: `Opakovaná chyba odeslání: ${detail}`,
      segment_error: `Chyba výběru příjemců: ${detail}`,
    }[reason] || reason;
    await this._tg(
      `🛑 <b>Kampaň zastavena</b>: ${esc(c.name)}\n${esc(why)}\nOdešlo: <b>${sent}</b> z ${queue}, ` +
        `neodesláno: ${Math.max(0, queue - handled)}. Znovu se samo nespustí.`
    );
  },

  async cancel(documentId) {
    const c = await this._load(documentId);
    if (!c) return { ok: false, code: 'not_found' };
    const upd = await strapi.db.query(UID).updateMany({
      where: { id: c.id, campaignStatus: 'planned' },
      data: { campaignStatus: 'cancelled' },
    });
    return upd?.count ? { ok: true } : { ok: false, code: 'not_planned' };
  },

  async test(documentId) {
    const c = await this._load(documentId);
    if (!c) return null;
    return this.preview(c, { manual: true });
  },

  // Адреса, которым за последние N дней ушла (или прямо сейчас уходит) кампания —
  // comeback-напоминание им в эти дни не шлём (§1.6).
  async recentRecipientEmails(days = 3, now = new Date()) {
    const since = new Date(now.getTime() - days * 24 * HOUR);
    const set = new Set();
    const rows = await strapi.db.query(UID).findMany({
      where: { campaignStatus: { $in: ['sending', 'sent', 'failed'] }, sentAt: { $gte: since } },
    });
    for (const c of rows) {
      const r = c.result || {};
      const list = c.campaignStatus === 'sending' ? r.queue : r.sent;
      for (const e of Array.isArray(list) ? list : []) set.add(lc(e));
    }
    const logs = await strapi.db.query(LOG_UID).findMany({
      where: { createdAt: { $gte: since } },
      select: ['recipients'],
    });
    for (const l of logs) {
      for (const r of Array.isArray(l.recipients) ? l.recipients : []) if (r?.email) set.add(lc(r.email));
    }
    return set;
  },

  /**
   * s351: покупки ваучеров с момента `from` — оплаты на сайте (без тестовых и возвращённых)
   * и продажи в салоне (у них нет источника, только e-mail покупателя). Сумма = номинал.
   */
  async _voucherPurchases(from) {
    const [payments, salon] = await Promise.all([
      strapi.db.query(PAYMENT_UID).findMany({
        where: { paymentStatus: 'paid', paidAt: { $gte: from }, $or: [{ test: false }, { test: { $null: true } }] },
        select: ['paidAt', 'price', 'email', 'attribution'],
      }),
      strapi.db.query(VOUCHER_UID).findMany({
        where: { publishedAt: { $notNull: true }, createdAt: { $gte: from }, commentAdmin: { $startsWith: SALON_SALE_PREFIX } },
        select: ['createdAt', 'sum', 'email'],
      }),
    ]);
    const jsonObj = (raw) => {
      if (!raw || typeof raw === 'object') return raw || null;
      try {
        return JSON.parse(raw);
      } catch {
        return null;
      }
    };
    return [
      ...payments.map((p) => ({ at: ms(p.paidAt), price: Number(p.price) || 0, email: lc(p.email), attribution: jsonObj(p.attribution) })),
      ...salon.map((v) => ({ at: ms(v.createdAt), price: Number(v.sum) || 0, email: lc(v.email), attribution: null })),
    ];
  },

  // Список для админки + «записались после письма» (§8a).
  async list(now = new Date()) {
    const rows = await strapi.db.query(UID).findMany({ orderBy: { sendAt: 'asc' } });
    const started = rows.filter((c) => c.sentAt && ['sending', 'sent', 'failed'].includes(c.campaignStatus));
    const statsById = new Map();
    if (started.length) {
      const from = new Date(Math.min(...started.map((c) => ms(c.sentAt))));
      const bookings = [];
      for (let start = 0; ; start += 1000) {
        const page = await strapi.documents(BOOKING_UID).findMany({
          filters: withoutInternal({ createdAt: { $gte: from.toISOString() }, status: { $ne: 'cancelled' } }),
          fields: ['createdAt', 'status', 'totalPrice', 'attribution', 'date', 'startsAt', 'services', 'clientNameRaw', 'employeeNameRaw', 'createdByName'],
          populate: { client: { fields: ['email', 'name'] }, employee: { fields: ['name'] } },
          start,
          limit: 1000,
        });
        bookings.push(...page);
        if (page.length < 1000) break;
      }
      const purchases = await this._voucherPurchases(from);
      for (const c of started) {
        const t0 = ms(c.sentAt);
        const t1 = t0 + STATS_DAYS * 24 * HOUR;
        const sent = new Set((c.result?.sent || []).map(lc));
        const byLink = { count: 0, sum: 0 };
        const after = { count: 0, sum: 0, clients: new Set() };
        // s326: сами брони (владелец хочет видеть, кто, к кому и на когда) —
        // ручка только для owner, имена клиенток тут допустимы
        const items = [];
        for (const b of bookings) {
          const tb = ms(b.createdAt);
          if (!(tb >= t0)) continue;
          const price = Number(b.totalPrice) || 0;
          const camp = b.attribution?.last?.utm_campaign || null;
          if (camp === c.template) {
            byLink.count += 1;
            byLink.sum += price;
          }
          const email = lc(b.client?.email);
          const isAfter = Boolean(tb <= t1 && email && sent.has(email));
          if (isAfter) {
            after.count += 1;
            after.sum += price;
            after.clients.add(email);
          }
          if (camp === c.template || isAfter) {
            items.push({
              documentId: b.documentId,
              byLink: camp === c.template,
              recipient: Boolean(email && sent.has(email)),
              clientName: b.client?.name || b.clientNameRaw || '',
              employeeName: b.employee?.name || b.employeeNameRaw || '',
              date: b.date || null,
              startsAt: b.startsAt || null,
              services: (Array.isArray(b.services) ? b.services : []).map((x) => x?.title).filter(Boolean),
              totalPrice: price,
              status: b.status,
              createdAt: b.createdAt,
              createdByName: b.createdByName || null,
            });
          }
        }
        items.sort((a, b) => ms(b.createdAt) - ms(a.createdAt));
        // s351: ваучеры — по ссылке (последний заход с меткой кампании) и получательницы за 7 дней
        const vByLink = { count: 0, sum: 0 };
        const vAfter = { count: 0, sum: 0 };
        for (const v of purchases) {
          if (!(v.at >= t0)) continue;
          if (v.attribution?.last?.utm_campaign === c.template) {
            vByLink.count += 1;
            vByLink.sum += v.price;
          }
          if (v.at <= t1 && v.email && sent.has(v.email)) {
            vAfter.count += 1;
            vAfter.sum += v.price;
          }
        }
        statsById.set(c.id, {
          byLink,
          after7d: { count: after.count, sum: after.sum, clients: after.clients.size },
          vouchers: { byLink: vByLink, after7d: vAfter },
          items,
          windowClosed: now.getTime() > t1,
        });
      }
    }
    return rows.map((c) => ({ ...publicView(c), stats: statsById.get(c.id) || null }));
  },
};
