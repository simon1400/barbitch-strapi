// Запуск: cd strapi && node --test tests/analytics-clients-stop.test.mjs
// s362: «Spící klienti» узнаёт от сервера, кому рассылка не уйдёт.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
const require = createRequire(import.meta.url);
const ts = require('typescript');
const root = path.resolve(import.meta.dirname, '..');
const js = (f) => ts.transpileModule(fs.readFileSync(path.join(root, f), 'utf8'), { compilerOptions: { module: 99, target: 9 } }).outputText;
const url = (c) => 'data:text/javascript;base64,' + Buffer.from(c).toString('base64');
const token = url(js('src/utils/unsubscribe-token.ts').replace(/from '(crypto|node:crypto)'/g, "from 'node:crypto'"));
const svc = (await import(url(js('src/api/booking-engine/services/admin-analytics.ts').replace("'../../../utils/unsubscribe-token'", `'${token}'`)))).default;

const rows = [
  { document_id: 'a', noona_customer_id: 'na', name: 'A', email: 'a@x.cz' },
  { document_id: 'b', name: 'B', email: 'B@x.cz', reminder_opt_out: true },
  { document_id: 'b2', name: 'B2', email: 'b@x.cz' },
  { document_id: 'c', name: 'C', email: 'c@x.cz', blacklisted: true, reminder_opt_out: true },
  { document_id: 'd', name: 'D', email: 'd@x.cz', marketing_consent: false, marketing_consent_at: '2026-01-01' },
  { document_id: 'e', name: 'E', email: null },
];
globalThis.strapi = { db: { connection: () => ({ select: () => ({ orderBy: async () => rows }) }) } };

test('запрет по карточке и по общей почте, без контактов поле не отдаётся', async () => {
  const { cols, clients } = await svc.clients();
  const at = cols.indexOf('stop');
  assert.equal(at, 4);
  assert.deepEqual(clients.map((c) => [c[0], c[at]]), [['na', ''], ['b', 'optout'], ['b2', 'optout'], ['c', 'blacklist'], ['d', 'optout'], ['e', '']]);
  assert.deepEqual((await svc.clients({ withContacts: false })).cols, ['customer', 'name']);
});
