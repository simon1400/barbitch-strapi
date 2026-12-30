// @ts-nocheck
// Контроллер движка бронирования. Публичные ручки — auth:false + rate-limit
// (global::rate-limit-engine); админские — ручная проверка admin-jwt (паттерн s78:
// Strapi-стратегии наш HS256-токен не знают, роуты остаются auth:false).

import { isManagementRole, sessionFromCtx } from '../../../utils/admin-jwt';
import { findSessionPersonal } from '../../../utils/staff-identity';
import { EngineError } from '../services/booking-engine';
import { clientIp } from '../../../utils/client-ip';

const svc = () => strapi.service('api::booking-engine.booking-engine');

const handle = async (ctx, fn) => {
  try {
    ctx.body = await fn();
  } catch (e) {
    // EngineError + LoyaltyError (duck-type: оба несут числовой status и строковый
    // code — redemption_unavailable/loyalty_disabled/... из сервиса лояльности)
    if (e instanceof EngineError || (typeof e?.status === 'number' && typeof e?.code === 'string')) {
      ctx.status = e.status;
      ctx.body = { error: { status: e.status, code: e.code, message: e.message } };
      // карточка сотрудника (s224): 409 future_bookings несёт список броней
      if (e.details) ctx.body.error.details = e.details;
      return;
    }
    strapi.log.error('booking-engine error:', e);
    ctx.status = 500;
    ctx.body = { error: { status: 500, code: 'internal', message: 'Internal error' } };
  }
};

const requireAdmin = (ctx) => {
  const session = sessionFromCtx(ctx);
  if (!session || !['owner', 'manager', 'administrator'].includes(session.role)) {
    ctx.status = 401;
    ctx.body = { error: { status: 401, code: 'unauthorized', message: 'Vyžadováno přihlášení administrátora' } };
    return null;
  }
  return session;
};

// только руководство (владелец + управляющая, s213) — подтверждение блоков, отчёты
const requireManagement = (ctx) => {
  const session = sessionFromCtx(ctx);
  if (!session || !isManagementRole(session.role)) {
    ctx.status = 401;
    ctx.body = { error: { status: 401, code: 'owner_only', message: 'Tuto akci může provést jen vedení salonu' } };
    return null;
  }
  return session;
};

// только владелец (s236): одобрение и отклонение запросов управляющей по затратам
const requireOwner = (ctx) => {
  const session = sessionFromCtx(ctx);
  if (!session || session.role !== 'owner') {
    ctx.status = 401;
    ctx.body = { error: { status: 401, code: 'owner_only', message: 'Tuto akci může provést jen majitel' } };
    return null;
  }
  return session;
};

// любой залогиненный сотрудник (owner/administrator/master) — для push-подписки
const requireStaff = (ctx) => {
  const session = sessionFromCtx(ctx);
  if (!session) {
    ctx.status = 401;
    ctx.body = { error: { status: 401, code: 'unauthorized', message: 'Vyžadováno přihlášení' } };
    return null;
  }
  return session;
};

const pushSvc = () => strapi.service('api::booking-engine.push-notify');
const visitCloseSvc = () => strapi.service('api::booking-engine.visit-close');
const analyticsSvc = () => strapi.service('api::booking-engine.admin-analytics');
const upsellSvc = () => strapi.service('api::booking-engine.upsell');
const correctionsSvc = () => strapi.service('api::booking-engine.corrections');
const timeOffsSvc = () => strapi.service('api::booking-engine.time-offs');
const shiftsSvc = () => strapi.service('api::booking-engine.shifts');
const scheduleSvc = () => strapi.service('api::booking-engine.master-schedule');
const birthdaysSvc = () => strapi.service('api::booking-engine.birthdays');
const staffSvc = () => strapi.service('api::booking-engine.staff');
const myMonthSvc = () => strapi.service('api::booking-engine.my-month');
const costsSvc = () => strapi.service('api::booking-engine.costs');
const reportsSvc = () => strapi.service('api::booking-engine.work-reports');
const shiftLogSvc = () => strapi.service('api::booking-engine.shift-close-log');
const tasksSvc = () => strapi.service('api::booking-engine.owner-tasks');
const stockSvc = () => strapi.service('api::booking-engine.stock');
const stockOrdersSvc = () => strapi.service('api::booking-engine.stock-orders');
const smenaSvc = () => strapi.service('api::booking-engine.smena');
const homeSvc = () => strapi.service('api::booking-engine.home');
const firmInquiriesSvc = () => strapi.service('api::booking-engine.firm-inquiries');
const voucherPaymentsSvc = () => strapi.service('api::booking-engine.voucher-payments');
const adEconomicsSvc = () => strapi.service('api::booking-engine.ad-economics');
const eetSvc = () => strapi.service('api::booking-engine.eet');
const voucherFulfillmentSvc = () => strapi.service('api::booking-engine.voucher-fulfillment');

// personal.documentId сотрудника сессии: по связи учётки, без связи — по имени (s229, §5а.1)
const resolveSessionPersonalDocId = async (session) =>
  (await findSessionPersonal(strapi, session))?.documentId || null;

const eetDate = (ctx) => {
  const date = String(ctx.query.date || '');
  if (/^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date))) return date;
  ctx.status = 400;
  ctx.body = { error: { status: 400, code: 'bad_date', message: 'Neplatné datum' } };
  return null;
};

const parseModifiers = (raw) => {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  return String(raw)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
};

export default {
  // GET /api/engine/services — публичный каталог для сайта (/book), сгруппирован по категориям
  // s274: POST /api/engine/firm-inquiries — poptávka firemních voucherů (multipart, logo nepovinné)
  async firmInquirySubmit(ctx) {
    const ip = clientIp(ctx);
    await handle(ctx, () => firmInquiriesSvc().submit({ body: ctx.request.body, files: ctx.request.files, ip }));
  },

  // s275: POST /api/engine/vouchers/checkout — objednávka voucheru → adresa platební brány Comgate
  async voucherCheckout(ctx) {
    const ip = clientIp(ctx);
    ctx.set('Cache-Control', 'no-store');
    await handle(ctx, () => voucherPaymentsSvc().checkout({ body: ctx.request.body, ip, userAgent: ctx.request.header['user-agent'] }));
  },

  // s275: GET /api/engine/vouchers/checkout/:token — stav platby pro stránku „Děkujeme“
  async voucherCheckoutStatus(ctx) {
    ctx.set('Cache-Control', 'no-store');
    await handle(ctx, () => voucherPaymentsSvc().checkoutStatus({ token: ctx.params.token }));
  },

  // s275: POST /api/engine/payments/comgate/notify — push Comgate; odpověď 2xx „OK“, jinak opakuje
  async comgateNotify(ctx) {
    await handle(ctx, () => voucherPaymentsSvc().notify({ body: ctx.request.body }));
    if (ctx.status === 200) ctx.type = 'text/plain';
  },

  // s275: GET /api/engine/admin/voucher-payments?days= — platby voucherů kartou (vedení)
  async adminVoucherPayments(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    ctx.set('Cache-Control', 'no-store');
    await handle(ctx, () => voucherPaymentsSvc().adminList({ days: ctx.query.days }));
  },

  // s328: GET /api/engine/admin/vouchers/salon/catalog — co lze prodat v salonu (jako web)
  async adminSalonVoucherCatalog(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    ctx.set('Cache-Control', 'no-store');
    await handle(ctx, () => voucherPaymentsSvc().salonCatalog());
  },

  // s328: POST /api/engine/admin/vouchers/salon — voucher zaplacený v salonu → e-mail s PDF
  async adminSalonVoucherSale(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    await handle(ctx, () => voucherPaymentsSvc().salonSale({ session, body: ctx.request.body }));
  },

  // s275: POST /api/engine/admin/voucher-payments/:id/refund — vrátit peníze (jen majitel)
  async adminVoucherPaymentRefund(ctx) {
    const session = requireOwner(ctx);
    if (!session) return;
    await handle(ctx, () =>
      voucherPaymentsSvc().refund({ session, id: ctx.params.id, expectAmount: ctx.request.body?.expectAmount ?? null })
    );
  },

  // s329: GET /api/engine/admin/vouchers/paper — fronta tištěných voucherů (vedení + administrátor)
  async adminPaperVouchers(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    ctx.set('Cache-Control', 'no-store');
    await handle(ctx, () => voucherFulfillmentSvc().list());
  },

  // s329: POST /api/engine/admin/vouchers/paper/:id/:action {trackingNumber?} — printed|ready|shipped|done
  async adminPaperVoucherAction(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    await handle(ctx, () =>
      voucherFulfillmentSvc().action({ session, id: ctx.params.id, action: ctx.params.action, body: ctx.request.body })
    );
  },

  // s329: POST /api/engine/admin/vouchers/paper/:id/mail {kind: paid|ready|shipped, trackingNumber?} — „Poslat znovu“
  // s347: u „odesláno“ (AlzaBox / doporučeně) jde číslo zásilky doplnit nebo opravit, dokud e-mail neodešel
  async adminPaperVoucherMail(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    await handle(ctx, () =>
      voucherFulfillmentSvc().resendMail({
        session,
        id: ctx.params.id,
        kind: ctx.request.body?.kind,
        trackingNumber: ctx.request.body?.trackingNumber,
      })
    );
  },

  // s329: GET /api/engine/admin/vouchers/:id/print — PDF A4 k tisku (jakýkoli zaplacený voucher)
  async adminVoucherPrint(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    await handle(ctx, async () => {
      const f = await voucherFulfillmentSvc().printPdf({ id: ctx.params.id });
      ctx.set('Content-Type', 'application/pdf');
      ctx.set('Content-Disposition', `inline; filename="${f.filename}"`);
      ctx.set('Cache-Control', 'private, no-store');
      return f.buffer;
    });
  },

  // s274: GET /api/engine/admin/firm-inquiries — všechny poptávky (vedení)
  async adminFirmInquiries(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    ctx.set('Cache-Control', 'no-store');
    await handle(ctx, () => firmInquiriesSvc().list());
  },

  // s274: PUT /api/engine/admin/firm-inquiries/:id {status?, adminNote?}
  async adminFirmInquiryUpdate(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => firmInquiriesSvc().update({ session, id: ctx.params.id, body: ctx.request.body }));
  },

  // s274: GET /api/engine/admin/firm-inquiries/:id/logo — logo z poptávky, nekešovat
  async adminFirmInquiryLogo(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, async () => {
      const f = await firmInquiriesSvc().logo({ id: ctx.params.id });
      ctx.set('Content-Type', f.mime);
      ctx.set('Content-Length', String(f.size));
      ctx.set('Content-Disposition', f.disposition);
      ctx.set('Cache-Control', 'private, no-store');
      return f.stream;
    });
  },

  async listServices(ctx) {
    await handle(ctx, () => svc().publicCatalog());
  },

  // GET /api/engine/services/:id — одна услуга (шаг /extras); :id = documentId или легаси noonaBaseId
  async getService(ctx) {
    await handle(ctx, () => svc().publicService(ctx.params.id));
  },

  // GET /api/engine/services/:id/employees?variant=&modifiers=a,b — мастера услуги
  // (страница выбора мастера). Выбор с шага /extras отсекает мастеров, которым эта
  // комбинация не разрешена (salon-service.restrictions).
  async listServiceEmployees(ctx) {
    await handle(ctx, () =>
      svc().publicServiceEmployees(ctx.params.id, ctx.query.variant || null, parseModifiers(ctx.query.modifiers))
    );
  },

  // GET /api/engine/home/popular-services?limit=4 — «Nejoblíbenější služby» на главной (s286)
  async homePopularServices(ctx) {
    await handle(ctx, () => homeSvc().popularServices(ctx.query.limit));
  },

  // GET /api/engine/home/service-prices — минимальные цены «od» трёх услуг сайта (s286)
  async homeServicePrices(ctx) {
    await handle(ctx, () => homeSvc().servicePrices());
  },

  // GET /api/engine/home/team — мастера для «Náš tým» (s286): имя, фото, подпись
  async homeTeam(ctx) {
    await handle(ctx, () => homeSvc().team());
  },

  // GET /api/engine/availability?service=&variant=&modifiers=a,b&employee=id|any&from=&to=
  async availability(ctx) {
    await handle(ctx, () =>
      svc().getAvailability({
        serviceDocId: ctx.query.service,
        variantLabel: ctx.query.variant || null,
        modifierKeys: parseModifiers(ctx.query.modifiers),
        employee: ctx.query.employee || 'any',
        fromDate: ctx.query.from,
        toDate: ctx.query.to,
      })
    );
  },

  // POST /api/engine/holds {service, variant?, modifiers?, employee|'any', date, time, sessionKey?}
  async createHold(ctx) {
    const b = ctx.request.body || {};
    await handle(ctx, () =>
      svc().createHold({
        serviceDocId: b.service,
        variantLabel: b.variant || null,
        modifierKeys: parseModifiers(b.modifiers),
        employee: b.employee || 'any',
        date: b.date,
        time: b.time,
        sessionKey: b.sessionKey,
      })
    );
  },

  // GET /api/engine/holds/:id
  async getHold(ctx) {
    await handle(ctx, () => svc().getHold(ctx.params.id));
  },

  // POST /api/engine/bookings {holdId, name, phone, email?, customerComment?, attribution?, marketing?: {optOut, notice}}
  // attribution — откуда пришёл клиент (first/last касание), чистится в сервисе (s200)
  async createBooking(ctx) {
    const b = ctx.request.body || {};
    await handle(ctx, () =>
      svc().createBooking({
        holdId: b.holdId,
        name: b.name,
        phone: b.phone,
        email: b.email,
        customerComment: b.customerComment,
        attribution: b.attribution,
        marketing: b.marketing,
      })
    );
  },

  // GET /api/engine/cancel/:token
  async getCancel(ctx) {
    await handle(ctx, () => svc().getCancel(ctx.params.token));
  },

  // POST /api/engine/cancel/:token — body { reason? } (необязательная причина отмены)
  async postCancel(ctx) {
    await handle(ctx, () => svc().postCancel(ctx.params.token, ctx.request.body?.reason));
  },

  // ── дозапись с thank-you (аутентификация cancelToken исходной брони) ──

  // GET /api/engine/rebook/:token/offers — предложения дозаписи (другие категории,
  // окно мастера сразу после конца визита, −15%, таймер REBOOK_OFFER_TTL_MIN)
  async rebookOffers(ctx) {
    await handle(ctx, () => strapi.service('api::booking-engine.rebook').offers(ctx.params.token));
  },

  // POST /api/engine/rebook/:token {service, employee} — дозапись в 1 клик
  // (клиент из исходной брони, цена −15% с priceOverride, серверная пере-валидация окна)
  async rebookCreate(ctx) {
    const b = ctx.request.body || {};
    await handle(ctx, () =>
      strapi.service('api::booking-engine.rebook').create(ctx.params.token, {
        serviceDocId: b.service,
        employeeDocId: b.employee,
      })
    );
  },

  // ── управление бронью клиентом по токену (страница /rezervace/{token}) ──

  // GET /api/engine/manage/:token — детали брони + флаги cancellable/reschedulable
  async getManage(ctx) {
    await handle(ctx, () => svc().getManage(ctx.params.token));
  },

  // GET /api/engine/manage/:token/availability?from=&to= — слоты для переноса
  // (услуга/мастер из самой брони, её интервал исключён из занятости)
  async manageAvailability(ctx) {
    await handle(ctx, () => svc().manageAvailability(ctx.params.token, ctx.query.from, ctx.query.to));
  },

  // POST /api/engine/manage/:token/reschedule {date, time} — самостоятельный перенос термина
  async postReschedule(ctx) {
    const b = ctx.request.body || {};
    await handle(ctx, () => svc().postReschedule(ctx.params.token, { date: b.date, time: b.time }));
  },

  // ── сервисные ручки нотификаций (гейт DIGEST_SECRET, паттерн digest) ──

  // GET /api/engine/notify/preview?secret=&type=confirmation|reminder|cancellation&booking=<docId>
  async notifyPreview(ctx) {
    const secret = process.env.DIGEST_SECRET;
    if (!secret || ctx.query.secret !== secret) {
      ctx.status = 403;
      ctx.body = { error: { status: 403, code: 'forbidden', message: 'Bad secret' } };
      return;
    }
    await handle(ctx, () =>
      strapi
        .service('api::booking-engine.booking-notify')
        .preview(ctx.query.type || 'confirmation', ctx.query.booking)
    );
  },

  // POST /api/engine/notify/run-reminders?secret= — ручной прогон reminder-крона
  async notifyRunReminders(ctx) {
    const secret = process.env.DIGEST_SECRET;
    if (!secret || ctx.query.secret !== secret) {
      ctx.status = 403;
      ctx.body = { error: { status: 403, code: 'forbidden', message: 'Bad secret' } };
      return;
    }
    await handle(ctx, () => strapi.service('api::booking-engine.booking-notify').sendReminders());
  },

  // ── админские (admin-jwt, роли owner/manager/administrator) ──

  // GET /api/engine/push/vapid — публичный VAPID-ключ для подписки на устройстве
  async pushVapid(ctx) {
    await handle(ctx, async () => ({ publicKey: pushSvc().vapidPublicKey() }));
  },

  // POST /api/engine/push/subscribe {subscription, userAgent?} — подписать устройство
  // залогиненного сотрудника (personal — по связи учётки, без связи — по имени)
  async pushSubscribe(ctx) {
    const session = requireStaff(ctx);
    if (!session) return;
    const b = ctx.request.body || {};
    await handle(ctx, async () => {
      const personalDocId = await resolveSessionPersonalDocId(session);
      return pushSvc().subscribe({
        personalDocId,
        employeeName: session.username || '',
        subscription: b.subscription,
        userAgent: b.userAgent || ctx.request.headers['user-agent'] || '',
      });
    });
  },

  // POST /api/engine/push/unsubscribe {endpoint}
  async pushUnsubscribe(ctx) {
    const session = requireStaff(ctx);
    if (!session) return;
    const b = ctx.request.body || {};
    await handle(ctx, () => pushSvc().unsubscribe(b.endpoint));
  },

  // GET /api/engine/admin/calendar/day?date=YYYY-MM-DD
  // Брони дня для сетки календаря. Отдаёт МАССИВ той же формы, что раньше
  // приходил из /api/bookings, — админка подменила только источник.
  //
  // 🟥 Зачем ручка: мастеру нужен дневной график ВСЕГО салона (кто когда занят),
  // но не чужие деньги и не контакты чужих клиентов. Раньше фильтрация была
  // только в рендере: e-mail, телефон и суммы всех броней дня уже лежали в
  // браузере мастера и доставались из DevTools одной строкой.
  async adminCalendarDay(ctx) {
    const session = requireStaff(ctx);
    if (!session) return;
    const date = String(ctx.query?.date || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      ctx.status = 400;
      ctx.body = { error: { status: 400, code: 'bad_date', message: 'Očekáván formát YYYY-MM-DD' } };
      return;
    }
    await handle(ctx, () => svc().calendarDayForSession({ date, session }));
  },

  // GET /api/engine/admin/calendar/week?monday=YYYY-MM-DD&employee=<noonaEmployeeId>
  // Неделя одного мастера. Для роли master employee игнорируется и подставляется
  // его собственный — чужую неделю с ценами получить нельзя.
  async adminCalendarWeek(ctx) {
    const session = requireStaff(ctx);
    if (!session) return;
    const monday = String(ctx.query?.monday || '').trim();
    const sunday = String(ctx.query?.sunday || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(monday) || !/^\d{4}-\d{2}-\d{2}$/.test(sunday)) {
      ctx.status = 400;
      ctx.body = { error: { status: 400, code: 'bad_date', message: 'Očekáván formát YYYY-MM-DD' } };
      return;
    }
    await handle(ctx, () =>
      svc().calendarWeekForSession({
        monday,
        sunday,
        employee: String(ctx.query?.employee || '').trim() || null,
        session,
      })
    );
  },

  // GET /api/engine/admin/analytics/history
  // ВСЯ история броней для табов аналитики, колоночно (см. services/admin-analytics).
  // Раньше админка собирала это сама десятком запросов к /api/bookings.
  async adminAnalyticsHistory(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    await handle(ctx, () => analyticsSvc().history());
  },

  // GET /api/engine/admin/analytics/clients?contacts=0|1
  // Клиенты колоночно. contacts=0 — только ключ и имя (нужно сверке смены).
  async adminAnalyticsClients(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    const withContacts = String(ctx.query?.contacts ?? '1') !== '0';
    await handle(ctx, () => analyticsSvc().clients({ withContacts }));
  },

  // GET /api/engine/admin/clients/history?clientDocId=…|clientName=…
  // История визитов клиента. Мастеру отдаются только ЕГО визиты с этим клиентом.
  async adminClientHistory(ctx) {
    const session = requireStaff(ctx);
    if (!session) return;
    await handle(ctx, () =>
      svc().clientHistoryForSession({
        clientDocId: String(ctx.query?.clientDocId || '').trim() || null,
        clientName: String(ctx.query?.clientName || '').trim() || null,
        session,
      })
    );
  },

  // POST /api/engine/admin/bookings
  // {employee, date, time, services:[{service, variant?, modifiers?, priceOverride?}],
  //  clientDocId? | client:{name, phone, email?}, priceOverride?, comment?, notify?,
  //  internal?, internalFor?}
  // internal:true — «Interní rezervace» (s203): запись СОТРУДНИКА, время мастера не
  // занимает; клиент не нужен и не создаётся, вместо него internalFor = documentId
  // активного `personal` (кого обслуживают).
  async adminCreateBooking(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    const b = ctx.request.body || {};
    await handle(ctx, () =>
      svc().adminCreateBooking({
        session,
        employee: b.employee,
        date: b.date,
        time: b.time,
        serviceItems: (b.services || []).map((i) => ({ ...i, modifiers: parseModifiers(i.modifiers) })),
        client: b.client,
        clientDocId: b.clientDocId,
        priceOverride: b.priceOverride,
        comment: b.comment,
        notify: b.notify === true,
        internal: b.internal === true,
        internalFor: b.internalFor || null,
      })
    );
  },

  // PATCH /api/engine/admin/bookings/:id {date?, time?, employee?, status?, comment?, totalPrice?, notify?}
  async adminPatchBooking(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    await handle(ctx, () => svc().adminPatchBooking(ctx.params.id, ctx.request.body || {}, session));
  },

  // DELETE /api/engine/admin/bookings/:id — полное удаление брони (не отмена)
  async adminDeleteBooking(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    await handle(ctx, () => svc().adminDeleteBooking(ctx.params.id, session));
  },

  // ── закрытие визита из календаря («Uzavřít návštěvu», вариант D2) ──

  // GET /api/engine/admin/bookings/:id/checkout — запись чекаута (или null) + подсказка расчёта
  async adminCheckoutGet(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    await handle(ctx, () => visitCloseSvc().getForBooking(ctx.params.id));
  },

  // POST /api/engine/admin/bookings/:id/checkout
  // {staffSalaries, salonSalaries, tip?, sale?, cash?, internal?, voucherDocId?, comment?}
  async adminCheckoutCreate(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    await handle(ctx, () => visitCloseSvc().createForBooking(ctx.params.id, ctx.request.body || {}, session));
  },

  // PATCH /api/engine/admin/checkout/:id — правка сумм/галок (только черновик)
  async adminCheckoutPatch(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    await handle(ctx, () => visitCloseSvc().patch(ctx.params.id, ctx.request.body || {}, session));
  },

  // DELETE /api/engine/admin/checkout/:id — отменить закрытие визита (бронь → active)
  async adminCheckoutDelete(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    await handle(ctx, () => visitCloseSvc().remove(ctx.params.id, session));
  },

  // ── EET 2.0 (docs/eet/EET_PLAN.md) ──

  // GET /api/engine/admin/eet/summary?date= — сводка дня для «Uzavření směny» (руководство)
  async adminEetSummary(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    const date = eetDate(ctx);
    if (!date) return;
    ctx.set('Cache-Control', 'no-store');
    await handle(ctx, () => eetSvc().daySummary(date));
  },

  // GET /api/engine/admin/eet/day?date= — страница владельца
  async adminEetDay(ctx) {
    const session = requireOwner(ctx);
    if (!session) return;
    const date = eetDate(ctx);
    if (!date) return;
    ctx.set('Cache-Control', 'no-store');
    await handle(ctx, () => eetSvc().ownerDay(date));
  },

  // POST /api/engine/admin/eet/verify — проверочное сообщение (overeni=true)
  async adminEetVerify(ctx) {
    const session = requireOwner(ctx);
    if (!session) return;
    await handle(ctx, () => eetSvc().verify());
  },

  // POST /api/engine/admin/eet/receipts/:id/retry
  async adminEetRetry(ctx) {
    const session = requireOwner(ctx);
    if (!session) return;
    await handle(ctx, () => eetSvc().retry(ctx.params.id));
  },

  // POST /api/engine/admin/eet/receipts/:id/storno — возврат за ваучер / визит удалён мимо админки
  async adminEetStorno(ctx) {
    const session = requireOwner(ctx);
    if (!session) return;
    await handle(ctx, () => eetSvc().storno(ctx.params.id, session));
  },

  // POST /api/engine/admin/eet/visits/:id {manual?} — дослать визит, которого в EET нет
  async adminEetVisit(ctx) {
    const session = requireOwner(ctx);
    if (!session) return;
    const manual = typeof ctx.request.body?.manual === 'boolean' ? ctx.request.body.manual : undefined;
    await handle(ctx, () => eetSvc().syncVisit(ctx.params.id, { manual, session }));
  },

  // POST /api/engine/admin/eet/vouchers/:id — ваучер, заведённый руками, но оплаченный на месте
  async adminEetVoucher(ctx) {
    const session = requireOwner(ctx);
    if (!session) return;
    await handle(ctx, () => eetSvc().voucherSold(ctx.params.id, { session, strict: true }));
  },

  // GET /api/engine/admin/bookings/:id/korekce-candidates — визиты того же клиента за
  // 14 дней до брони-коррекции (s210). Владелец + администраторы; мастеру закрыто.
  async adminKorekceCandidates(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    await handle(ctx, () => strapi.service('api::booking-engine.korekce-transfer').candidates(ctx.params.id));
  },

  // ── лояльность bitchcard в календаре (walk-in флоу, К4) ──

  // GET /api/engine/admin/bookings/:id/redemptions — награды клиента брони:
  // available + применённая к этой брони (карточка в drawer)
  async adminBookingRedemptions(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    await handle(ctx, async () => {
      const booking = await strapi.documents('api::booking.booking').findOne({
        documentId: ctx.params.id,
        populate: { client: { fields: ['name'] } },
      });
      if (!booking) throw new EngineError(404, 'booking_not_found', 'Rezervace nenalezena');
      const loyalty = strapi.service('api::loyalty.loyalty');
      if (!loyalty.enabled()) return { enabled: false, redemptions: [] };
      if (!booking.client?.documentId) return { enabled: true, redemptions: [] };
      const [redemptions, progress] = await Promise.all([
        loyalty.redemptionsForAdmin(booking.client.documentId, ctx.params.id),
        loyalty.clientProgress(booking.client.documentId),
      ]);
      return { enabled: true, redemptions, progress };
    });
  },

  // POST /api/engine/admin/bookings/:id/redemption {code} — админ вводит код
  // с карточки клиентки → скидка на totalPrice + redemption used (одна транзакция)
  async adminApplyRedemption(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    await handle(ctx, async () => {
      const booking = await strapi.documents('api::booking.booking').findOne({
        documentId: ctx.params.id,
        populate: { client: { fields: ['name'] } },
      });
      if (!booking) throw new EngineError(404, 'booking_not_found', 'Rezervace nenalezena');
      const result = await strapi
        .service('api::loyalty.loyalty')
        .applyRedemptionToBooking(booking, ctx.request.body?.code, booking.client?.documentId);
      strapi.log.info(
        `booking-engine: admin ${session.username || '?'} applied redemption ${result.code} to booking ${ctx.params.id}`
      );
      return result;
    });
  },

  // DELETE /api/engine/admin/bookings/:id/redemption — снять скидку (ошибочный ввод):
  // redemption → available, цена брони восстанавливается
  async adminReleaseRedemption(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    await handle(ctx, () =>
      strapi.service('api::loyalty.loyalty').releaseRedemptionForBooking(ctx.params.id)
    );
  },

  // DELETE /api/engine/admin/bookings/:id/rebook-discount — снять скидку дозаписи
  // (цена брони возвращается к полной, скидка помечается applied:false)
  async adminRemoveRebookDiscount(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    await handle(ctx, async () => {
      const result = await strapi.service('api::booking-engine.rebook').removeDiscount(ctx.params.id);
      strapi.log.info(
        `booking-engine: admin ${session.username || '?'} removed rebook discount from booking ${ctx.params.id}`
      );
      return result;
    });
  },

  // POST /api/engine/admin/bookings/:id/rebook-discount — вернуть снятую скидку дозаписи
  async adminRestoreRebookDiscount(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    await handle(ctx, async () => {
      const result = await strapi.service('api::booking-engine.rebook').restoreDiscount(ctx.params.id);
      strapi.log.info(
        `booking-engine: admin ${session.username || '?'} restored rebook discount on booking ${ctx.params.id}`
      );
      return result;
    });
  },

  // ── модуль «Дозаписи администраторов» (s197) ──

  // GET /api/engine/admin/upsell/day?date=YYYY-MM-DD — клиенты дня и варианты дозаписи
  async adminUpsellDay(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    await handle(ctx, () => upsellSvc().dayCandidates({ date: String(ctx.query?.date || '').trim() || null }));
  },

  // POST /api/engine/admin/upsell {anchorBooking, service, employee, mode:'after'|'before'}
  async adminUpsellCreate(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    const b = ctx.request.body || {};
    await handle(ctx, () =>
      upsellSvc().create({
        session,
        anchorBookingDocId: b.anchorBooking,
        serviceDocId: b.service,
        employeeDocId: b.employee,
        mode: b.mode,
      })
    );
  },

  // GET /api/engine/admin/upsell/mine?month=YYYY-MM — администратору свои, владельцу все
  async adminUpsellMine(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    await handle(ctx, () => upsellSvc().mine({ session, month: String(ctx.query?.month || '').trim() }));
  },

  // POST /api/engine/admin/upsell/result {client, outcome:'declined'|'not_offered', reason, comment?}
  // — результат предложения по клиенту, который сегодня уже пришёл (s199)
  async adminUpsellResult(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    const b = ctx.request.body || {};
    await handle(ctx, () =>
      upsellSvc().saveResult({
        session,
        clientDocId: b.client,
        outcome: b.outcome,
        reason: b.reason,
        comment: b.comment,
      })
    );
  },

  // GET /api/engine/admin/upsell/report?month=YYYY-MM — контроль предложений, руководство (s213)
  async adminUpsellReport(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => upsellSvc().report({ month: String(ctx.query?.month || '').trim() }));
  },

  // GET /api/engine/admin/attribution/report?from=&to=&basis=created|visit&touch=first|last
  // «Источники броней» (s200) — руководство (s213)
  async adminAttributionReport(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    const q = ctx.query || {};
    await handle(ctx, () =>
      strapi.service('api::booking-engine.attribution').report({
        from: String(q.from || '').trim(),
        to: String(q.to || '').trim(),
        basis: String(q.basis || 'created'),
        touch: String(q.touch || 'first'),
      })
    );
  },

  // POST /api/engine/ad-spend/ingest {from, to, rows} — скрипт Google Ads, заголовок X-Ingest-Secret (s338)
  async adSpendIngest(ctx) {
    await handle(ctx, () =>
      adEconomicsSvc().ingest({ secret: ctx.request.header['x-ingest-secret'], body: ctx.request.body })
    );
  },

  // GET /api/engine/admin/ad-economics?from=&to= — «Экономика рекламы», только владелец (s338)
  async adminAdEconomics(ctx) {
    if (!requireOwner(ctx)) return;
    ctx.set('Cache-Control', 'no-store');
    const q = ctx.query || {};
    await handle(ctx, () => adEconomicsSvc().report({ from: String(q.from || ''), to: String(q.to || '') }));
  },

  async adminAdEconomicsSettings(ctx) {
    if (!requireOwner(ctx)) return;
    await handle(ctx, () => adEconomicsSvc().saveSettings(ctx.request.body));
  },

  // ручной ввод расхода: {platform, from, to?, sumKc, campaignId?|name}
  async adminAdSpendManualAdd(ctx) {
    if (!requireOwner(ctx)) return;
    await handle(ctx, () => adEconomicsSvc().addManual(ctx.request.body));
  },

  async adminAdSpendManualDelete(ctx) {
    if (!requireOwner(ctx)) return;
    await handle(ctx, () => adEconomicsSvc().deleteManual(ctx.params.batchId));
  },

  async adminAdSpendMetaSync(ctx) {
    if (!requireOwner(ctx)) return;
    await handle(ctx, () => adEconomicsSvc().syncMeta());
  },

  // POST /api/engine/admin/blocks {employee, date, startMin, endMin, title?}
  async adminCreateBlock(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    const b = ctx.request.body || {};
    await handle(ctx, () =>
      svc().adminCreateBlock({
        session,
        employee: b.employee,
        date: b.date,
        startMin: Number(b.startMin),
        endMin: Number(b.endMin),
        title: b.title,
        recurrence: b.recurrence,
      })
    );
  },

  // PATCH /api/engine/admin/blocks/:id {startMin?, endMin?, title?}
  async adminPatchBlock(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    const b = ctx.request.body || {};
    await handle(ctx, () =>
      svc().adminPatchBlock(ctx.params.id, { startMin: b.startMin, endMin: b.endMin, title: b.title }, session)
    );
  },

  // DELETE /api/engine/admin/blocks/:id[?series=1] — series=1 удаляет все повторения
  // GET /api/engine/admin/blocks/pending — блоки, ждущие подтверждения руководства
  // GET /api/engine/admin/today?date=YYYY-MM-DD — дашборд «Сегодня» (s214), только руководство
  async adminToday(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => strapi.service('api::booking-engine.today').overview({ date: ctx.query?.date }));
  },

  // Дни рождения сотрудников (s221): ближайшие 30 дней, только день и месяц —
  // руководство и администраторы, мастеру нет
  // GET /api/engine/admin/my-month?from=ISO&to=ISO — кабинет мастера (s229): своя карточка
  // с услугами, штрафы, доплаты, выплаты. «Своя» — по связи учётки из базы; чужую не запросить.
  async adminMyMonth(ctx) {
    const session = requireStaff(ctx);
    if (!session) return;
    await handle(ctx, () => myMonthSvc().get({ session, from: ctx.query?.from, to: ctx.query?.to }));
  },

  // GET /api/engine/admin/birthdays
  async adminBirthdays(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    await handle(ctx, () => birthdaysSvc().list({ session }));
  },

  // Корректировки зарплат (s215): штрафы, доп. заработок, списания, авансы, выплаты — руководство
  // GET /api/engine/admin/corrections?month=YYYY-MM[&personal=<documentId>]
  async adminCorrectionsList(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () =>
      correctionsSvc().list({ month: ctx.query?.month, personal: ctx.query?.personal })
    );
  },

  // POST /api/engine/admin/corrections {kind, personal, date, sum, text}
  async adminCorrectionCreate(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => correctionsSvc().create({ session, body: ctx.request.body }));
  },

  // DELETE /api/engine/admin/corrections/:kind/:id — только записи без source
  async adminCorrectionDelete(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () =>
      correctionsSvc().remove({ session, kind: ctx.params.kind, documentId: ctx.params.id })
    );
  },

  // Затраты салона (s236): список, автодополнение, запись — руководство; правка и
  // удаление — владелец сразу, управляющая через запрос (сервис отвечает 403
  // approval_required); одобрение и отклонение запросов — только владелец
  // GET /api/engine/admin/costs?month=YYYY-MM
  async adminCostsList(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    ctx.set('Cache-Control', 'no-store');
    await handle(ctx, () => costsSvc().list({ session, month: ctx.query?.month }));
  },

  // GET /api/engine/admin/costs/suggest — названия за 12 месяцев
  async adminCostsSuggest(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => costsSvc().suggest());
  },

  // POST /api/engine/admin/costs {date, name, category, sum, noDph, payment, comment?}
  async adminCostCreate(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => costsSvc().create({ session, body: ctx.request.body }));
  },

  // PATCH /api/engine/admin/costs/:id — владелец
  async adminCostUpdate(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => costsSvc().update({ session, id: ctx.params.id, body: ctx.request.body }));
  },

  // DELETE /api/engine/admin/costs/:id — владелец, навсегда
  async adminCostDelete(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => costsSvc().remove({ session, id: ctx.params.id }));
  },

  // POST /api/engine/admin/costs/:id/requests {action: edit|delete, changes?} — управляющая
  async adminCostRequest(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => costsSvc().request({ session, id: ctx.params.id, body: ctx.request.body }));
  },

  // DELETE /api/engine/admin/costs/requests/:rid — отозвать свой запрос
  async adminCostRequestCancel(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => costsSvc().cancelRequest({ session, rid: ctx.params.rid }));
  },

  // POST /api/engine/admin/costs/requests/:rid/approve {changes?}
  // Правки/удаления — только владелец (проверка в сервисе); s252: новую затрату со склада
  // одобряет и управляющая на своей ступени (передаёт владельцу).
  async adminCostRequestApprove(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => costsSvc().approve({ session, rid: ctx.params.rid, body: ctx.request.body }));
  },

  // POST /api/engine/admin/costs/requests/:rid/reject {note?} — как approve
  async adminCostRequestReject(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => costsSvc().reject({ session, rid: ctx.params.rid, body: ctx.request.body }));
  },

  // GET /api/engine/admin/costs/requests/:rid/files/:fid — чек ждущего запроса (s252), не кэшировать
  async adminCostRequestFileDownload(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, async () => {
      const f = await costsSvc().downloadRequestFile({ rid: ctx.params.rid, fid: ctx.params.fid });
      ctx.set('Content-Type', f.mime);
      ctx.set('Content-Length', String(f.size));
      ctx.set('Content-Disposition', f.disposition);
      ctx.set('Cache-Control', 'private, no-store');
      return f.stream;
    });
  },

  // Фаза 2 (s237). GET /api/engine/admin/costs/recurring?month=YYYY-MM — записи прошлого месяца к повтору
  async adminCostsRecurring(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    ctx.set('Cache-Control', 'no-store');
    await handle(ctx, () => costsSvc().recurring({ month: ctx.query?.month }));
  },

  // POST /api/engine/admin/costs/batch {items: [...]} — всё или ничего
  async adminCostsBatch(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => costsSvc().batch({ session, body: ctx.request.body }));
  },

  // GET /api/engine/admin/costs/attention — «Сегодня»: запросы (владельцу), не внесённые постоянные
  async adminCostsAttention(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    ctx.set('Cache-Control', 'no-store');
    await handle(ctx, () => costsSvc().attention({ session }));
  },

  // POST /api/engine/admin/costs/:id/files — multipart: files (один файл)
  async adminCostFileUpload(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => costsSvc().uploadFile({ session, id: ctx.params.id, files: ctx.request.files }));
  },

  // GET /api/engine/admin/costs/:id/files/:fid — чек потоком (не кэшировать)
  async adminCostFileDownload(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, async () => {
      const f = await costsSvc().downloadFile({ id: ctx.params.id, fid: ctx.params.fid });
      ctx.set('Content-Type', f.mime);
      ctx.set('Content-Length', String(f.size));
      ctx.set('Content-Disposition', f.disposition);
      ctx.set('Cache-Control', 'private, no-store');
      ctx.set('X-Content-Type-Options', 'nosniff');
      return f.stream;
    });
  },

  // DELETE /api/engine/admin/costs/:id/files/:fid — владелец; управляющая — запросом file_delete
  async adminCostFileDelete(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => costsSvc().deleteFile({ session, id: ctx.params.id, fid: ctx.params.fid }));
  },

  // Фаза 3 (s238). GET /api/engine/admin/costs/cash-check?month=YYYY-MM — сверка расходов кассы с затратами
  async adminCostsCashCheck(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    ctx.set('Cache-Control', 'no-store');
    await handle(ctx, () => costsSvc().cashCheck({ month: ctx.query?.month }));
  },

  // POST /api/engine/admin/costs/cash-check/skips {key} — «это не затрата»
  async adminCostsCashSkip(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => costsSvc().skipCash({ session, body: ctx.request.body }));
  },

  // DELETE /api/engine/admin/costs/cash-check/skips/:sid — снять пометку
  async adminCostsCashUnskip(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => costsSvc().unskipCash({ session, sid: ctx.params.sid }));
  },

  // GET /api/engine/admin/costs/receipts?month=YYYY-MM — чеки месяца одним ZIP (не кэшировать)
  async adminCostsReceiptsZip(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, async () => {
      const z = await costsSvc().receiptsZip({ month: ctx.query?.month });
      ctx.set('Content-Type', 'application/zip');
      ctx.set('Content-Length', String(z.size));
      ctx.set('Content-Disposition', z.disposition);
      ctx.set('Cache-Control', 'private, no-store');
      ctx.set('X-Content-Type-Options', 'nosniff');
      return z.stream;
    });
  },

  // «Výkaz práce» (s239): свой отчёт пишет управляющая (роль проверяет сервис: владельцу
  // карточки нет — 404, остальным — 403); читает, отмечает и оценивает — только владелец
  // GET /api/engine/admin/work-reports/mine?month=YYYY-MM
  async adminWorkReportsMine(ctx) {
    const session = requireStaff(ctx);
    if (!session) return;
    ctx.set('Cache-Control', 'no-store');
    await handle(ctx, () => reportsSvc().mine({ session, month: ctx.query?.month }));
  },

  // PUT /api/engine/admin/work-reports/mine/:date {status, hours, items, done, …}
  async adminWorkReportSave(ctx) {
    const session = requireStaff(ctx);
    if (!session) return;
    await handle(ctx, () => reportsSvc().saveMine({ session, date: ctx.params.date, body: ctx.request.body }));
  },

  // POST /api/engine/admin/work-reports/mine/:date/comments {text}
  async adminWorkReportComment(ctx) {
    const session = requireStaff(ctx);
    if (!session) return;
    await handle(ctx, () => reportsSvc().commentMine({ session, date: ctx.params.date, body: ctx.request.body }));
  },

  // GET /api/engine/admin/work-reports?month=YYYY-MM&personal=<documentId> — владелец
  async adminWorkReportsList(ctx) {
    const session = requireOwner(ctx);
    if (!session) return;
    ctx.set('Cache-Control', 'no-store');
    await handle(ctx, () => reportsSvc().list({ month: ctx.query?.month, personal: ctx.query?.personal }));
  },

  // GET /api/engine/admin/work-reports/hours?from=&to= — часы поданных отчётов и отпуска
  // управляющих для зарплаты (s294). Руководство: «Зарплаты» и итог месяца видят owner
  // и manager; текста отчётов в ответе нет.
  async adminWorkReportsHours(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    ctx.set('Cache-Control', 'no-store');
    await handle(ctx, () => reportsSvc().payHours({ from: ctx.query?.from, to: ctx.query?.to }));
  },

  // GET /api/engine/admin/work-reports/attention — «Сегодня» владельца
  async adminWorkReportsAttention(ctx) {
    const session = requireOwner(ctx);
    if (!session) return;
    ctx.set('Cache-Control', 'no-store');
    await handle(ctx, () => reportsSvc().attention());
  },

  // POST /api/engine/admin/work-reports/:id/review {seen?, rating?, comment?} — владелец
  async adminWorkReportReview(ctx) {
    const session = requireOwner(ctx);
    if (!session) return;
    await handle(ctx, () => reportsSvc().review({ session, id: ctx.params.id, body: ctx.request.body }));
  },

  // «Uzavření směny» в журнал (s240): страница публикует день сырым REST и после этого
  // сообщает итог; автор — из сессии, число услуг дня сервер считает сам
  // POST /api/engine/admin/shift-close/journal {date, published, failures, skipped}
  async adminShiftCloseJournal(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => shiftLogSvc().logClose({ session, body: ctx.request.body }));
  },

  // POST /api/engine/admin/shift-close/result {date, before, after} — результат смены в запись журнала (s258)
  async adminShiftCloseResult(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => shiftLogSvc().logResult({ session, body: ctx.request.body }));
  },

  // GET /api/engine/admin/overview — касса и последняя закрытая смена для главной (s258), только владелец
  async adminOwnerOverview(ctx) {
    const session = requireOwner(ctx);
    if (!session) return;
    await handle(ctx, () => strapi.service('api::booking-engine.owner-overview').overview());
  },

  // «Směna» (s263): касса и часы администраторов из админки вместо панели Strapi. Роль и окно
  // дат проверяет сервис (часы — только administrator, у владельца карточки нет).
  // GET /api/engine/admin/smena/:date
  async adminSmenaDay(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    ctx.set('Cache-Control', 'no-store');
    await handle(ctx, () => smenaSvc().day({ session, date: ctx.params.date }));
  },

  // PUT /api/engine/admin/smena/:date/cash {flow, balance, comment?, discrepancyReason?, expectedUpdatedAt?}
  async adminSmenaCash(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    await handle(ctx, () => smenaSvc().saveCash({ session, date: ctx.params.date, body: ctx.request.body }));
  },

  // PUT /api/engine/admin/smena/:date/work-time {startTime, endTime, comment, expectedUpdatedAt?}
  async adminSmenaWorkTime(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    await handle(ctx, () => smenaSvc().saveWorkTime({ session, date: ctx.params.date, body: ctx.request.body }));
  },

  // DELETE /api/engine/admin/smena/:date/work-time — свои часы, только черновик
  async adminSmenaWorkTimeDelete(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    // s266: руководство — часы администраторки `?personal=`
    await handle(ctx, () => smenaSvc().deleteWorkTime({ session, date: ctx.params.date, personal: ctx.query?.personal }));
  },

  // s333: POST /api/engine/admin/smena/:date/payroll {personal, sum, comment} — списание с зарплаты
  // (черновик, публикует «Uzavření směny»)
  async adminSmenaPayroll(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    await handle(ctx, () => smenaSvc().addPayroll({ session, date: ctx.params.date, body: ctx.request.body }));
  },

  // DELETE /api/engine/admin/smena/:date/payroll/:id — черновик дня; администраторка — только свой
  async adminSmenaPayrollDelete(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    await handle(ctx, () => smenaSvc().deletePayroll({ session, date: ctx.params.date, id: ctx.params.id }));
  },

  // PUT /api/engine/admin/smena/:date/handover {to, text, tasks[], handover[], note} — «Předat směnu» (s265)
  async adminSmenaHandover(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    await handle(ctx, () => smenaSvc().handover({ session, date: ctx.params.date, body: ctx.request.body }));
  },

  // POST /api/engine/admin/smena/handover/:id/read — «Přečteno» (только получательница)
  async adminSmenaHandoverRead(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    await handle(ctx, () => smenaSvc().readHandover({ session, id: ctx.params.id }));
  },

  // GET /api/engine/admin/smena/:date/check — «Kontrola směny» (s266, порт виджета панели)
  async adminSmenaCheck(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    ctx.set('Cache-Control', 'no-store');
    await handle(ctx, () => smenaSvc().check({ session, date: ctx.params.date }));
  },

  // GET /api/engine/admin/smena/attention — руководству на «Сегодня» (s266): незаполненные смены,
  // расхождения кассы, непрочитанные передачи старше 3 дней
  async adminSmenaAttention(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    ctx.set('Cache-Control', 'no-store');
    await handle(ctx, () => smenaSvc().attention());
  },

  // GET /api/engine/admin/smena/:date/summary — руководству для «Uzavření směny»
  async adminSmenaSummary(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    ctx.set('Cache-Control', 'no-store');
    await handle(ctx, () => smenaSvc().summary({ date: ctx.params.date }));
  },

  // Поручения владельца (s240): создаёт, правит, принимает — владелец; исполнитель (manager)
  // видит свои, пишет ход работы и «hotovo». Роль исполнителя проверяет сервис (403/404).
  // s246: задачи ставит и управляющая (себе/владельцу) — create/update тоже requireStaff,
  // кто что может (роль, постановщик) — в сервисе.
  // GET /api/engine/admin/tasks?scope=active|closed|all&personal=
  async adminTasksList(ctx) {
    const session = requireStaff(ctx);
    if (!session) return;
    ctx.set('Cache-Control', 'no-store');
    await handle(ctx, () => tasksSvc().list({ session, scope: ctx.query?.scope, personal: ctx.query?.personal }));
  },

  // GET /api/engine/admin/tasks/attention — «Сегодня» (владелец и исполнитель)
  async adminTasksAttention(ctx) {
    const session = requireStaff(ctx);
    if (!session) return;
    ctx.set('Cache-Control', 'no-store');
    await handle(ctx, () => tasksSvc().attention({ session }));
  },

  // POST /api/engine/admin/tasks {personal | assignee, title, description, dueDate, priority} — владелец и управляющая
  async adminTaskCreate(ctx) {
    const session = requireStaff(ctx);
    if (!session) return;
    await handle(ctx, () => tasksSvc().create({ session, body: ctx.request.body }));
  },

  // PATCH /api/engine/admin/tasks/:id {title?, description?, dueDate?, priority?} — постановщик задачи
  async adminTaskUpdate(ctx) {
    const session = requireStaff(ctx);
    if (!session) return;
    await handle(ctx, () => tasksSvc().update({ session, id: ctx.params.id, body: ctx.request.body }));
  },

  // POST /api/engine/admin/tasks/:id/actions {action, text}
  async adminTaskAction(ctx) {
    const session = requireStaff(ctx);
    if (!session) return;
    await handle(ctx, () => tasksSvc().act({ session, id: ctx.params.id, body: ctx.request.body }));
  },

  // POST /api/engine/admin/tasks/:id/events/remove {at} — автор удаляет свой комментарий / ход работы (s258)
  async adminTaskEventRemove(ctx) {
    const session = requireStaff(ctx);
    if (!session) return;
    await handle(ctx, () => tasksSvc().removeEvent({ session, id: ctx.params.id, body: ctx.request.body }));
  },

  // POST /api/engine/admin/tasks/:id/files — multipart: files (один файл)
  async adminTaskFileUpload(ctx) {
    const session = requireStaff(ctx);
    if (!session) return;
    await handle(ctx, () => tasksSvc().uploadFile({ session, id: ctx.params.id, files: ctx.request.files }));
  },

  // GET /api/engine/admin/tasks/:id/files/:fid — файл потоком (не кэшировать)
  async adminTaskFileDownload(ctx) {
    const session = requireStaff(ctx);
    if (!session) return;
    await handle(ctx, async () => {
      const f = await tasksSvc().downloadFile({ session, id: ctx.params.id, fid: ctx.params.fid });
      ctx.set('Content-Type', f.mime);
      ctx.set('Content-Length', String(f.size));
      ctx.set('Content-Disposition', f.disposition);
      ctx.set('Cache-Control', 'private, no-store');
      ctx.set('X-Content-Type-Options', 'nosniff');
      return f.stream;
    });
  },

  // DELETE /api/engine/admin/tasks/:id/files/:fid — владелец любое, исполнитель своё
  async adminTaskFileDelete(ctx) {
    const session = requireStaff(ctx);
    if (!session) return;
    await handle(ctx, () => tasksSvc().deleteFile({ session, id: ctx.params.id, fid: ctx.params.fid }));
  },

  // Отпуска / больничные (s216): запись + серия блоков мастеру — руководство
  // GET /api/engine/admin/time-offs/conflicts?personal=&startDate=&endDate= — брони мастера на эти дни
  async adminTimeOffConflicts(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    const q = ctx.query || {};
    await handle(ctx, () =>
      timeOffsSvc().conflicts({ personal: q.personal, startDate: q.startDate, endDate: q.endDate })
    );
  },

  // POST /api/engine/admin/time-offs {personal, type, startDate, endDate, paid, comment}
  async adminTimeOffCreate(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => timeOffsSvc().create({ session, body: ctx.request.body }));
  },

  // PATCH /api/engine/admin/time-offs/:id — любые поля формы; серия блоков доводится
  async adminTimeOffUpdate(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () =>
      timeOffsSvc().update({ session, documentId: ctx.params.id, body: ctx.request.body })
    );
  },

  // DELETE /api/engine/admin/time-offs/:id — запись + её блоки
  async adminTimeOffDelete(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => timeOffsSvc().remove({ session, documentId: ctx.params.id }));
  },

  // Смены администраторов (s217): график недели «кто дежурит». s278: смотреть и
  // заполнять могут и сами администраторки (вкладка «Rozpis směn» в «Směna») — им
  // сервис закрывает прошлые недели; удалить неделю целиком — только руководство.
  // GET /api/engine/admin/shifts?from=<понедельник>&weeks=N
  async adminShiftsList(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    await handle(ctx, () => shiftsSvc().list({ from: ctx.query?.from, weeks: ctx.query?.weeks }));
  },

  // PUT /api/engine/admin/shifts/:monday {days: {monday…sunday}, base: updatedAt|null}
  async adminShiftSave(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    await handle(ctx, () =>
      shiftsSvc().save({ session, monday: ctx.params.monday, body: ctx.request.body })
    );
  },

  // DELETE /api/engine/admin/shifts/:monday[?base=updatedAt] — график недели целиком (руководство)
  async adminShiftDelete(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () =>
      shiftsSvc().remove({ session, monday: ctx.params.monday, base: ctx.query?.base })
    );
  },

  // ── Плановый график мастеров (s218). Смотреть и предлагать — администратор тоже
  // (requireAdmin: мастеру ручки закрыты — сам себе он ничего не меняет); шаблон,
  // решения по предложениям и замена старых блоков — только руководство.

  // GET /api/engine/admin/schedule?month=YYYY-MM — сетка мастера × дни
  async adminScheduleGrid(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    await handle(ctx, () => scheduleSvc().grid({ month: ctx.query?.month, session }));
  },

  // POST /api/engine/admin/schedule/:personal/preview {template?:{from,days} | changes:[…]} — брони в новом нерабочем времени
  async adminSchedulePreview(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    await handle(ctx, () => scheduleSvc().preview({ personal: ctx.params.personal, body: ctx.request.body }));
  },

  // PUT /api/engine/admin/schedule/:personal/template {from, days:{'0'..'6'}, base}
  async adminScheduleTemplate(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () =>
      scheduleSvc().saveTemplate({ session, personal: ctx.params.personal, body: ctx.request.body })
    );
  },

  // PUT /api/engine/admin/schedule/:personal/days {changes:[{date,state,from?,to?}], note?, base}
  // руководство — сразу, администратор — предложение на согласование
  async adminScheduleDays(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    await handle(ctx, () => scheduleSvc().saveDays({ session, personal: ctx.params.personal, body: ctx.request.body }));
  },

  // POST /api/engine/admin/schedule/:personal/requests/:date {status:'approved'|'rejected'}
  async adminScheduleDecide(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () =>
      scheduleSvc().decide({ session, personal: ctx.params.personal, date: ctx.params.date, body: ctx.request.body })
    );
  },

  // GET /api/engine/admin/schedule/:personal/legacy — старые серии, которые план покрывает
  async adminScheduleLegacy(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => scheduleSvc().legacyCandidates({ personal: ctx.params.personal }));
  },

  // POST /api/engine/admin/schedule/:personal/legacy {keys:[…]} — удалить их будущие блоки
  async adminScheduleLegacyReplace(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () =>
      scheduleSvc().replaceLegacy({ session, personal: ctx.params.personal, body: ctx.request.body })
    );
  },

  // ── Карточка сотрудника (s224): только руководство; владелец скрыт от управляющей
  // (правило в сервисе). Личные данные — отдельной ручкой /private.

  // GET /api/engine/admin/staff — список без личных данных
  async adminStaffList(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => staffSvc().list({ session }));
  },

  // GET /api/engine/admin/staff-reminders — «Сегодня» (s227): сроки документов работающих,
  // стирание личных данных через 3 года после ухода, ушедшие без даты ухода
  async adminStaffReminders(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => staffSvc().reminders({ session }));
  },

  // GET /api/engine/admin/staff/:id — карточка без личных данных
  async adminStaffCard(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => staffSvc().card({ session, id: ctx.params.id }));
  },

  // GET /api/engine/admin/staff/:id/private — личные данные + документы
  async adminStaffPrivate(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    ctx.set('Cache-Control', 'no-store');
    await handle(ctx, () => staffSvc().privateData({ session, id: ctx.params.id }));
  },

  // PATCH /api/engine/admin/staff/:id {section: basic|booking|pay|private, data, base}
  async adminStaffPatch(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => staffSvc().patch({ session, id: ctx.params.id, body: ctx.request.body }));
  },

  // POST /api/engine/admin/staff/:id/rates {typeWork, rate, hourlyRate?, from, base}
  async adminStaffRate(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => staffSvc().addRate({ session, id: ctx.params.id, body: ctx.request.body }));
  },

  // POST /api/engine/admin/staff/:id/files — multipart: files, target=photo|document, kind, title, validUntil
  async adminStaffFileUpload(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () =>
      staffSvc().uploadFile({ session, id: ctx.params.id, body: ctx.request.body, files: ctx.request.files })
    );
  },

  // GET /api/engine/admin/staff/:id/files/:fileId — скан потоком (не кэшировать)
  async adminStaffFileDownload(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, async () => {
      const f = await staffSvc().download({ session, id: ctx.params.id, fileId: ctx.params.fileId });
      ctx.set('Content-Type', f.mime);
      ctx.set('Content-Length', String(f.size));
      ctx.set('Content-Disposition', f.disposition);
      ctx.set('Cache-Control', 'no-store');
      ctx.set('X-Content-Type-Options', 'nosniff');
      return f.stream;
    });
  },

  // PATCH /api/engine/admin/staff/:id/files/:fileId {kind?, title?, validUntil?}
  async adminStaffFileUpdate(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () =>
      staffSvc().updateFile({ session, id: ctx.params.id, fileId: ctx.params.fileId, body: ctx.request.body })
    );
  },

  // DELETE /api/engine/admin/staff/:id/files/:fileId
  async adminStaffFileDelete(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => staffSvc().deleteFile({ session, id: ctx.params.id, fileId: ctx.params.fileId }));
  },

  // POST /api/engine/admin/staff/:id/notes {text}
  async adminStaffNoteCreate(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => staffSvc().addNote({ session, id: ctx.params.id, body: ctx.request.body }));
  },

  // PATCH /api/engine/admin/staff/:id/notes/:noteId {text} — автор или владелец
  async adminStaffNoteUpdate(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () =>
      staffSvc().updateNote({ session, id: ctx.params.id, noteId: ctx.params.noteId, body: ctx.request.body })
    );
  },

  // DELETE /api/engine/admin/staff/:id/notes/:noteId — автор или владелец
  async adminStaffNoteDelete(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => staffSvc().deleteNote({ session, id: ctx.params.id, noteId: ctx.params.noteId }));
  },

  // ── Карточка сотрудника, шаг 4 (s225): создание, учётка, переименование, уход, стирание.
  // Ответы с паролем (создание, учётка) — не кэшировать.

  // POST /api/engine/admin/staff {name, position, tier?, hiredAt?, ratePercent?, rate?, private?, account?}
  async adminStaffCreate(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    ctx.set('Cache-Control', 'no-store');
    await handle(ctx, () => staffSvc().create({ session, body: ctx.request.body }));
  },

  // POST /api/engine/admin/staff/:id/account {action: create|disable|enable|reset_password}
  async adminStaffAccount(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    ctx.set('Cache-Control', 'no-store');
    await handle(ctx, () => staffSvc().account({ session, id: ctx.params.id, body: ctx.request.body }));
  },

  // POST /api/engine/admin/staff/:id/rename {name, base}
  async adminStaffRename(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => staffSvc().rename({ session, id: ctx.params.id, body: ctx.request.body }));
  },

  // GET /api/engine/admin/staff/:id/leave — предпросмотр «Завершить работу»
  async adminStaffLeavePreview(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => staffSvc().leavePreview({ session, id: ctx.params.id }));
  },

  // POST /api/engine/admin/staff/:id/leave {leftAt?, base}
  async adminStaffLeave(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => staffSvc().leave({ session, id: ctx.params.id, body: ctx.request.body }));
  },

  // POST /api/engine/admin/staff/:id/erase {confirmName, base} — через 3 года после ухода
  async adminStaffErase(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => staffSvc().erase({ session, id: ctx.params.id, body: ctx.request.body }));
  },

  // ── Карточка, фаза 2 (s231): договоры (только учёт), онбординг-чек-лист, «Мои данные»

  // POST /api/engine/admin/staff/:id/contracts {type, from, to?, probationUntil?, ico?, note?, base}
  async adminStaffContractCreate(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => staffSvc().addContract({ session, id: ctx.params.id, body: ctx.request.body }));
  },

  // PATCH /api/engine/admin/staff/:id/contracts/:contractId {поля договора, base}
  async adminStaffContractUpdate(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () =>
      staffSvc().updateContract({ session, id: ctx.params.id, contractId: ctx.params.contractId, body: ctx.request.body })
    );
  },

  // DELETE /api/engine/admin/staff/:id/contracts/:contractId?base=… — только не начавшийся
  async adminStaffContractDelete(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () =>
      staffSvc().deleteContract({ session, id: ctx.params.id, contractId: ctx.params.contractId, body: { base: ctx.query?.base } })
    );
  },

  // POST /api/engine/admin/staff/:id/onboarding/:itemId {done}
  async adminStaffOnboarding(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () =>
      staffSvc().setOnboarding({ session, id: ctx.params.id, itemId: ctx.params.itemId, body: ctx.request.body })
    );
  },

  // GET /api/engine/admin/staff-checklist-items — каталог своих пунктов (с выключенными)
  async adminStaffChecklistItems(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => staffSvc().checklistItems());
  },

  // POST /api/engine/admin/staff-checklist-items {title, positions}
  async adminStaffChecklistItemCreate(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => staffSvc().createChecklistItem({ session, body: ctx.request.body }));
  },

  // PATCH /api/engine/admin/staff-checklist-items/:itemId {title?, positions?, active?, order?}
  async adminStaffChecklistItemUpdate(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => staffSvc().updateChecklistItem({ session, itemId: ctx.params.itemId, body: ctx.request.body }));
  },

  // «Sklad — zásoby» (s251): смотреть, считать, приход, «došlo» — owner/manager/administrator;
  // позиции и настройки — руководство (проверка роли — в сервисе, цены администратору не отдаются).
  // GET /api/engine/admin/stock?archived=1
  async adminStockList(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    ctx.set('Cache-Control', 'no-store');
    await handle(ctx, () => stockSvc().list({ session, archived: ctx.query?.archived }));
  },

  // GET /api/engine/admin/stock/attention — «Сегодня» и кабинет администратора
  async adminStockAttention(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    ctx.set('Cache-Control', 'no-store');
    await handle(ctx, () => stockSvc().attention({ session }));
  },

  // GET /api/engine/admin/stock/order — «Co objednat»
  async adminStockOrder(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    ctx.set('Cache-Control', 'no-store');
    await handle(ctx, () => stockSvc().order({ session }));
  },

  // GET /api/engine/admin/stock/suggest — автодополнение названий, мест, поставщиков
  async adminStockSuggest(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    await handle(ctx, () => stockSvc().suggest({ session }));
  },

  // Фаза 3 (s261): GET /api/engine/admin/stock/report?month=YYYY-MM — «Spotřeba» (деньги — только руководству)
  async adminStockReport(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    ctx.set('Cache-Control', 'no-store');
    await handle(ctx, () => stockSvc().report({ session, month: ctx.query?.month }));
  },

  // GET /api/engine/admin/stock/moves?item=&before=&limit=
  async adminStockMoves(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    ctx.set('Cache-Control', 'no-store');
    await handle(ctx, () => stockSvc().moves({ session, item: ctx.query?.item, before: ctx.query?.before, limit: ctx.query?.limit }));
  },

  // GET /api/engine/admin/stock/items/:id — экран позиции (QR-ярлык)
  async adminStockItem(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    ctx.set('Cache-Control', 'no-store');
    await handle(ctx, () => stockSvc().item({ session, id: ctx.params.id }));
  },

  // POST /api/engine/admin/stock/items — все три роли (s257; цену сервис принимает только от руководства)
  async adminStockItemCreate(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    await handle(ctx, () => stockSvc().create({ session, body: ctx.request.body }));
  },

  // PATCH /api/engine/admin/stock/items/:id — все три роли (s257)
  async adminStockItemUpdate(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    await handle(ctx, () => stockSvc().update({ session, id: ctx.params.id, body: ctx.request.body }));
  },

  // POST /api/engine/admin/stock/items/:id/moves {kind, packs?, units?, mode?, note?}
  async adminStockMove(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    await handle(ctx, () => stockSvc().move({ session, id: ctx.params.id, body: ctx.request.body }));
  },

  // Фаза 2 (s252): заказы. GET /api/engine/admin/stock/orders — администратору без цен
  async adminStockOrders(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    ctx.set('Cache-Control', 'no-store');
    await handle(ctx, () => stockOrdersSvc().list({ session }));
  },

  // POST /api/engine/admin/stock/orders {supplier, lines, note?, expectedDays?, payment?, status?} — руководство
  async adminStockOrderCreate(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => stockOrdersSvc().create({ session, body: ctx.request.body }));
  },

  // PATCH /api/engine/admin/stock/orders/:id — руководство, пока ничего не пришло
  async adminStockOrderUpdate(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => stockOrdersSvc().update({ session, id: ctx.params.id, body: ctx.request.body }));
  },

  // POST /api/engine/admin/stock/orders/:id/send — «Objednáno»
  async adminStockOrderSend(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => stockOrdersSvc().send({ session, id: ctx.params.id }));
  },

  // POST /api/engine/admin/stock/orders/:id/close — отменить / закрыть без остатка
  async adminStockOrderClose(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => stockOrdersSvc().close({ session, id: ctx.params.id }));
  },

  // POST /api/engine/admin/stock/orders/:id/receive {lines, complete?, note?, cost?} — все три роли
  async adminStockOrderReceive(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    await handle(ctx, () => stockOrdersSvc().receive({ session, id: ctx.params.id, body: ctx.request.body }));
  },

  // POST /api/engine/admin/stock/orders/:id/cost {receipt, cost} — затрата к приходу без неё (руководство)
  async adminStockOrderCost(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => stockOrdersSvc().addCost({ session, id: ctx.params.id, body: ctx.request.body }));
  },

  // POST /api/engine/admin/stock/orders/:id/file?receipt= (multipart `files`) — фото чека прихода, все три роли
  async adminStockOrderFile(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    await handle(ctx, () => stockOrdersSvc().uploadFile({ session, id: ctx.params.id, receipt: ctx.query?.receipt, files: ctx.request.files }));
  },

  // GET /api/engine/admin/my-card — «Мои данные»: своя карточка, только чтение. Любая роль
  // сотрудника; карточка — по связи учётки (id из запроса не берётся), у владельца — 404.
  async adminMyCard(ctx) {
    const session = requireStaff(ctx);
    if (!session) return;
    ctx.set('Cache-Control', 'no-store');
    await handle(ctx, () => staffSvc().myCard({ session }));
  },

  async adminPendingBlocks(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    await handle(ctx, () => svc().adminPendingBlocks());
  },

  // POST /api/engine/admin/blocks/:id/approval {status:'approved'|'rejected', series?:boolean}
  async adminSetBlockApproval(ctx) {
    const session = requireManagement(ctx);
    if (!session) return;
    const b = ctx.request.body || {};
    await handle(ctx, () =>
      svc().adminSetBlockApproval(ctx.params.id, { status: b.status, series: b.series === true }, session)
    );
  },

  async adminDeleteBlock(ctx) {
    const session = requireAdmin(ctx);
    if (!session) return;
    const series = ctx.query.series === '1' || ctx.query.series === 'true';
    await handle(ctx, () => svc().adminDeleteBlock(ctx.params.id, { series }, session));
  },
};
