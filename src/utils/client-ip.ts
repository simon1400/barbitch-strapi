/**
 * Adresa návštěvníka pro limity podle IP (s334).
 *
 * Strapi poslouchá jen na 127.0.0.1:1350 a před ním je nginx, takže
 * `ctx.request.ip` bez `proxy` v config/server.ts je u všech 127.0.0.1 —
 * limity (ověření voucheru 10/h, poptávky firem 5/h, engine 300/5 min,
 * přihlášení…) pak byly společné pro celý web.
 *
 * nginx (sites-enabled/strapi.barbitch.cz) posílá `X-Real-IP $remote_addr`
 * a hodnotu od návštěvníka přepisuje. Hlavičce věříme jen u spojení
 * z loopbacku (= přes nginx na tomtéž stroji); `X-Forwarded-For` nebereme,
 * první položku v něm si návštěvník může napsat sám. `proxy: true` by bez
 * `maxIpsCount` dělal totéž chybně (bere první položku X-Forwarded-For).
 */
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

export const clientIp = (ctx: any): string => {
  const peer = String(ctx?.req?.socket?.remoteAddress || ctx?.request?.ip || '');
  if (LOOPBACK.has(peer)) {
    const real = String(ctx?.request?.header?.['x-real-ip'] || '').trim();
    if (real) return real;
  }
  return peer || 'unknown';
};
