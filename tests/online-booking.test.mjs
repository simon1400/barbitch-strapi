// «Nabízet na webu» (s361): мастер, снятый с сайта, не виден клиентке нигде на сайте,
// но остаётся для админ-путей; null у старых карточек = показывать.
//
// Запуск: cd strapi && node --test tests/online-booking.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const root = path.resolve(import.meta.dirname, '..');

// движок и его локальные импорты → CommonJS во временной папке
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'online-booking-'));
fs.symlinkSync(path.join(root, 'node_modules'), path.join(out, 'node_modules'));
const seen = new Set();
const emit = (file) => {
  if (seen.has(file)) return;
  seen.add(file);
  const src = fs.readFileSync(file, 'utf8');
  const to = path.join(out, path.relative(root, file)).replace(/\.ts$/, '.js');
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.writeFileSync(to, ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText);
  for (const m of src.matchAll(/from '(\.[^']+)'/g)) {
    const dep = path.resolve(path.dirname(file), `${m[1]}.ts`);
    if (fs.existsSync(dep)) emit(dep);
  }
};
const SVC = path.join(root, 'src/api/booking-engine/services');
emit(path.join(SVC, 'booking-engine.ts'));
const engine = require(path.join(out, 'src/api/booking-engine/services/booking-engine.js')).default;
process.on('exit', () => fs.rmSync(out, { recursive: true, force: true }));

const DAY = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
const LATER = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);

const setup = ({ zlata = true, sandra = true, sandraBusy = false } = {}) => {
  const people = [
    { documentId: 'zlata', name: 'Zlata', tier: 'senior', onlineBooking: zlata },
    { documentId: 'sandra', name: 'Sandra', tier: 'junior', onlineBooking: sandra },
  ];
  globalThis.strapi = {
    log: { warn() {}, info() {}, error() {} },
    documents: () => ({ findMany: async () => people, findOne: async ({ documentId }) => people.find((p) => p.documentId === documentId) }),
  };
  return {
    ...engine,
    resolveService: async () => ({ documentId: 'svc', title: 'Gel lak', price: 990, durationMin: 60, variants: [], modifiers: [], restrictions: [] }),
    loadDayContexts: async () => ({
      hoursByDate: new Map([DAY, LATER].map((d) => [d, { openMin: 600, closeMin: 720 }])),
      busy: new Map([[DAY, new Map(sandraBusy ? [['sandra', [{ startMin: 600, endMin: 720 }]]] : [])]]),
    }),
  };
};
const query = { serviceDocId: 'svc', variantLabel: null, modifierKeys: [], fromDate: DAY, toDate: LATER };
const codeIs = (code, status) => (e) => e.code === code && e.status === status;
const whoIsFree = (a) => [...new Set(a.days.flatMap((d) => d.slots.flatMap((s) => s.employees)))].sort();

test('список на сайте: снятой нет, null и true — есть, ближайший день у каждой свой', async () => {
  const all = await setup({ zlata: null, sandraBusy: true }).publicServiceEmployees('svc');
  assert.deepEqual(all.employees.map((e) => [e.documentId, e.nearestDate]), [['zlata', DAY], ['sandra', LATER]]);
  const hidden = await setup({ zlata: false }).publicServiceEmployees('svc');
  assert.deepEqual(hidden.employees.map((e) => e.documentId), ['sandra']);
  assert.equal(hidden.hiddenByRestrictions, 0); // не путать с «не делает этот вариант»
});

test('список отдаётся и тогда, когда ближайший день посчитать не удалось', async () => {
  const s = setup();
  s.loadDayContexts = async () => { throw new Error('db'); };
  const r = await s.publicServiceEmployees('svc');
  assert.equal(r.employees.length, 2);
  assert.equal('nearestDate' in JSON.parse(JSON.stringify(r.employees[0])), false);
});

test('времена: «Kdokoliv» без снятой, прямая ссылка на неё — employee_offline, админ-путь её видит', async () => {
  const s = setup({ zlata: false });
  assert.deepEqual(whoIsFree(await s.getAvailability({ ...query, employee: 'any' })), ['sandra']);
  await assert.rejects(s.getAvailability({ ...query, employee: 'zlata' }), codeIs('employee_offline', 409));
  assert.deepEqual(whoIsFree(await s.getAvailability({ ...query, employee: 'zlata', publicOnly: false })), ['zlata']);
  await assert.rejects(s.getAvailability({ ...query, employee: 'nikdo' }), codeIs('employee_service_mismatch', 400));
  assert.deepEqual((await setup({ zlata: false, sandra: false }).getAvailability({ ...query, employee: 'any' })).days, []);
});

test('холд к снятой не создаётся', async () => {
  await assert.rejects(
    setup({ zlata: false }).createHold({ serviceDocId: 'svc', variantLabel: null, modifierKeys: [], employee: 'zlata', date: DAY, time: '10:00' }),
    codeIs('employee_offline', 409)
  );
});

test('клиентка сама не переносит бронь к снятой; к остальным — по-прежнему', async () => {
  const booking = (id) => ({
    documentId: 'b', status: 'active', startsAt: new Date(Date.now() + 2 * 86400000).toISOString(), rescheduleCount: 0,
    employee: { documentId: id }, services: [{ serviceDocId: 'svc', modifiers: [] }],
  });
  const s = setup({ zlata: false });
  await assert.rejects(s.manageAvailabilityCore(booking('zlata'), DAY, LATER), codeIs('reschedule_unavailable', 409));
  await assert.rejects(s.rescheduleBookingCore(booking('zlata'), { date: DAY, time: '10:00' }), codeIs('reschedule_unavailable', 409));
  assert.deepEqual(whoIsFree(await s.manageAvailabilityCore(booking('sandra'), DAY, LATER)), ['sandra']);
});
