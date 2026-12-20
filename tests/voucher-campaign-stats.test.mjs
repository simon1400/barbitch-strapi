// s351: покупки ваучеров в «Email kampaň → Výsledky», разбивка ваучеров по последнему заходу
// в «Ekonomika reklamy», возврат с Comgate = «Přímý vstup».
// Запуск: cd strapi && node --test tests/voucher-campaign-stats.test.mjs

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
const swap = (js, from, to) => {
  const out = js.replace(`'${from}'`, `'${to}'`);
  assert.notEqual(out, js, `import ${from} nenalezen`);
  return out;
};

const be = 'src/api/booking-engine/services/';
const attrUrl = dataUrl(toJs(be + 'attribution-core.ts'));
const A = await import(attrUrl);
const C = await import(dataUrl(swap(toJs(be + 'ad-economics-core.ts'), './attribution-core', attrUrl)));

const tokenUrl = dataUrl(toJs('src/utils/unsubscribe-token.ts').replace("from 'crypto'", "from 'node:crypto'"));
const kindUrl = dataUrl(toJs(be + 'booking-kind.ts'));
const cs = 'src/api/campaign/services/';
const campaignUrl = dataUrl(swap(toJs(cs + 'campaign.ts'), '../../../utils/unsubscribe-token', tokenUrl));
const scheduled = (
  await import(
    dataUrl(
      [
        ['../../booking-engine/services/booking-kind', kindUrl],
        ['../../../utils/unsubscribe-token', tokenUrl],
        ['./campaign', campaignUrl],
      ].reduce((js, [from, to]) => swap(js, from, to), toJs(cs + 'scheduled.ts'))
    )
  )
).default;

const COMGATE = { landing: '/darkovy-voucher/dekujeme', referrer: 'https://pay1.comgate.cz/dispatcher/AB-CD' };
const PMAX_LINK = { gclid: 'g', gad_campaignid: '22886853540', referrer: 'https://www.google.com/', landing: '/' };

test('возврат с Comgate: прямой заход, без кампании; метки рекламы важнее', () => {
  assert.equal(A.isPaymentReturn(COMGATE), true);
  assert.equal(A.isPaymentReturn({ referrer: 'https://comgate.cz/x' }), true);
  assert.equal(A.isPaymentReturn({ landing: '/darkovy-voucher/dekujeme' }), true);
  assert.equal(A.isPaymentReturn({ referrer: 'https://notcomgate.cz/' }), false);
  assert.equal(A.isPaymentReturn({ landing: '/darkovy-voucher' }), false);
  assert.equal(A.classifyTouch(COMGATE), 'direct');
  assert.equal(A.campaignOf(COMGATE), '');
  assert.equal(A.classifyTouch({ referrer: 'https://notcomgate.cz/' }), 'referral', 'чужой сайт с похожим именем — не шлюз');
  assert.equal(A.classifyTouch({ ...COMGATE, gclid: 'g' }), 'google_ads');
  const attr = { first: PMAX_LINK, last: COMGATE };
  assert.equal(A.bookingChannel('site', attr, 'first'), 'google_ads');
  assert.equal(A.bookingChannel('site', attr, 'last'), 'direct');
});

test('ваучеры в «Ekonomika reklamy»: по первому и по последнему заходу; окупаемость — только первый', () => {
  const ctx = { settings: C.DEFAULT_SETTINGS, materials: 0.03, cardShare: 0.8, avgRate: 42 };
  const r = C.computePeriod({
    from: '2026-12-01',
    to: '2026-12-31',
    bookings: [],
    spend: [{ date: '2026-12-05', platform: 'google', campaignId: '22886846316', campaignName: 'Pmax | Local', costKc: 300 }],
    vouchers: [
      // второй заказ после возврата с Comgate
      { date: '2026-12-14', price: 1000, attribution: { first: PMAX_LINK, last: COMGATE } },
      { date: '2026-12-14', price: 1000, attribution: { first: PMAX_LINK, last: PMAX_LINK } },
      // первый — прямой, последний — письмо
      { date: '2026-12-15', price: 500, attribution: { first: { landing: '/' }, last: { utm_source: 'newsletter', utm_medium: 'email', utm_campaign: 'xmas-voucher' } } },
      // первый — прямой, последний — Meta (у неё строки расхода нет)
      { date: '2026-12-16', price: 990, attribution: { first: { landing: '/' }, last: { utm_source: 'facebook', utm_medium: 'paid', utm_campaign: 'XMAS | Darek' } } },
      { date: '2026-12-17', price: 700, attribution: null },
    ],
    ctx,
  });
  const pairs = (list) => list.map((v) => [v.label, v.count, v.sum]);
  assert.deepEqual(pairs(r.vouchers), [
    ['Reklama: Pmax | Local', 2, 2000],
    ['Přímý vstup', 2, 1490],
    ['Web — zdroj není zaznamenán', 1, 700],
  ]);
  assert.deepEqual(
    pairs(r.vouchersLast).sort((a, b) => a[0].localeCompare(b[0])),
    [
      ['E-mailové kampaně', 1, 500],
      ['Přímý vstup', 1, 1000],
      ['Reklama: Pmax | Local', 1, 1000],
      ['Reklama: XMAS | Darek', 1, 990],
      ['Web — zdroj není zaznamenán', 1, 700],
    ]
  );
  // последний заход не заводит строку кампании и не меняет её ваучеры
  assert.deepEqual(r.campaigns.map((c) => [c.name, c.vouchers, c.vouchersSum]), [['Pmax | Local', 2, 2000]]);
});

// ── «Email kampaň → Výsledky» ──

const SENT_AT = '2026-12-15T09:00:00.000Z';
const at = (days, h = 0) => new Date(Date.parse(SENT_AT) + (days * 24 + h) * 3600000);
const LINK = { last: { utm_source: 'newsletter', utm_medium: 'email', utm_campaign: 'xmas-voucher' } };

const payments = [
  { paidAt: at(0, 1), price: 1000, email: 'Prijemce1@x.cz', attribution: LINK, paymentStatus: 'paid' }, // ссылка + получательница
  { paidAt: at(2), price: 990, email: 'prijemce2@x.cz', attribution: { last: PMAX_LINK }, paymentStatus: 'paid' }, // получательница
  { paidAt: at(3), price: 500, email: 'cizi@x.cz', attribution: JSON.stringify(LINK), paymentStatus: 'paid' }, // ссылка, переслано
  { paidAt: at(8), price: 1500, email: 'prijemce3@x.cz', attribution: LINK, paymentStatus: 'paid' }, // ссылка, но после 7 дней
  { paidAt: at(-1), price: 2000, email: 'prijemce1@x.cz', attribution: LINK, paymentStatus: 'paid' }, // до письма
  { paidAt: at(1), price: 3000, email: 'prijemce1@x.cz', attribution: LINK, paymentStatus: 'paid', test: true }, // тест
  { paidAt: at(1), price: 4000, email: 'prijemce1@x.cz', attribution: LINK, paymentStatus: 'refunded' }, // возврат
  { paidAt: null, price: 5000, email: 'prijemce1@x.cz', attribution: LINK, paymentStatus: 'cancelled' },
];
const vouchers = [
  { createdAt: at(1), sum: 800, email: 'PRIJEMCE4@x.cz', commentAdmin: 'Prodáno v salonu 16.12.2026 · kartou (terminál) · admin', publishedAt: at(1) },
  { createdAt: at(1), sum: 900, email: 'prijemce4@x.cz', commentAdmin: 'Prodáno v salonu …', publishedAt: null }, // черновик
  { createdAt: at(1), sum: 600, email: 'prijemce4@x.cz', commentAdmin: 'web', publishedAt: at(1) }, // ваучер с сайта — уже в платежах
];
const campaigns = [
  {
    id: 1, documentId: 'c1', name: 'Vánoční voucher', template: 'xmas-voucher', subject: 's', segment: 'all',
    campaignStatus: 'sent', sendAt: SENT_AT, sentAt: SENT_AT,
    result: { sent: ['prijemce1@x.cz', 'prijemce2@x.cz', 'prijemce3@x.cz', 'prijemce4@x.cz'] },
  },
];

// где-фильтры, которые служба реально передаёт, — заглушка применяет их сама
const matchWhere = (row, where) =>
  Object.entries(where).every(([k, cond]) => {
    if (k === '$or') return cond.some((w) => matchWhere(row, w));
    const v = row[k];
    if (cond && typeof cond === 'object' && !(cond instanceof Date)) {
      return Object.entries(cond).every(([op, x]) => {
        if (op === '$gte') return v != null && new Date(v) >= new Date(x);
        if (op === '$null') return x ? v == null : v != null;
        if (op === '$notNull') return x ? v != null : v == null;
        if (op === '$startsWith') return typeof v === 'string' && v.startsWith(x);
        throw new Error(`operator ${op} nepodporován`);
      });
    }
    return (v ?? (k === 'test' ? undefined : null)) === cond;
  });

globalThis.strapi = {
  log: { info() {}, error() {} },
  db: {
    query: (uid) => ({
      findMany: async ({ where = {} } = {}) => {
        if (uid === 'api::scheduled-campaign.scheduled-campaign') return campaigns;
        if (uid === 'api::voucher-payment.voucher-payment') return payments.filter((p) => matchWhere(p, where));
        if (uid === 'api::voucher.voucher') return vouchers.filter((v) => matchWhere(v, where));
        throw new Error(`neočekávaný dotaz ${uid}`);
      },
    }),
  },
  documents: () => ({ findMany: async () => [] }),
};

test('Výsledky: ваучеры по ссылке (последний заход) и получательницами за 7 дней, номинал', async () => {
  const [c] = await scheduled.list(at(10));
  assert.deepEqual(c.stats.vouchers, {
    byLink: { count: 3, sum: 1000 + 500 + 1500 },
    after7d: { count: 3, sum: 1000 + 990 + 800 },
  });
  assert.deepEqual([c.stats.byLink, c.stats.items], [{ count: 0, sum: 0 }, []], 'брони не затронуты');
});
