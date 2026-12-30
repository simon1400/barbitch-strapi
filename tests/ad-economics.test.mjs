// «Экономика рекламы» (s338): формулы ad-economics-core.ts, загрузка расхода, Meta API на заглушке.
// Запуск: cd strapi && node --test tests/ad-economics.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const root = path.resolve(import.meta.dirname, '..');
const toJs = (f) =>
  ts.transpileModule(fs.readFileSync(path.join(root, f), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  }).outputText;
const dataUrl = (js) => 'data:text/javascript;base64,' + Buffer.from(js, 'utf8').toString('base64');
const dir = 'src/api/booking-engine/services/';
const attrUrl = dataUrl(toJs(dir + 'attribution-core.ts'));
const C = await import(dataUrl(toJs(dir + 'ad-economics-core.ts').replace(`'./attribution-core'`, `'${attrUrl}'`)));
const A = await import(attrUrl);
const M = await import(dataUrl(toJs('src/utils/meta-ads.ts')));

const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.01, `${msg || ''} ${a} ≠ ${b}`);
const PMAX = '22886846316';
const RASY = '22374474638';
const google = (id) => ({ first: { gclid: 'x', gad_campaignid: id } });
const meta = (ad) => ({ first: { utm_source: 'facebook', utm_medium: 'paid', utm_campaign: ad } });
const direct = { first: { landing: '/' } };

let nextId = 1;
const bk = (o) => ({
  id: nextId++, clientId: 1, created: '2026-10-05 10:00:00', date: '2026-10-07', status: 'checkedOut', origin: 'site',
  price: 1000, attribution: direct, isNew: false, ratePercent: 40, service: null, ...o,
});
const ctx = { settings: C.DEFAULT_SETTINGS, materials: 0.03, cardShare: 0.8, avgRate: 42 };
// правило «неплательщик с даты» по умолчанию больше не стоит (салон всегда плательщик DPH) — механизм проверяем на своём списке
const SWITCH = { ...C.DEFAULT_SETTINGS, vat: [...C.DEFAULT_SETTINGS.vat, { from: '2027-01-01', adCoef: 1.21, vatPayer: false }] };
const ctxSwitch = { ...ctx, settings: SWITCH };
const run = (o) => C.computePeriod({ from: '2026-10-01', to: '2026-10-31', bookings: [], spend: [], vouchers: [], ctx, ...o });
const spend = (o) => ({ date: '2026-10-05', platform: 'google', campaignId: PMAX, campaignName: 'Pmax | Local', costKc: 1000, ...o });

test('кампания: номер Google, имя из UTM, Meta без диакритики; fbclid и органика — не реклама', () => {
  assert.equal(C.adCampaign('site', google(PMAX)).key, `google:${PMAX}`);
  assert.equal(C.adCampaign('site', { first: { gclid: 'x' } }).key, 'google:?');
  const names = C.googleNamesOf([spend({ campaignId: '999999', campaignName: 'Nová kampaň' })]);
  assert.equal(C.adCampaign('site', { first: { gclid: 'x', utm_campaign: 'nova  kampan' } }, names).key, 'google:999999');
  assert.equal(C.adCampaign('site', meta('Služby 4')).key, C.spendKey({ platform: 'meta', adName: 'sluzby+4' }));
  assert.equal(C.adCampaign('site', { first: { fbclid: 'f' } }), null);
  assert.equal(C.adCampaign('admin', google(PMAX)), null);
  // первое касание важнее последнего
  assert.equal(C.adCampaign('site', { first: { landing: '/' }, last: { gclid: 'x' } }), null);
});

test('PMax: номер из ссылки ≠ номер в кабинете — расход и брони в одной строке', () => {
  const r = run({
    bookings: [bk({ id: 401, attribution: google('22886853540'), isNew: true, price: 1000 })],
    spend: [spend({ campaignId: PMAX, campaignName: 'Pmax | Local', costKc: 200 })],
  });
  assert.equal(r.campaigns.length, 1);
  assert.deepEqual([r.campaigns[0].name, r.campaigns[0].spend, r.campaigns[0].revenue], ['Pmax | Local', 200, 1000]);
});

test('повторные визиты: с меткой — своей кампании, без метки — той, что привела; каждая бронь один раз', () => {
  const r = run({
    bookings: [
      bk({ id: 101, attribution: google(PMAX), isNew: true, price: 1000 }),
      bk({ id: 102, created: '2026-10-20 10:00:00', origin: 'admin', attribution: null, price: 700 }),
      bk({ id: 103, created: '2026-10-21 10:00:00', attribution: google(RASY), price: 500 }),
      bk({ id: 104, created: '2026-11-15 10:00:00', attribution: direct, status: 'active', price: 300 }),
      bk({ id: 105, created: '2026-11-16 10:00:00', attribution: google(RASY), price: 50 }), // после периода — к приведшей
      bk({ id: 106, created: '2026-10-22 10:00:00', status: 'cancelled', price: 900 }),
      bk({ id: 107, created: '2026-10-02 10:00:00', price: 800 }), // раньше первой рекламной — не повторная
    ],
    spend: [spend({ costKc: 400 })],
  });
  const p = r.campaigns.find((c) => c.key === `google:${PMAX}`);
  const q = r.campaigns.find((c) => c.key === `google:${RASY}`);
  assert.deepEqual([p.revenueDone, p.repeatDone, p.repeatActive, p.revenue, p.newClients, p.returned], [1000, 750, 300, 2050, 1, 1]);
  assert.deepEqual([q.revenue, q.newClients, q.light], [500, 0, 'none']);
  assert.equal(r.totals.revenue, 2550);
  assert.equal(r.totals.newClientsRevenue, 2550);
  near(r.totals.pno, (400 / 2550) * 100);
  assert.equal(p.cac, 400);
  // недели складываются ровно в итог
  for (const k of ['spend', 'margin', 'revenue']) near(r.weeks.reduce((a, w) => a + w[k], 0), r.totals[k], k);
});

test('сверка с алгоритмом эталона pno-2026-12-12.md на случайных данных', () => {
  let seed = 42;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const sources = [google(PMAX), google(RASY), meta('Služby 4'), direct, direct, { first: { fbclid: 'f' } }, null];
  const seen = new Set();
  const list = [];
  for (let i = 0; i < 900; i++) {
    const day = C.addDays('2026-09-19', Math.floor((i / 900) * 84));
    const clientId = 1 + Math.floor(rnd() * 350);
    const status = pick(['checkedOut', 'checkedOut', 'checkedOut', 'active', 'cancelled', 'noshow']);
    const isNew = status !== 'cancelled' && !seen.has(clientId) && rnd() < 0.6;
    if (status !== 'cancelled') seen.add(clientId);
    list.push(bk({ id: 5000 + i, clientId, created: `${day} 10:00:00`, date: day, status, isNew, price: 100 * Math.ceil(rnd() * 20), origin: rnd() < 0.15 ? 'admin' : 'site', attribution: pick(sources) }));
  }
  // эталон: строки отчёта «Источники броней» с touch=first
  const rows = list.map((b) => ({ ...b, channel: A.bookingChannel(b.origin, b.attribution, 'first'), campaign: A.campaignOf(b.attribution?.first) }));
  const isAd = (r) => r.channel === 'google_ads' || r.channel === 'meta_ads';
  const ok = (r) => r.status === 'checkedOut' || r.status === 'active';
  const home = new Map();
  for (const r of rows) if (r.isNew && isAd(r) && !home.has(r.clientId)) home.set(r.clientId, r);
  const want = new Map();
  const add = (k, v) => want.set(k, (want.get(k) || 0) + v);
  for (const r of rows) if (isAd(r) && ok(r)) add(r.campaign, r.price);
  for (const r of rows) {
    const h = home.get(r.clientId);
    if (h && r.id > h.id && ok(r) && !isAd(r)) add(h.campaign, r.price);
  }
  const got = C.computePeriod({ from: '2026-09-19', to: '2026-12-12', bookings: list, spend: [], vouchers: [], ctx });
  assert.ok(want.size === 3 && home.size > 50);
  for (const [k, v] of want) {
    const key = k.startsWith('Google') ? `google:${k.split('#')[1]}` : `meta:${C.normName(k)}`;
    assert.equal(got.campaigns.find((c) => c.key === key).revenue, v, k);
  }
  assert.equal(got.totals.revenue, [...want.values()].reduce((a, b) => a + b, 0));
  assert.equal(got.totals.newClients, home.size);
});

test('маржа: закрытый визит — по факту, будущий — по ставке; DPH по правилу на день визита', () => {
  const closed = bk({ service: { staff: 400, salon: 600, cash: false } });
  near(C.bookingMargin(closed, ctx).margin, 600 - 1000 * (21 / 121) - 30);
  near(C.bookingMargin({ ...closed, service: { staff: 400, salon: 600, cash: true } }, ctx).margin, 570);
  near(C.bookingMargin({ ...closed, date: '2027-01-05' }, ctx).margin, 600 - 1000 * (21 / 121) - 30, 'по умолчанию плательщик и в 2027');
  near(C.bookingMargin({ ...closed, date: '2027-01-05' }, ctxSwitch).margin, 570, 'неплательщик по своему правилу');
  // скидка клиентке: берём то, что салон получил, а не цену
  near(C.bookingMargin({ ...closed, service: { staff: 400, salon: 400, cash: true } }, ctx).margin, 400 - 24);
  const plan = C.bookingMargin(bk({ status: 'active', ratePercent: 45 }), ctx);
  near(plan.margin, 550 - 1000 * 0.8 * (21 / 121) - 30);
  near(plan.margin + plan.dph + plan.materials, 550, 'доля салона по ставке');
  const fact = C.bookingMargin(closed, ctx);
  near(fact.margin + fact.dph + fact.materials, 600, 'доля салона по факту');
  assert.equal(plan.estimated, true);
  // бесплатная коррекция: мастеру заплатили, клиентка — нет
  near(C.bookingMargin(bk({ price: 0, service: { staff: 585, salon: -585, cash: true } }), ctx).margin, -585);
});

test('коэффициент DPH по датам: расход через Новый год', () => {
  // по умолчанию салон плательщик всегда — реклама без надбавки
  assert.equal(C.DEFAULT_SETTINGS.vat.length, 1);
  assert.equal(C.vatAt(C.DEFAULT_SETTINGS, '2027-01-01').adCoef, 1);
  assert.equal(C.vatAt(C.DEFAULT_SETTINGS, '2027-06-01').vatPayer, true);
  const days = [spend({ date: '2026-12-31', costKc: 100 }), spend({ date: '2027-01-01', costKc: 100 })];
  near(C.computePeriod({ from: '2026-12-31', to: '2027-01-01', bookings: [], vouchers: [], ctx, spend: days }).totals.spend, 200);
  // своё правило с даты
  assert.equal(C.vatAt(SWITCH, '2026-12-31').adCoef, 1);
  assert.equal(C.vatAt(SWITCH, '2027-01-01').adCoef, 1.21);
  near(C.computePeriod({ from: '2026-12-31', to: '2027-01-01', bookings: [], vouchers: [], ctx: ctxSwitch, spend: days }).totals.spend, 221);
});

test('светофор', () => {
  const L = (s, r) => C.lightOf(s, r, C.DEFAULT_SETTINGS);
  assert.equal(L(2000, 10000), 'grow');
  assert.equal(L(3500, 10000), 'hold');
  assert.equal(L(3800, 10000), 'watch');
  assert.equal(L(4100, 10000), 'cut');
  assert.equal(L(1500, 0), 'cut');
  assert.equal(L(900, 0), 'few');
  assert.equal(L(0, 500), 'none');
});

test('коррекция — не повторный визит: «вернулась» и число визитов без неё, деньги платной остаются', () => {
  const first = { attribution: google(PMAX), isNew: true, price: 1000 };
  const bookings = [
    bk({ id: 301, clientId: 1, ...first }),
    bk({ id: 302, clientId: 1, created: '2026-10-20 10:00:00', price: 150, korekce: true }), // только коррекция
    bk({ id: 303, clientId: 2, ...first }),
    bk({ id: 304, clientId: 2, created: '2026-10-20 10:00:00', price: 0, korekce: true }),
    bk({ id: 305, clientId: 2, created: '2026-10-25 10:00:00', price: 700 }), // коррекция и настоящий визит
  ];
  const t = run({ bookings, spend: [spend({ costKc: 400 })] }).totals;
  assert.deepEqual([t.newClients, t.returned, t.repeatVisits, t.revenue], [2, 1, 1, 2850]);
  const [m] = C.computeCohorts(bookings, '2026-12-13');
  assert.deepEqual([m.clients, m.returned], [2, 1]);
});

test('когорты: 30/60/90 дней только когда срок вышел у всего месяца', () => {
  const bookings = [
    bk({ clientId: 1, created: '2026-09-20 10:00:00', date: '2026-09-25', attribution: google(PMAX), isNew: true, price: 1000 }),
    bk({ clientId: 1, created: '2026-10-25 10:00:00', date: '2026-11-01', price: 600 }),
    bk({ clientId: 2, created: '2026-09-30 10:00:00', date: '2026-10-05', attribution: google(PMAX), isNew: true, price: 400 }),
    bk({ clientId: 3, created: '2026-12-01 10:00:00', date: '2026-12-05', attribution: google(PMAX), isNew: true, price: 500 }),
  ];
  const [sep, dec] = C.computeCohorts(bookings, '2026-12-13');
  assert.deepEqual([sep.month, sep.clients, sep.returned, sep.perClient], ['2026-09', 2, 1, 1000]);
  assert.deepEqual(sep.byDays.map((d) => d.perClient), [700, 1000, null]);
  assert.deepEqual(dec.byDays.map((d) => d.perClient), [null, null, null]);
});

test('ваучеры: отдельно, в окупаемость не входят', () => {
  const r = run({
    spend: [spend({ costKc: 400 })],
    vouchers: [
      { date: '2026-10-10', price: 1500, attribution: google(PMAX) },
      { date: '2026-10-11', price: 500, attribution: null },
      { date: '2026-11-11', price: 500, attribution: google(PMAX) },
    ],
  });
  assert.deepEqual([r.totals.vouchers, r.totals.vouchersSum, r.totals.revenue], [1, 1500, 0]);
  assert.deepEqual(r.vouchers.map((v) => [v.label, v.count]), [['Reklama: Pmax | Local', 1], ['Web — zdroj není zaznamenán', 1]]);
});

test('затраты: Google ADS / Meta ADS — сама реклама, остальное — гонорары', () => {
  for (const n of ['Google ADS', 'google ads', 'Meta ADS', ' META  Ads listopad', 'Google Ads – říjen']) assert.ok(C.isPlatformPayment(n), n);
  for (const n of ['expert-dev', 'Správa reklam', 'Agentura: Google kampaně', 'Vizitky', 'Metal rám']) assert.ok(!C.isPlatformPayment(n), n);
});

test('загрузка: целые дни, дубль, чужая дата и мусор отклоняются', () => {
  const body = (rows, o) => ({ from: '2026-12-01', to: '2026-12-07', rows, ...o });
  const row = { date: '2026-12-02', campaignId: PMAX, campaignName: 'PMax', costKc: '150.126', clicks: '3', impressions: 10 };
  const today = '2026-12-08';
  assert.equal(C.checkIngest('google', body([row]), today).rows[0].costKc, 150.13);
  const err = (b, p = 'google') => assert.throws(() => C.checkIngest(p, b, today), (e) => e.status === 400 && e.code === 'bad_payload');
  err(body([row, row]));
  err(body([{ ...row, date: '2026-11-30' }]));
  err(body([{ ...row, costKc: -1 }]));
  err(body([{ ...row, costKc: undefined }]));
  err(body([{ ...row, campaignId: '' }]));
  err(body([row], { to: '2026-12-09' }));
  err(body('x'));
  err(null);
  // Meta: два объявления с одинаковым именем — две строки (ключ adId), без adId — отказ
  const ad = { ...row, adName: 'XMAS | Voucher' };
  assert.equal(C.checkIngest('meta', body([{ ...ad, adId: '1' }, { ...ad, adId: '2' }]), today).rows.length, 2);
  err(body([ad]), 'meta');
});

test('ручной ввод: сумма по дням без потери хельеров', () => {
  const parts = C.spreadSum('2026-09-19', '2026-12-11', 12704.95);
  assert.equal(parts.length, 84);
  near(parts.reduce((a, p) => a + p.costKc, 0), 12704.95);
  const ok = C.checkManual({ platform: 'google', from: '2026-12-01', campaignId: PMAX, sumKc: '1 200,50' }, '2026-12-13');
  assert.deepEqual([ok.to, ok.sumKc, ok.campaignName], ['2026-12-01', 1200.5, 'PMax | Local']);
  for (const b of [
    { platform: 'google', from: '2026-12-01', sumKc: 5 },
    { platform: 'meta', from: '2026-12-01', sumKc: 5 },
    { platform: 'meta', from: '2026-12-01', name: 'x', sumKc: 0 },
    { platform: 'meta', from: '2026-09-01', name: 'x', sumKc: 5 },
    { platform: 'meta', from: '2026-12-14', name: 'x', sumKc: 5 },
  ]) assert.throws(() => C.checkManual(b, '2026-12-13'), (e) => e.code === 'bad_manual');
});

test('диапазоны загрузок и пропущенные дни', () => {
  let r = C.mergeRanges([], ['2026-12-01', '2026-12-05']);
  r = C.mergeRanges(r, ['2026-12-04', '2026-12-06']);
  r = C.mergeRanges(r, ['2026-12-07', '2026-12-08']);
  assert.deepEqual(r, [['2026-12-01', '2026-12-08']]);
  r = C.mergeRanges(r, ['2026-12-11', '2026-12-12']);
  assert.deepEqual(C.missingDays('2026-12-07', '2026-12-13', '2026-12-13', r, new Set(['2026-12-09'])), ['2026-12-10']);
});

test('настройки: проверка и порядок', () => {
  const s = C.normalizeSettings({ ...SWITCH, vat: [...SWITCH.vat].reverse() });
  assert.equal(s.vat[0].from, '2000-01-01');
  const err = (o) => assert.throws(() => C.normalizeSettings({ ...C.DEFAULT_SETTINGS, ...o }), (e) => e.code === 'bad_settings');
  err({ growPno: 50 });
  err({ minSpend: '' });
  err({ vat: [] });
  err({ vat: [{ from: '2027-01-01', adCoef: 21, vatPayer: false }] });
  err({ vat: [{ from: '2027-01-01', adCoef: 1, vatPayer: 'ne' }] });
});

test('Meta API: токен только в заголовке, страницы по курсору, ошибка без токена', async () => {
  assert.equal(M.metaConfig({ META_ADS_TOKEN: 't' }), null);
  const cfg = M.metaConfig({ META_ADS_TOKEN: 'SECRET', META_AD_ACCOUNT_ID: '199464770922531' });
  assert.equal(cfg.account, 'act_199464770922531');
  const urls = [];
  const reply = (status, json) => ({ ok: status < 400, status, json: async () => json });
  const item = (id) => ({ date_start: '2026-12-01', campaign_id: 'c', campaign_name: 'C', adset_name: 's', ad_id: id, ad_name: 'A', spend: '12.5', clicks: '1', impressions: '9' });
  const fake = async (url, o) => {
    urls.push(url);
    assert.equal(o.headers.Authorization, 'Bearer SECRET');
    return url.includes('after=')
      ? reply(200, { data: [item('2')], paging: { cursors: { after: 'Z' } } })
      : reply(200, { data: [item('1')], paging: { cursors: { after: 'NEXT' }, next: 'https://x?access_token=SECRET' } });
  };
  const rows = await M.fetchMetaSpend(cfg, { from: '2026-12-01', to: '2026-12-02' }, fake);
  assert.equal(rows.length, 2);
  assert.ok(urls.every((u) => !u.includes('SECRET')));
  assert.equal(C.checkIngest('meta', { from: '2026-12-01', to: '2026-12-02', rows }, '2026-12-13').rows[0].costKc, 12.5);
  await assert.rejects(
    M.fetchMetaSpend(cfg, { from: '2026-12-01', to: '2026-12-02' }, async () => reply(400, { error: { message: 'Token expired', code: 190 } })),
    (e) => /Token expired/.test(e.message) && !/SECRET/.test(e.message)
  );
});
