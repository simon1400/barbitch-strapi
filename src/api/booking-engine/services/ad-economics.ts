// @ts-nocheck
/**
 * «Экономика рекламы» (s338) — чтение базы и загрузка расхода; формулы — ad-economics-core.ts.
 *
 * Расход (`ad-spend`, без REST):
 *   • Google — скрипт в кабинете (docs/marketing/google-ads-script.js) каждый день шлёт
 *     POST /api/engine/ad-spend/ingest с заголовком X-Ingest-Secret;
 *   • Meta — крон `adSpendMeta` (Marketing API, utils/meta-ads.ts), без токена выключен;
 *   • ручной ввод владельца — на случай сбоя.
 * Загрузка заменяет ЦЕЛЫЕ дни [from, to] своей площадки (и ручной ввод этих дней), поэтому повтор
 * ничего не удваивает. Пустая загрузка ничего не стирает — только отмечается.
 *
 * Настройки и отметки загрузок — strapi.store (api / ad-economics).
 */
import crypto from 'node:crypto';

import { fetchMetaSpend, metaConfig } from '../../../utils/meta-ads';
import { parseMoney } from '../../../utils/verify-flags';
import {
  AdEconomicsError,
  DEFAULT_SETTINGS,
  KNOWN_GOOGLE,
  MAX_DAYS,
  PLATFORMS,
  START,
  addDays,
  adCampaign,
  checkIngest,
  checkManual,
  computeCohorts,
  computePeriod,
  daysBetween,
  googleNamesOf,
  isPlatformPayment,
  isYmd,
  mergeRanges,
  missingDays,
  normalizeSettings,
  spreadSum,
  vatAt,
} from './ad-economics-core';
import { isKorekceBooking } from './korekce-core';

const SPEND_UID = 'api::ad-spend.ad-spend';
const COST_UID = 'api::cost.cost';
const SERVICE_UID = 'api::service-provided.service-provided';
const PAYMENT_UID = 'api::voucher-payment.voucher-payment';

/** Материалы и доля безнала — средние за столько дней до конца периода. */
const AVERAGE_DAYS = 90;
/** Google и Meta дописывают последние дни — крон перечитывает неделю. */
const RELOAD_DAYS = 7;

const DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague' });
const pragueYmd = (d) => DAY.format(new Date(d));
const jsonObj = (raw) => {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

const store = () => strapi.store({ type: 'api', name: 'ad-economics' });

// Брони с сайта и из админки с 19.09: одним запросом, без имён и контактов клиенток.
const BOOKINGS_SQL = `
  select b.id, b.status, b.origin, b.attribution, b.korekce, b.services,
    to_char(((coalesce(b.noona_created_at, b.created_at) at time zone 'UTC') at time zone 'Europe/Prague'), 'YYYY-MM-DD HH24:MI:SS') as created,
    to_char(b.date, 'YYYY-MM-DD') as date,
    coalesce(b.total_price, 0)::float as price,
    cl.client_id,
    emp.rate,
    case
      when b.status = 'cancelled' then false
      when b.is_new_client is not null then b.is_new_client
      else not exists (
        select 1 from bookings_client_lnk bc2 join bookings b2 on b2.id = bc2.booking_id
        where bc2.client_id = cl.client_id and b2.id <> b.id and b2.status <> 'cancelled'
          and coalesce(b2.noona_created_at, b2.created_at) < coalesce(b.noona_created_at, b.created_at)
      )
    end as is_new
  from bookings b
  left join lateral (
    select bc.client_id from bookings_client_lnk bc where bc.booking_id = b.id limit 1
  ) cl on true
  left join lateral (
    select max(p.rate_percent)::float as rate from bookings_employee_lnk be join personals p on p.id = be.personal_id
    where be.booking_id = b.id
  ) emp on true
  where (((coalesce(b.noona_created_at, b.created_at) at time zone 'UTC') at time zone 'Europe/Prague'))::date >= ?::date
    and coalesce(b.internal, false) = false
  order by 5, b.id
`;

export default {
  async settings() {
    const saved = await store().get({ key: 'settings' });
    return saved ? { ...DEFAULT_SETTINGS, ...saved } : DEFAULT_SETTINGS;
  },

  async saveSettings(body) {
    const value = normalizeSettings(body);
    await store().set({ key: 'settings', value });
    return value;
  },

  async _sync() {
    return (await store().get({ key: 'sync' })) || {};
  },

  async _markSync(platform, patch, range = null) {
    const all = await this._sync();
    const prev = all[platform] || { ranges: [] };
    all[platform] = { ...prev, ...patch, ranges: range ? mergeRanges(prev.ranges || [], range) : prev.ranges || [] };
    await store().set({ key: 'sync', value: all });
  },

  /** Запись расхода: внутри транзакции и замка, чтобы две загрузки разом не удвоили дни. */
  async _replace(where, rows) {
    await strapi.db.transaction(async ({ trx }) => {
      await trx.raw(`select pg_advisory_xact_lock(hashtext('ad_spends'))`);
      const q = strapi.db.query(SPEND_UID);
      await q.deleteMany({ where });
      for (let i = 0; i < rows.length; i += 500) await q.createMany({ data: rows.slice(i, i + 500) });
    });
  },

  /** Загрузка целых дней площадки; пустая — только отметка. */
  async _load(platform, source, body, now = new Date()) {
    const { from, to, rows } = checkIngest(platform, body, pragueYmd(now));
    const fetchedAt = now.toISOString();
    if (rows.length) {
      await this._replace(
        { platform, date: { $gte: from, $lte: to } },
        rows.map((r) => ({ ...r, source, fetchedAt }))
      );
    }
    await this._markSync(platform, { at: fetchedAt, rows: rows.length, error: null }, rows.length ? [from, to] : null);
    strapi.log.info(`ad-spend: ${platform} ${from}…${to} — ${rows.length} řádků (${source})`);
    return { ok: true, from, to, rows: rows.length };
  },

  /** POST /engine/ad-spend/ingest — скрипт Google Ads. */
  async ingest({ secret, body, env = process.env }) {
    const want = env.AD_SPEND_INGEST_SECRET || '';
    if (want.length < 24) throw new AdEconomicsError(503, 'not_configured', 'Ingest is not configured');
    const digest = (s) => crypto.createHash('sha256').update(String(s || '')).digest();
    if (!crypto.timingSafeEqual(digest(secret), digest(want))) {
      strapi.log.warn('ad-spend: ingest odmítnut — špatný secret');
      throw new AdEconomicsError(401, 'bad_secret', 'Unauthorized');
    }
    try {
      return await this._load('google', 'script', body);
    } catch (e) {
      strapi.log.error(`ad-spend: ingest Google selhal — ${e.message}`);
      throw e;
    }
  },

  /** Крон и кнопка «Обновить Meta»: первая загрузка — вся история с 19.09, дальше последние 7 дней. */
  async syncMeta({ env = process.env, fetchImpl = fetch, now = new Date() } = {}) {
    const cfg = metaConfig(env);
    if (!cfg) return { skipped: 'not_configured' };
    const to = pragueYmd(now);
    const { meta } = await this._sync();
    const last = meta?.ranges?.[meta.ranges.length - 1];
    // после простоя дольше недели — с места, где остановились
    const recent = addDays(to, -RELOAD_DAYS);
    const from = !last || last[0] > START ? START : last[1] < recent ? last[1] : recent;
    try {
      return await this._load('meta', 'api', { from, to, rows: await fetchMetaSpend(cfg, { from, to }, fetchImpl) }, now);
    } catch (e) {
      await this._markSync('meta', { error: e.message, errorAt: now.toISOString() });
      strapi.log.error(`ad-spend: Meta selhala — ${e.message}`);
      throw new AdEconomicsError(502, 'meta_failed', e.message);
    }
  },

  async addManual(body, now = new Date()) {
    const m = checkManual(body, pragueYmd(now));
    const batchId = crypto.randomUUID();
    const base = {
      platform: m.platform,
      campaignId: m.campaignId,
      campaignName: m.campaignName,
      adName: m.adName,
      source: 'manual',
      batchId,
      fetchedAt: now.toISOString(),
    };
    // та же кампания в те же дни заменяется, а не складывается
    const same = m.platform === 'google' ? { campaignId: m.campaignId } : { adName: m.adName };
    await this._replace(
      { platform: m.platform, date: { $gte: m.from, $lte: m.to }, ...same },
      spreadSum(m.from, m.to, m.sumKc).map((d) => ({ ...base, ...d }))
    );
    return { ok: true, batchId };
  },

  async deleteManual(batchId) {
    if (!/^[0-9a-f-]{36}$/.test(String(batchId || ''))) throw new AdEconomicsError(400, 'bad_manual', 'Неверный номер записи');
    const { count } = await strapi.db.query(SPEND_UID).deleteMany({ where: { batchId, source: 'manual' } });
    if (!count) throw new AdEconomicsError(404, 'not_found', 'Запись не найдена — обновите страницу');
    return { ok: true };
  },

  /** Всё, что нужно расчёту, — по одному запросу на таблицу. */
  async _data(today) {
    const servicesFrom = addDays(START, -AVERAGE_DAYS);
    const [bookingsRes, services, spend, costs, payments] = await Promise.all([
      strapi.db.connection.raw(BOOKINGS_SQL, [START]),
      strapi.db.query(SERVICE_UID).findMany({
        where: { date: { $gte: servicesFrom } },
        select: ['id', 'date', 'staffSalaries', 'salonSalaries', 'cash', 'internal', 'publishedAt'],
        populate: { booking: { select: ['id'] } },
      }),
      strapi.db.query(SPEND_UID).findMany({ where: { date: { $gte: START } }, orderBy: { date: 'asc' } }),
      strapi.db.query(COST_UID).findMany({
        where: { publishedAt: { $notNull: true }, category: { $in: ['Маркетинг', 'Материалы'] }, date: { $gte: servicesFrom } },
        select: ['date', 'name', 'category', 'sum', 'noDph'],
        orderBy: { date: 'asc' },
      }),
      strapi.db.query(PAYMENT_UID).findMany({
        where: { paymentStatus: 'paid', paidAt: { $notNull: true }, $or: [{ test: false }, { test: { $null: true } }] },
        select: ['paidAt', 'price', 'attribution'],
      }),
    ]);

    // запись визита хранится черновиком и опубликованной строкой — опубликованная важнее
    const byBooking = new Map();
    const published = [];
    for (const s of services) {
      const row = {
        date: String(s.date),
        staff: parseMoney(s.staffSalaries),
        salon: parseMoney(s.salonSalaries),
        cash: s.cash !== false,
        internal: Boolean(s.internal),
        published: Boolean(s.publishedAt),
      };
      if (row.published && !row.internal) published.push(row);
      const id = s.booking?.id;
      if (id && (row.published || !byBooking.has(id))) byBooking.set(id, row);
    }

    const bookings = bookingsRes.rows.map((r) => ({
      id: r.id,
      clientId: r.client_id,
      created: r.created,
      date: r.date,
      status: r.status,
      origin: r.origin,
      price: Number(r.price) || 0,
      attribution: jsonObj(r.attribution),
      isNew: Boolean(r.is_new) && r.client_id != null,
      korekce: isKorekceBooking(r.korekce, jsonObj(r.services)),
      ratePercent: r.rate == null ? null : Number(r.rate),
      service: byBooking.get(r.id) || null,
    }));
    return {
      today,
      bookings,
      published,
      costs: costs.map((c) => ({ ...c, date: String(c.date), sum: Number(c.sum) || 0, noDph: Number(c.noDph) || 0 })),
      spend: spend.map((s) => ({ ...s, date: String(s.date), costKc: Number(s.costKc) || 0 })),
      vouchers: payments.map((p) => ({ date: pragueYmd(p.paidAt), price: Number(p.price) || 0, attribution: jsonObj(p.attribution) })),
    };
  },

  /** Средние салона за 90 дней до конца периода: доля материалов, безнала и мастеров в обороте. */
  _averages(data, to, settings) {
    const end = to < data.today ? to : data.today;
    const from = addDays(end, -(AVERAGE_DAYS - 1));
    const done = data.published.filter((s) => s.date >= from && s.date <= end);
    const turnover = done.reduce((a, s) => a + s.staff + s.salon, 0);
    const card = done.filter((s) => !s.cash).reduce((a, s) => a + s.staff + s.salon, 0);
    const staff = done.reduce((a, s) => a + s.staff, 0);
    const materials = data.costs
      .filter((c) => c.category === 'Материалы' && c.date >= from && c.date <= end)
      .reduce((a, c) => a + (vatAt(settings, c.date).vatPayer ? c.noDph : c.sum), 0);
    return {
      from,
      to: end,
      materials: turnover > 0 ? materials / turnover : 0,
      cardShare: turnover > 0 ? card / turnover : 0,
      avgRate: turnover > 0 ? (staff / turnover) * 100 : 45,
    };
  },

  /** Гонорары: «Маркетинг» из «Затрат» без списаний самих Google/Meta. */
  _fees(data, from, to, settings) {
    const items = data.costs
      .filter((c) => c.category === 'Маркетинг' && c.date >= from && c.date <= to && !isPlatformPayment(c.name))
      .map((c) => ({ date: c.date, name: c.name, sum: vatAt(settings, c.date).vatPayer ? c.noDph : c.sum }));
    return { total: items.reduce((a, c) => a + c.sum, 0), items };
  },

  _period(data, from, to, settings) {
    const averages = this._averages(data, to, settings);
    const r = computePeriod({ from, to, bookings: data.bookings, spend: data.spend, vouchers: data.vouchers, ctx: { settings, ...averages } });
    const fees = this._fees(data, from, to, settings);
    const t = r.totals;
    return {
      ...r,
      averages,
      fees,
      totals: {
        ...t,
        resultWithFees: t.result - fees.total,
        pnoWithFees: t.revenue > 0 ? ((t.spend + fees.total) / t.revenue) * 100 : null,
        /** предел PNO: сколько % выручки остаётся салону до рекламы */
        marginPct: t.revenue > 0 ? (t.margin / t.revenue) * 100 : null,
        estimatedPct: t.revenue > 0 ? (t.estimatedRevenue / t.revenue) * 100 : 0,
      },
    };
  },

  /** GET /engine/admin/ad-economics?from&to */
  async report({ from, to, env = process.env, now = new Date() }) {
    if (!isYmd(from) || !isYmd(to) || from > to) throw new AdEconomicsError(400, 'bad_range', 'Проверьте даты периода');
    if (daysBetween(from, to) > MAX_DAYS) throw new AdEconomicsError(400, 'range_too_long', `Период не длиннее ${MAX_DAYS} дней`);
    if (to < START) throw new AdEconomicsError(400, 'before_start', 'Источник броней записывается с 19.09.2026');
    const start = from < START ? START : from;
    const today = pragueYmd(now);
    const [settings, sync, data] = await Promise.all([this.settings(), this._sync(), this._data(today)]);

    const period = this._period(data, start, to, settings);
    const prevTo = addDays(start, -1);
    const prevFrom = addDays(prevTo, -daysBetween(start, to));
    const prev = from >= START && prevFrom >= START ? this._period(data, prevFrom, prevTo, settings) : null;
    const names = googleNamesOf(data.spend);

    const freshness = Object.fromEntries(
      PLATFORMS.map((p) => {
        const rows = data.spend.filter((s) => s.platform === p);
        const s = sync[p] || {};
        const missing = missingDays(start, to, today, s.ranges || [], new Set(rows.map((r) => r.date)));
        return [
          p,
          {
            connected: p === 'meta' ? Boolean(metaConfig(env)) : Boolean(s.at),
            loadedAt: s.at || null,
            lastDay: rows.length ? rows[rows.length - 1].date : null,
            error: s.error || null,
            missing: missing.length,
            missingFrom: missing[0] || null,
            missingTo: missing[missing.length - 1] || null,
          },
        ];
      })
    );

    const manual = new Map();
    for (const s of data.spend) {
      if (s.source !== 'manual' || !s.batchId) continue;
      const m = manual.get(s.batchId) || { batchId: s.batchId, platform: s.platform, name: s.adName || s.campaignName, from: s.date, to: s.date, sum: 0, at: s.fetchedAt };
      m.to = s.date;
      m.sum += s.costKc;
      manual.set(s.batchId, m);
    }

    // подсказки ручного ввода: кампании из кабинета и из меток броней
    const known = new Map(Object.entries(KNOWN_GOOGLE).map(([id, name]) => [id, name]));
    for (const s of data.spend) if (s.platform === 'google' && s.campaignId) known.set(s.campaignId, s.campaignName || s.campaignId);
    const ads = new Set();
    for (const s of data.spend) if (s.platform === 'meta' && s.adName) ads.add(s.adName);
    for (const b of data.bookings) {
      const c = adCampaign(b.origin, b.attribution, names);
      if (c?.platform === 'meta' && c.key !== 'meta:?') ads.add(c.name);
    }

    return {
      start: START,
      clamped: from < START,
      ...period,
      prev: prev && { from: prevFrom, to: prevTo, totals: prev.totals },
      cohorts: computeCohorts(data.bookings, today, names),
      freshness,
      manual: [...manual.values()].sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 50),
      known: { google: [...known].map(([id, name]) => ({ id, name })), meta: [...ads].sort() },
      settings,
    };
  },
};
