/**
 * Doklad, že klientka mohla nabídky odmítnout už při zadání e-mailu (s340, § 7 odst. 3
 * zák. 480/2004 Sb.): web posílá s rezervací / objednávkou `marketing: { optOut, notice }`.
 * `notice` = verze textu, kterou viděla. Text se NIKDY nepřepisuje — změna = nový klíč
 * (a stejný text v client/src/components/form/EmailOptOut.tsx, hlídá test).
 *
 * Nezaškrtnuto = „mohla odmítnout a neodmítla“, NE souhlas: dřívější odhlášení se tím neruší.
 */
export const MARKETING_NOTICES = {
  'form-2026-12': 'Nepřeji si dostávat nabídky salonu Bar.Bitch e-mailem.',
  'mail-2026-12':
    'Na tento e-mail vám můžeme občas poslat nabídku našich služeb. Pokud si to nepřejete, odhlaste se jedním kliknutím.',
} as const
export type MarketingNoticeKey = keyof typeof MARKETING_NOTICES

/** Kde se klientka k nabídkám vyjádřila (nebo kde mohla). */
export type MarketingNoticeSource = 'booking' | 'voucher' | 'confirmation'

export interface MarketingNotice {
  optOut: boolean
  notice: MarketingNoticeKey
}

/** Údaj z prohlížeče; neznámá verze nebo jiný tvar → null (= zaškrtávátko se neukázalo). */
export const parseMarketing = (v: unknown): MarketingNotice | null => {
  if (!v || typeof v !== 'object') return null
  const { optOut, notice } = v as Record<string, unknown>
  if (typeof optOut !== 'boolean' || typeof notice !== 'string') return null
  if (!Object.prototype.hasOwnProperty.call(MARKETING_NOTICES, notice)) return null
  return { optOut, notice: notice as MarketingNoticeKey }
}

export interface MarketingNoticeEntry extends MarketingNotice {
  at: string
  source: MarketingNoticeSource
}

/** Pole `marketingNotice`: první a poslední záznam (první = kdy to poprvé mohla odmítnout). */
export const nextNotice = (prev: any, entry: MarketingNoticeEntry) => ({
  first: prev?.first?.at ? prev.first : entry,
  last: entry,
})
