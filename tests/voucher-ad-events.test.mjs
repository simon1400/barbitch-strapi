// s354: Purchase za voucher ze serveru (Meta CAPI + Google Data Manager) a uložení requestId.
// Spuštění: cd strapi && node --test tests/voucher-ad-events.test.mjs
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const ts = createRequire(import.meta.url)('typescript');
const root = path.resolve(import.meta.dirname, '..');
const toJs = (f) => ts.transpileModule(fs.readFileSync(path.join(root, f), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }).outputText;
const dataUrl = (js) => 'data:text/javascript;base64,' + Buffer.from(js).toString('base64');
const swap = (js, from, url) => {
  assert.ok(js.includes(`from '${from}'`), from);
  return js.split(`from '${from}'`).join(`from '${url}'`);
};
const be = 'src/api/booking-engine/services/';
const dmUrl = dataUrl(toJs('src/utils/google-ads-dm.ts'));
const metaUrl = dataUrl(swap(toJs('src/utils/meta-capi.ts'), './google-ads-dm', dmUrl));
const coreUrl = dataUrl(toJs(be + 'voucher-payments-core.ts'));
let js = swap(toJs(be + 'voucher-ad-events.ts'), '../../../utils/meta-capi', metaUrl);
js = swap(js, '../../../utils/google-ads-dm', dmUrl);
js = swap(js, './voucher-payments-core', coreUrl);
const S = await import(dataUrl(js));
const svc = S.default;
const M = await import(metaUrl);

// celý voucher-payments: skutečný settle / checkout / checkoutStatus nad stejnou falešnou DB
let pjs = toJs(be + 'voucher-payments.ts');
for (const [from, file] of [
  ['../../../utils/ip-limiter', 'src/utils/ip-limiter.ts'],
  ['../../../utils/unsubscribe-token', 'src/utils/unsubscribe-token.ts'],
  ['../../../utils/marketing-notice', 'src/utils/marketing-notice.ts'],
  ['./attribution-core', be + 'attribution-core.ts'],
  ['./voucher-payments-core', be + 'voucher-payments-core.ts'],
]) pjs = swap(pjs, from, dataUrl(toJs(file)));
const payments = (await import(dataUrl(pjs))).default;

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const ENV = {
  NODE_ENV: 'production', PUBLIC_SITE_URL: 'https://barbitch.cz',
  PIXEL_ID: 'PX', PIXEL_ACCESS_TOKEN: 'TOK', GOOGLE_DM_CLIENT_ID: 'a', GOOGLE_DM_CLIENT_SECRET: 'b', GOOGLE_DM_REFRESH_TOKEN: 'c',
  GOOGLE_DM_OPERATING_ACCOUNT_ID: '1', GOOGLE_DM_CONVERSION_ACTION_PURCHASE: '762', GOOGLE_DM_VALIDATE_ONLY: 'false',
};
const NOW = new Date('2026-12-23T12:00:00Z');
const json = (status, body) => ({ ok: status < 400, status, json: async () => body });

let rows, calls, reply, logs;
const net = async (url, init) => {
  const u = String(url);
  if (u.includes('oauth2')) return json(200, { access_token: 'AT' });
  const to = u.includes('graph.facebook') ? 'meta' : 'google';
  calls.push({ to, url: u, body: JSON.parse(init.body) });
  return reply[to]();
};
beforeEach(() => {
  calls = [];
  logs = [];
  reply = { meta: () => json(200, { events_received: 1, fbtrace_id: 'TR' }), google: () => json(200, { requestId: 'REQ-1' }) };
  rows = [{
    id: 7, documentId: 'pay7', voucherDocId: 'v7', idVoucher: '20480001', paymentStatus: 'paid', paidAt: '2026-12-23T11:59:00.000Z', createdAt: '2026-12-23T11:58:00.000Z',
    test: false, price: 1000, surcharge: 84, email: ' Jana@Seznam.cz ', adEvents: null,
    adConsent: true,
    adTracking: { fbp: 'fb.1.1.2', externalId: 'ext_1', gclid: 'G1', ip: '1.2.3.4', userAgent: 'UA' },
    attribution: { consent: true, last: { fbclid: 'FBC', ts: '2026-12-22T10:00:00.000Z' }, first: { gclid: 'OLD' } },
  }];
  globalThis.strapi = {
    log: { info: (m) => logs.push(m), warn: (m) => logs.push(m), error: (m) => logs.push('ERR ' + m) },
    db: { query: (uid) => ({
      findOne: async ({ where }) => (uid.includes('voucher-payment') ? structuredClone(rows.find((r) => Object.entries(where).every(([k, v]) => r[k] === v)) ?? null) : { phone: '777 123 456' }),
      findMany: async ({ where }) => rows.filter((r) => r.paymentStatus === where.paymentStatus && r.adTracking && new Date(r.paidAt) >= where.paidAt.$gte).map(({ id }) => ({ id })),
      update: async ({ where, data }) => Object.assign(rows.find((r) => r.id === where.id), data),
      updateMany: async ({ where, data }) => {
        const hit = rows.filter((r) => (where.id ? r.id === where.id && where.paymentStatus.$in.includes(r.paymentStatus) : r.adTracking && new Date(r.createdAt) < where.createdAt.$lt));
        hit.forEach((r) => Object.assign(r, data));
        return { count: hit.length };
      },
    }) },
  };
});
const send = (o = {}) => svc.send(7, { env: ENV, fetchImpl: net, now: NOW, ...o });

test('obě události: správný obsah, uložený requestId, údaje prohlížeče smazané', async () => {
  await send();
  const meta = calls.find((c) => c.to === 'meta');
  const e = meta.body.data[0];
  assert.match(meta.url, /\/PX\/events/);
  assert.equal(e.event_name, 'Purchase');
  assert.equal(e.event_id, 'pay7');
  assert.equal(e.event_time, Date.parse('2026-12-23T11:59:00Z') / 1000, 'čas platby, ne odeslání');
  assert.deepEqual(e.custom_data, { currency: 'CZK', value: 1084 });
  assert.deepEqual(e.user_data, {
    em: sha('jana@seznam.cz'), ph: sha('420777123456'), external_id: sha('ext_1'), fbp: 'fb.1.1.2',
    fbc: `fb.1.${Date.parse('2026-12-22T10:00:00Z')}.FBC`, client_ip_address: '1.2.3.4', client_user_agent: 'UA',
  });
  const g = calls.find((c) => c.to === 'google').body;
  assert.equal(g.destinations[0].productDestinationId, '762');
  assert.equal(g.validateOnly, false);
  assert.equal(g.events[0].transactionId, 'pay7');
  assert.equal(g.events[0].eventSource, 'WEB');
  assert.equal(g.events[0].conversionValue, 1084);
  assert.deepEqual(g.events[0].adIdentifiers, { gclid: 'G1' });
  assert.equal(JSON.stringify(g).includes('1.2.3.4'), false, 'IP se Googlu neposílá');
  assert.equal(rows[0].adEvents.google.requestId, 'REQ-1');
  assert.equal(rows[0].adEvents.meta.fbtraceId, 'TR');
  assert.equal(rows[0].adTracking, null);
  await send();
  assert.equal(calls.length, 2, 'podruhé nic');
});

test('výpadek Googlu: Meta jen jednou, Google dopošle další kolo', async () => {
  reply.google = () => json(503, {});
  await send();
  assert.equal(rows[0].adEvents.google.attempts, 1);
  assert.ok(rows[0].adTracking);
  reply.google = () => json(200, { requestId: 'REQ-2' });
  await send();
  assert.deepEqual(calls.map((c) => c.to).sort(), ['google', 'google', 'meta']);
  assert.equal(rows[0].adEvents.google.requestId, 'REQ-2');
  assert.equal(rows[0].adTracking, null);
});

test('odmítnutá data (400) nejvýš třikrát; síťová chyba nic neshodí', async () => {
  reply.google = () => json(400, { error: { message: 'bad' } });
  reply.meta = () => { throw new Error('ECONNRESET'); };
  for (let i = 0; i < 5; i++) await send();
  assert.equal(calls.filter((c) => c.to === 'google').length, 3);
  assert.equal(calls.filter((c) => c.to === 'meta').length, 5, 'síť se zkouší dál');
  assert.equal(rows[0].adEvents.google.error, 'bad');
});

test('vypršel čas po odeslání → neopakuje se (Meta dvě serverové události neslučuje)', async () => {
  const slow = () => { throw new DOMException('The operation was aborted due to timeout', 'TimeoutError'); };
  reply.meta = slow;
  reply.google = slow;
  await send();
  await send();
  assert.equal(calls.length, 2);
  assert.equal(rows[0].adEvents.meta.unsure, true);
  assert.equal(rows[0].adTracking, null);
  assert.equal(logs.filter((l) => l.startsWith('ERR')).length, 2, 'chyba je v logu');
});

test('souběh platby a cronu pošle událost jednou', async () => {
  await Promise.all([send(), send()]);
  assert.equal(calls.length, 2);
});

test('kdy se údaje vůbec neuloží', () => {
  const ok = { raw: { consent: true, fbp: 'x', evil: 'y', gclid: 5 }, ip: '1.1.1.1', userAgent: 'UA', test: false, env: ENV };
  assert.deepEqual(S.trackingFor(ok), { fbp: 'x', ip: '1.1.1.1', userAgent: 'UA' });
  assert.equal(S.trackingFor({ ...ok, raw: { ...ok.raw, consent: false } }), null, 'bez souhlasu');
  assert.equal(S.trackingFor({ ...ok, raw: { fbp: 'x' } }), null);
  assert.equal(S.trackingFor({ ...ok, raw: undefined }), null, 'starý web → posílá stránka');
  assert.equal(S.trackingFor({ ...ok, test: true }), null);
  for (const k of ['PIXEL_ACCESS_TOKEN', 'GOOGLE_DM_CONVERSION_ACTION_PURCHASE', 'GOOGLE_DM_CLIENT_ID'])
    assert.equal(S.trackingFor({ ...ok, env: { ...ENV, [k]: '' } }), null, `bez ${k}`);
  for (const e of [{ NODE_ENV: 'development' }, { NODE_ENV: undefined }, { PUBLIC_SITE_URL: 'http://localhost:3000' }, { PUBLIC_SITE_URL: 'https://test.barbitch.cz' }])
    assert.equal(S.trackingFor({ ...ok, env: { ...ENV, ...e } }), null, `mimo ostrý web ${JSON.stringify(e)}`);
});

test('bez uloženého souhlasu a u testovací platby se nic neposílá', async () => {
  rows[0].test = true;
  await send();
  rows[0].test = false;
  rows[0].adTracking = null;
  await send();
  rows[0].adTracking = { fbp: 'x' };
  rows[0].adConsent = false;
  await send();
  rows[0].adConsent = true;
  await send({ env: { ...ENV, NODE_ENV: 'development' } });
  assert.equal(calls.length, 0);
});

test('fbc: cookie má přednost, bez fbclid nic', () => {
  assert.equal(M.fbcOf('C', { last: { fbclid: 'x', ts: '2026-12-22T10:00:00Z' } }), 'C');
  assert.equal(M.fbcOf(undefined, { last: { gclid: 'x' } }), undefined);
  assert.equal(M.fbcOf(undefined, null), undefined);
});

test('cron: dopošle čerstvé, staré jen smaže', async () => {
  rows.push({ ...structuredClone(rows[0]), id: 8, paidAt: '2026-12-10T10:00:00Z', createdAt: '2026-12-10T10:00:00Z' });
  const sent = [];
  await svc.retry.call({ send: async (id) => sent.push(id) }, NOW);
  assert.deepEqual(sent, [7]);
  assert.equal(rows[1].adTracking, null);
  assert.ok(rows[0].adTracking);
});

test('objednávka → platba od Comgate bez návratu na web → událost; stránka ji už neposílá', async () => {
  const saved = { ...process.env }, realFetch = globalThis.fetch;
  Object.assign(process.env, ENV, { COMGATE_MERCHANT: 'm', COMGATE_SECRET: 's', COMGATE_TEST: 'false', COMGATE_API_URL: '' });
  delete process.env.COMGATE_API_URL;
  const made = [];
  let comgate;
  globalThis.fetch = async (url, init) => (String(url).includes('comgate') ? json(200, comgate) : net(url, init));
  strapi.documents = (uid) => ({
    create: async ({ data }) => { made.push([uid, data]); const r = { id: 9, documentId: 'pay9', createdAt: NOW.toISOString(), ...data }; if (uid.includes('voucher-payment')) rows.push(r); return r; },
    update: async () => ({}), publish: async () => ({}),
  });
  const origQuery = strapi.db.query;
  strapi.db.query = (uid) => (uid === 'api::voucher.voucher' ? { ...origQuery(uid), findOne: async ({ where }) => (where.idVoucher ? null : { phone: '777123456' }) } : origQuery(uid));
  strapi.service = (n) => n.endsWith('voucher-ad-events') ? svc : n.includes('vaucher-page') ? { serviceVouchers: async () => [] } : { sendTelegram: async () => {}, sendVoucherConfirmation: async () => {} };
  try {
    comgate = { code: 0, message: 'OK', transId: 'AAAA-BBBB-CCCC', redirect: 'https://pay1.comgate.cz/x' };
    const order = { voucherId: 'castka-1000', forName: 'Anna', email: 'a@b.cz', phone: '777123456', consent: true, form: 'email', attribution: { consent: true, first: { ts: NOW.toISOString(), landing: '/' } }, tracking: { consent: true, gclid: 'G9' } };
    const { token } = await payments.checkout({ body: order, ip: '9.9.9.9', userAgent: 'UA9' });
    const p = rows.find((r) => r.id === 9);
    assert.deepEqual(p.adTracking, { gclid: 'G9', ip: '9.9.9.9', userAgent: 'UA9' });
    comgate = { code: 0, message: 'OK', status: 'PAID', transId: 'AAAA-BBBB-CCCC', refId: p.idVoucher, price: 100000, curr: 'CZK', test: false, merchant: 'm', method: 'CARD' };
    await payments.settle(9);
    for (let i = 0; i < 50 && !p.adEvents; i++) await new Promise((r) => setTimeout(r, 5));
    assert.equal(p.paymentStatus, 'paid');
    assert.equal(p.adEvents.google.requestId, 'REQ-1');
    assert.deepEqual(calls.map((c) => c.to).sort(), ['google', 'meta']);
    await payments.settle(9);
    assert.equal(calls.length, 2, 'opakovaný push nic nepřidá');
    assert.equal(p.adConsent, true);
    const status = await payments.checkoutStatus({ token });
    assert.equal(status.serverPurchase, true);
    assert.equal(status.orderId, 'pay9');
    assert.ok(calls.every((c) => (c.body.data?.[0].event_id ?? c.body.events[0].transactionId) === 'pay9'), 'ID události = ID objednávky');
    p.adEvents = null;
    assert.equal('serverPurchase' in (await payments.checkoutStatus({ token })), false, 'jinak posílá stránka');
  } finally {
    globalThis.fetch = realFetch;
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  }
});
