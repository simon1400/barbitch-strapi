// Cena jedné nálepky bitchcard podle KARETNÍHO ROKU (rok návštěvy), rozhodnutí majitele 26. 12. 2026:
// do konce 2026 je nálepka za 1 000 Kč, od 1. 1. 2027 za 2 000 Kč. Odměny zůstávají na 3. / 5. / 8. nálepce.
//
// `reward.thresholdKc` v databázi je práh v základu 1 000 Kč za nálepku (3000 = 3 nálepky) a NEMĚNÍ SE:
// skutečný práh daného roku počítá thresholdFor(). Díky tomu karta 2026 doběhne podle starých
// pravidel (i při pozdním začtení prosincové návštěvy v lednu) a přepnutí nevyžaduje zásah 1. 1.
// Stejné pravidlo v adminu: admin/src/lib/loyaltyRules.ts.
export const BASE_STAMP_KC = 1000;

export const stampKcFor = (cardYear: number): number => (Number(cardYear) >= 2027 ? 2000 : BASE_STAMP_KC);

export const thresholdFor = (thresholdKc: unknown, cardYear: number): number =>
  (Number(thresholdKc) / BASE_STAMP_KC) * stampKcFor(cardYear);
