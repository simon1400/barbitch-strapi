// Расход рекламы Meta через Marketing API (s338): только чтение (`ads_read`).
// Без Strapi и БД: сеть — через переданный fetch (в тестах заглушка).
// Токен — в заголовке, а не в адресе, чтобы он не попал в логи и тексты ошибок; страницы листаем
// по курсору `after`, а не по `paging.next` (в нём Meta возвращает токен).
// Справка: https://developers.facebook.com/docs/marketing-api/insights

const FIELDS = 'campaign_id,campaign_name,adset_name,ad_id,ad_name,spend,clicks,impressions';
const PAGE = 500;
const MAX_PAGES = 40;

export interface MetaConfig {
  token: string;
  /** act_… */
  account: string;
  version: string;
}

/** Конфиг из env; null — Meta не подключена. */
export function metaConfig(env: Record<string, string | undefined> = process.env): MetaConfig | null {
  const token = (env.META_ADS_TOKEN || '').trim();
  const raw = (env.META_AD_ACCOUNT_ID || '').trim();
  if (!token || !raw) return null;
  return { token, account: raw.startsWith('act_') ? raw : `act_${raw}`, version: (env.META_API_VERSION || 'v24.0').trim() };
}

/** Строки расхода по объявлениям и дням в формате загрузки (`checkIngest`). */
export async function fetchMetaSpend(cfg: MetaConfig, range: { from: string; to: string }, fetchImpl: typeof fetch = fetch) {
  const rows: Record<string, unknown>[] = [];
  let after = '';
  for (let page = 0; page < MAX_PAGES; page++) {
    const q = new URLSearchParams({
      level: 'ad',
      time_increment: '1',
      fields: FIELDS,
      time_range: JSON.stringify({ since: range.from, until: range.to }),
      limit: String(PAGE),
      ...(after ? { after } : {}),
    });
    const res = await fetchImpl(`https://graph.facebook.com/${cfg.version}/${cfg.account}/insights?${q}`, {
      headers: { Authorization: `Bearer ${cfg.token}` },
      signal: AbortSignal.timeout(60000),
    });
    const json: any = await res.json().catch(() => null);
    if (!res.ok || !json || !Array.isArray(json.data)) {
      const e = json?.error;
      throw new Error(`Meta ${res.status}: ${e?.message || 'neočekávaná odpověď'}${e?.code ? ` (code ${e.code})` : ''}`.slice(0, 300));
    }
    for (const r of json.data) {
      rows.push({
        date: r.date_start,
        campaignId: r.campaign_id,
        campaignName: r.campaign_name,
        adsetName: r.adset_name,
        adId: r.ad_id,
        adName: r.ad_name,
        costKc: r.spend,
        clicks: r.clicks,
        impressions: r.impressions,
      });
    }
    after = json.paging?.next ? json.paging?.cursors?.after || '' : '';
    if (!after) return rows;
  }
  throw new Error('Meta: příliš mnoho stránek');
}
