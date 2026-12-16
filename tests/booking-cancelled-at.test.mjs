// s345: «когда и кто отменил бронь» — поля booking.cancelledAt / cancelledBy.
//   - клиентка (ссылка из письма / кабинет) → время + «klientka — …»;
//   - администратор в календаре → время + логин; вернули из «Zrušeno» → отметка снимается;
//   - отмены до s345: администраторские — из журнала календаря (последняя «Zrušeno»), клиентские — без времени.
// Запуск: cd strapi && node --test tests/booking-cancelled-at.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const root = path.resolve(import.meta.dirname, '..');

// Транспиляция с рекурсивной подстановкой относительных импортов
const cache = new Map();
const link = (abs) => {
  if (cache.has(abs)) return cache.get(abs);
  let js = ts.transpileModule(fs.readFileSync(abs, 'utf8'), { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }).outputText;
  js = js.replace(/from '(\.[^']+)'/g, (_, rel) => {
    const base = path.resolve(path.dirname(abs), rel);
    const file = [`${base}.ts`, `${base}/index.ts`].find((f) => fs.existsSync(f));
    return `from '${link(file)}'`;
  });
  const url = 'data:text/javascript;base64,' + Buffer.from(js, 'utf8').toString('base64');
  cache.set(abs, url);
  return url;
};
const E = (await import(link(path.join(root, 'src/api/booking-engine/services/booking-engine.ts')))).default;

const src = fs.readFileSync(path.join(root, 'src/api/booking-engine/services/booking-engine.ts'), 'utf8');

test('клиентка отменяет — время и откуда', async () => {
  const updates = [];
  globalThis.strapi = {
    documents: () => ({ async update({ data }) { updates.push(data); } }),
    service: () => new Proxy({}, { get: () => async () => {} }),
    log: { error() {} },
  };
  const booking = { documentId: 'b1', status: 'active', startsAt: new Date(Date.now() + 3 * 86400000).toISOString(), date: '2030-01-01' };
  await E.cancelBookingCore(booking, '', 'cabinet');
  await E.cancelBookingCore(booking, 'nemůžu');
  assert.equal(updates[0].status, 'cancelled');
  assert.ok(updates[0].cancelledAt instanceof Date);
  assert.equal(updates[0].cancelledBy, 'klientka — kabinet');
  assert.equal(updates[1].cancelledBy, 'klientka — odkaz z e-mailu', 'без via — ссылка из письма');
  assert.match(src, /postCancel\(token, reason\) \{[\s\S]{0,120}cancelBookingCore\(booking, reason, 'link'\)/);
  assert.match(fs.readFileSync(path.join(root, 'src/api/client-cabinet/services/client-cabinet.ts'), 'utf8'), /cancelBookingCore\(booking, reason, 'cabinet'\)/);
});

test('администратор: отмена ставит отметку, восстановление снимает', () => {
  assert.match(src, /patch\.status === 'cancelled' && booking\.status !== 'cancelled'\) \{\s*upd\.cancelled_at = new Date\(\);\s*upd\.cancelled_by = session\?\.username \|\| '';/);
  assert.match(src, /patch\.status !== 'cancelled' && booking\.status === 'cancelled'\) \{\s*upd\.cancelled_at = null;\s*upd\.cancelled_by = null;/);
  const schema = JSON.parse(fs.readFileSync(path.join(root, 'src/api/booking/content-types/booking/schema.json'), 'utf8'));
  assert.deepEqual([schema.attributes.cancelledAt?.type, schema.attributes.cancelledBy?.type], ['datetime', 'string']);
});

test('старые отмены: администраторские — из журнала, остальные — без времени', async () => {
  let asked = null;
  globalThis.strapi = {
    db: {
      query: () => ({
        async findMany(q) {
          asked = q;
          return [
            { entityDocId: 'old1', actorName: 'Vika', createdAt: '2026-12-01T09:00:00.000Z' },
            { entityDocId: 'old1', actorName: 'Yuliya Popchanka', createdAt: '2026-12-02T10:00:00.000Z' },
          ];
        },
      }),
    },
    log: { error() {} },
  };
  const list = [
    { documentId: 'old1', status: 'cancelled' },
    { documentId: 'old2', status: 'cancelled' },
    { documentId: 'new1', status: 'cancelled', cancelledAt: '2026-12-16T08:00:00.000Z', cancelledBy: 'klientka — kabinet' },
    { documentId: 'act', status: 'active' },
  ];
  const out = await E._withCancelInfo(list);
  assert.deepEqual(asked.where.entityDocId, { $in: ['old1', 'old2'] }, 'только отменённые без отметки');
  assert.deepEqual([out[0].cancelledAt, out[0].cancelledBy], ['2026-12-02T10:00:00.000Z', 'Yuliya Popchanka'], 'последняя «Zrušeno»');
  assert.equal(out[1].cancelledAt, undefined);
  assert.equal(out[2].cancelledBy, 'klientka — kabinet');
  // журнал упал — брони как есть
  globalThis.strapi.db.query = () => ({ async findMany() { throw new Error('db'); } });
  assert.deepEqual(await E._withCancelInfo(list), list);
  // нечего искать — без запроса
  globalThis.strapi.db.query = () => { throw new Error('не должен звать'); };
  assert.deepEqual(await E._withCancelInfo([list[2], list[3]]), [list[2], list[3]]);
});
