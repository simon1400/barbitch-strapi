// @ts-nocheck
// Контроллер личного кабинета клиента. Роуты auth:false (Strapi-стратегии наш
// HS256-токен не знают — паттерн booking-engine s78/s101), защита = rate-limit
// middleware + ручная проверка client-jwt здесь. Ответы — плоский ctx.body
// (клиентский axios будет без интерсептора-разворота, паттерн engine.ts s101).

import {
  clientSessionFromCtx,
  sessionCookieHeader,
  shouldRenewSession,
  signClientSession,
} from '../../../utils/client-jwt';
import { CabinetError } from '../services/client-cabinet';

const svc = () => strapi.service('api::client-cabinet.client-cabinet');

const handle = async (ctx, fn) => {
  try {
    ctx.body = await fn();
  } catch (e) {
    // CabinetError + EngineError движка (duck-type: оба несут числовой status
    // и строковый code — too_late/slot_taken/reschedule_limit/... из manage-ядра).
    if (e instanceof CabinetError || (typeof e?.status === 'number' && typeof e?.code === 'string')) {
      ctx.status = e.status;
      ctx.body = { error: { status: e.status, code: e.code, message: e.message } };
      return;
    }
    strapi.log.error('client-cabinet error:', e);
    ctx.status = 500;
    ctx.body = { error: { status: 500, code: 'internal', message: 'Internal error' } };
  }
};

// JWT-гейт: 503 без CLIENT_JWT_SECRET (кабинет выключен), 401 без/с битым токеном.
const requireClient = (ctx) => {
  try {
    svc().assertEnabled();
  } catch (e) {
    ctx.status = e.status || 503;
    ctx.body = { error: { status: e.status || 503, code: e.code || 'cabinet_disabled', message: e.message } };
    return null;
  }
  // s343: Bearer (localStorage) nebo cookie `bb_cabinet` — viz utils/client-jwt.ts
  const resolved = clientSessionFromCtx(ctx);
  if (!resolved) {
    ctx.status = 401;
    ctx.body = { error: { status: 401, code: 'unauthorized', message: 'Vyžadováno přihlášení' } };
    return null;
  }
  return resolved.session;
};

// s343: cookie сессии. Через ctx.append, не ctx.cookies.set — Strapi за nginx без `proxy`
// считает соединение незащищённым, и koa отказался бы ставить Secure-cookie.
const setSessionCookie = (ctx, jwt) => ctx.append('Set-Cookie', sessionCookieHeader(jwt));

// Вход (ссылка или код): успешный ответ с jwt → та же сессия ещё и в cookie
const loginResponse = async (ctx, fn) => {
  await handle(ctx, fn);
  if (ctx.body?.jwt) setSessionCookie(ctx, ctx.body.jwt);
};

export default {
  // POST /api/cabinet/login {email} — magic-link письмо; ответ ВСЕГДА {ok:true}
  async login(ctx) {
    await handle(ctx, () => svc().login(ctx.request.body?.email));
  },

  // GET /api/cabinet/login/verify?token= — погашение токена → {jwt, client}
  async verify(ctx) {
    await loginResponse(ctx, () => svc().verify(ctx.query.token));
  },

  // POST /api/cabinet/login/code {email, code} — код из 6 цифр из того же письма → {jwt, client}
  async loginCode(ctx) {
    await loginResponse(ctx, () => svc().verifyCode(ctx.request.body?.email, ctx.request.body?.code));
  },

  // POST /api/cabinet/logout — стереть cookie сессии (localStorage чистит сайт сам)
  async logout(ctx) {
    setSessionCookie(ctx, null);
    ctx.body = { ok: true };
  },

  // GET /api/cabinet/me (JWT). Скользящее продление сессии: токен старше 7 дней →
  // в ответ добавляется renewedJwt со свежим exp (клиент кладёт его в localStorage).
  // s343: `?soft=1` — без входа отвечает 200 {anonymous:true} вместо 401 (форма брони
  // спрашивает «не вошла ли клиентка» у каждого посетителя; старый сервер ответит 401).
  // Cookie: продлевается вместе с токеном; сессии, пришедшей только Bearer-ом
  // (вход до s343), cookie ставится здесь же.
  async me(ctx) {
    if (ctx.query?.soft && !clientSessionFromCtx(ctx)) {
      ctx.body = { anonymous: true };
      return;
    }
    const session = requireClient(ctx);
    if (!session) return;
    const { via, hasCookie } = clientSessionFromCtx(ctx);
    await handle(ctx, async () => {
      const me = await svc().me(session);
      if (shouldRenewSession(session)) {
        const renewedJwt = signClientSession({ clientDocId: session.clientDocId, email: session.email });
        setSessionCookie(ctx, renewedJwt);
        // в JS токен отдаём только тому, у кого он там уже есть
        return via === 'bearer' ? { ...me, renewedJwt } : me;
      }
      if (!hasCookie) {
        setSessionCookie(ctx, signClientSession({ clientDocId: session.clientDocId, email: session.email }));
      }
      return me;
    });
  },

  // PATCH /api/cabinet/me (JWT) {name?, phone?, birthday?, emailOptOut?, marketingConsent? (starý web)}
  async patchMe(ctx) {
    const session = requireClient(ctx);
    if (!session) return;
    await handle(ctx, () => svc().patchMe(session, ctx.request.body || {}));
  },

  // GET /api/cabinet/bookings (JWT) → {upcoming, history}
  async bookings(ctx) {
    const session = requireClient(ctx);
    if (!session) return;
    await handle(ctx, () => svc().bookings(session));
  },

  // POST /api/cabinet/bookings/:id/cancel (JWT) — отмена своей брони (анти-BOLA 404)
  // body { reason? } — необязательная причина отмены (→ comment брони + Telegram)
  async cancelBooking(ctx) {
    const session = requireClient(ctx);
    if (!session) return;
    await handle(ctx, () => svc().cancelBooking(session, ctx.params.id, ctx.request.body?.reason));
  },

  // GET /api/cabinet/bookings/:id/availability?from&to (JWT) — слоты для переноса
  async bookingAvailability(ctx) {
    const session = requireClient(ctx);
    if (!session) return;
    await handle(ctx, () =>
      svc().bookingAvailability(session, ctx.params.id, ctx.query.from, ctx.query.to)
    );
  },

  // POST /api/cabinet/bookings/:id/reschedule {date,time} (JWT) — перенос своей брони
  async rescheduleBooking(ctx) {
    const session = requireClient(ctx);
    if (!session) return;
    await handle(ctx, () => svc().rescheduleBooking(session, ctx.params.id, ctx.request.body || {}));
  },

  // GET /api/cabinet/loyalty (JWT) — цифровая bitchcard: баланс/наклейки/трек/транзакции
  async loyalty(ctx) {
    const session = requireClient(ctx);
    if (!session) return;
    await handle(ctx, () => svc().loyalty(session));
  },

  // POST /api/cabinet/bookings/:id/redemption {code} (JWT) — уплатнить свою
  // награду bitchcard на свою бронь (скидка на totalPrice, redemption → used)
  async applyRedemption(ctx) {
    const session = requireClient(ctx);
    if (!session) return;
    await handle(ctx, () =>
      svc().applyRedemption(session, ctx.params.id, ctx.request.body?.code)
    );
  },

  // DELETE /api/cabinet/bookings/:id/redemption (JWT) — снять применённую скидку
  // со своей активной брони (награда возвращается в трек, цена восстанавливается)
  async releaseRedemption(ctx) {
    const session = requireClient(ctx);
    if (!session) return;
    await handle(ctx, () => svc().releaseRedemption(session, ctx.params.id));
  },
};
