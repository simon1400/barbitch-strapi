// @ts-nocheck
/**
 * EET 2.0 — тржбы визитов и ваучеров, проданных в салоне (план: docs/eet/EET_PLAN.md).
 *
 * Визит / продажа → `syncVisit` / `voucherSold`: сколько должно быть в FS сейчас, сравнили с
 * действующей тржбой (`liveKey`), при расхождении — минус старой и новая. Запись и номер
 * `porad_cis` появляются ДО первой отправки и не меняются; повтор уходит с теми же данными.
 *
 * 🟥 Ошибка EET никогда не ломает закрытие визита: публичные методы для хуков ничего не бросают.
 * 🟥 EIČ — только из env в момент отправки (utils/eet-core.ts).
 *
 * Выключено без EET_ENABLED=true. Env: EET_ENABLED, EET_ENV (playground | production), EET_START,
 * EET_PAYERS (JSON: key, from, eic, idJednotky, idPokl, keyPath, certPath).
 */

import crypto from 'crypto';
import fs from 'fs';

import {
  SOAP_ACTION,
  buildTrzba,
  certInfo,
  chainEnd,
  datTrzbyFor,
  eetConfig,
  isRehearsalLeftover,
  negate,
  parseResponse,
  payerFor,
  planChange,
  pragueDay,
  sameAmounts,
  signSoap,
  visitAmounts,
  voucherSaleAmounts,
} from '../../../utils/eet-core';

const UID = 'api::eet-receipt.eet-receipt';
const SP_UID = 'api::service-provided.service-provided';
const VOUCHER_UID = 'api::voucher.voucher';
const BOOKING_UID = 'api::booking.booking';

const TIMEOUT_MS = 4000;
/** Дольше любой попытки: упавший посреди отправки процесс не держит тржбу навсегда. */
const LOCK_MS = 30_000;
/** Ждёт дольше → push владельцу (закон даёт 48 ч). */
const STUCK_MS = 2 * 60 * 60_000;

export class EetError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// Один PM2-процесс: правки одного источника идут по очереди (страховка в базе — уникальный liveKey)
const locks = new Map<string, Promise<unknown>>();
const withLock = async <T>(key: string, fn: () => Promise<T>): Promise<T> => {
  const run = (locks.get(key) || Promise.resolve()).then(fn, fn);
  const tail = run.catch(() => {});
  locks.set(key, tail);
  try {
    return await run;
  } finally {
    if (locks.get(key) === tail) locks.delete(key);
  }
};

const amountsOf = (r) => ({
  celk: Number(r.celkHal) || 0,
  ...(r.cerpHal ? { cerp: Number(r.cerpHal) } : {}),
  ...(r.urcenoHal ? { urceno: Number(r.urcenoHal) } : {}),
});

const kc = (hal) => (hal == null ? null : Number(hal) / 100);

let retrying = false;

export default {
  _cfg() {
    return eetConfig(process.env);
  },

  _q() {
    return strapi.db.query(UID);
  },

  _liveKey(cfg, type, docId) {
    return `${cfg.env}:${type}:${docId}`;
  },

  async _live(cfg, type, docId) {
    return this._q().findOne({ where: { liveKey: this._liveKey(cfg, type, docId) } });
  },

  /** Запись для админки: без ключа плательщика и технических полей. */
  _shape(r) {
    if (!r) return null;
    return {
      documentId: r.documentId,
      kind: r.kind,
      sourceType: r.sourceType,
      sourceDocId: r.sourceDocId,
      label: r.label || '',
      sourceDate: r.sourceDate || null,
      status: r.eetStatus,
      live: Boolean(r.liveKey),
      poradCis: r.poradCis,
      datTrzby: r.datTrzby,
      celkKc: kc(r.celkHal),
      cerpKc: kc(r.cerpHal),
      urcenoKc: kc(r.urcenoHal),
      payMethod: r.payMethod,
      attempts: r.attempts || 0,
      sentAt: r.sentAt,
      pok: r.pok,
      warnings: Array.isArray(r.warnings) ? r.warnings : [],
      errorCode: r.lastErrorCode,
      error: r.lastError || null,
    };
  },

  // ── запись ──

  /** Создать запись и дать ей номер. Вызывать внутри транзакции. */
  async _insert(cfg, data) {
    const payer = cfg.payers.find((p) => p.key === data.payerKey) || payerFor(cfg.payers, new Date(data.datTrzby));
    const { amounts, ...rest } = data;
    const doc = await strapi.documents(UID).create({
      data: {
        env: cfg.env,
        attempts: 0,
        ...rest,
        payerKey: payer?.key ?? null,
        idJednotky: payer?.idJednotky ?? null,
        idPokl: payer?.idPokl ?? null,
        celkHal: amounts.celk,
        cerpHal: amounts.cerp ?? null,
        urcenoHal: amounts.urceno ?? null,
      },
    });
    const year = pragueDay(new Date(data.datTrzby)).slice(0, 4);
    await this._q().update({ where: { id: doc.id }, data: { poradCis: `${year}-${String(doc.id).padStart(7, '0')}` } });
    return doc.id;
  },

  /** Привести FS к `next`. Возвращает id записей на отправку. */
  async _apply(cfg, { type, docId, next, manual, label, sourceDate, payMethod, datTrzby, actor }) {
    const now = new Date();
    const live = await this._live(cfg, type, docId);
    const plan = planChange({
      live: live ? { eetStatus: live.eetStatus, datTrzby: new Date(live.datTrzby), amounts: amountsOf(live) } : null,
      next,
      manual,
      now,
    });
    if (!live) {
      // До начала обязанности и хвосты репетиции в FS не идут
      if (!plan.create || (cfg.start && datTrzby < cfg.start) || isRehearsalLeftover(datTrzby, now)) return [];
    } else if (!plan.release) {
      return [];
    }

    const base = { sourceType: type, sourceDocId: docId, label, sourceDate, payMethod, actor };
    const ids = [];
    await strapi.db.transaction(async () => {
      if (plan.release) await this._q().update({ where: { id: live.id }, data: { liveKey: null } });
      if (plan.storno) {
        ids.push(
          await this._insert(cfg, {
            ...base,
            kind: 'storno',
            stornoOf: live.documentId,
            eetStatus: 'pending',
            // минус уходит под тем, кто тржбу подал, даже если плательщик уже сменился
            payerKey: live.payerKey,
            datTrzby: now,
            amounts: negate(amountsOf(live)),
          })
        );
      }
      if (plan.create) {
        const id = await this._insert(cfg, {
          ...base,
          kind: type === 'voucher' ? 'voucher_sale' : 'visit',
          liveKey: this._liveKey(cfg, type, docId),
          eetStatus: plan.create,
          payerKey: live?.payerKey,
          // исправление датируется моментом исправления — как и минус к нему
          datTrzby: plan.storno ? now : live ? live.datTrzby : datTrzby,
          amounts: next,
        });
        if (plan.create === 'pending') ids.push(id);
      }
    });
    return ids;
  },

  async _loadVisit(spDocId) {
    return strapi.documents(SP_UID).findOne({
      documentId: spDocId,
      status: 'draft',
      populate: {
        booking: { fields: ['endsAt', 'services', 'date'], populate: { client: { fields: ['id'] } } },
        voucher: { fields: ['sum', 'serviceName'] },
      },
    });
  },

  /** До какого времени клиентка была в салоне: с учётом её следующих броней подряд. */
  async _visitEnd(booking) {
    const end = booking?.endsAt;
    // Закрыли вовремя или клиентка в брони не указана — искать нечего
    if (!end || !booking.client || datTrzbyFor(new Date(), end).getTime() !== new Date(end).getTime()) return end;
    try {
      const sameDay = await strapi.documents(BOOKING_UID).findMany({
        filters: { client: { documentId: booking.client.documentId }, date: booking.date, status: { $notIn: ['cancelled', 'noshow'] } },
        fields: ['startsAt', 'endsAt'],
        limit: 50,
      });
      return chainEnd(end, sameDay);
    } catch (e) {
      strapi.log.error(`eet: bookings of the day not read: ${e.message}`);
      return end;
    }
  },

  _visitAmounts(rec) {
    return visitAmounts({ ...rec, services: rec.booking?.services });
  },

  /** Визит закрыт или исправлен. Бросает — для страницы владельца; хуки берут `visitChanged`. */
  async syncVisit(spDocId, { manual, session } = {}) {
    const cfg = this._cfg();
    if (!cfg.enabled) return null;
    return withLock(`visit:${spDocId}`, async () => {
      const rec = await this._loadVisit(spDocId);
      if (!rec) throw new EetError(404, 'visit_not_found', 'Návštěva nenalezena');
      const { amounts, reason } = this._visitAmounts(rec);
      const visitEnd = await this._visitEnd(rec.booking);
      const ids = await this._apply(cfg, {
        type: 'visit',
        docId: spDocId,
        next: amounts,
        manual,
        label: String(rec.clientName || '').slice(0, 200),
        sourceDate: rec.date,
        payMethod: rec.cash === false ? 'card' : 'cash',
        datTrzby: datTrzbyFor(new Date(), visitEnd),
        actor: session?.username || null,
      });
      await Promise.all(ids.map((id) => this._send(id)));
      return { receipt: this._shape(await this._live(cfg, 'visit', spDocId)), reason };
    });
  },

  // ── хуки (никогда не бросают) ──

  async visitChanged(spDocId, opts = {}) {
    try {
      return await this.syncVisit(spDocId, opts);
    } catch (e) {
      strapi.log.error(`eet: visit ${spDocId} not recorded: ${e.message}`);
      return { receipt: null, reason: 'error' };
    }
  },

  async _remove(cfg, type, docId, session) {
    return withLock(`${type}:${docId}`, async () => {
      const live = await this._live(cfg, type, docId);
      if (!live) return null;
      const ids = await this._apply(cfg, {
        type,
        docId,
        next: null,
        label: live.label,
        sourceDate: live.sourceDate,
        payMethod: live.payMethod,
        datTrzby: new Date(),
        actor: session?.username || null,
      });
      await Promise.all(ids.map((id) => this._send(id)));
      return ids;
    });
  },

  async visitRemoved(spDocId, session = null) {
    try {
      const cfg = this._cfg();
      if (cfg.enabled) await this._remove(cfg, 'visit', spDocId, session);
    } catch (e) {
      strapi.log.error(`eet: storno of removed visit ${spDocId} failed: ${e.message}`);
    }
  },

  /** Ваучер оплачен на месте (наличные / терминал). Онлайн-платежи сюда не попадают. */
  async voucherSold(voucherDocId, { payMethod, session, strict = false } = {}) {
    try {
      const cfg = this._cfg();
      if (!cfg.enabled) return null;
      return await withLock(`voucher:${voucherDocId}`, async () => {
        const v = await strapi.documents(VOUCHER_UID).findOne({
          documentId: voucherDocId,
          status: 'draft',
          fields: ['idVoucher', 'sum', 'paperFee', 'deliveryFee', 'serviceName', 'datePay', 'paymentStatus'],
        });
        if (!v) throw new EetError(404, 'voucher_not_found', 'Voucher nenalezen');
        if (!v.datePay || !['manual', null, undefined].includes(v.paymentStatus)) {
          throw new EetError(409, 'voucher_not_salon', 'Voucher nebyl zaplacen v salonu — do EET nepatří');
        }
        const ids = await this._apply(cfg, {
          type: 'voucher',
          docId: voucherDocId,
          next: voucherSaleAmounts(v),
          label: `Voucher #${v.idVoucher}`,
          sourceDate: v.datePay,
          payMethod: payMethod === 'cash' ? 'cash' : payMethod ? 'card' : null,
          datTrzby: new Date(),
          actor: session?.username || null,
        });
        await Promise.all(ids.map((id) => this._send(id)));
        return { receipt: this._shape(await this._live(cfg, 'voucher', voucherDocId)), reason: null };
      });
    } catch (e) {
      if (strict) throw e;
      strapi.log.error(`eet: voucher ${voucherDocId} not recorded: ${e.message}`);
      return { receipt: null, reason: 'error' };
    }
  },

  /** Состояние визита для формы закрытия. `services` — форма считает по ним сумму до сохранения. */
  async visitState(spDocId, services) {
    const cfg = this._cfg();
    if (!cfg.enabled) return null;
    try {
      return { receipt: spDocId ? this._shape(await this._live(cfg, 'visit', spDocId)) : null, services };
    } catch (e) {
      strapi.log.error(`eet: state of visit ${spDocId} failed: ${e.message}`);
      return null;
    }
  },

  // ── отправка ──

  _pem(payer) {
    return { key: fs.readFileSync(payer.keyPath, 'utf8'), cert: fs.readFileSync(payer.certPath, 'utf8') };
  },

  async _post(cfg, xml) {
    const res = await fetch(cfg.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: SOAP_ACTION },
      body: xml,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return parseResponse(res.status, await res.text());
  },

  /** Одна попытка. Возвращает 'sent' | 'rejected' | 'pending' | null (занята или уже не ждёт). */
  async _send(id) {
    const cfg = this._cfg();
    const now = new Date();
    try {
      // Захват строки одним UPDATE: вторая отправка той же тржбы её не получит
      const claim = await this._q().updateMany({
        where: {
          id,
          eetStatus: 'pending',
          env: cfg.env,
          $or: [{ lockedUntil: { $null: true } }, { lockedUntil: { $lt: now } }],
        },
        data: { lockedUntil: new Date(now.getTime() + LOCK_MS) },
      });
      if (!claim?.count) return null;
    } catch (e) {
      strapi.log.error(`eet: receipt ${id} claim failed: ${e.message}`);
      return null;
    }

    let payer = null;
    let reply;
    try {
      const r = await this._q().findOne({ where: { id } });
      payer = r.payerKey
        ? cfg.payers.find((p) => p.key === r.payerKey)
        : payerFor(cfg.payers, new Date(r.datTrzby));
      if (!payer) throw new Error('payer not configured');
      const pem = this._pem(payer);
      // Точка и касса входят в тождество тржбы → после первой попытки берём записанные
      const idJednotky = r.idJednotky || payer.idJednotky;
      const idPokl = r.idPokl || payer.idPokl;
      const uuid = crypto.randomUUID();
      const sentAt = new Date();
      const xml = signSoap(
        buildTrzba({
          uuid,
          sentAt,
          first: !r.attempts,
          eic: payer.eic,
          idJednotky,
          idPokl,
          poradCis: r.poradCis,
          datTrzby: new Date(r.datTrzby),
          amounts: amountsOf(r),
        }),
        pem.key,
        pem.cert
      );
      await this._q().update({
        where: { id },
        data: {
          payerKey: payer.key,
          idJednotky,
          idPokl,
          attempts: (r.attempts || 0) + 1,
          firstTriedAt: r.firstTriedAt || sentAt,
          lastTriedAt: sentAt,
          lastUuid: uuid,
        },
      });
      reply = await this._post(cfg, xml);
    } catch (e) {
      reply = { kind: 'retry', code: null, text: e?.name === 'TimeoutError' ? 'timeout' : String(e?.cause?.code || e?.message || e) };
    }

    const text = (s) => (payer ? String(s).split(payer.eic).join('***') : String(s)).slice(0, 200);
    const data =
      reply.kind === 'ok'
        ? { eetStatus: 'sent', pok: reply.pok, sentAt: new Date(), warnings: reply.warnings, lastErrorCode: null, lastError: null }
        : reply.kind === 'rejected'
          ? { eetStatus: 'rejected', lastErrorCode: reply.code, lastError: text(reply.text) }
          : { lastErrorCode: reply.code ?? null, lastError: text(reply.text || reply.kind) };
    try {
      await this._q().update({ where: { id }, data: { ...data, lockedUntil: null } });
    } catch (e) {
      // Останется pending и уйдёт повторно с теми же данными — FS дубль распознает
      strapi.log.error(`eet: receipt ${id} result not saved (${reply.kind}): ${e.message}`);
      return 'pending';
    }
    if (reply.kind === 'rejected') {
      strapi.log.error(`eet: receipt ${id} rejected by FS: ${reply.code} ${data.lastError}`);
      void this._push('⛔ EET: tržba odmítnuta', `Kód ${reply.code}: ${data.lastError}`, 'eet-rejected');
      return 'rejected';
    }
    if (reply.kind !== 'ok') {
      strapi.log.warn(`eet: receipt ${id} waits: ${data.lastError}`);
      return 'pending';
    }
    return 'sent';
  },

  async _push(title, body, tag) {
    try {
      await strapi
        .service('api::booking-engine.manager-notify')
        .toOwner({ title, body, url: '/global/eet', tag }, tag);
    } catch (e) {
      strapi.log.error(`eet: push failed: ${e.message}`);
    }
  },

  // ── cron ──

  /** Раз в минуту: дослать ожидающие. При первом же сбое связи круг прекращается. */
  async retryPending() {
    const cfg = this._cfg();
    if (!cfg.enabled || retrying) return { sent: 0, waiting: 0 };
    retrying = true;
    try {
      const now = new Date();
      const rows = await this._q().findMany({
        where: { eetStatus: 'pending', env: cfg.env },
        orderBy: [{ lastTriedAt: 'asc' }, { id: 'asc' }],
        limit: 200,
      });
      let sent = 0;
      let failed = false;
      for (const r of rows) {
        if (cfg.env === 'production' && isRehearsalLeftover(new Date(r.datTrzby), now)) {
          await this._q().update({ where: { id: r.id }, data: { eetStatus: 'skipped', lastError: 'zkušební tržba 2026' } });
          continue;
        }
        if (failed) continue;
        const res = await this._send(r.id);
        if (res === 'sent') sent++;
        if (res === 'pending') failed = true;
      }

      const stuck = await this._q().findMany({
        where: {
          eetStatus: 'pending',
          env: cfg.env,
          notifiedAt: { $null: true },
          createdAt: { $lt: new Date(now.getTime() - STUCK_MS) },
        },
        limit: 200,
      });
      if (stuck.length) {
        await this._push(
          '⏳ EET: neodeslané tržby',
          `${stuck.length}× čeká déle než 2 hodiny. Zákon dává 48 hodin.`,
          'eet-stuck'
        );
        await this._q().updateMany({ where: { id: { $in: stuck.map((r) => r.id) } }, data: { notifiedAt: now } });
      }
      return { sent, waiting: rows.length - sent };
    } finally {
      retrying = false;
    }
  },

  /** Раз в день: срок сертификата — push за 30 дней и каждый день за последние 7. */
  async checkCertificates() {
    const cfg = this._cfg();
    if (!cfg.enabled) return;
    for (const c of this._certs(cfg)) {
      if (c.error) await this._push('⛔ EET: certifikát', `Certifikát plátce „${c.key}“ nelze přečíst`, `eet-cert-${c.key}`);
      else if (c.daysLeft === 30 || c.daysLeft <= 7) {
        await this._push('🔑 EET: certifikát končí', `Plátce „${c.key}“: zbývá ${Math.max(0, c.daysLeft)} dní`, `eet-cert-${c.key}`);
      }
    }
  },

  _certs(cfg) {
    return cfg.payers.map((p) => {
      try {
        const pem = this._pem(p);
        return { key: p.key, from: p.from, ...certInfo(pem.cert, p.eic) };
      } catch {
        return { key: p.key, from: p.from, error: true };
      }
    });
  },

  // ── страница владельца ──

  /** Что по визитам и ваучерам дня должно быть в EET и что там есть. */
  async _reconcile(cfg, date) {
    const [visits, vouchers] = await Promise.all([
      strapi.documents(SP_UID).findMany({
        filters: { date: { $eq: date } },
        status: 'draft',
        populate: {
          booking: { fields: ['endsAt', 'services'] },
          voucher: { fields: ['idVoucher', 'sum', 'serviceName'] },
          personal: { fields: ['name'] },
        },
        sort: 'time:asc',
        limit: 500,
      }),
      strapi.documents(VOUCHER_UID).findMany({
        filters: { datePay: { $eq: date }, $or: [{ paymentStatus: { $eq: 'manual' } }, { paymentStatus: { $null: true } }] },
        status: 'draft',
        fields: ['idVoucher', 'sum', 'paperFee', 'deliveryFee', 'serviceName', 'commentAdmin'],
        limit: 200,
      }),
    ]);
    const live = await this._q().findMany({
      where: {
        env: cfg.env,
        liveKey: { $notNull: true },
        $or: [{ sourceDocId: { $in: [...visits, ...vouchers].map((x) => x.documentId) } }, { sourceDate: date }],
      },
      limit: 1000,
    });
    // Ваучер с возвращёнными деньгами остаётся в базе оплаченным — его минус не «пропажа»
    const returned = await this._q().findMany({
      where: { env: cfg.env, kind: 'storno', sourceType: 'voucher', sourceDocId: { $in: vouchers.map((v) => v.documentId) } },
      select: ['sourceDocId'],
    });
    const returnedIds = new Set(returned.map((x) => x.sourceDocId));
    const byKey = new Map(live.map((r) => [`${r.sourceType}:${r.sourceDocId}`, r]));
    // День раньше начала EET сверять не с чем
    // …и репетицию 2026 года в 2027-м тоже
    const leftover = isRehearsalLeftover(new Date(`${date}T12:00:00Z`), new Date());
    const inForce = !leftover && (!cfg.start || date >= pragueDay(cfg.start));

    const row = (type, doc, amounts, extra) => {
      const key = `${type}:${doc.documentId}`;
      const r = byKey.get(key);
      byKey.delete(key);
      const state = !r ? (amounts && inForce ? 'missing' : 'none') : leftover || sameAmounts(amountsOf(r), amounts) ? 'ok' : 'mismatch';
      return { type, docId: doc.documentId, expectedKc: amounts ? kc(amounts.celk) : 0, state, receipt: this._shape(r), ...extra };
    };
    const items = [
      ...visits.map((v) => {
        const { amounts, reason } = this._visitAmounts(v);
        return row('visit', v, amounts, {
          label: v.clientName,
          time: v.time,
          master: v.personal?.name || '',
          cash: v.cash !== false,
          voucher: v.voucher ? { idVoucher: v.voucher.idVoucher, serviceName: v.voucher.serviceName || null } : null,
          reason,
        });
      }),
      ...vouchers.map((v) =>
        row('voucher', v, returnedIds.has(v.documentId) && !byKey.has(`voucher:${v.documentId}`) ? null : voucherSaleAmounts(v), {
          label: `Voucher #${v.idVoucher}`,
          // Ваучер, заведённый руками, мог быть оплачен переводом — тогда в EET ему не место
          salonSale: String(v.commentAdmin || '').startsWith('Prodáno v salonu'),
          reason: returnedIds.has(v.documentId) ? 'returned' : null,
        })
      ),
    ];
    // Тржба есть, а визита уже нет (удалён в Strapi мимо админки)
    const orphans = [...byKey.values()].map((r) => this._shape(r));
    return { items, orphans };
  },

  /** Короткая сводка дня — «Uzavření směny». */
  async daySummary(date) {
    const cfg = this._cfg();
    if (!cfg.enabled) return { enabled: false };
    const { items, orphans } = await this._reconcile(cfg, date);
    const count = (s) => items.filter((i) => i.receipt?.status === s).length;
    return {
      enabled: true,
      env: cfg.env,
      sent: count('sent'),
      pending: count('pending'),
      rejected: count('rejected'),
      missing: items.filter((i) => i.state === 'missing' && (i.type === 'visit' || i.salonSale)).length,
      mismatch: items.filter((i) => i.state === 'mismatch').length + orphans.length,
    };
  },

  async ownerDay(date) {
    const cfg = this._cfg();
    const from = new Date(`${date}T00:00:00Z`).getTime();
    // Запас в сутки с обеих сторон, день по Праге отбирается ниже
    const near = await this._q().findMany({
      where: { env: cfg.env, datTrzby: { $gte: new Date(from - 86_400_000), $lt: new Date(from + 2 * 86_400_000) } },
      orderBy: { id: 'desc' },
      limit: 1000,
    });
    const receipts = near.filter((r) => pragueDay(new Date(r.datTrzby)) === date);
    // Неотправленные за любой день — иначе вчерашняя отклонённая потеряется
    const open = await this._q().findMany({
      where: {
        env: cfg.env,
        $or: [{ eetStatus: 'pending' }, { eetStatus: 'rejected', $or: [{ liveKey: { $notNull: true } }, { kind: 'storno' }] }],
      },
      orderBy: { id: 'asc' },
      limit: 200,
    });
    const sum = (list) => kc(list.reduce((acc, r) => acc + (Number(r.celkHal) || 0), 0));
    return {
      date,
      enabled: cfg.enabled,
      env: cfg.env,
      start: cfg.start ? cfg.start.toISOString() : null,
      problems: cfg.problems,
      certs: this._certs(cfg),
      totals: {
        sentKc: sum(receipts.filter((r) => r.eetStatus === 'sent')),
        sent: receipts.filter((r) => r.eetStatus === 'sent').length,
        pending: receipts.filter((r) => r.eetStatus === 'pending').length,
        rejected: receipts.filter((r) => r.eetStatus === 'rejected').length,
        manualKc: sum(receipts.filter((r) => r.eetStatus === 'skipped' && r.liveKey)),
      },
      receipts: receipts.map((r) => this._shape(r)),
      open: open.map((r) => this._shape(r)),
      ...(await this._reconcile(cfg, date)),
    };
  },

  async _byDoc(documentId) {
    const cfg = this._cfg();
    if (!cfg.enabled) throw new EetError(409, 'eet_disabled', 'EET je vypnuté');
    const r = await this._q().findOne({ where: { documentId, env: cfg.env } });
    if (!r) throw new EetError(404, 'receipt_not_found', 'Tržba nenalezena');
    return { cfg, r };
  },

  /** «Odeslat znovu»: ожидающая или отклонённая — с теми же данными. */
  async retry(documentId) {
    const { r } = await this._byDoc(documentId);
    if (!['pending', 'rejected'].includes(r.eetStatus) || (r.eetStatus === 'rejected' && !r.liveKey && r.kind !== 'storno')) {
      throw new EetError(409, 'not_retryable', 'Tuto tržbu už nelze odeslat znovu');
    }
    await this._q().updateMany({
      where: { id: r.id, eetStatus: 'rejected' },
      data: { eetStatus: 'pending', notifiedAt: null },
    });
    await this._send(r.id);
    return { receipt: this._shape(await this._q().findOne({ where: { id: r.id } })) };
  },

  /** Минус вручную: возврат денег за ваучер в салоне или визит, удалённый мимо админки. */
  async storno(documentId, session) {
    const { cfg, r } = await this._byDoc(documentId);
    if (!r.liveKey) throw new EetError(409, 'not_live', 'Tržba už je stornovaná');
    if (r.sourceType === 'visit' && (await this._loadVisit(r.sourceDocId))) {
      throw new EetError(409, 'visit_exists', 'Návštěva existuje — upravte nebo zrušte ji v kalendáři');
    }
    if (isRehearsalLeftover(new Date(r.datTrzby), new Date())) {
      throw new EetError(409, 'rehearsal', 'Tržba z roku 2026 se do EET nepočítá — storno není potřeba');
    }
    await this._remove(cfg, r.sourceType, r.sourceDocId, session);
    return { ok: true };
  },

  /** Проверочное сообщение (overeni=true): в FS ничего не записывает, работает и при выключенном EET. */
  async verify() {
    const cfg = this._cfg();
    const payer = payerFor(cfg.payers, new Date()) || cfg.payers[0];
    if (!payer) throw new EetError(409, 'eet_not_configured', 'EET není nastavené (EET_PAYERS)');
    let reply;
    try {
      const pem = this._pem(payer);
      const now = new Date();
      reply = await this._post(
        cfg,
        signSoap(
          buildTrzba({
            uuid: crypto.randomUUID(),
            sentAt: now,
            first: true,
            verify: true,
            eic: payer.eic,
            idJednotky: payer.idJednotky,
            idPokl: payer.idPokl,
            poradCis: 'TEST-1',
            datTrzby: now,
            amounts: { celk: 100 },
          }),
          pem.key,
          pem.cert
        )
      );
    } catch (e) {
      reply = { kind: 'retry', code: null, text: e?.name === 'TimeoutError' ? 'timeout' : String(e?.cause?.code || e?.code || 'chyba spojení') };
    }
    return {
      ok: reply.kind === 'verified' && !reply.warnings.length,
      env: cfg.env,
      code: reply.kind === 'verified' ? 0 : (reply.code ?? null),
      message: reply.kind === 'verified' ? null : String(reply.text || reply.kind).split(payer.eic).join('***'),
      warnings: reply.warnings || [],
    };
  },
};
