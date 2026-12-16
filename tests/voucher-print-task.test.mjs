// s345: оплаченный бумажный ваучер → задача «Vytisknout a zabalit» администраторке со смены.
//   - utils/duty-admin.ts: имя из графика (свободный текст, кириллица, уменьшительные) → карточка;
//     две на смене / не нашлась / «-» → null (задача всем); на какой день — до закрытия салона сегодня,
//     потом ближайшая смена;
//   - voucher-payments-core.printTaskText: название и описание задачи;
//   - manager-notify: push «🎁 Nový úkol», «hotovo» системной задачи владельцу не шлётся.
// Запуск: cd strapi && node --test tests/voucher-print-task.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const root = path.resolve(import.meta.dirname, '..');
const toJs = (file) =>
  ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }).outputText;
const dataUrl = (js) => 'data:text/javascript;base64,' + Buffer.from(js, 'utf8').toString('base64');

const D = await import(dataUrl(toJs('src/utils/duty-admin.ts')));
const C = await import(dataUrl(toJs('src/api/booking-engine/services/voucher-payments-core.ts')));
const slotsUrl = dataUrl(toJs('src/api/booking-engine/services/slots-core.ts'));
const N = await import(dataUrl(toJs('src/api/booking-engine/services/manager-notify.ts').split("from './slots-core'").join(`from '${slotsUrl}'`)));

const VIKA = { documentId: 'vika', name: 'Viktoriia Tsybuliak', login: 'Vika' };
const OLGA = { documentId: 'olga', name: 'Olga Eremina', login: 'Olga Eremina' };
const YULIA = { documentId: 'yulia', name: 'Yuliia Kovalenko', login: 'yuliia' };
const KATE = { documentId: 'kate', name: 'Kateřina Nováková', login: 'katerina' };
const admins = [VIKA, OLGA, YULIA, KATE];
const m = (name) => D.matchDutyAdmin(name, admins)?.documentId ?? null;

test('имя из графика → администраторка', () => {
  assert.equal(D.looseName('Viktoriia'), D.looseName('Виктория'));
  assert.equal(m('Вика'), 'vika');
  assert.equal(m(' вика '), 'vika');
  assert.equal(m('Viktoriia'), 'vika');
  assert.equal(m('Vika'), 'vika', 'логин');
  assert.equal(m('Оля'), 'olga');
  assert.equal(m('Ольга'), 'olga');
  assert.equal(m('Olga'), 'olga');
  assert.equal(m('Eremina'), 'olga', 'фамилия');
  assert.equal(m('Юля'), 'yulia');
  assert.equal(m('Юлия'), 'yulia');
  assert.equal(m('Катя'), 'kate');
  assert.equal(m('Kateřina'), 'kate');
  assert.equal(m('Вика до 15'), 'vika', 'хвост после имени не мешает');
  // кому — неизвестно → null (всем)
  assert.equal(m('Вика/Оля'), null, 'две на смене');
  assert.equal(m('Вика и Оля'), null);
  assert.equal(m('-'), null);
  assert.equal(m('—'), null);
  assert.equal(m(''), null);
  assert.equal(m('Ремонт'), null);
  assert.equal(m('Маша'), null, 'такой администраторки нет');
  assert.equal(D.matchDutyAdmin('Вика', [VIKA, { documentId: 'v2', name: 'Viktorie Malá', login: 'vm' }]), null, 'две подходят — null');
  assert.equal(D.matchDutyAdmin('Вика', []), null);
});

test('на какой день задача: до закрытия — сегодня, после — следующая смена', () => {
  // неделя с понедельника 14.12.2026: ср 16.12 — Вика, чт 17.12 — «-», пт 18.12 — Оля
  const weeks = new Map([['2026-12-14', { monday: 'Оля', tuesday: 'Оля', wednesday: 'Вика', thursday: '-', friday: 'Оля', saturday: '', sunday: '' }]]);
  assert.deepEqual(D.dutyMondays('2026-12-16'), ['2026-12-14', '2026-12-21']);
  assert.equal(D.dutyNameOn(weeks, '2026-12-16'), 'Вика');
  assert.deepEqual(D.pickDutyDay(weeks, { today: '2026-12-16', nowMin: 10 * 60, closeMin: 19 * 60 }), { date: '2026-12-16', name: 'Вика' });
  assert.deepEqual(D.pickDutyDay(weeks, { today: '2026-12-16', nowMin: 7 * 60 }), { date: '2026-12-16', name: 'Вика' }, 'утром до открытия — сегодняшняя');
  assert.deepEqual(D.pickDutyDay(weeks, { today: '2026-12-16', nowMin: 19 * 60 + 5, closeMin: 19 * 60 }), { date: '2026-12-18', name: 'Оля' }, 'после закрытия; «-» в четверг пропущен');
  assert.deepEqual(D.pickDutyDay(weeks, { today: '2026-12-16', nowMin: 20 * 60 }), { date: '2026-12-18', name: 'Оля' }, 'часов нет → 19:00');
  assert.deepEqual(D.pickDutyDay(weeks, { today: '2026-12-16', nowMin: 10 * 60, closeMin: null }), { date: '2026-12-18', name: 'Оля' }, 'сегодня салон закрыт');
  assert.deepEqual(D.pickDutyDay(weeks, { today: '2026-12-17', nowMin: 10 * 60, closeMin: 19 * 60 }), { date: '2026-12-18', name: 'Оля' }, 'сегодня никого');
  assert.deepEqual(D.pickDutyDay(new Map(), { today: '2026-12-16', nowMin: 600 }), { date: '2026-12-17', name: '' }, 'графика нет — завтра, всем');
});

test('текст задачи', () => {
  const base = { idVoucher: '2412', sum: 1000, for: 'Anna', recipientName: 'Petra Nová' };
  const pickup = C.printTaskText({ ...base, deliveryMethod: 'pickup' });
  assert.equal(pickup.title, 'Vytisknout a zabalit voucher 2412 · 1000 Kč · vyzvednutí v salonu');
  assert.match(pickup.description, /č\. 2412 \(1000 Kč\)/);
  assert.match(pickup.description, /Pro: Anna/);
  assert.match(pickup.description, /Označit jako vytištěný/);
  assert.doesNotMatch(pickup.description, /rozpisu/);
  const post = C.printTaskText({ ...base, deliveryMethod: 'post_registered', addressStreet: 'Nové Sady 2', addressCity: 'Brno', addressZip: '602 00' }, { duty: 'Вика/Оля' });
  assert.equal(post.title, 'Vytisknout a zabalit voucher 2412 · 1000 Kč · poslat poštou');
  assert.match(post.description, /Adresa: Nové Sady 2, 602 00 Brno/);
  assert.match(post.description, /Podle rozpisu má směnu: Вика\/Оля\./);
  const alza = C.printTaskText({ ...base, serviceName: 'Gel lak', deliveryMethod: 'alzabox', pickupPoint: { name: 'AlzaBox Brno Hlavní nádraží' } });
  assert.equal(alza.title, 'Vytisknout a zabalit voucher 2412 · Gel lak · do AlzaBoxu');
  assert.match(alza.description, /AlzaBox: AlzaBox Brno Hlavní nádraží/);
  assert.doesNotMatch(alza.description, /\n\n\n/);
});

test('push: системная задача — «🎁 Nový úkol»; «hotovo» владельцу не шлётся', () => {
  const task = { documentId: 't1', title: 'Vytisknout a zabalit voucher 2412', assignee: 'administrator', createdByRole: 'owner', createdByName: 'Systém', source: 'voucher-print:x', personal: { documentId: 'vika' }, dueDate: '2026-12-16' };
  const c = N.taskPushFor(task, { kind: 'created', role: 'owner' });
  assert.equal(c.to, 'admin');
  assert.equal(c.payload.title, '🎁 Nový úkol');
  assert.equal(N.taskPushFor({ ...task, personal: null }, { kind: 'created', role: 'owner' }).to, 'admins');
  assert.equal(N.taskPushFor(task, { kind: 'done', role: 'administrator', by: 'Vika' }), null);
  // обычная задача владельца — как раньше
  const plain = { ...task, source: null };
  assert.equal(N.taskPushFor(plain, { kind: 'created', role: 'owner' }).payload.title, '📋 Nový úkol od majitele');
  assert.equal(N.taskPushFor(plain, { kind: 'done', role: 'administrator', by: 'Vika' }).to, 'owner');
});

// ── сервис voucher-fulfillment: создание по оплате и закрытие шагом в очереди ──
let fjs = toJs('src/api/booking-engine/services/voucher-fulfillment.ts');
for (const [from, file] of [
  ["from './voucher-payments-core'", 'src/api/booking-engine/services/voucher-payments-core.ts'],
  ["from './slots-core'", 'src/api/booking-engine/services/slots-core.ts'],
  ["from '../../../utils/staff-roster'", 'src/utils/staff-roster.ts'],
  ["from '../../../utils/duty-admin'", 'src/utils/duty-admin.ts'],
]) {
  assert.ok(fjs.includes(from), from);
  fjs = fjs.split(from).join(`from '${dataUrl(toJs(file))}'`);
}
const F = await import(dataUrl(fjs));
const fsvc = F.default;

const VDOC = 'vouch0000000000000000000001';
function stub({ voucher, roster, closeMin = 19 * 60 }) {
  const calls = { created: [], closed: [], updates: [] };
  globalThis.strapi = {
    calls,
    log: { info() {}, error(m) { calls.error = m; }, warn() {} },
    db: {
      query: (uid) => ({
        async findOne() { return uid === 'api::voucher.voucher' ? { ...voucher } : null; },
        async findMany() { return []; },
        async updateMany({ data }) { calls.updates.push(data); Object.assign(voucher, data); return { count: 1 }; },
      }),
    },
    documents: (uid) => ({
      async findMany() {
        if (uid === 'api::shift.shift') return [{ from: '2026-12-14', days: roster }];
        if (uid === 'api::salon-hour.salon-hour') return [{ closeMin }];
        if (uid === 'api::admin-user.admin-user')
          return [
            { username: 'Vika', isActive: true, personalDocId: 'vika00000000000000000004' },
            { username: 'Olga Eremina', isActive: true, personalDocId: null },
          ];
        if (uid === 'api::personal.personal')
          return [
            { documentId: 'vika00000000000000000004', name: 'Viktoriia Tsybuliak', isActive: true },
            { documentId: 'olga00000000000000000005', name: 'Olga Eremina', isActive: true },
          ];
        return [];
      },
    }),
    service: (uid) => {
      assert.equal(uid, 'api::booking-engine.owner-tasks');
      return {
        async createSystem(a) { calls.created.push(a); return { created: true }; },
        async closeBySource(src, a) { calls.closed.push({ src, ...a }); return { closed: 1 }; },
      };
    },
  };
  return calls;
}
const paperVoucher = { documentId: VDOC, idVoucher: '2412', sum: 1000, deliveryMethod: 'pickup', fulfillmentStatus: 'new', for: 'Anna' };
const roster = { monday: 'Оля', tuesday: 'Оля', wednesday: 'Вика', thursday: 'Вика/Оля', friday: 'Оля', saturday: '', sunday: '' };

test('createPrintTask: днём — дежурной сегодня, вечером — следующей смене, неясно — всем', async () => {
  let c = stub({ voucher: { ...paperVoucher }, roster });
  await fsvc.createPrintTask(VDOC, new Date('2026-12-16T10:00:00Z')); // 11:00 по Праге, среда
  assert.equal(c.created.length, 1);
  assert.deepEqual([c.created[0].source, c.created[0].personal, c.created[0].dueDate], [`voucher-print:${VDOC}`, 'vika00000000000000000004', '2026-12-16']);
  assert.match(c.created[0].title, /^Vytisknout a zabalit voucher 2412/);

  c = stub({ voucher: { ...paperVoucher }, roster });
  await fsvc.createPrintTask(VDOC, new Date('2026-12-16T19:30:00Z')); // 20:30 — салон закрыт, завтра «Вика/Оля»
  assert.deepEqual([c.created[0].personal, c.created[0].dueDate], [null, '2026-12-17']);
  assert.match(c.created[0].description, /Podle rozpisu má směnu: Вика\/Оля/);

  c = stub({ voucher: { ...paperVoucher, deliveryMethod: 'email' }, roster });
  await fsvc.createPrintTask(VDOC, new Date('2026-12-16T10:00:00Z'));
  assert.equal(c.created.length, 0, 'e-mailový voucher — bez úkolu');
  c = stub({ voucher: { ...paperVoucher, fulfillmentStatus: 'printed' }, roster });
  await fsvc.createPrintTask(VDOC, new Date('2026-12-16T10:00:00Z'));
  assert.equal(c.created.length, 0, 'už vytištěný — bez úkolu');
  // сбой задач не роняет оплату
  c = stub({ voucher: { ...paperVoucher }, roster });
  globalThis.strapi.service = () => ({ async createSystem() { throw new Error('db down'); } });
  assert.equal(await fsvc.createPrintTask(VDOC, new Date('2026-12-16T10:00:00Z')), null);
  assert.match(c.error, /db down/);
});

test('шаг в очереди закрывает задачу, «Poslat znovu» — нет, возврат денег — отменяет', async () => {
  let c = stub({ voucher: { ...paperVoucher }, roster });
  await fsvc.action({ session: { role: 'administrator', username: 'Vika' }, id: VDOC, action: 'printed', body: {} });
  assert.deepEqual(c.closed.map((x) => [x.src, x.action, x.by, x.role]), [[`voucher-print:${VDOC}`, 'done', 'Vika', 'administrator']]);
  assert.match(c.closed[0].text, /vytištěné/);

  c = stub({ voucher: { ...paperVoucher }, roster });
  await fsvc.cancel(VDOC);
  assert.deepEqual(c.closed.map((x) => x.action), ['cancel']);
});

// s347: «Odesláno» нажато раньше, чем был номер посылки → номер вписывается при «Poslat znovu»
test('Poslat znovu: номер посылки сохраняется и уходит в письме; после письма не меняется', async () => {
  process.env.CAMPAIGN_SEND_SECRET = 'x';
  const realFetch = globalThis.fetch;
  const sent = [];
  globalThis.fetch = async (url, init) => {
    sent.push(JSON.parse(init.body));
    return { ok: true, json: async () => ({ success: true }) };
  };
  try {
    const shipped = { ...paperVoucher, deliveryMethod: 'alzabox', fulfillmentStatus: 'shipped', email: 'a@b.cz', shippedAt: '2026-12-16T10:00:00Z', fulfillmentMailError: 'shipped: Missing trackingNumber', fulfillmentHistory: [] };
    let voucher = { ...shipped };
    let c = stub({ voucher, roster });
    await fsvc.resendMail({ session: { username: 'Majitel' }, id: VDOC, kind: 'shipped', trackingNumber: ' zx-123 4567 ' });
    assert.equal(voucher.trackingNumber, 'ZX1234567');
    assert.deepEqual(voucher.fulfillmentHistory.map((h) => [h.action, h.by, h.tracking]), [['tracking', 'Majitel', 'ZX1234567']]);
    assert.equal(sent.at(-1).trackingNumber, 'ZX1234567', 'письмо — уже с номером');
    assert.ok(voucher.shippedMailSentAt);
    assert.equal(voucher.fulfillmentMailError, null);

    // без номера (AlzaBox) — просто письмо, номер не трогаем
    voucher = { ...shipped };
    c = stub({ voucher, roster });
    await fsvc.resendMail({ id: VDOC, kind: 'shipped' });
    assert.equal(voucher.trackingNumber, undefined);
    assert.equal(c.updates.length, 1, 'только отметка об отправке');

    // неверный номер — ошибка, письмо не уходит
    voucher = { ...shipped };
    stub({ voucher, roster });
    const before = sent.length;
    await assert.rejects(fsvc.resendMail({ id: VDOC, kind: 'shipped', trackingNumber: '12' }), /6–20/);
    assert.equal(sent.length, before);

    // письмо уже ушло — номер не меняется
    voucher = { ...shipped, shippedMailSentAt: '2026-12-16T11:00:00Z', trackingNumber: 'AAA111' };
    stub({ voucher, roster });
    await assert.rejects(fsvc.resendMail({ id: VDOC, kind: 'shipped', trackingNumber: 'BBB222' }), /už odešel/);
    assert.equal(voucher.trackingNumber, 'AAA111');
  } finally {
    globalThis.fetch = realFetch;
  }
});
