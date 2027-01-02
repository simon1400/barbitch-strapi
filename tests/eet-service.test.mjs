// EET 2.0, сервис на базе в памяти и поддельном FS. Настоящий eet.ts + eet-core.ts.
// Запуск: cd strapi && node --test tests/eet-service.test.mjs
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const root = path.resolve(import.meta.dirname, '../src');
const transpile = (f) =>
  ts.transpileModule(fs.readFileSync(path.join(root, f), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  }).outputText;
const dataUrl = (js) => 'data:text/javascript;base64,' + Buffer.from(js, 'utf8').toString('base64');
const svc = (
  await import(dataUrl(transpile('api/booking-engine/services/eet.ts').replace("'../../../utils/eet-core'", `'${dataUrl(transpile('utils/eet-core.ts'))}'`)))
).default;

const EIC = 'CZ9001011234';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eet-'));
const pem = (name) => {
  fs.writeFileSync(path.join(dir, `${name}.key`), crypto.generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } }).privateKey);
  fs.writeFileSync(path.join(dir, `${name}.crt`), '-----BEGIN CERTIFICATE-----\nQUJD\n-----END CERTIFICATE-----');
};
pem('k');
const payer = (key, from, eic) => ({ key, from, eic, idJednotky: '11', idPokl: 'ADMIN-1', keyPath: `${dir}/k.key`, certPath: `${dir}/k.crt` });

let rows, visits, vouchers, messages, pushes, logs, reply, dayBookings;

const cmp = (a, op, b) => {
  const v = a instanceof Date ? a.getTime() : a;
  const w = b instanceof Date ? b.getTime() : b;
  return { $null: () => (a == null) === b, $notNull: () => (a != null) === b, $lt: () => a != null && v < w, $gte: () => a != null && v >= w, $in: () => b.includes(a) }[op]();
};
const match = (r, w) =>
  Object.entries(w).every(([k, v]) =>
    k === '$or' ? v.some((x) => match(r, x)) : v && typeof v === 'object' && !(v instanceof Date) ? Object.entries(v).every(([op, x]) => cmp(r[k], op, x)) : r[k] === v
  );
const query = {
  findOne: async ({ where }) => structuredClone(rows.find((r) => match(r, where)) ?? null),
  findMany: async ({ where }) => structuredClone(rows.filter((r) => match(r, where))),
  update: async ({ where, data }) => Object.assign(rows.find((r) => match(r, where)), data),
  updateMany: async ({ where, data }) => {
    const hit = rows.filter((r) => match(r, where));
    hit.forEach((r) => Object.assign(r, data));
    return { count: hit.length };
  },
};
const attr = (xml, n) => xml.match(new RegExp(`\\b${n}="([^"]*)"`))?.[1];

beforeEach((t) => {
  dayBookings = () => []; rows = []; visits = {}; vouchers = {}; messages = []; pushes = []; logs = [];
  reply = () => '<Odpoved><Potvrzeni pok="p-ff"/></Odpoved>';
  Object.assign(process.env, {
    EET_ENABLED: 'true', EET_ENV: 'playground', EET_START: '2027-01-01', EET_URL: '',
    EET_PAYERS: JSON.stringify([payer('osvc', '2027-01-01', EIC), payer('chunko', '2027-02-01', 'CZ12345678')]),
  });
  globalThis.fetch = async (_url, { body }) => {
    messages.push(body);
    return { status: 200, text: async () => reply() };
  };
  const log = (m) => logs.push(String(m));
  globalThis.strapi = {
    log: { info: log, warn: log, error: log },
    db: { query: () => query, transaction: (fn) => fn() },
    documents: (uid) => ({
      findMany: async (q) => dayBookings(q),
      findOne: async ({ documentId }) => (uid.includes('voucher') ? vouchers : visits)[documentId] ?? null,
      create: async ({ data }) => {
        if (data.liveKey && rows.some((r) => r.liveKey === data.liveKey)) throw new Error('unique liveKey');
        const r = { id: rows.length + 1, documentId: `r${rows.length + 1}`, createdAt: new Date(), ...data };
        rows.push(r);
        return r;
      },
    }),
    service: () => ({ toOwner: async (p) => pushes.push(p) }),
  };
});

const at = (t, iso) => t.mock.timers.enable({ apis: ['Date'], now: new Date(iso) });
const visit = (id, o = {}) => (visits[id] = { documentId: id, clientName: 'K', date: '2027-01-15', staffSalaries: '400', salonSalaries: '600', cash: true, booking: { endsAt: '2027-01-15T12:00:00Z' }, ...o });
const sums = () => rows.map((r) => r.celkHal);

test('сеть упала → pending → досылка: тот же номер, время и сумма, новый UUID, prvni_zaslani=false', async (t) => {
  at(t, '2027-01-15T12:05:00Z');
  visit('v1');
  reply = () => { throw Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNREFUSED' } }); };
  const r = await svc.visitChanged('v1');
  assert.equal(r.receipt.status, 'pending');
  reply = () => '<Odpoved><Chyba kod="-1">Docasna</Chyba></Odpoved>';
  t.mock.timers.tick(60_000);
  await svc.retryPending();
  assert.equal(rows[0].eetStatus, 'pending');
  reply = () => '<Odpoved><Potvrzeni pok="p-ff"/></Odpoved>';
  t.mock.timers.tick(60_000);
  await svc.retryPending();
  assert.equal(rows[0].eetStatus, 'sent');
  assert.equal(messages.length, 3);
  for (const n of ['porad_cis', 'dat_trzby', 'celk_trzba', 'id_pokl', 'id_jednotky', 'eic_popl']) assert.equal(new Set(messages.map((m) => attr(m, n))).size, 1, n);
  assert.equal(new Set(messages.map((m) => attr(m, 'uuid_zpravy'))).size, 3);
  assert.deepEqual(messages.map((m) => attr(m, 'prvni_zaslani')), ['true', 'false', 'false']);
});

test('две услуги подряд, оплата в конце: у обеих тржб время оплаты, а не конец первой брони', async (t) => {
  at(t, '2027-01-15T14:05:00Z');
  const client = { documentId: 'c1' };
  const chain = [{ startsAt: '2027-01-15T10:00:00Z', endsAt: '2027-01-15T12:00:00Z' }, { startsAt: '2027-01-15T12:00:00Z', endsAt: '2027-01-15T14:00:00Z' }];
  const asked = [];
  dayBookings = (q) => (asked.push(q.filters), chain);
  const paid = (id, b) => visit(id, { booking: { ...b, date: '2027-01-15', client } });
  paid('v1', chain[0]); paid('v2', chain[1]);
  await svc.visitChanged('v1');
  await svc.visitChanged('v2');
  assert.deepEqual(rows.map((r) => new Date(r.datTrzby).toISOString()), ['2027-01-15T14:05:00.000Z', '2027-01-15T14:05:00.000Z']);
  assert.equal(asked.length, 1); // вовремя закрытая бронь лишнего запроса не делает
  assert.deepEqual(asked[0].client, client);
  // забыли закрыть до вечера → конец последней услуги; база не ответила → прежнее правило
  t.mock.timers.setTime(new Date('2027-01-15T19:00:00Z').getTime());
  paid('v3', chain[0]);
  await svc.visitChanged('v3');
  dayBookings = () => { throw new Error('db'); };
  paid('v4', chain[0]);
  await svc.visitChanged('v4');
  assert.deepEqual(rows.slice(2).map((r) => new Date(r.datTrzby).toISOString().slice(11, 16)), ['14:00', '12:00']);
});

test('EIČ не попадает ни в базу, ни в лог, ни в ответ', async (t) => {
  at(t, '2027-01-15T12:05:00Z');
  visit('v1');
  reply = () => `<Odpoved><Chyba kod="6">EIC ${EIC} chyba</Chyba></Odpoved>`;
  const r = await svc.visitChanged('v1');
  assert.equal(r.receipt.status, 'rejected');
  assert.equal(attr(messages[0], 'eic_popl'), EIC);
  assert.ok(!JSON.stringify([rows, logs, r, pushes]).includes(EIC));
  assert.equal(pushes.length, 1);
});

test('правка суммы → минус и новая; смена оплаты и передел — ничего; удаление → минус', async (t) => {
  at(t, '2027-01-15T12:05:00Z');
  visit('v1');
  await svc.visitChanged('v1');
  visit('v1', { cash: false, staffSalaries: '500', salonSalaries: '500' });
  await svc.visitChanged('v1');
  assert.deepEqual(sums(), [100000]);
  visit('v1', { salonSalaries: '800' });
  await svc.visitChanged('v1');
  await svc.visitRemoved('v1');
  assert.deepEqual(sums(), [100000, -100000, 120000, -120000]);
  assert.equal(rows.filter((r) => r.liveKey).length, 0);
  assert.equal(new Set(rows.map((r) => r.poradCis)).size, 4);
});

test('internal, коррекция, 0 Kč, до EET_START и выключенный EET не уходят', async (t) => {
  at(t, '2027-01-15T12:05:00Z');
  visit('i', { internal: true });
  visit('k', { korekce: { mode: 'record' } });
  visit('z', { staffSalaries: '0', salonSalaries: '0' });
  visit('old', { booking: { endsAt: '2026-12-31T14:00:00Z' } });
  for (const id of ['i', 'k', 'z', 'old']) await svc.visitChanged(id);
  process.env.EET_ENABLED = 'false';
  visit('off');
  assert.equal(await svc.visitChanged('off'), null);
  assert.equal(rows.length + messages.length, 0);
});

test('двойное нажатие: один визит — одна тржба', async (t) => {
  at(t, '2027-01-15T12:05:00Z');
  visit('v1');
  await Promise.all([svc.visitChanged('v1'), svc.visitChanged('v1'), svc.retryPending()]);
  assert.equal(rows.length, 1);
  assert.equal(messages.length, 1);
});

test('после смены плательщика минус январской тржбы уходит под прежним', async (t) => {
  at(t, '2027-01-31T17:00:00Z');
  visit('v1', { booking: { endsAt: '2027-01-31T17:00:00Z' } });
  await svc.visitChanged('v1');
  t.mock.timers.setTime(new Date('2027-02-01T09:00:00Z').getTime());
  visit('v1', { salonSalaries: '700', booking: { endsAt: '2027-01-31T17:00:00Z' } });
  await svc.visitChanged('v1');
  visit('v2', { booking: { endsAt: '2027-02-01T09:00:00Z' } });
  await svc.visitChanged('v2');
  assert.deepEqual(rows.map((r) => r.payerKey), ['osvc', 'osvc', 'osvc', 'chunko']);
});

test('репетиция 31.12: правка и удаление в январе в FS ничего не шлют', async (t) => {
  process.env.EET_START = '2026-12-31';
  process.env.EET_PAYERS = JSON.stringify([payer('osvc', '2026-12-01', EIC)]);
  at(t, '2026-12-31T13:00:00Z');
  visit('v1', { booking: { endsAt: '2026-12-31T13:00:00Z' } });
  await svc.visitChanged('v1');
  assert.equal(messages.length, 1);
  t.mock.timers.setTime(new Date('2027-01-02T09:00:00Z').getTime());
  visit('v1', { salonSalaries: '900', booking: { endsAt: '2026-12-31T13:00:00Z' } });
  await svc.visitChanged('v1');
  await svc.visitRemoved('v1');
  visit('late', { booking: { endsAt: '2026-12-31T14:00:00Z' } });
  await svc.visitChanged('late');
  assert.equal(messages.length, 1);
});

test('ждёт дольше 2 часов → один push владельцу', async (t) => {
  at(t, '2027-01-15T12:05:00Z');
  visit('v1');
  reply = () => { throw new Error('down'); };
  await svc.visitChanged('v1');
  t.mock.timers.tick(119 * 60_000);
  await svc.retryPending();
  assert.equal(pushes.length, 0);
  t.mock.timers.tick(2 * 60_000);
  await svc.retryPending();
  await svc.retryPending();
  assert.equal(pushes.length, 1);
});

test('ваучер: оплата в салоне уходит, онлайн — нет; сбой не бросает', async (t) => {
  at(t, '2027-01-15T12:05:00Z');
  vouchers.a = { idVoucher: '1', sum: '1500', paperFee: 30, deliveryFee: 0, datePay: '2027-01-15', paymentStatus: 'manual' };
  vouchers.b = { idVoucher: '2', sum: '1000', datePay: '2027-01-15', paymentStatus: 'paid' };
  await svc.voucherSold('a', { payMethod: 'cash' });
  assert.equal(attr(messages[0], 'celk_trzba'), '1530.00');
  assert.equal(attr(messages[0], 'urceno_cerp_zuct'), '1500.00');
  assert.equal((await svc.voucherSold('b')).receipt, null);
  await assert.rejects(svc.voucherSold('b', { strict: true }), { code: 'voucher_not_salon' });
  assert.equal(messages.length, 1);
});

test('нет ключа на диске → pending, визит не ломается', async (t) => {
  at(t, '2027-01-15T12:05:00Z');
  process.env.EET_PAYERS = JSON.stringify([{ ...payer('osvc', '2027-01-01', EIC), keyPath: '/nope' }]);
  visit('v1');
  assert.equal((await svc.visitChanged('v1')).receipt.status, 'pending');
  assert.equal(rows[0].attempts, 0);
});
