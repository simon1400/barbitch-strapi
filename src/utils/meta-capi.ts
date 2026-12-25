// Meta Conversions API ze Strapi (s354): událost Purchase po zaplacení voucheru.
// Protějšek web routy client/src/app/api/fb-capi/route.ts — stejné názvy env
// (PIXEL_ID, PIXEL_ACCESS_TOKEN, FB_TEST_EVENT_CODE). Bez Strapi a bez DB; síť přes `fetchImpl`.

import { hashHex, isLiveSite, normalizeEmail, normalizePhone } from './google-ads-dm';

export interface CapiConfig {
  pixelId: string;
  accessToken: string;
  testEventCode?: string;
}

/** null — není nastaveno, nebo to není ostrý web (localhost, testovací prostředí). */
export function capiConfig(env: Record<string, string | undefined> = process.env): CapiConfig | null {
  if (!isLiveSite(env) || !env.PIXEL_ID || !env.PIXEL_ACCESS_TOKEN) return null;
  return { pixelId: env.PIXEL_ID, accessToken: env.PIXEL_ACCESS_TOKEN, testEventCode: env.FB_TEST_EVENT_CODE || undefined };
}

type ClickTouch = { fbclid?: string; ts?: string } | null | undefined;

/** `_fbc` z cookie, jinak sestavené z fbclid návštěvy (formát Meta: fb.1.<čas prokliku>.<fbclid>). */
export function fbcOf(cookie: string | undefined, attribution: { first?: ClickTouch; last?: ClickTouch } | null): string | undefined {
  if (cookie) return cookie;
  const t = [attribution?.last, attribution?.first].find((x) => x?.fbclid);
  const ms = t?.ts ? Date.parse(t.ts) : NaN;
  return t && Number.isFinite(ms) ? `fb.1.${ms}.${t.fbclid}` : undefined;
}

export interface PurchaseInput {
  eventId: string;
  paidAt: Date;
  value: number;
  sourceUrl: string;
  email?: string | null;
  phone?: string | null;
  fbp?: string;
  fbc?: string;
  externalId?: string;
  ip?: string;
  userAgent?: string;
}

export function buildPurchaseEvent(p: PurchaseInput): Record<string, unknown> {
  const user: Record<string, string> = {};
  if (p.email?.trim()) user.em = hashHex(normalizeEmail(p.email));
  // Meta chce telefon s předvolbou, ale bez „+“
  if (p.phone?.trim()) user.ph = hashHex(normalizePhone(p.phone).replace(/\D/g, ''));
  if (p.externalId) user.external_id = hashHex(p.externalId.trim().toLowerCase());
  if (p.fbp) user.fbp = p.fbp;
  if (p.fbc) user.fbc = p.fbc;
  if (p.ip) user.client_ip_address = p.ip;
  if (p.userAgent) user.client_user_agent = p.userAgent;
  return {
    event_name: 'Purchase',
    event_time: Math.floor(p.paidAt.getTime() / 1000),
    event_id: p.eventId,
    event_source_url: p.sourceUrl,
    action_source: 'website',
    user_data: user,
    custom_data: { currency: 'CZK', value: p.value },
  };
}

export async function sendCapi(cfg: CapiConfig, event: Record<string, unknown>, fetchImpl: typeof fetch = fetch) {
  const url = `https://graph.facebook.com/v22.0/${cfg.pixelId}/events?access_token=${encodeURIComponent(cfg.accessToken)}`;
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ data: [event], ...(cfg.testEventCode && { test_event_code: cfg.testEventCode }) }),
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, any>;
  return { ok: res.ok, status: res.status, body };
}
