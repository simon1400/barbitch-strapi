export default {
  routes: [
    {
      method: 'POST',
      path: '/campaign/send',
      handler: 'campaign.send',
      config: {
        // auth:false — проверку роли делает контроллер (наш HS256 admin-jwt)
        auth: false,
        policies: [],
        middlewares: [],
      },
    },
    {
      // Письмо «voucher zaplacen» одному покупателю (страница «Potvrzení voucheru»).
      // Тот же прокси, что у рассылок: владелец → Strapi → client-роут с секретом.
      method: 'POST',
      path: '/campaign/voucher-confirmation',
      handler: 'campaign.voucherConfirmation',
      config: {
        auth: false,
        policies: [],
        middlewares: [],
      },
    },
    // s323: отложенные кампании (владелец; проверка роли в контроллере)
    { method: 'GET', path: '/campaign/scheduled', handler: 'campaign.scheduledList', config: { auth: false, policies: [], middlewares: [] } },
    { method: 'POST', path: '/campaign/scheduled/:id/cancel', handler: 'campaign.scheduledCancel', config: { auth: false, policies: [], middlewares: [] } },
    { method: 'POST', path: '/campaign/scheduled/:id/test', handler: 'campaign.scheduledTest', config: { auth: false, policies: [], middlewares: [] } },
  ],
};
