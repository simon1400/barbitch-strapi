// Platby voucherů kartou (s275, services/voucher-payments-core.ts): katalog a formulář,
// tělo pro Comgate, ověření stavu (částka/refId/měna/test), přechody stavů, push, vypršení,
// vrácení peněz, platnost voucheru. Konstanty se sverují s webem (client/src/lib/vouchers.ts).
// Spuštění: cd strapi && node --test tests/voucher-payments-core.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const root = path.resolve(import.meta.dirname, '..');
const src = fs.readFileSync(path.join(root, 'src/api/booking-engine/services/voucher-payments-core.ts'), 'utf8');
const js = ts.transpileModule(src, {
  compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
}).outputText;
const core = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'));
const {
  AMOUNT_VOUCHERS, FOR_NAME_MAX, PAYMENT_LABEL, buildCatalog, checkCheckout, comgateConfig, basicAuth,
  createPaymentBody, parseCreateResponse, statusVerdict, nextStatus, fromStatusesFor, checkPush, isExpired,
  refundBlock, refundBody, validUntilOf, publicStatus,
  PAPER_FEE, DELIVERY_FEE, DELIVERY_SURCHARGE, chargedOf, checkSalonSale, checkPickupPoint, pickupPointLine,
  refundAmountFor, fulfillmentFrom, normalizeTracking, businessDaysSince, isPaperDelivery, voucherPaidTelegram, TRACKED_DELIVERY,
  surchargeSplit, trackingUrl, normalizeZip, buyerNameFor, greetingName, FULFILLMENT_TARGET, addressLine,
} = core;

const catalog = buildCatalog([{ id: 'sluzba-abc', name: 'Gel lak manikúra', price: 990 }]);
const form = { voucherId: 'castka-1000', forName: ' Anna ', fromName: 'Petra  Nová', email: 'petra@example.cz', consent: true };
const cfg = { merchant: '123456', secret: 's3cr3t', test: true, apiUrl: 'https://payments.comgate.cz' };
const payment = { transId: 'AB12-CD34-EF56', idVoucher: '12345678', price: 1000, paymentStatus: 'pending', test: true };
const okStatus = { code: 0, transId: 'AB12-CD34-EF56', refId: '12345678', curr: 'CZK', price: '100000', test: 'true', status: 'PAID', method: 'CARD_CZ_COMGATE' };

test('konstanty sedí s webem (client/src/lib/vouchers.ts)', () => {
  const web = fs.readFileSync(path.join(root, '../client/src/lib/vouchers.ts'), 'utf8');
  const amounts = web.match(/const AMOUNT_VOUCHERS = \[([^\]]*)\]/)[1].match(/\d+/g).map(Number);
  assert.deepEqual(amounts, [...AMOUNT_VOUCHERS]);
  assert.equal(Number(web.match(/FOR_NAME_MAX = (\d+)/)[1]), FOR_NAME_MAX);
});

test('katalog: služby ze Strapi + částky, id jako na webu', () => {
  assert.deepEqual(catalog.map((c) => c.id), ['sluzba-abc', 'castka-500', 'castka-1000', 'castka-1500', 'castka-2000']);
  assert.equal(catalog[0].serviceName, 'Gel lak manikúra');
  assert.equal(catalog[2].serviceName, null);
  assert.equal(buildCatalog(null).length, 4);
});

test('formulář: cena z katalogu, ne z prohlížeče; ořez a mezery', () => {
  const r = checkCheckout({ ...form, price: 1, sum: 1 }, catalog);
  assert.equal(r.ok, true);
  assert.equal(r.data.item.price, 1000);
  assert.equal(r.data.forName, 'Anna');
  // s331: „Od koho“ web nesbírá — fromName se ignoruje
  assert.equal(r.data.fromName, undefined);
  assert.equal(r.data.phone, null);
  assert.equal(checkCheckout({ ...form, forName: 'x'.repeat(50) }, catalog).data.forName.length, FOR_NAME_MAX);
  assert.equal(checkCheckout({ ...form, consent: 'true' }, catalog).ok, true);
});

test('formulář: první chyba podle pořadí', () => {
  assert.deepEqual(checkCheckout({ ...form, voucherId: 'castka-5' }, catalog), { ok: false, field: 'voucherId' });
  assert.deepEqual(checkCheckout({ ...form, voucherId: 'sluzba-gone' }, catalog), { ok: false, field: 'voucherId' });
  assert.deepEqual(checkCheckout({ ...form, forName: 'A' }, catalog), { ok: false, field: 'forName' });
  assert.equal(checkCheckout({ ...form, fromName: '' }, catalog).ok, true);
  assert.equal(checkCheckout({ ...form, fromName: undefined }, catalog).ok, true);
  assert.deepEqual(checkCheckout({ ...form, email: 'petra@' }, catalog), { ok: false, field: 'email' });
  assert.deepEqual(checkCheckout({ ...form, consent: false }, catalog), { ok: false, field: 'consent' });
  assert.equal(checkCheckout(null, catalog).ok, false);
});

test('konfigurace: bez merchant/secret vypnuto; test je výchozí', () => {
  assert.equal(comgateConfig({}), null);
  assert.equal(comgateConfig({ COMGATE_MERCHANT: '1' }), null);
  assert.equal(comgateConfig({ COMGATE_MERCHANT: '1', COMGATE_SECRET: 's' }).test, true);
  assert.equal(comgateConfig({ COMGATE_MERCHANT: '1', COMGATE_SECRET: 's', COMGATE_TEST: 'false' }).test, false);
  assert.equal(comgateConfig({ COMGATE_MERCHANT: '1', COMGATE_SECRET: 's', COMGATE_TEST: 'nesmysl' }).test, true);
  assert.equal(comgateConfig({ COMGATE_MERCHANT: '1', COMGATE_SECRET: 's', COMGATE_API_URL: 'http://localhost:1354/' }).apiUrl, 'http://localhost:1354');
  assert.equal(basicAuth(cfg), 'Basic ' + Buffer.from('123456:s3cr3t').toString('base64'));
});

test('tělo platby: haléře, label ≤ 16, návrat na naši stránku, 24 h', () => {
  const b = createPaymentBody({ cfg, amount: 990, idVoucher: '12345678', catalogId: 'sluzba-abc', email: 'a@b.cz', fullName: 'Petra', returnUrl: 'https://barbitch.cz/darkovy-voucher/dekujeme?t=x' });
  assert.equal(b.price, 99000);
  assert.equal(b.curr, 'CZK');
  assert.ok(PAYMENT_LABEL.length >= 1 && PAYMENT_LABEL.length <= 16);
  assert.equal(b.refId, '12345678');
  assert.equal(b.test, true);
  assert.equal(b.expirationTime, '24h');
  assert.equal(b.url_paid, b.url_cancelled);
  assert.equal(b.method, 'ALL');
});

test('odpověď na založení: jen code 0 s https adresou', () => {
  assert.deepEqual(parseCreateResponse({ code: 0, transId: 'T1', redirect: 'https://payments.comgate.cz/client/instructions/index?id=T1' }), { transId: 'T1', redirect: 'https://payments.comgate.cz/client/instructions/index?id=T1' });
  assert.equal(parseCreateResponse({ code: 1100, message: 'Unknown error' }), null);
  assert.equal(parseCreateResponse({ code: 0, transId: 'T1', redirect: 'javascript:alert(1)' }), null);
  assert.equal(parseCreateResponse(null), null);
  assert.equal(parseCreateResponse({ code: 0, transId: 'T1', redirect: 'http://localhost:1354/pay/T1' }), null);
  assert.equal(parseCreateResponse({ code: 0, transId: 'T1', redirect: 'http://localhost:1354/pay/T1' }, 'http://localhost:1354').transId, 'T1');
});

test('ověření stavu: PAID jen když sedí vše', () => {
  assert.deepEqual(statusVerdict(okStatus, payment), { action: 'paid', method: 'CARD_CZ_COMGATE' });
  assert.equal(statusVerdict({ ...okStatus, test: true }, payment).action, 'paid');
  assert.deepEqual(statusVerdict({ ...okStatus, price: '1000' }, payment), { action: 'mismatch', reason: 'price' });
  assert.deepEqual(statusVerdict({ ...okStatus, refId: '99999999' }, payment), { action: 'mismatch', reason: 'refId' });
  assert.deepEqual(statusVerdict({ ...okStatus, curr: 'EUR' }, payment), { action: 'mismatch', reason: 'curr' });
  assert.deepEqual(statusVerdict({ ...okStatus, transId: 'X' }, payment), { action: 'mismatch', reason: 'transId' });
  // testovací platba nesmí zaplatit ostrou objednávku
  assert.deepEqual(statusVerdict(okStatus, { ...payment, test: false }), { action: 'mismatch', reason: 'test' });
  assert.equal(statusVerdict({ code: 1400, message: 'x' }, payment).action, 'mismatch');
  assert.deepEqual(statusVerdict({ ...okStatus, status: 'CANCELLED', paymentErrorReason: 'CUSTOMER_CLICK' }, payment), { action: 'cancelled', reason: 'CUSTOMER_CLICK' });
  assert.deepEqual(statusVerdict({ ...okStatus, status: 'PENDING' }, payment), { action: 'pending' });
  assert.deepEqual(statusVerdict({ ...okStatus, status: 'AUTHORIZED' }, payment), { action: 'pending' });
});

test('přechody: paid jednou, pozdní platba po zrušení platí, refunded konečný', () => {
  const paid = { action: 'paid', method: null };
  const cancelled = { action: 'cancelled', reason: null };
  assert.equal(nextStatus('pending', paid), 'paid');
  assert.equal(nextStatus('cancelled', paid), 'paid');
  assert.equal(nextStatus('paid', paid), null);
  assert.equal(nextStatus('refunded', paid), null);
  assert.equal(nextStatus('pending', cancelled), 'cancelled');
  assert.equal(nextStatus('paid', cancelled), null);
  assert.equal(nextStatus('pending', { action: 'pending' }), null);
  assert.deepEqual(fromStatusesFor('paid'), ['pending', 'cancelled']);
  assert.deepEqual(fromStatusesFor('cancelled'), ['pending']);
  assert.deepEqual(fromStatusesFor('refunded'), ['paid']);
  assert.deepEqual(fromStatusesFor('pending'), []);
});

test('push: náš merchant a secret, jinak odmítnout', () => {
  assert.deepEqual(checkPush({ merchant: '123456', secret: 's3cr3t', transId: 'T1', status: 'PAID' }, cfg), { ok: true, transId: 'T1' });
  assert.deepEqual(checkPush({ merchant: '123456', secret: 'spatne', transId: 'T1' }, cfg), { ok: false, reason: 'secret' });
  assert.deepEqual(checkPush({ merchant: '123456', secret: 's3cr3', transId: 'T1' }, cfg), { ok: false, reason: 'secret' });
  assert.deepEqual(checkPush({ merchant: '999', secret: 's3cr3t', transId: 'T1' }, cfg), { ok: false, reason: 'merchant' });
  assert.deepEqual(checkPush({ merchant: '123456', secret: 's3cr3t' }, cfg), { ok: false, reason: 'transId' });
  assert.equal(checkPush(undefined, cfg).ok, false);
});

test('vypršení: pending po 24 h 15 min', () => {
  const now = new Date('2026-10-25T12:00:00Z');
  assert.equal(isExpired({ paymentStatus: 'pending', createdAt: '2026-10-24T11:50:00Z' }, now), false);
  assert.equal(isExpired({ paymentStatus: 'pending', createdAt: '2026-10-24T11:40:00Z' }, now), true);
  assert.equal(isExpired({ paymentStatus: 'paid', createdAt: '2026-10-01T00:00:00Z' }, now), false);
});

test('vrácení: jen zaplacené a nevyužité, celá částka v haléřích', () => {
  assert.equal(refundBlock({ paymentStatus: 'paid' }, { dateRealized: null }), null);
  assert.equal(refundBlock({ paymentStatus: 'paid' }, { dateRealized: '2026-11-02' }), 'voucher_used');
  assert.equal(refundBlock({ paymentStatus: 'pending' }, null), 'not_paid');
  assert.equal(refundBlock({ paymentStatus: 'refunded' }, null), 'already_refunded');
  assert.deepEqual(refundBody(payment), { transId: 'AB12-CD34-EF56', amount: 100000, test: true, refId: '12345678' });
});

test('platnost 6 měsíců, konec měsíce jako date-fns addMonths', () => {
  assert.equal(validUntilOf('2026-10-24'), '24.04.2027');
  assert.equal(validUntilOf('2026-08-31'), '28.02.2027');
  assert.equal(validUntilOf('2027-08-31'), '29.02.2028');
});

test('stav pro stránku výsledku: e-mail jen po zaplacení', () => {
  assert.deepEqual(publicStatus({ paymentStatus: 'pending', price: 990, catalogId: 'sluzba-abc' }, 'pe•••@example.cz'), { status: 'pending', price: 990, voucherId: 'sluzba-abc', email: null, delivery: 'email' });
  assert.equal(publicStatus({ paymentStatus: 'paid', price: 990, catalogId: 'x' }, 'pe•••@example.cz').email, 'pe•••@example.cz');
});

test('schema: platba nemá atribut `status` (ve Strapi 5 vyhrazený, panel ho ukazuje prázdný)', () => {
  const schema = JSON.parse(fs.readFileSync(new URL('../src/api/voucher-payment/content-types/voucher-payment/schema.json', import.meta.url), 'utf8'));
  assert.equal(schema.attributes.status, undefined);
  assert.deepEqual(schema.attributes.paymentStatus.enum, ['pending', 'paid', 'cancelled', 'refunded']);
});

test('Telegram o zaplacení: částka, služba, jména, číslo a platnost; jména se escapují', () => {
  const msg = core.voucherPaidTelegram(
    { idVoucher: '12345678', price: 990, serviceName: 'Lash lifting', buyerName: 'Eva <b>&', forName: 'Jana', test: false },
    '18.05.2027'
  );
  assert.match(msg, /Nový voucher zaplacen/);
  assert.match(msg, /990 Kč<\/b> · Lash lifting/);
  assert.ok(msg.includes('Eva &lt;b&gt;&amp; → Jana'));
  assert.ok(msg.includes('№ 12345678 · platí do 18.05.2027'));
  assert.ok(!msg.includes('TEST'));
  const amount = core.voucherPaidTelegram({ idVoucher: '1', price: 1000, test: true }, '01.01.2027');
  assert.match(amount, /voucher na částku/);
  assert.match(amount, /🧪 TEST/);
});

// s328: prodej voucheru v salonu
test('checkSalonSale: povinná pole, cena z katalogu, ASCII e-mail, způsob platby', () => {
  const { checkSalonSale, SALON_NAME_MAX } = core;
  const ok = { requestId: 'abcDEF12_-', voucherId: 'sluzba-abc', forName: ' Pro Bohyně lidstva (Eva Hradilova) ', fromName: 'Eva', email: 'eva@example.cz', payMethod: 'card', price: 1 };
  const r = checkSalonSale(ok, catalog);
  assert.equal(r.ok, true);
  assert.equal(r.data.item.price, 990);
  assert.equal(r.data.forName, 'Pro Bohyně lidstva (Eva Hradilova)');
  assert.equal(r.data.payMethod, 'card');
  assert.equal(r.data.phone, null);
  assert.equal(checkSalonSale({ ...ok, forName: 'x'.repeat(80) }, catalog).data.forName.length, SALON_NAME_MAX);
  const field = (b) => checkSalonSale(b, catalog).field;
  assert.equal(field({ ...ok, requestId: 'short' }), 'requestId');
  assert.equal(field({ ...ok, voucherId: 'castka-990' }), 'voucherId');
  assert.equal(field({ ...ok, forName: ' a ' }), 'forName');
  // s331: kupující nepovinný, ale ne jedno písmeno
  assert.equal(checkSalonSale({ ...ok, fromName: '' }, catalog).data.fromName, '');
  assert.equal(field({ ...ok, fromName: 'E' }), 'fromName');
  assert.equal(field({ ...ok, email: 'eva@exámple.cz' }), 'email');
  assert.equal(field({ ...ok, email: 'eva@' }), 'email');
  assert.equal(field({ ...ok, payMethod: 'bitcoin' }), 'payMethod');
  assert.equal(field({ ...ok, payMethod: 'toString' }), 'payMethod');
  assert.equal(checkSalonSale({ ...ok, voucherId: 'castka-1000', payMethod: 'cash' }, catalog).data.item.price, 1000);
});

test('voucherPaidTelegram: prodej v salonu — nadpis, hotově, kdo prodal', () => {
  const msg = core.voucherPaidTelegram(
    { idVoucher: '1', price: 1000, buyerName: 'Eva', forName: 'Jana', test: true },
    '01.01.2027',
    { by: 'Marie <x>', payMethod: 'cash' }
  );
  assert.match(msg, /Voucher prodán v salonu/);
  assert.ok(!msg.includes('TEST'));
  assert.match(msg, /💵 <b>1/);
  assert.ok(msg.includes('🏪 hotově · prodal(a) Marie &lt;x&gt;'));
});

// ── s329: tištěný voucher ───────────────────────────────────────────────────────────

const point = { name: 'AlzaBox Brno – Křenová 1' };
const postAddr = { recipientName: 'Anna Nováková', addressStreet: 'Křenová 16', addressCity: 'Brno', addressZip: '60200' };

test('s331: ceny tisku a dopravy sedí s webem (client/src/lib/vouchers.ts)', () => {
  const web = fs.readFileSync(path.join(root, '../client/src/lib/vouchers.ts'), 'utf8');
  assert.equal(Number(web.match(/PAPER_FEE = (\d+)/)[1]), PAPER_FEE);
  const block = web.match(/DELIVERY_FEE[^=]*= \{([^}]*)\}/)[1];
  const webFees = Object.fromEntries([...block.matchAll(/(\w+): (\d+)/g)].map((m) => [m[1], Number(m[2])]));
  assert.deepEqual(webFees, { pickup: 0, post: 36, post_registered: 88, alzabox: 54 });
  for (const [k, v] of Object.entries(webFees)) assert.equal(DELIVERY_FEE[k], v, k);
  assert.equal(PAPER_FEE, 30);
  assert.deepEqual(DELIVERY_SURCHARGE, { email: 0, pickup: 30, post: 66, post_registered: 118, alzabox: 84, handover: 30 });
});

test('s331: web — všechny kombinace forma × doprava: částka ze serveru, rozpad tisk / doprava', () => {
  const cases = [
    [{ form: 'email' }, 'email', 0, 0, 0],
    [{ form: 'paper', delivery: 'pickup' }, 'pickup', 30, 30, 0],
    [{ form: 'paper', delivery: 'post', ...postAddr }, 'post', 66, 30, 36],
    [{ form: 'paper', delivery: 'post_registered', ...postAddr }, 'post_registered', 118, 30, 88],
    [{ form: 'paper', delivery: 'alzabox', recipientName: 'Petra Nová', phone: '+420 777 123 456', pickupPoint: point }, 'alzabox', 84, 30, 54],
  ];
  for (const [extra, delivery, surcharge, paperFee, deliveryFee] of cases) {
    const r = checkCheckout({ ...form, ...extra, surcharge: 1, paperFee: 0, price: 1 }, catalog);
    assert.equal(r.ok, true, delivery);
    assert.equal(r.data.delivery, delivery);
    assert.equal(r.data.form, delivery === 'email' ? 'email' : 'paper');
    assert.deepEqual([r.data.surcharge, r.data.paperFee, r.data.deliveryFee], [surcharge, paperFee, deliveryFee], delivery);
    assert.equal(r.data.item.price, 1000);
    assert.equal(chargedOf({ price: r.data.item.price, surcharge: r.data.surcharge }), 1000 + surcharge);
  }
  const post = checkCheckout({ ...form, form: 'paper', delivery: 'post', ...postAddr, addressZip: ' 602 00 ' }, catalog);
  assert.deepEqual(post.data.address, { street: 'Křenová 16', city: 'Brno', zip: '602 00' });
  assert.equal(post.data.recipientName, 'Anna Nováková');
  assert.equal(post.data.pickupPoint, null);
  // e-mail nemá adresu ani místo
  const em = checkCheckout({ ...form, form: 'email', ...postAddr }, catalog);
  assert.deepEqual([em.data.address, em.data.recipientName, em.data.pickupPoint], [null, null, null]);
});

test('s331: web — odmítnutí: doprava bez tištěné formy, pošta bez adresy, AlzaBox bez boxu / telefonu', () => {
  const f = (b) => checkCheckout({ ...form, ...b }, catalog).field;
  assert.equal(f({ form: 'email', delivery: 'post' }), 'delivery');
  assert.equal(f({ form: 'paper' }), 'delivery');
  assert.equal(f({ form: 'paper', delivery: 'email' }), 'delivery');
  assert.equal(f({ form: 'paper', delivery: 'handover' }), 'delivery'); // jen salon
  assert.equal(f({ form: 'paper', delivery: 'posta' }), 'delivery');
  assert.equal(f({ form: 'fax' }), 'form');
  assert.equal(f({ form: 'paper', delivery: 'post' }), 'recipientName');
  assert.equal(f({ form: 'paper', delivery: 'post', ...postAddr, recipientName: 'Anna' }), 'recipientName');
  assert.equal(f({ form: 'paper', delivery: 'post', ...postAddr, addressStreet: 'Křenová' }), 'addressStreet');
  assert.equal(f({ form: 'paper', delivery: 'post_registered', ...postAddr, addressCity: ' ' }), 'addressCity');
  assert.equal(f({ form: 'paper', delivery: 'post', ...postAddr, addressZip: '6020' }), 'addressZip');
  assert.equal(f({ form: 'paper', delivery: 'post', ...postAddr, addressZip: '602 00 1' }), 'addressZip');
  const full = { form: 'paper', delivery: 'alzabox', recipientName: 'Petra Nová', phone: '+420 777 123 456', pickupPoint: point };
  assert.equal(f(full), undefined); // bez klíče a widgetu — jde vždy
  assert.equal(f({ ...full, delivery: 'packeta' }), 'delivery'); // Zásilkovna zrušena
  assert.equal(f({ ...full, pickupPoint: null }), 'pickupPoint');
  assert.equal(f({ ...full, pickupPoint: { name: ' ab ' } }), 'pickupPoint');
  assert.equal(f({ ...full, phone: '' }), 'phone');
  assert.equal(f({ ...full, phone: '123' }), 'phone');
  assert.equal(f({ ...full, recipientName: 'Petra' }), 'recipientName');
  assert.deepEqual(checkPickupPoint({ name: '  AlzaBox Brno  – Křenová 1 ', id: 'x', street: 'nic' }), { name: 'AlzaBox Brno – Křenová 1' });
  assert.equal(pickupPointLine(point), 'AlzaBox Brno – Křenová 1');
  // starý záznam etapy A (Packeta s adresou) se pořád vypíše
  assert.equal(pickupPointLine({ name: 'Z-BOX', street: 'Křenová 1', zip: '602 00', city: 'Brno' }), 'Z-BOX, Křenová 1, 602 00 Brno');
  assert.equal(normalizeZip('60200'), '602 00');
  assert.equal(normalizeZip('602-00'), null);
  assert.equal(addressLine({ addressStreet: 'Křenová 16', addressCity: 'Brno', addressZip: '602 00' }), 'Křenová 16, 602 00 Brno');
});

test('s331: web etapy A (bez `form`) — e-mail / vyzvednutí za stejnou cenu jako dřív', () => {
  const old = checkCheckout(form, catalog);
  assert.deepEqual([old.data.delivery, old.data.surcharge], ['email', 0]);
  const pick = checkCheckout({ ...form, delivery: 'pickup' }, catalog);
  assert.deepEqual([pick.data.delivery, pick.data.surcharge, pick.data.paperFee, pick.data.deliveryFee], ['pickup', 30, 30, 0]);
  assert.equal(checkCheckout({ ...form, delivery: 'handover' }, catalog).field, 'delivery');
});

test('s331: rozpad doplatku — uložený, nebo u zakázek etapy A dopočítaný', () => {
  assert.deepEqual(surchargeSplit({ deliveryMethod: 'post', surcharge: 66, paperFee: 30, deliveryFee: 36 }), { paperFee: 30, deliveryFee: 36 });
  assert.deepEqual(surchargeSplit({ deliveryMethod: 'pickup', surcharge: 30 }), { paperFee: 30, deliveryFee: 0 });
  assert.deepEqual(surchargeSplit({ deliveryMethod: 'alzabox', surcharge: 84 }), { paperFee: 30, deliveryFee: 54 });
  assert.deepEqual(surchargeSplit({ deliveryMethod: 'email', surcharge: 0 }), { paperFee: 0, deliveryFee: 0 });
  assert.deepEqual(surchargeSplit({}), { paperFee: 0, deliveryFee: 0 });
});

test('s331: kupující — web bez jména; oslovení jen skutečným jménem', () => {
  assert.equal(buyerNameFor({ email: 'a@b.cz' }), 'a@b.cz');
  assert.equal(buyerNameFor({ recipientName: 'Anna Nová', email: 'a@b.cz' }), 'Anna Nová');
  assert.equal(buyerNameFor({ fromName: 'Petra', recipientName: 'Anna Nová' }), 'Petra');
  assert.equal(buyerNameFor({}), '—');
  assert.equal(greetingName('a@b.cz'), '');
  assert.equal(greetingName('—'), '');
  assert.equal(greetingName(null), '');
  assert.equal(greetingName('Anna Nová', 'Anna Nová'), '');
  assert.equal(greetingName('Petra', 'Anna Nová'), 'Petra');
  // Telegram bez kupujícího: žádné „— →“
  const t = voucherPaidTelegram({ idVoucher: '1', price: 1000, forName: 'Jana' }, '1.6.2027');
  assert.ok(t.includes('👤 pro Jana'));
  assert.ok(!t.includes('undefined') && !t.includes('()'));
});

test('s331: prodej v salonu — handover / vyzvednutí / pošta / AlzaBox, e-mail nepovinný jen u „předán hned“', () => {
  const salon = { requestId: 'abcdefgh12', voucherId: 'castka-500', forName: 'Jana', email: 'p@x.cz', payMethod: 'cash' };
  const pkBody = { form: 'paper', delivery: 'alzabox', recipientName: 'Jana Nová', phone: '777123456', pickupPoint: { name: 'AlzaBox Brno, Nádražní 1' } };
  const cases = [
    [{ form: 'email' }, 0],
    [{ form: 'paper', delivery: 'handover' }, 30],
    [{ form: 'paper', delivery: 'pickup' }, 30],
    [{ form: 'paper', delivery: 'post', ...postAddr }, 66],
    [{ form: 'paper', delivery: 'post_registered', ...postAddr }, 118],
    [pkBody, 84],
    // starý admin (bez `form`)
    [{ delivery: 'handover' }, 30],
  ];
  for (const [extra, surcharge] of cases) {
    const r = checkSalonSale({ ...salon, ...extra }, catalog);
    assert.equal(r.ok, true, JSON.stringify(extra));
    assert.equal(r.data.surcharge, surcharge);
    assert.equal(r.data.item.price, 500);
    assert.equal(r.data.fromName, '');
  }
  assert.equal(checkSalonSale({ ...salon, form: 'paper', delivery: 'pickup', email: '' }, catalog).field, 'email');
  assert.equal(checkSalonSale({ ...salon, form: 'paper', delivery: 'post', ...postAddr, email: '' }, catalog).field, 'email');
  const hand = checkSalonSale({ ...salon, form: 'paper', delivery: 'handover', email: '' }, catalog);
  assert.equal(hand.ok, true);
  assert.equal(hand.data.email, null);
  assert.equal(checkSalonSale({ ...salon, form: 'paper', delivery: 'post', email: 'p@x.cz' }, catalog).field, 'recipientName');
  assert.equal(checkSalonSale({ ...salon, ...pkBody, pickupPoint: null }, catalog).field, 'pickupPoint');
  assert.equal(checkSalonSale({ ...salon, ...pkBody, delivery: 'packeta' }, catalog).field, 'delivery');
});

test('s329: Comgate — platí se nominál + doplatek, ověření sedí na celou částku', () => {
  const b = createPaymentBody({ cfg, amount: chargedOf({ price: 1000, surcharge: 30 }), physical: true, idVoucher: '1', catalogId: 'castka-1000', email: 'a@b.cz', fullName: 'P', returnUrl: 'https://x' });
  assert.equal(b.price, 103000);
  assert.equal(b.delivery, 'PICKUP');
  const paper = { ...payment, surcharge: 30 };
  assert.equal(statusVerdict({ ...okStatus, price: '103000' }, paper).action, 'paid');
  assert.deepEqual(statusVerdict({ ...okStatus, price: '100000' }, paper), { action: 'mismatch', reason: 'price' });
  // starý záznam bez doplatku — beze změny
  assert.equal(statusVerdict(okStatus, payment).action, 'paid');
  assert.equal(publicStatus({ paymentStatus: 'paid', price: 1000, surcharge: 30, catalogId: 'castka-1000', deliveryMethod: 'pickup' }, 'm').price, 1030);
  assert.equal(publicStatus({ paymentStatus: 'paid', price: 1000, surcharge: 30, catalogId: 'castka-1000', deliveryMethod: 'pickup' }, 'm').delivery, 'pickup');
  assert.equal(publicStatus({ paymentStatus: 'paid', price: 1000, surcharge: 118, catalogId: 'castka-1000', deliveryMethod: 'post_registered' }, 'm').delivery, 'post_registered');
  assert.equal(publicStatus({ paymentStatus: 'paid', price: 1000, surcharge: 118, catalogId: 'castka-1000', deliveryMethod: 'post_registered' }, 'm').price, 1118);
});

test('s329: vrácení — do odeslání / vydání celá platba, potom jen nominál', () => {
  const p = { ...payment, paymentStatus: 'paid', surcharge: 100 };
  for (const fs of [null, 'new', 'printed', 'ready']) {
    assert.deepEqual(refundAmountFor(p, { fulfillmentStatus: fs }), { amount: 1100, surchargeKept: 0 }, String(fs));
  }
  for (const fs of ['shipped', 'done']) assert.deepEqual(refundAmountFor(p, { fulfillmentStatus: fs }), { amount: 1000, surchargeKept: 100 });
  assert.deepEqual(refundAmountFor(payment, null), { amount: 1000, surchargeKept: 0 });
  assert.equal(refundBody(p).amount, 110000);
  assert.equal(refundBody(p, 1000).amount, 100000);
  assert.equal(refundBody(payment).amount, 100000);
  // s331: pošta — po prvním odeslání jen nominál, i když se po „Odeslat znovu“ vrátila do „vytištěno“
  const post = { ...payment, paymentStatus: 'paid', surcharge: 66 };
  assert.deepEqual(refundAmountFor(post, { fulfillmentStatus: 'printed' }), { amount: 1066, surchargeKept: 0 });
  assert.deepEqual(refundAmountFor(post, { fulfillmentStatus: 'shipped' }), { amount: 1000, surchargeKept: 66 });
  assert.deepEqual(refundAmountFor(post, { fulfillmentStatus: 'printed', shippedAt: '2026-12-10T10:00:00Z' }), { amount: 1000, surchargeKept: 66 });
});

test('s329: fronta — kroky podle formy, dvojí přechod nejde', () => {
  assert.deepEqual(fulfillmentFrom('printed', 'pickup'), ['new']);
  assert.deepEqual(fulfillmentFrom('ready', 'pickup'), ['new', 'printed']);
  assert.deepEqual(fulfillmentFrom('done', 'pickup'), ['new', 'printed', 'ready']);
  assert.deepEqual(fulfillmentFrom('shipped', 'pickup'), []);
  assert.deepEqual(fulfillmentFrom('shipped', 'alzabox'), ['new', 'printed']);
  assert.deepEqual(fulfillmentFrom('done', 'alzabox'), ['shipped']);
  assert.deepEqual(fulfillmentFrom('ready', 'alzabox'), []);
  for (const a of ['printed', 'ready', 'shipped', 'done']) {
    assert.deepEqual(fulfillmentFrom(a, 'email'), []);
    assert.deepEqual(fulfillmentFrom(a, 'handover'), []);
    // cílový stav nikdy není mezi výchozími → podmíněný UPDATE podruhé nic nezmění
    assert.ok(!fulfillmentFrom(a, 'pickup').includes(a) && !fulfillmentFrom(a, 'alzabox').includes(a));
  }
  // s331: pošta — odeslání (obyčejné i doporučené), „Odeslat znovu“ jen obyčejné psaní
  for (const d of ['post', 'post_registered']) {
    assert.deepEqual(fulfillmentFrom('shipped', d), ['new', 'printed']);
    assert.deepEqual(fulfillmentFrom('done', d), ['shipped']);
    assert.deepEqual(fulfillmentFrom('ready', d), []);
  }
  assert.deepEqual(fulfillmentFrom('resend', 'post'), ['shipped', 'done']);
  for (const d of ['post_registered', 'alzabox', 'pickup', 'handover', 'email']) assert.deepEqual(fulfillmentFrom('resend', d), [], d);
  assert.equal(FULFILLMENT_TARGET.resend, 'printed');
  assert.ok(!fulfillmentFrom('resend', 'post').includes(FULFILLMENT_TARGET.resend));
  assert.equal(normalizeTracking('rr 123 456 789 cz', 'post_registered'), 'RR123456789CZ');
  assert.equal(normalizeTracking('Z1234567890', 'post_registered'), null);
  assert.equal(normalizeTracking('RR12345CZ', 'post_registered'), null);
  assert.equal(trackingUrl('RR123456789CZ', 'post_registered'), 'https://www.postaonline.cz/trackandtrace/-/zasilka/cislo?parcelNumbers=RR123456789CZ');
  assert.equal(trackingUrl('A1234567890', 'alzabox'), null); // Alza veřejné sledování nemá
  assert.equal(TRACKED_DELIVERY.includes('alzabox'), false); // číslo u AlzaBoxu nepovinné
  assert.equal(trackingUrl('X', 'post'), null);
  assert.equal(normalizeTracking('Z 123 4567 890'), 'Z1234567890');
  assert.equal(normalizeTracking(''), null);
  assert.equal(isPaperDelivery('pickup'), true);
  assert.equal(isPaperDelivery('email'), false);
  assert.equal(isPaperDelivery(null), false);
});

test('s329: pracovní dny od zaplacení', () => {
  assert.equal(businessDaysSince('2026-12-04', '2026-12-07'), 1); // pá → po
  assert.equal(businessDaysSince('2026-12-04', '2026-12-08'), 2);
  assert.equal(businessDaysSince('2026-12-08', '2026-12-08'), 0);
});

test('s329: Telegram — forma a doplatek u tištěného, e-mail beze změny', () => {
  const t = voucherPaidTelegram(
    { idVoucher: '1', price: 1000, surcharge: 100, deliveryMethod: 'alzabox', pickupPoint: { name: 'AlzaBox <b>' }, recipientName: 'Jana Nová' },
    '1.6.2027'
  );
  assert.match(t, /\+ 100 Kč doplatek/);
  assert.match(t, /tisk \+30 Kč · doprava \+70 Kč/);
  assert.match(t, /AlzaBox/);
  assert.match(t, /AlzaBox &lt;b&gt;/);
  const p = voucherPaidTelegram(
    { idVoucher: '1', price: 1000, surcharge: 118, paperFee: 30, deliveryFee: 88, deliveryMethod: 'post_registered', recipientName: 'Anna Nová', addressStreet: 'Křenová 16', addressCity: 'Brno', addressZip: '602 00' },
    '1.6.2027'
  );
  assert.match(p, /Česká pošta, doporučeně/);
  assert.ok(p.includes('📍 Anna Nová, Křenová 16, 602 00 Brno'));
  assert.match(p, /doprava \+88 Kč/);
  const e = voucherPaidTelegram({ idVoucher: '1', price: 1000 }, '1.6.2027');
  assert.doesNotMatch(e, /doplatek|tištěný/);
});
