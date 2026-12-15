// Vstup do kabinetu (s343): kód ze 6 číslic ze stejného e-mailu jako odkaz + relace
// v serverové cookie (utils/client-jwt.ts, client-cabinet service + controller).
// Spuštění: cd strapi && node --test tests/cabinet-login.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const root = path.resolve(import.meta.dirname, '..');
process.env.CLIENT_JWT_SECRET = 'test-secret';

const toJs = (code) =>
  ts.transpileModule(code, {
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  }).outputText;
const dataUrl = (js) => 'data:text/javascript;base64,' + Buffer.from(js).toString('base64');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const jwtUrl = dataUrl(toJs(read('src/utils/client-jwt.ts')));
const jwt = await import(jwtUrl);

// service + controller: skutečný kód, cizí moduly nahrazené prázdnými
const stubUrl = dataUrl(
  'export const refusedInCabinet = () => false; export const pragueDateOf = () => ""; export const utcToPragueMinClamped = () => 0; export const minToHHMM = () => "";',
);
const serviceJs = toJs(read('src/api/client-cabinet/services/client-cabinet.ts'))
  .replace("'../../../utils/client-jwt'", `'${jwtUrl}'`)
  .replace("'../../../utils/unsubscribe-token'", `'${stubUrl}'`)
  .replace("'../../booking-engine/services/slots-core'", `'${stubUrl}'`);
assert.ok(!/from '\.\.\//.test(serviceJs), 'service: nenahrazený import');
const serviceUrl = dataUrl(serviceJs);
const service = (await import(serviceUrl)).default;
const controllerJs = toJs(read('src/api/client-cabinet/controllers/client-cabinet.ts'))
  .replace("'../../../utils/client-jwt'", `'${jwtUrl}'`)
  .replace("'../services/client-cabinet'", `'${serviceUrl}'`);
const controller = (await import(controllerJs.includes('../') ? assert.fail('controller: import') : dataUrl(controllerJs))).default;

// ── falešný Strapi: tokeny a klientky v paměti ──
const makeStrapi = () => {
  const db = { tokens: [], clients: [{ documentId: 'c1', name: 'Jana', email: 'jana@example.com', emailVerifiedAt: '2026-01-01' }], mails: [] };
  const match = (row, filters = {}) =>
    Object.entries(filters).every(([k, f]) => {
      const v = row[k];
      if ('$eq' in f) return v === f.$eq;
      if ('$eqi' in f) return String(v || '').toLowerCase() === String(f.$eqi).toLowerCase();
      if ('$null' in f) return v == null;
      if ('$notNull' in f) return v != null;
      if ('$gt' in f) return v > f.$gt;
      throw new Error('filter ' + JSON.stringify(f));
    });
  const tables = { 'api::client-login-token.client-login-token': 'tokens', 'api::client.client': 'clients' };
  let seq = 0;
  const strapi = {
    db,
    log: { info() {}, error() {}, warn() {} },
    documents: (uid) => {
      const rows = db[tables[uid]];
      if (!rows) return { count: async () => 1 };
      return {
        findMany: async ({ filters, limit = 100 }) =>
          rows
            .filter((r) => match(r, filters))
            .sort((a, b) => b.seq - a.seq)
            .slice(0, limit)
            .map((r) => (r.client ? { ...r, client: db.clients.find((c) => c.documentId === r.client.documentId) } : { ...r })),
        create: async ({ data }) => {
          const row = { documentId: 'd' + ++seq, seq, ...data };
          rows.push(row);
          return row;
        },
        update: async ({ documentId, data }) => Object.assign(rows.find((r) => r.documentId === documentId), data),
        findOne: async ({ documentId }) => rows.find((r) => r.documentId === documentId) || null,
      };
    },
    service: (name) => {
      if (name === 'api::client-cabinet.client-cabinet') return service;
      if (name === 'api::booking-engine.booking-notify') {
        return { sendCabinetLogin: async (email, url, code) => (db.mails.push({ email, url, code }), {}) };
      }
      return { grantSignupBonus: async () => {} };
    },
  };
  globalThis.strapi = strapi;
  return db;
};

const makeCtx = ({ body, query = {}, header = {} } = {}) => {
  const ctx = {
    request: { body, header },
    query,
    params: {},
    status: 200,
    body: undefined,
    setCookies: [],
    append(name, value) {
      assert.equal(name, 'Set-Cookie');
      ctx.setCookies.push(value);
    },
  };
  return ctx;
};

// ── čisté pomocné funkce ──

test('kód: 6 číslic, normalizace vstupu', () => {
  for (let i = 0; i < 200; i++) assert.match(jwt.newLoginCode(), /^\d{6}$/);
  assert.equal(jwt.normalizeLoginCode(' 048 213 '), '048213');
  assert.equal(jwt.normalizeLoginCode('048-213'), '048213');
  assert.equal(jwt.normalizeLoginCode(48213), null);
  assert.equal(jwt.normalizeLoginCode('1234567'), null);
  assert.equal(jwt.normalizeLoginCode('12a456'), null);
  assert.equal(jwt.normalizeLoginCode(undefined), null);
});

test('haš kódu je vázaný na e-mail; porovnání', () => {
  const h = jwt.loginCodeHash('a@b.cz', '123456');
  assert.ok(jwt.sameHash(h, jwt.loginCodeHash('a@b.cz', '123456')));
  assert.ok(!jwt.sameHash(h, jwt.loginCodeHash('c@b.cz', '123456')));
  assert.ok(!jwt.sameHash(h, jwt.loginCodeHash('a@b.cz', '123457')));
  assert.ok(!jwt.sameHash(h, null));
  assert.ok(!h.includes('123456'));
});

test('cookie: HttpOnly, Lax, jen /api/cabinet, 30 dní; smazání; Secure na produkci', () => {
  const set = jwt.sessionCookieHeader('aaa.bbb.ccc', true);
  assert.equal(set, 'bb_cabinet=aaa.bbb.ccc; Path=/api/cabinet; Max-Age=2592000; HttpOnly; SameSite=Lax; Secure');
  assert.ok(!jwt.sessionCookieHeader('x', false).includes('Secure'));
  assert.ok(!set.includes('Domain'), 'cookie jen pro strapi host');
  assert.match(jwt.sessionCookieHeader(null, true), /^bb_cabinet=; .*Max-Age=0/);
});

test('relace z požadavku: Bearer, cookie, obojí, cizí cookie, neplatné', () => {
  const a = jwt.signClientSession({ clientDocId: 'c1', email: 'a@b.cz' });
  const b = jwt.signClientSession({ clientDocId: 'c2', email: 'x@b.cz' });
  const ctx = (authorization, cookie) => ({ request: { header: { authorization, cookie } } });
  assert.equal(jwt.clientSessionFromCtx(ctx()), null);
  assert.equal(jwt.clientSessionFromCtx(ctx('Bearer nesmysl', 'bb_cabinet=nesmysl')), null);
  assert.deepEqual(
    (({ session, via, hasCookie }) => [session.clientDocId, via, hasCookie])(jwt.clientSessionFromCtx(ctx(`Bearer ${a}`))),
    ['c1', 'bearer', false],
  );
  assert.deepEqual(
    (({ session, via, hasCookie }) => [session.clientDocId, via, hasCookie])(
      jwt.clientSessionFromCtx(ctx(undefined, `_ga=1; bb_cabinet=${a}; other=2`)),
    ),
    ['c1', 'cookie', true],
  );
  // obojí stejné klientky → Bearer, cookie už je
  assert.equal(jwt.clientSessionFromCtx(ctx(`Bearer ${a}`, `bb_cabinet=${a}`)).hasCookie, true);
  // Bearer jedné, cookie druhé → platí Bearer a cookie se má přepsat
  const mixed = jwt.clientSessionFromCtx(ctx(`Bearer ${a}`, `bb_cabinet=${b}`));
  assert.deepEqual([mixed.session.clientDocId, mixed.hasCookie], ['c1', false]);
  // neplatný Bearer (localStorage po expiraci) cookie nezruší
  assert.equal(jwt.clientSessionFromCtx(ctx('Bearer nesmysl', `bb_cabinet=${b}`)).session.clientDocId, 'c2');
  // podobně pojmenovaná cookie se nebere
  assert.equal(jwt.clientSessionFromCtx(ctx(undefined, `xbb_cabinet=${a}`)), null);
});

// ── service ──

test('login pošle kód i odkaz; kód přihlásí a token je pak spotřebovaný', async () => {
  const db = makeStrapi();
  await service.login('Jana@Example.com ');
  assert.equal(db.mails.length, 1);
  const { code, url } = db.mails[0];
  assert.match(code, /^\d{6}$/);
  assert.match(url, /\/cabinet\/verify\?token=/);
  assert.ok(!JSON.stringify(db.tokens).includes(code), 'kód se neukládá otevřeně');

  const res = await service.verifyCode(' JANA@example.com', `${code.slice(0, 3)} ${code.slice(3)}`);
  assert.equal(res.client.documentId, 'c1');
  assert.equal(jwt.verifyClientSession(res.jwt).clientDocId, 'c1');
  assert.ok(db.tokens[0].usedAt);
  // podruhé už ne — ani kódem, ani odkazem
  await assert.rejects(service.verifyCode('jana@example.com', code), { code: 'code_expired' });
  await assert.rejects(service.verify(new URL(url).searchParams.get('token')), { code: 'token_invalid' });
});

test('odkaz funguje dál a spotřebuje i kód', async () => {
  const db = makeStrapi();
  await service.login('jana@example.com');
  const { code, url } = db.mails[0];
  const res = await service.verify(new URL(url).searchParams.get('token'));
  assert.equal(res.client.documentId, 'c1');
  await assert.rejects(service.verifyCode('jana@example.com', code), { code: 'code_expired' });
});

test('špatný kód: 5 pokusů, pak je kód mrtvý (i ten správný), odkaz žije', async () => {
  const db = makeStrapi();
  await service.login('jana@example.com');
  const { code, url } = db.mails[0];
  const wrong = code === '000000' ? '111111' : '000000';
  for (let i = 0; i < 4; i++) {
    await assert.rejects(service.verifyCode('jana@example.com', wrong), { status: 400, code: 'code_invalid' });
  }
  await assert.rejects(service.verifyCode('jana@example.com', wrong), { status: 410, code: 'code_expired' });
  await assert.rejects(service.verifyCode('jana@example.com', code), { code: 'code_expired' });
  assert.equal(db.tokens[0].usedAt, undefined);
  assert.equal((await service.verify(new URL(url).searchParams.get('token'))).client.documentId, 'c1');
});

test('kód cizího e-mailu, prošlý kód, nesmysl', async () => {
  const db = makeStrapi();
  db.clients.push({ documentId: 'c2', name: 'Eva', email: 'eva@example.com' });
  await service.login('jana@example.com');
  await service.login('eva@example.com');
  const janaCode = db.mails[0].code;
  if (janaCode !== db.mails[1].code) {
    await assert.rejects(service.verifyCode('eva@example.com', janaCode), { code: 'code_invalid' });
  }
  db.tokens[0].expiresAt = new Date(Date.now() - 1000).toISOString();
  await assert.rejects(service.verifyCode('jana@example.com', janaCode), { code: 'code_expired' });
  await assert.rejects(service.verifyCode('jana@example.com', '12345'), { status: 400, code: 'code_invalid' });
  await assert.rejects(service.verifyCode('neni-email', '123456'), { status: 400, code: 'code_invalid' });
  await assert.rejects(service.verifyCode('nikdo@example.com', '123456'), { code: 'code_expired' });
});

test('„Poslat znovu“: platí kód z obou e-mailů', async () => {
  const db = makeStrapi();
  await service.login('jana@example.com');
  await service.login('jana@example.com');
  const first = db.mails[0].code;
  assert.equal((await service.verifyCode('jana@example.com', first)).client.documentId, 'c1');
});

test('starý token bez kódu (vydaný před s343) kódem otevřít nejde', async () => {
  const db = makeStrapi();
  db.tokens.push({ documentId: 'old', seq: 0, email: 'jana@example.com', tokenHash: 'x', expiresAt: new Date(Date.now() + 60000).toISOString(), client: { documentId: 'c1' } });
  await assert.rejects(service.verifyCode('jana@example.com', '123456'), { code: 'code_expired' });
});

// ── controller: cookie ──

test('vstup kódem i odkazem nastaví cookie; chyba ne', async () => {
  const db = makeStrapi();
  await service.login('jana@example.com');
  const bad = makeCtx({ body: { email: 'jana@example.com', code: 'xxxxxx' } });
  await controller.loginCode(bad);
  assert.equal(bad.status, 400);
  assert.deepEqual(bad.setCookies, []);

  const ok = makeCtx({ body: { email: 'jana@example.com', code: db.mails[0].code } });
  await controller.loginCode(ok);
  assert.equal(ok.status, 200);
  assert.equal(ok.setCookies.length, 1);
  assert.ok(ok.setCookies[0].startsWith(`bb_cabinet=${ok.body.jwt}; `));

  await service.login('jana@example.com');
  const link = makeCtx({ query: { token: new URL(db.mails[1].url).searchParams.get('token') } });
  await controller.verify(link);
  assert.ok(link.setCookies[0].startsWith(`bb_cabinet=${link.body.jwt}; `));
});

test('/me: jen cookie → 200 bez tokenu v odpovědi; jen Bearer → cookie se doplní; bez ničeho 401', async () => {
  makeStrapi();
  const token = jwt.signClientSession({ clientDocId: 'c1', email: 'jana@example.com' });

  const byCookie = makeCtx({ header: { cookie: `bb_cabinet=${token}` } });
  await controller.me(byCookie);
  assert.equal(byCookie.body.name, 'Jana');
  assert.equal(byCookie.body.renewedJwt, undefined);
  assert.deepEqual(byCookie.setCookies, []);

  const byBearer = makeCtx({ header: { authorization: `Bearer ${token}` } });
  await controller.me(byBearer);
  assert.equal(byBearer.body.name, 'Jana');
  assert.equal(byBearer.setCookies.length, 1);
  const migrated = byBearer.setCookies[0].split(';')[0].split('=')[1];
  assert.equal(jwt.verifyClientSession(migrated).clientDocId, 'c1');

  const none = makeCtx();
  await controller.me(none);
  assert.equal(none.status, 401);

  const soft = makeCtx({ query: { soft: '1' } });
  await controller.me(soft);
  assert.deepEqual([soft.status, soft.body], [200, { anonymous: true }]);

  const softIn = makeCtx({ query: { soft: '1' }, header: { cookie: `bb_cabinet=${token}` } });
  await controller.me(softIn);
  assert.equal(softIn.body.name, 'Jana');
});

test('/me: token starší 7 dní → nová cookie; token do JS jen při Bearer', async () => {
  makeStrapi();
  const realNow = Date.now;
  Date.now = () => realNow() - 8 * 24 * 3600 * 1000;
  const old = jwt.signClientSession({ clientDocId: 'c1', email: 'jana@example.com' });
  Date.now = realNow;

  const byCookie = makeCtx({ header: { cookie: `bb_cabinet=${old}` } });
  await controller.me(byCookie);
  assert.equal(byCookie.setCookies.length, 1);
  assert.equal(byCookie.body.renewedJwt, undefined);

  const byBearer = makeCtx({ header: { authorization: `Bearer ${old}`, cookie: `bb_cabinet=${old}` } });
  await controller.me(byBearer);
  assert.ok(byBearer.body.renewedJwt);
  assert.ok(byBearer.setCookies[0].startsWith(`bb_cabinet=${byBearer.body.renewedJwt}; `));
});

test('logout smaže cookie', async () => {
  makeStrapi();
  const ctx = makeCtx();
  await controller.logout(ctx);
  assert.deepEqual(ctx.body, { ok: true });
  assert.match(ctx.setCookies[0], /^bb_cabinet=; .*Max-Age=0/);
});

test('e-mail: kód v předmětu i v těle, odkaz zůstává', () => {
  const src = read('src/api/booking-engine/services/booking-notify.ts');
  const body = src.slice(src.indexOf('buildCabinetLogin(email, url, code) {'), src.indexOf('async sendCabinetLogin'));
  assert.ok(body.includes('${code} je váš kód pro přihlášení'));
  assert.ok(body.includes('${esc(code)}'));
  assert.ok(body.includes('ctaUrl: url'));
});
