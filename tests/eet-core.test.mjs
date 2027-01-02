// EET 2.0, чистая логика. Запуск: cd strapi && node --test tests/eet-core.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const src = fs.readFileSync(path.resolve(import.meta.dirname, '../src/utils/eet-core.ts'), 'utf8');
const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }).outputText;
const c = await import('data:text/javascript;base64,' + Buffer.from(js, 'utf8').toString('base64'));

const NOW = new Date('2027-01-15T12:00:00Z');

test('суммы: запятая, пробелы, халеры, минус', () => {
  assert.equal(c.toHal('237,6'), 23760);
  assert.equal(c.toHal('1 250.50'), 125050);
  assert.equal(c.toHal('abc'), 0);
  assert.equal(c.toHal(0.1) + c.toHal(0.2), 30);
  assert.equal(c.formatHal(125050), '1250.50');
  assert.equal(c.formatHal(-5), '-0.05');
  assert.equal(c.formatHal(0), '0.00');
});

test('время Праги: зима, лето и обе смены времени', () => {
  assert.equal(c.pragueIso(new Date('2027-01-01T23:30:00Z')), '2027-01-02T00:30:00+01:00');
  assert.equal(c.pragueIso(new Date('2027-07-01T10:00:00Z')), '2027-07-01T12:00:00+02:00');
  assert.equal(c.pragueIso(new Date('2027-03-28T00:59:59Z')), '2027-03-28T01:59:59+01:00');
  assert.equal(c.pragueIso(new Date('2027-03-28T01:00:00Z')), '2027-03-28T03:00:00+02:00');
  // осенью 02:30 бывает дважды — различает только смещение
  assert.equal(c.pragueIso(new Date('2027-10-31T00:30:00Z')), '2027-10-31T02:30:00+02:00');
  assert.equal(c.pragueIso(new Date('2027-10-31T01:30:00Z')), '2027-10-31T02:30:00+01:00');
});

test('datTrzbyFor: до часа после конца брони — сейчас, позже — конец брони', () => {
  const end = new Date('2027-01-15T11:00:00Z');
  const at = (min) => new Date(end.getTime() + min * 60_000);
  assert.equal(c.datTrzbyFor(at(-20), end).getTime(), at(-20).getTime());
  assert.equal(c.datTrzbyFor(at(60), end).getTime(), at(60).getTime());
  assert.equal(c.datTrzbyFor(at(61), end).getTime(), end.getTime());
  assert.equal(c.datTrzbyFor(NOW, null), NOW);
  assert.equal(c.datTrzbyFor(NOW, 'мусор'), NOW);
});

test('chainEnd: брони подряд — конец последней, перерыв больше часа цепочку рвёт', () => {
  const b = (s, e) => ({ startsAt: `2027-01-15T${s}:00Z`, endsAt: `2027-01-15T${e}:00Z` });
  const end = (list) => c.chainEnd('2027-01-15T12:00:00Z', list).toISOString().slice(11, 16);
  assert.equal(end([]), '12:00');
  assert.equal(end([b('10:00', '12:00'), b('12:00', '14:00')]), '14:00');
  assert.equal(end([b('15:00', '16:00'), b('13:00', '14:00')]), '16:00'); // порядок в ответе базы не важен
  assert.equal(end([b('13:01', '14:00')]), '12:00');
  assert.equal(end([b('08:00', '09:00')]), '12:00');
  assert.equal(end([b('11:00', '13:00'), { startsAt: null, endsAt: null }]), '13:00'); // два мастера сразу
});

const payer = (key, from, extra = {}) => ({ key, from, eic: 'CZ00000019', idJednotky: '11', idPokl: 'ADMIN-1', keyPath: '/k', certPath: '/c', ...extra });

test('плательщик по дню оплаты в Праге', () => {
  const { payers } = c.eetConfig({ EET_PAYERS: JSON.stringify([payer('chunko', '2027-02-01'), payer('osvc', '2026-12-01')]) });
  assert.equal(c.payerFor(payers, new Date('2027-01-31T22:59:00Z')).key, 'osvc');
  assert.equal(c.payerFor(payers, new Date('2027-01-31T23:00:00Z')).key, 'chunko');
  assert.equal(c.payerFor(payers, new Date('2026-11-01T12:00:00Z')), null);
});

test('настройки: выключено и playground по умолчанию, ошибки без EIČ', () => {
  const d = c.eetConfig({});
  assert.equal(d.enabled, false);
  assert.equal(d.env, 'playground');
  assert.equal(c.eetConfig({ EET_ENV: 'prod' }).env, 'playground');
  assert.equal(c.eetConfig({ EET_ENV: 'production', EET_URL: 'http://x' }).url, c.EET_URLS.production);
  const bad = c.eetConfig({ EET_START: '2027-01-01', EET_PAYERS: JSON.stringify([payer('osvc', '2027-01-01', { eic: '9001011234' })]) });
  assert.deepEqual(bad.problems, ['EET_PAYERS[0]: eic']);
  assert.ok(!JSON.stringify(bad.problems).includes('9001011234'));
  assert.equal(c.eetConfig({ EET_START: '2027-01-01' }).start.toISOString(), '2026-12-31T23:00:00.000Z');
});

const amt = (v) => c.visitAmounts(v);

test('сумма визита: мастер + салон, без чаевых', () => {
  assert.deepEqual(amt({ staffSalaries: '237,6', salonSalaries: '356.4', tip: '100' }), { amounts: { celk: 59400 }, reason: null });
  assert.equal(amt({ staffSalaries: '500', salonSalaries: '500', internal: true }).reason, 'internal');
  assert.equal(amt({ staffSalaries: '0', salonSalaries: '0' }).reason, 'zero');
  assert.deepEqual(amt({ staffSalaries: '196', salonSalaries: '-106' }).amounts, { celk: 9000 });
});

test('перенос доли коррекции: у коррекции денег нет, исходный визит не меняется', () => {
  // настоящие пары с прода: 27.12 (436 Kč) и 04.12 (36 + 733, перенос 354 / −177)
  assert.equal(amt({ staffSalaries: '436', salonSalaries: '0', korekce: { mode: 'record', staffInKc: 436 } }).reason, 'korekce');
  assert.equal(amt({ staffSalaries: '0', salonSalaries: '0', korekce: '{"mode":"same_master"}' }).reason, 'korekce');
  assert.deepEqual(amt({ staffSalaries: '36', salonSalaries: '733', korekceStaffOutKc: '354.00', korekceSalonAdjKc: '-177.00' }).amounts, { celk: 130000 });
  assert.deepEqual(amt({ staffSalaries: '0', salonSalaries: '654', korekceStaffOutKc: 436, korekceSalonAdjKc: null }).amounts, { celk: 109000 });
});

test('ваучер на сумму: погашенная часть в cerp_zuct, не больше визита', () => {
  assert.deepEqual(amt({ staffSalaries: '630', salonSalaries: '770', voucher: { sum: '1000' } }).amounts, { celk: 140000, cerp: 100000 });
  assert.deepEqual(amt({ staffSalaries: '396', salonSalaries: '594', voucher: { sum: 1000 } }).amounts, { celk: 99000, cerp: 99000 });
});

test('ваучер на услугу: услуга не отправляется, доплата — обычная тржба', () => {
  const voucher = { sum: '990', serviceName: 'Gel lak manikúra' };
  const item = (price, modifiers = []) => [{ base: 'Gel lak manikúra', price, modifiers }];
  assert.equal(amt({ staffSalaries: '396', salonSalaries: '594', voucher, services: item(990) }).reason, 'service_voucher');
  // подорожала — всё равно покрыта целиком
  assert.equal(amt({ staffSalaries: '440', salonSalaries: '660', voucher, services: item(1100) }).reason, 'service_voucher');
  assert.deepEqual(amt({ staffSalaries: '460', salonSalaries: '690', voucher, services: item(1150, ['design']) }).amounts, { celk: 16000 });
  assert.deepEqual(
    amt({ staffSalaries: '600', salonSalaries: '900', voucher, services: JSON.stringify([...item(990), { base: 'Laminace', price: 510 }]) }).amounts,
    { celk: 51000 }
  );
});

test('продажа ваучера в салоне', () => {
  assert.deepEqual(c.voucherSaleAmounts({ sum: '1500', paperFee: 30, deliveryFee: 54 }), { celk: 158400, urceno: 150000 });
  assert.deepEqual(c.voucherSaleAmounts({ sum: '990', paperFee: 30, serviceName: 'Gel lak' }), { celk: 102000 });
  assert.equal(c.voucherSaleAmounts({ sum: 0 }), null);
});

test('что отправить при закрытии, правке и удалении', () => {
  const live = (eetStatus, celk = 100000, datTrzby = NOW) => ({ eetStatus, datTrzby, amounts: { celk } });
  const plan = (l, next, manual, now = NOW) => c.planChange({ live: l, next, manual, now });
  const none = { release: false, storno: false, create: null };
  assert.deepEqual(plan(null, { celk: 100000 }), { ...none, create: 'pending' });
  assert.deepEqual(plan(null, { celk: 100000 }, true), { ...none, create: 'skipped' });
  assert.deepEqual(plan(null, null), none);
  for (const s of ['sent', 'pending']) {
    assert.deepEqual(plan(live(s), { celk: 100000 }), none, 'та же сумма');
    assert.deepEqual(plan(live(s), { celk: 120000 }), { release: true, storno: true, create: 'pending' });
    assert.deepEqual(plan(live(s), { celk: 100000, cerp: 50000 }), { release: true, storno: true, create: 'pending' });
    assert.deepEqual(plan(live(s), null), { release: true, storno: true, create: null });
    assert.deepEqual(plan(live(s), { celk: 100000 }, true), none, 'отправленную нельзя объявить ручной');
  }
  // FS её не принял → минуса быть не должно
  assert.deepEqual(plan(live('rejected'), { celk: 120000 }), { release: true, storno: false, create: 'pending' });
  assert.deepEqual(plan(live('rejected'), { celk: 100000 }), none);
  assert.deepEqual(plan(live('skipped'), { celk: 120000 }), { release: true, storno: false, create: 'skipped' });
  assert.deepEqual(plan(live('skipped'), { celk: 100000 }, false), { release: true, storno: false, create: 'pending' });
  assert.deepEqual(plan(live('skipped'), null), { release: true, storno: false, create: null });
});

test('репетиция: тржба 2026 года в 2027-м минуса не даёт', () => {
  const live = { eetStatus: 'sent', datTrzby: new Date('2026-12-31T13:00:00Z'), amounts: { celk: 100000 } };
  assert.equal(c.planChange({ live, next: null, now: NOW }).storno, false);
  assert.equal(c.planChange({ live, next: null, now: new Date('2026-12-31T14:00:00Z') }).storno, true);
});

test('дайджест совпадает с образцом FS (CZ00000019)', (t) => {
  const f = path.resolve(import.meta.dirname, '../../docs/eet/spec/CZ00000019.eet.v4.req.xml');
  if (!fs.existsSync(f)) return t.skip('нет docs/eet/spec (документы вне репозитория)');
  const xml = fs.readFileSync(f, 'utf8');
  const g = (n) => xml.match(new RegExp(`\\b${n}="([^"]*)"`))?.[1];
  const id = xml.match(/<soapenv:Body[^>]*wsu:Id="([^"]+)"/)[1];
  // Наш построитель на данных образца, затем его префиксы пространств имён
  const sentAt = new Date(g('dat_odesl'));
  const hal = (n) => (g(n) ? c.toHal(g(n)) : undefined);
  const own = c.buildTrzba({
    uuid: g('uuid_zpravy'), sentAt, first: g('prvni_zaslani') === 'true', verify: g('overeni') === 'true',
    eic: g('eic_popl'), idJednotky: g('id_jednotky'), idPokl: g('id_pokl'), poradCis: g('porad_cis'),
    datTrzby: new Date(g('dat_trzby')), amounts: { celk: hal('celk_trzba'), urceno: hal('urceno_cerp_zuct'), cerp: hal('cerp_zuct') },
  });
  // Образец пишет время в UTC и явное overeni="false" — оба варианта допустимы
  const z = (n) => [`${n}="${c.pragueIso(new Date(g(n)))}"`, `${n}="${g(n)}"`];
  const inner = own.replace(...z('dat_odesl')).replace(...z('dat_trzby')).replace(' prvni_zaslani', ' overeni="false" prvni_zaslani').replace(' xmlns="http://fs.gov.cz/eet/schema/v4"', '').replace(/<(\/?)(Trzba|Hlavicka|Data)/g, '<$1v4:$2');
  const canon = `<soapenv:Body xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:v4="http://fs.gov.cz/eet/schema/v4" xmlns:wsu="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd" wsu:Id="${id}">${inner}</soapenv:Body>`;
  const src = xml.match(/<v4:Trzba>[\s\S]*<\/v4:Trzba>/)[0].replace(/<(v4:\w+)([^>]*)\/>/g, '<$1$2></$1>');
  assert.equal(inner, src);
  assert.equal(c.sha256b64(canon), xml.match(/<ds:DigestValue>([^<]+)/)[1]);
});

test('подпись проверяется открытым ключом, пустые поля опущены', () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
  const trzba = c.buildTrzba({ uuid: 'u', sentAt: NOW, first: false, eic: 'CZ00000019', idJednotky: '11', idPokl: 'A&"B', poradCis: '2027-1', datTrzby: NOW, amounts: { celk: -100 } });
  assert.match(trzba, /celk_trzba="-1\.00"/);
  assert.match(trzba, /id_pokl="A&amp;&quot;B"/);
  assert.match(trzba, /prvni_zaslani="false"/);
  assert.doesNotMatch(trzba, /cerp_zuct|overeni/);
  const xml = c.signSoap(trzba, privateKey, '-----BEGIN CERTIFICATE-----\nQUJD\n-----END CERTIFICATE-----');
  const si = xml.match(/<ds:SignedInfo>([\s\S]*)<\/ds:SignedInfo>/)[1];
  const sig = xml.match(/<ds:SignatureValue>([^<]+)/)[1];
  assert.ok(crypto.createVerify('RSA-SHA256').update(`<ds:SignedInfo xmlns:ds="http://www.w3.org/2000/09/xmldsig#">${si}</ds:SignedInfo>`).verify(publicKey, sig, 'base64'));
});

test('ответы FS', () => {
  const w = '<eet:Varovani kod_varov="5" >\n  Datum v minulosti </eet:Varovani>';
  assert.deepEqual(c.parseResponse(200, `<eet:Odpoved><eet:Hlavicka/><eet:Potvrzeni pok="abc-02"/>${w}</eet:Odpoved>`), {
    kind: 'ok', pok: 'abc-02', warnings: [{ code: 5, text: 'Datum v minulosti' }],
  });
  assert.equal(c.parseResponse(200, '<tns:Chyba kod="0">ok</tns:Chyba>').kind, 'verified');
  assert.deepEqual(c.parseResponse(200, '<tns:Chyba kod="-1"> Docasna\n chyba </tns:Chyba>'), { kind: 'retry', code: -1, text: 'Docasna chyba' });
  for (const k of [2, 3, 4, 6, 7, 8]) assert.equal(c.parseResponse(200, `<Chyba kod="${k}">x</Chyba>`).kind, 'rejected');
  assert.deepEqual(c.parseResponse(502, '<html>Bad gateway</html>'), { kind: 'retry', code: null, text: 'HTTP 502' });
});
