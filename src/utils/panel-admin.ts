/**
 * Вход в панель Strapi с ролью Super Admin — для маршрутов, которые мы вешаем мимо роутера
 * панели (копия базы, src/index.ts). Проверка та же, что в стратегии `admin` самой Strapi:
 * подпись access-токена, живая сессия, активный пользователь. Токены нашей админки и
 * API-токены сюда не подходят. Возвращает HTTP-статус отказа или null, если пускаем.
 */
const SUPER_ADMIN = 'strapi-super-admin'

export async function denySuperAdmin(strapi: any, authorization: unknown): Promise<401 | 403 | null> {
  if (typeof authorization !== 'string') return 401
  const parts = authorization.trim().split(/\s+/)
  if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer') return 401

  try {
    const sessions = strapi.sessionManager?.('admin')
    if (!sessions) return 401
    const token = sessions.validateAccessToken(parts[1])
    if (!token?.isValid) return 401
    if (!(await sessions.isSessionActive(token.payload.sessionId))) return 401

    const user = await strapi.db.query('admin::user').findOne({
      where: { id: token.payload.userId },
      populate: ['roles'],
    })
    if (!user || user.isActive !== true || user.blocked === true) return 401
    return user.roles?.some((r: any) => r.code === SUPER_ADMIN) ? null : 403
  } catch (e: any) {
    strapi.log?.error?.(`[backup] ověření přihlášení selhalo: ${e?.message}`)
    return 401
  }
}
