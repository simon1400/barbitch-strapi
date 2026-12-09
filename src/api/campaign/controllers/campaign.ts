// @ts-nocheck
// Ручка маркетинговых рассылок. Гейт — JWT владельца (тот же admin-jwt, что у
// движка: Strapi-стратегии наш HS256-токен не знают, поэтому роут auth:false
// и проверка делается вручную — паттерн s78/s171).

import { isManagementRole, tokenFromCtx, verifySession } from '../../../utils/admin-jwt';
import { CampaignError } from '../services/campaign';

const ownerOnly = (ctx) => {
  const session = verifySession(tokenFromCtx(ctx));
  if (session && session.role === 'owner') return session;
  ctx.status = 401;
  ctx.body = { error: { status: 401, code: 'owner_only', message: 'Kampaně může spravovat jen majitel' } };
  return null;
};

export default {
  // POST /api/campaign/send {template, subject, recipients:[{email,variables}], source?}
  async send(ctx) {
    const session = verifySession(tokenFromCtx(ctx));
    if (!session || session.role !== 'owner') {
      ctx.status = 401;
      ctx.body = {
        error: { status: 401, code: 'owner_only', message: 'Rozesílat kampaně může jen majitel' },
      };
      return;
    }
    try {
      ctx.body = await strapi.service('api::campaign.campaign').send(ctx.request.body || {}, session);
    } catch (e) {
      if (e instanceof CampaignError) {
        ctx.status = e.status;
        ctx.body = { error: { status: e.status, code: e.code, message: e.message } };
        return;
      }
      strapi.log.error('campaign send error:', e);
      ctx.status = 500;
      ctx.body = { error: { status: 500, code: 'internal', message: 'Internal error' } };
    }
  },

  // POST /api/campaign/voucher-confirmation {email, buyerName, recipientName, voucherId, validUntil}
  // Письмо «voucher zaplacen» одному покупателю. До s182 админка стучалась прямо
  // в client-роут, открытый в интернет без авторизации.
  async voucherConfirmation(ctx) {
    const session = verifySession(tokenFromCtx(ctx));
    if (!session || !isManagementRole(session.role)) {
      ctx.status = 401;
      ctx.body = {
        error: { status: 401, code: 'owner_only', message: 'Potvrzení voucheru může odeslat jen vedení salonu' },
      };
      return;
    }
    try {
      const body = ctx.request.body || {};
      // s329: tištěný voucher nedostane PDF e-mailem žádnou cestou (PAPER_VOUCHER_PROMPT.md, invariant 3)
      const idForPaper = String(body.voucherId || '').trim();
      if (Number(body.attachPdfSum) > 0 && idForPaper) {
        const paper = await strapi.db.query('api::voucher.voucher').findOne({
          where: { idVoucher: idForPaper, deliveryMethod: { $in: ['pickup', 'post', 'post_registered', 'alzabox', 'handover'] } },
          select: ['id'],
        });
        if (paper) {
          ctx.status = 409;
          ctx.body = {
            error: {
              status: 409,
              code: 'paper_voucher',
              message: 'Tištěný voucher — PDF se e-mailem neposílá. E-maily o přípravě jdou z bloku „Tištěné vouchery“.',
            },
          };
          return;
        }
      }
      ctx.body = await strapi.service('api::campaign.campaign').sendVoucherConfirmation(body, session);
      // s325: письмо к оплате картой, которое Comgate-путь не смог отправить, досылают этой формой —
      // отмечаем его отправленным, чтобы ваучер ушёл из «Сегодня» и из предупреждения в «Potvrzení voucheru».
      const idVoucher = String(body.voucherId || '').trim();
      if (idVoucher) {
        await strapi.db
          .query('api::voucher-payment.voucher-payment')
          .updateMany({ where: { idVoucher, paymentStatus: 'paid', mailSentAt: { $null: true } }, data: { mailSentAt: new Date() } })
          .catch((err) => strapi.log.error(`voucher confirmation: mailSentAt ${idVoucher} — ${err.message}`));
      }
    } catch (e) {
      if (e instanceof CampaignError) {
        ctx.status = e.status;
        ctx.body = { error: { status: e.status, code: e.code, message: e.message } };
        return;
      }
      strapi.log.error('voucher confirmation error:', e);
      ctx.status = 500;
      ctx.body = { error: { status: 500, code: 'internal', message: 'Internal error' } };
    }
  },

  // s323: отложенные кампании — список, отмена, тест владельцу. Только владелец.
  async scheduledList(ctx) {
    if (!ownerOnly(ctx)) return;
    ctx.body = { data: await strapi.service('api::campaign.scheduled').list() };
  },

  async scheduledCancel(ctx) {
    if (!ownerOnly(ctx)) return;
    const r = await strapi.service('api::campaign.scheduled').cancel(String(ctx.params.id || ''));
    if (!r.ok) {
      ctx.status = r.code === 'not_found' ? 404 : 409;
      ctx.body = {
        error: {
          status: ctx.status,
          code: r.code,
          message: r.code === 'not_found' ? 'Kampaň nenalezena' : 'Zrušit lze jen naplánovanou kampaň',
        },
      };
      return;
    }
    ctx.body = { ok: true };
  },

  async scheduledTest(ctx) {
    if (!ownerOnly(ctx)) return;
    try {
      const r = await strapi.service('api::campaign.scheduled').test(String(ctx.params.id || ''));
      if (!r) {
        ctx.status = 404;
        ctx.body = { error: { status: 404, code: 'not_found', message: 'Kampaň nenalezena' } };
        return;
      }
      ctx.body = r;
    } catch (e) {
      strapi.log.error('scheduled campaign test error:', e);
      ctx.status = 500;
      ctx.body = { error: { status: 500, code: 'internal', message: 'Internal error' } };
    }
  },
};
