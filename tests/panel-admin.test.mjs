// Доступ к копии базы (/backup/*): только живой вход Super Admin в панель Strapi.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const ts = require('typescript')
const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8')
const js = ts.transpileModule(read('../src/utils/panel-admin.ts'), { compilerOptions: { module: 'commonjs', target: 'es2020' } }).outputText
const mod = { exports: {} }
new Function('module', 'exports', 'require', js)(mod, mod.exports, require)
const { denySuperAdmin } = mod.exports

const strapi = ({ active = true, user = { isActive: true, roles: [{ code: 'strapi-super-admin' }] } } = {}) => ({
  sessionManager: () => ({
    validateAccessToken: (t) => (t === 'good' ? { isValid: true, payload: { userId: '1', sessionId: 's' } } : { isValid: false }),
    isSessionActive: async () => active,
  }),
  db: { query: () => ({ findOne: async () => user }) },
})

test('без входа и с чужим токеном — 401', async () => {
  for (const h of [undefined, '', 'Bearer', 'Bearer ', 'Bearer x', 'Bearer null', 'Basic good', 'good', 'Bearer good x'])
    assert.equal(await denySuperAdmin(strapi(), h), 401, String(h))
})
test('Super Admin проходит, другая роль — 403', async () => {
  assert.equal(await denySuperAdmin(strapi(), 'Bearer good'), null)
  assert.equal(await denySuperAdmin(strapi({ user: { isActive: true, roles: [{ code: 'strapi-editor' }] } }), 'Bearer good'), 403)
})
test('закрытая сессия, выключенный пользователь, сбой проверки — 401', async () => {
  assert.equal(await denySuperAdmin(strapi({ active: false }), 'Bearer good'), 401)
  assert.equal(await denySuperAdmin(strapi({ user: { isActive: false, roles: [{ code: 'strapi-super-admin' }] } }), 'Bearer good'), 401)
  assert.equal(await denySuperAdmin(strapi({ user: null }), 'Bearer good'), 401)
  assert.equal(await denySuperAdmin({}, 'Bearer good'), 401)
})
test('оба маршрута копии базы проверяют вход, у плагина открытых маршрутов нет', () => {
  const index = read('../src/index.ts')
  assert.equal(index.match(/await denySuperAdmin\(strapi, /g)?.length, 2)
  assert.ok(!index.includes("startsWith('Bearer ')"))
  assert.match(read('../src/plugins/backup/server/routes/index.ts'), /routes: \[\]/)
})
