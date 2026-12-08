/**
 * «Работает как мастер» (s249): мастер ИЛИ управляющая/администратор (s325) с флагом `alsoMaster`.
 *
 * Управляющая (s213) — не мастер: колонки в календаре нет, на сайте её нет. С s249
 * она может параллельно принимать клиенток — тогда на карточке `alsoMaster = true`
 * и для календаря, сайта, rebook, дозаписей, отпусков, плана и карточки сотрудника
 * она такой же мастер. Роль входа и всё «управляющее» (výkaz, поручения, push) —
 * по-прежнему по `position = 'manager'`.
 *
 * 🟥 Кто мастер — решать ТОЛЬКО через этот файл (и его зеркало admin/src/lib/worksAsMaster.ts),
 * а не сравнением `position === 'master'`.
 * s325: тот же флаг и у администратора (совместитель мастер + администратор): роль входа
 * administrator, а для календаря, сайта и т.д. — мастер.
 * Флаг у другой должности игнорируется. NULL у старых строк = false
 * (фильтр `$eq: true` их не берёт — гоча `$ne` + NULL сюда не относится).
 */
/** Должности, которым можно поставить «работает и мастером» (`alsoMaster`). */
export const ALSO_MASTER_POSITIONS = ['manager', 'administrator'] as const;

export const canAlsoBeMaster = (position: unknown): boolean =>
  (ALSO_MASTER_POSITIONS as readonly unknown[]).includes(position);

export const worksAsMaster = (p: any): boolean =>
  p?.position === 'master' || (canAlsoBeMaster(p?.position) && p?.alsoMaster === true);

/** То же условием для `filters` Strapi (вкладывать рядом с остальными ключами). */
export const WORKS_AS_MASTER_FILTER = {
  $or: [
    { position: { $eq: 'master' } },
    ...ALSO_MASTER_POSITIONS.map((position) => ({ position: { $eq: position }, alsoMaster: { $eq: true } })),
  ],
};
