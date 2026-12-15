/**
 * Lightweight HS256 JWT for the client cabinet auth flow (magic-link login).
 *
 * Копия admin-jwt.ts (node:crypto, timing-safe), но секрет = ТОЛЬКО env
 * CLIENT_JWT_SECRET — БЕЗ фолбэка на APP_KEYS, чтобы клиентские и админские
 * токены жили в разных ключевых пространствах. Нет env → кабинет выключен
 * (cabinetEnabled() = false, ручки отвечают 503) — деплой безопасен до настройки.
 */
import crypto from 'crypto'

export interface ClientSession {
  clientDocId: string
  email: string
}

export interface VerifiedClientSession extends ClientSession {
  iat: number
  exp: number
}

// Скользящая сессия (решение владельца К2): TTL 30 дней, визит в кабинет продлевает
// срок (/me переподписывает токен старше 7 дней) → пока клиентка заходит хотя бы
// раз в месяц, magic-link письмо ей больше не нужно.
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30 // 30 дней
const RENEW_AFTER_SECONDS = 60 * 60 * 24 * 7 // токен старше 7 дней → переподписать

const getSecret = (): string | null => {
  const secret = process.env.CLIENT_JWT_SECRET
  return secret && secret.length > 0 ? secret : null
}

/** Кабинет включён только при заданном CLIENT_JWT_SECRET. */
export const cabinetEnabled = (): boolean => getSecret() !== null

const b64url = (input: Buffer | string): string => Buffer.from(input).toString('base64url')

export const signClientSession = (payload: ClientSession): string => {
  const secret = getSecret()
  if (!secret) throw new Error('CLIENT_JWT_SECRET is not set')
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const now = Math.floor(Date.now() / 1000)
  const body = b64url(JSON.stringify({ ...payload, iat: now, exp: now + SESSION_TTL_SECONDS }))
  const data = `${header}.${body}`
  const sig = crypto.createHmac('sha256', secret).update(data).digest('base64url')
  return `${data}.${sig}`
}

export const verifyClientSession = (token: string | null | undefined): VerifiedClientSession | null => {
  const secret = getSecret()
  if (!secret) return null
  if (!token || typeof token !== 'string') return null
  const parts = token.split('.')
  if (parts.length !== 3) return null
  const [header, body, sig] = parts
  const data = `${header}.${body}`
  const expected = crypto.createHmac('sha256', secret).update(data).digest('base64url')

  // Timing-safe signature compare (lengths must match before timingSafeEqual).
  const sigBuf = Buffer.from(sig)
  const expBuf = Buffer.from(expected)
  if (sigBuf.length !== expBuf.length) return null
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null

  try {
    const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
    if (typeof decoded.exp !== 'number' || decoded.exp < Math.floor(Date.now() / 1000)) return null
    if (typeof decoded.clientDocId !== 'string' || !decoded.clientDocId) return null
    return decoded as VerifiedClientSession
  } catch {
    return null
  }
}

/** Скользящее продление: пора ли переподписать валидный токен свежим exp. */
export const shouldRenewSession = (session: VerifiedClientSession): boolean =>
  typeof session.iat === 'number' &&
  Math.floor(Date.now() / 1000) - session.iat > RENEW_AFTER_SECONDS

/** Pull the Bearer token out of a Koa/Strapi request context. */
export const clientTokenFromCtx = (ctx: any): string | null => {
  const auth: unknown = ctx?.request?.header?.authorization ?? ctx?.request?.headers?.authorization
  if (!auth || typeof auth !== 'string') return null
  const m = auth.match(/^Bearer\s+(.+)$/i)
  return m ? m[1].trim() : null
}

// ── s343: сессия в серверной cookie + код из 6 цифр ──
//
// Зачем cookie: сессия жила только в localStorage сайта, а Safari стирает его через
// 7 дней без захода — клиентка приходит раз в 3–4 недели и каждый раз входила заново.
// Cookie ставит сервер (HttpOnly, только на strapi.barbitch.cz, Path=/api/cabinet):
// такие Safari не трогает. Bearer из localStorage остаётся (старые сессии, запасной путь).
// SameSite=Lax: чужой сайт cookie не пошлёт (CORS у Strapi отвечает любому Origin).

export const SESSION_COOKIE = 'bb_cabinet'
const COOKIE_PATH = '/api/cabinet'

/** Заголовок Set-Cookie: jwt → поставить на 30 дней, null → стереть. */
export const sessionCookieHeader = (
  jwt: string | null,
  secure: boolean = process.env.NODE_ENV === 'production',
): string => {
  const parts = [
    `${SESSION_COOKIE}=${jwt || ''}`,
    `Path=${COOKIE_PATH}`,
    `Max-Age=${jwt ? SESSION_TTL_SECONDS : 0}`,
    'HttpOnly',
    'SameSite=Lax',
  ]
  if (secure) parts.push('Secure')
  return parts.join('; ')
}

/** Значение cookie сессии из запроса (null — нет). */
export const clientCookieFromCtx = (ctx: any): string | null => {
  const raw: unknown = ctx?.request?.header?.cookie ?? ctx?.request?.headers?.cookie
  if (!raw || typeof raw !== 'string') return null
  for (const part of raw.split(';')) {
    const eq = part.indexOf('=')
    if (eq < 0) continue
    if (part.slice(0, eq).trim() === SESSION_COOKIE) return part.slice(eq + 1).trim() || null
  }
  return null
}

export interface ResolvedClientSession {
  session: VerifiedClientSession
  via: 'bearer' | 'cookie'
  /** в запросе уже есть рабочая cookie (ставить заново не нужно) */
  hasCookie: boolean
}

/** Сессия клиентки: сначала Bearer (явный), иначе cookie. Битый Bearer cookie не отменяет. */
export const clientSessionFromCtx = (ctx: any): ResolvedClientSession | null => {
  const cookieSession = verifyClientSession(clientCookieFromCtx(ctx))
  const bearerSession = verifyClientSession(clientTokenFromCtx(ctx))
  if (bearerSession) {
    return {
      session: bearerSession,
      via: 'bearer',
      hasCookie: Boolean(cookieSession && cookieSession.clientDocId === bearerSession.clientDocId),
    }
  }
  if (cookieSession) return { session: cookieSession, via: 'cookie', hasCookie: true }
  return null
}

export const LOGIN_CODE_MAX_ATTEMPTS = 5

/** Код входа: 6 цифр, с ведущими нулями. */
export const newLoginCode = (): string => String(crypto.randomInt(0, 1_000_000)).padStart(6, '0')

/** Что ввела клиентка → 6 цифр (пробелы и дефисы из письма не мешают) или null. */
export const normalizeLoginCode = (raw: unknown): string | null => {
  const digits = String(raw ?? '').replace(/[\s-]/g, '')
  return /^\d{6}$/.test(digits) ? digits : null
}

/** Хэш кода для БД: привязан к e-mail и к секрету кабинета (сам код нигде не хранится). */
export const loginCodeHash = (email: string, code: string): string => {
  const secret = getSecret()
  if (!secret) throw new Error('CLIENT_JWT_SECRET is not set')
  return crypto.createHmac('sha256', secret).update(`login-code:${email}:${code}`).digest('hex')
}

/** Сравнение хэшей без утечки по времени. */
export const sameHash = (a: string | null | undefined, b: string | null | undefined): boolean => {
  if (!a || !b) return false
  const ab = Buffer.from(a)
  const bb = Buffer.from(b)
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb)
}
