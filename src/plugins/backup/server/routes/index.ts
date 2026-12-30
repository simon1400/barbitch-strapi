// Маршрутов у плагина нет: `/backup/download` и `/backup/restore` обслуживает src/index.ts
// с проверкой входа Super Admin. Здесь был `/download` с `auth: false` — отдавал базу без входа.
export default {
  type: 'admin',
  routes: [],
};
