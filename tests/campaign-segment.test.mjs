// Příjemci hromadných e-mailů (s340): segment `all` = jen klientky s návštěvou nebo
// budoucí rezervací; vypnuté zaškrtávátko v kabinetu = odhlášení.
// Spuštění: cd strapi && node --test tests/campaign-segment.test.mjs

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

const dir = 'src/api/campaign/services/';
const tokenUrl = dataUrl(toJs('src/utils/unsubscribe-token.ts').replace("from 'crypto'", "from 'node:crypto'"));
const kindUrl = dataUrl(toJs('src/api/booking-engine/services/booking-kind.ts'));
const campaignUrl = dataUrl(swap(toJs(dir + 'campaign.ts'), '../../../utils/unsubscribe-token', tokenUrl));
const campaign = (await import(campaignUrl)).default;
const scheduled = (
  await import(
    dataUrl(
      [
        ['../../booking-engine/services/booking-kind', kindUrl],
        ['../../../utils/unsubscribe-token', tokenUrl],
        ['./campaign', campaignUrl],
      ].reduce((js, [from, to]) => swap(js, from, to), toJs(dir + 'scheduled.ts'))
    )
  )
).default;

const NOW = new Date('2026-12-15T09:00:00Z');
const T = '2026-12-01T10:00:00Z';
const clients = [
  { documentId: 'visited', email: 'visited@x.cz' },
  { documentId: 'future', email: 'future@x.cz' },
  { documentId: 'cancelled', email: 'cancelled@x.cz' },
  { documentId: 'noshow', email: 'noshow@x.cz' },
  { documentId: 'stale', email: 'stale@x.cz' },
  { documentId: 'nothing', email: 'nothing@x.cz' },
  { documentId: 'old', email: 'old@x.cz' },
  { documentId: 'oldFuture', email: 'oldfuture@x.cz' },
  { documentId: 'out', email: 'out@x.cz', reminderOptOut: true },
  { documentId: 'black', email: 'black@x.cz', blacklisted: true },
  // kabinet: viděla zaškrtávátko a nesouhlasí / souhlasí
  { documentId: 'cabOff', email: 'caboff@x.cz', marketingConsent: false, marketingConsentAt: T },
  { documentId: 'cabOn', email: 'cabon@x.cz', marketingConsent: true, marketingConsentAt: T },
  // dvě karty se stejným e-mailem: návštěva je na druhé
  { documentId: 'dup1', email: 'Dup@x.cz' },
  { documentId: 'dup2', email: 'dup@X.cz' },
  // dvě karty: jedna bez dat, druhá odmítla v kabinetu
  { documentId: 'mix1', email: 'mix@x.cz' },
  { documentId: 'mix2', email: 'MIX@x.cz', marketingConsent: false, marketingConsentAt: T },
];
const b = (id, status, date, extra = {}) => ({ status, date, client: { documentId: id }, ...extra });
const bookings = [
  b('old', 'checkedOut', '2025-12-14'), b('oldFuture', 'checkedOut', '2025-11-20'), b('oldFuture', 'active', '2026-12-20'),
  b('visited', 'checkedOut', '2025-12-15'), b('future', 'active', '2026-12-20'),
  b('cancelled', 'cancelled', '2026-06-01'), b('noshow', 'noshow', '2026-06-01'), b('stale', 'active', '2026-06-01'),
  ...['out', 'black', 'cabOff', 'cabOn', 'dup2', 'mix1'].map((id) => b(id, 'checkedOut', '2026-06-01')),
];

// DB vrací jen to, co služba opravdu žádá (pole i stavy) — zapomenuté pole test odhalí
globalThis.strapi = {
  log: { info() {}, error() {} },
  documents: (uid) => ({
    findMany: async ({ fields, filters, start = 0, limit }) => {
      const isClient = uid === 'api::client.client';
      let rows = isClient ? clients : bookings;
      if (!isClient) {
        const f = JSON.stringify(filters);
        assert.ok(f.includes('"checkedOut"') && f.includes('"$gte":"2026-12-15"'), 'filtr rezervací');
        rows = rows.filter((r) => r.status === 'checkedOut' || (r.status === 'active' && r.date >= '2026-12-15'));
      }
      return rows.slice(start, start + limit).map((r) => {
        const out = { documentId: r.documentId, client: r.client };
        for (const k of fields) out[k] = r[k] ?? null;
        return out;
      });
    },
  }),
};

test('segment all: jen návštěva nebo budoucí rezervace, bez odhlášených a bez odmítnutí v kabinetu', async () => {
  const { recipients, counts } = await scheduled.buildSegment('all', NOW);
  assert.deepEqual(recipients.map((r) => r.email.toLowerCase()).sort(), ['cabon@x.cz', 'dup@x.cz', 'future@x.cz', 'oldfuture@x.cz', 'visited@x.cz']);
  assert.equal(counts.total, 5);
  assert.equal(counts.oldVisit, 1);
  assert.equal(counts.noVisit, 4); // cancelled, noshow, stale, nothing
  assert.equal(counts.optOut, 3); // out, cabOff, mix
  assert.equal(counts.blacklisted, 1);
});

test('segment no_future_booking_21d: beze změny (bez budoucí rezervace, poslední návštěva ≥ 21 dní)', async () => {
  const { recipients, counts } = await scheduled.buildSegment('no_future_booking_21d', NOW);
  assert.deepEqual(recipients.map((r) => r.email.toLowerCase()).sort(), ['cabon@x.cz', 'dup@x.cz', 'visited@x.cz']);
  assert.equal(counts.futureBooking, 2);
  assert.equal(counts.oldVisit, 1);
});

test('ruční rozesílka: odmítnutí v kabinetu se přeskočí, nikdy neptaná klientka projde', async () => {
  process.env.CAMPAIGN_SEND_SECRET = 'x';
  const sent = [];
  globalThis.fetch = async (_u, o) => {
    const { recipients } = JSON.parse(o.body);
    sent.push(...recipients.map((r) => r.email));
    const results = recipients.map((r) => ({ email: r.email, status: 'fulfilled', id: '1' }));
    const body = { success: true, total: results.length, successful: results.length, failed: 0, results };
    return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) };
  };
  const out = await campaign.deliver({
    template: 'win-back', subject: 's',
    recipients: ['visited@x.cz', 'CabOff@x.cz', 'cabon@x.cz', 'mix@x.cz'].map((email) => ({ email })),
  });
  assert.deepEqual(sent, ['visited@x.cz', 'cabon@x.cz']);
  assert.equal(out.skipped.optOut, 2);
});

test('ensureSeed: naplánovaný silvestr se zruší, vznikne jen pf-2027; druhý start už nic nemění', async () => {
  const rows = [
    { id: 1, documentId: 'sil', template: 'silvestr', campaignStatus: 'planned' },
    { id: 2, documentId: 'ter', template: 'xmas-termine', campaignStatus: 'sent' },
  ];
  const hit = (r, w) =>
    Object.entries(w).every(([k, v]) => (v && typeof v === 'object' ? v.$in.includes(r[k]) : r[k] === v));
  const prev = globalThis.strapi;
  globalThis.strapi = {
    log: { info() {}, error() {} },
    db: {
      query: () => ({
        findMany: async ({ where }) => rows.filter((r) => hit(r, where)),
        findOne: async ({ where }) => rows.find((r) => hit(r, where)) || null,
        count: async ({ where }) => rows.filter((r) => hit(r, where)).length,
        create: async ({ data }) => rows.push({ id: rows.length + 1, documentId: data.template, ...data }),
        updateMany: async ({ where, data }) => {
          const m = rows.filter((r) => hit(r, where));
          m.forEach((r) => Object.assign(r, data));
          return { count: m.length };
        },
      }),
    },
  };
  try {
    const now = new Date('2026-12-26T14:00:00Z');
    await scheduled.ensureSeed(now);
    await scheduled.ensureSeed(now);
  } finally {
    globalThis.strapi = prev;
  }
  assert.deepEqual(rows.map((r) => [r.template, r.campaignStatus]), [
    ['silvestr', 'cancelled'], ['xmas-termine', 'sent'], ['pf-2027', 'planned'],
  ]);
  assert.equal(rows[2].segment, 'all');
  assert.equal(rows[2].sendAt, '2026-12-27T09:00:00.000Z');
});
