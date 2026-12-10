// Adresa návštěvníka pro limity (s334, utils/client-ip.ts): X-Real-IP od nginx
// jen přes loopback, X-Forwarded-For se ignoruje.
// Spuštění: cd strapi && node --test tests/client-ip.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const root = path.resolve(import.meta.dirname, '..');
const src = fs.readFileSync(path.join(root, 'src/utils/client-ip.ts'), 'utf8');
const js = ts.transpileModule(src, {
  compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { clientIp } = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'));

const ctx = (peer, header = {}) => ({ req: { socket: { remoteAddress: peer } }, request: { ip: peer, header } });

test('přes nginx (loopback): bere X-Real-IP', () => {
  assert.equal(clientIp(ctx('127.0.0.1', { 'x-real-ip': '81.2.3.4' })), '81.2.3.4');
  assert.equal(clientIp(ctx('::ffff:127.0.0.1', { 'x-real-ip': ' 2a00:1028::1 ' })), '2a00:1028::1');
  assert.equal(clientIp(ctx('::1', { 'x-real-ip': '81.2.3.4' })), '81.2.3.4');
});

test('dva návštěvníci přes nginx = dvě různé adresy (dřív oba 127.0.0.1)', () => {
  assert.notEqual(
    clientIp(ctx('127.0.0.1', { 'x-real-ip': '81.2.3.4' })),
    clientIp(ctx('127.0.0.1', { 'x-real-ip': '90.5.6.7' })),
  );
});

test('X-Forwarded-For se ignoruje (návštěvník si ho napíše sám)', () => {
  assert.equal(clientIp(ctx('127.0.0.1', { 'x-real-ip': '81.2.3.4', 'x-forwarded-for': '1.1.1.1, 81.2.3.4' })), '81.2.3.4');
  assert.equal(clientIp(ctx('127.0.0.1', { 'x-forwarded-for': '1.1.1.1' })), '127.0.0.1');
});

test('přímé spojení mimo loopback: X-Real-IP se nevěří', () => {
  assert.equal(clientIp(ctx('81.2.3.4', { 'x-real-ip': '9.9.9.9' })), '81.2.3.4');
});

test('bez hlavičky (lokální volání, dev) a bez ničeho', () => {
  assert.equal(clientIp(ctx('127.0.0.1')), '127.0.0.1');
  assert.equal(clientIp({ request: { header: {} } }), 'unknown');
});
