// @ts-nocheck
// Движок бронирования (own-booking): availability / holds / bookings / admin-операции.
// Пишет ТОЛЬКО в наши коллекции (booking/client/slot-hold/time-block), к Noona не ходит.
//
// Горячий путь записи (holds, bookings) — raw SQL через strapi.db.connection (Knex):
//   - транзакции + Postgres EXCLUDE-constraint (backup/engine_db_migrate.mjs) исключают
//     двойную бронь на уровне БД (код 23P01 → 409 slot_taken);
//   - raw-вставка брони заполняет link-таблицы как documents API: bookings_client_lnk
//     (1 строка, clients без D&P) и bookings_employee_lnk (2 строки — draft+published
//     id персонала, проверено по данным зеркала);
//   - engine_employee_id (documentId персонала) — денормализованная колонка ТОЛЬКО
//     для EXCLUDE-constraint; чтение занятости идёт по link-таблицам/relations.
// Чтения — documents API (объёмы дневные, дешёво).

import crypto from 'crypto';
import {
  CANCEL_MIN_HOURS,
  HOLD_TTL_MIN,
  LOAD_WINDOW_RADIUS_DAYS,
  MIN_LEAD_MIN,
  STEP_MIN,
  buildComboTitle,
  calcJuniorPrice,
  computePricing,
  dayAvailability,
  minToHHMM,
  parseSessionKey,
  pragueDateOf,
  pragueMinOf,
  pragueMinToUtcIso,
  selectEmployee,
  utcToPragueMinClamped,
  withoutOwnHolds,
} from './slots-core';
import { sanitizeAttribution } from './attribution-core';
import { occupancyFilters } from './booking-kind';
import { isFreeKorekceItem, isQualifyingVisit, korekceWindowStart } from './korekce-core';
import { classifyTitle } from './upsell-core';
import { findSessionPersonal } from '../../../utils/staff-identity';
import { withBookingClientNote } from '../../../utils/client-note';
import { parseMarketing } from '../../../utils/marketing-notice';
import {
  internalPayrollComment,
  internalPayrollSum,
  internalServiceTitles,
} from './internal-payroll';
import { WORKS_AS_MASTER_FILTER } from '../../../utils/works-as-master';
import { showsOnline } from '../../../utils/online-booking';

const SALON_SERVICE_UID = 'api::salon-service.salon-service';
const SLOT_HOLD_UID = 'api::slot-hold.slot-hold';
const BOOKING_UID = 'api::booking.booking';
const CLIENT_UID = 'api::client.client';
const PERSONAL_UID = 'api::personal.personal';
const SALON_HOUR_UID = 'api::salon-hour.salon-hour';
const TIME_BLOCK_UID = 'api::time-block.time-block';

const MAX_RANGE_DAYS = 120; // потолок окна availability за один запрос (сайт просит ~3,5 месяца, как в Noona-флоу)
const NEAREST_DAYS = 60; // окно «nejbližší termín» в списке мастеров — не шире календаря сайта
const PG_EXCLUSION_VIOLATION = '23P01';

// Имя join-таблицы и её колонок берём из МЕТАДАННЫХ Strapi, а не хардкодом:
// длинные идентификаторы Strapi укорачивает с хэшем, и угаданное имя молча
// разошлось бы с реальной схемой (insert упал бы только в рантайме на проде).
const joinTableOf = (uid, attrName) => {
  const jt = strapi.db.metadata.get(uid)?.attributes?.[attrName]?.joinTable;
  if (!jt?.name || !jt?.joinColumn?.name || !jt?.inverseJoinColumn?.name) return null;
  return { table: jt.name, sourceCol: jt.joinColumn.name, targetCol: jt.inverseJoinColumn.name };
};
const OWN_BLOCK_PREFIX = 'own|'; // noonaKey engine-блоков — реконсайл зеркала их не трогает
// Блоки планового графика мастера (s218, services/master-schedule.ts): ведёт только план,
// из календаря их не правят и не удаляют — иначе ежечасный reconcile вернул бы их обратно.
const PLAN_BLOCK_PREFIX = 'own|plan|';
const isPlanBlock = (block) => String(block?.noonaKey || '').startsWith(PLAN_BLOCK_PREFIX);
const assertNotPlanBlock = (block) => {
  if (isPlanBlock(block)) {
    throw new EngineError(409, 'plan_block', 'Blok je z plánu směn — změňte ho v modulu Plán směn');
  }
};
// Руководство (владелец + управляющая, s213): его блоки и правки действуют сразу.
const isManagementSession = (session) => session?.role === 'owner' || session?.role === 'manager';
// Блоки, заведённые администратором, вступают в силу только после подтверждения владельцем.
// approvalStatus: approved (действует) | pending (ждёт владельца) | rejected (отклонён).
// Легаси-строки (созданные до этой правки) и зеркальные Noona-блоки имеют NULL → approved.
const BLOCK_APPROVED = 'approved';
const BLOCK_PENDING = 'pending';
const BLOCK_REJECTED = 'rejected';
// Очистка предложения правки блока (s218): применено, отклонено или перебито руководством.
const BLOCK_PROPOSAL_CLEAR = {
  proposedStartsAt: null,
  proposedEndsAt: null,
  proposedTitle: null,
  proposedByName: null,
  proposedAt: null,
};
const RESCHEDULE_LIMIT = 3; // максимум самостоятельных переносов одной брони клиентом

// Формат даты для журнала действий: «pá 17.7.» (день недели + D.M., без года).
const CS_DOW = ['ne', 'po', 'út', 'st', 'čt', 'pá', 'so']; // index = getUTCDay (0=ne)
const fmtDay = (d) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d || ''))) return String(d || '');
  const dt = new Date(`${d}T00:00:00Z`);
  return `${CS_DOW[dt.getUTCDay()]} ${dt.getUTCDate()}.${dt.getUTCMonth() + 1}.`;
};
const blokPluralCs = (n) => (n === 1 ? 'blok' : n >= 2 && n <= 4 ? 'bloky' : 'bloků');

// Исходный визит бесплатной коррекции (s210) в ответе календаря: поля для карточки
// «Korekce po návštěvě». Мастеру — без денег (визит может быть чужим).
const KOREKCE_OF_FIELDS = ['date', 'startsAt', 'employeeNameRaw', 'services', 'totalPrice', 'status'];
const korekceOfForMaster = (k) => ({
  documentId: k.documentId,
  date: k.date,
  startsAt: k.startsAt,
  employeeNameRaw: k.employeeNameRaw,
  status: k.status,
});

// Названия услуг брони одной строкой «A + B» — для журнала действий.
// Снапшот приходит и массивом (документ Strapi, json-поле), и строкой (наш upd.services).
const svcTitlesOf = (raw) => {
  let arr = raw;
  if (typeof raw === 'string') {
    try {
      arr = JSON.parse(raw);
    } catch {
      return '';
    }
  }
  return Array.isArray(arr) ? arr.map((s) => s?.title || '').filter(Boolean).join(' + ') : '';
};
// Снапшот услуг брони массивом (json-поле или JSON-строка); битый → []
const svcArrayOf = (raw) => {
  let arr = raw;
  if (typeof raw === 'string') {
    try {
      arr = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  return Array.isArray(arr) ? arr : [];
};
// «1 200 Kč» / «—» — деньги в деталях журнала
const fmtKcLog = (v) => (v == null || v === '' ? '—' : `${Number(v)} Kč`);
// Значение «старое → новое» (если не изменилось — просто новое)
const arrowLog = (before, after) => (before === after ? String(after) : `${before} → ${after}`);

/** Ошибка с HTTP-статусом — контроллер мапит в ответ. */
export class EngineError extends Error {
  status: number;
  code: string;
  constructor(status, code, message) {
    super(message || code);
    this.status = status;
    this.code = code;
  }
}

const genDocumentId = (): string => {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = crypto.randomBytes(24);
  let s = '';
  for (let i = 0; i < 24; i++) s += alphabet[bytes[i] % alphabet.length];
  return s;
};

const addDays = (dateStr: string, n: number): string => {
  const [y, m, d] = dateStr.split('-').map(Number);
  const x = new Date(Date.UTC(y, m - 1, d + n));
  return `${x.getUTCFullYear()}-${String(x.getUTCMonth() + 1).padStart(2, '0')}-${String(x.getUTCDate()).padStart(2, '0')}`;
};

const listDates = (fromDate: string, toDate: string): string[] => {
  const out = [];
  let cur = fromDate;
  let guard = 0;
  while (cur <= toDate && guard < MAX_RANGE_DAYS) {
    out.push(cur);
    cur = addDays(cur, 1);
    guard += 1;
  }
  return out;
};

const isDateStr = (s): boolean => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

// Телефон → канонический вид: +<код><номер>; 9 цифр без кода → чешский +420
export const normalizePhone = (raw): string => {
  let s = String(raw || '').replace(/[\s\-().]/g, '');
  if (!s) return '';
  if (s.startsWith('00')) s = `+${s.slice(2)}`;
  if (!s.startsWith('+')) {
    const digits = s.replace(/\D/g, '');
    s = digits.length === 9 ? `+420${digits}` : digits ? `+${digits}` : '';
  }
  return s;
};

export default {
  // ── каталог ──

  async resolveService(serviceDocId) {
    if (!serviceDocId) throw new EngineError(400, 'service_required', 'Parametr service je povinný');
    let svc = await strapi.documents(SALON_SERVICE_UID).findOne({
      documentId: serviceDocId,
      populate: { variants: true, modifiers: true, icon: true, restrictions: true },
    });
    if (!svc) {
      // легаси-ссылки (/cenik, старые письма) несут Noona event_type id базовой услуги
      const byNoona = await strapi.documents(SALON_SERVICE_UID).findMany({
        filters: { noonaBaseId: serviceDocId },
        populate: { variants: true, modifiers: true, icon: true, restrictions: true },
        limit: 1,
      });
      svc = byNoona[0] || null;
    }
    if (!svc || svc.active === false) throw new EngineError(404, 'service_not_found', 'Služba nenalezena nebo je vypnutá');
    return svc;
  },

  // ── публичный каталог (сайт, auth:false + rate-limit) ──

  shapeService(svc) {
    return {
      id: svc.documentId,
      title: svc.title,
      category: svc.category || '',
      durationMin: svc.durationMin,
      price: svc.price,
      description: svc.description || '',
      iconUrl: svc.icon?.formats?.thumbnail?.url || svc.icon?.url || null,
      variants: (svc.variants || []).map((v) => ({
        label: v.label,
        priceDiff: v.priceDiff || 0,
        durationDiff: v.durationDiff || 0,
        description: v.description || '',
      })),
      modifiers: (svc.modifiers || []).map((m) => ({
        key: m.key,
        label: m.label,
        priceDiff: m.priceDiff || 0,
        durationDiff: m.durationDiff || 0,
        group: m.group || '',
        description: m.description || '',
      })),
    };
  },

  async publicCatalog() {
    const list = await strapi.documents(SALON_SERVICE_UID).findMany({
      filters: { active: true, onlineBookable: true },
      sort: ['categoryOrder:asc', 'order:asc', 'title:asc'],
      populate: { variants: true, modifiers: true, icon: true },
      limit: 500,
    });
    const groups = [];
    const byCat = new Map();
    for (const s of list) {
      const cat = s.category || 'Ostatní';
      if (!byCat.has(cat)) {
        const g = { title: cat, services: [] };
        byCat.set(cat, g);
        groups.push(g);
      }
      byCat.get(cat).services.push(this.shapeService(s));
    }
    return { groups };
  },

  async publicService(serviceDocId) {
    const svc = await this.resolveService(serviceDocId);
    if (svc.onlineBookable === false) {
      throw new EngineError(404, 'service_not_bookable', 'Služba není dostupná pro online rezervaci');
    }
    return this.shapeService(svc);
  },

  // ── ограничения мастера по варианту/дополнениям (salon-service.restrictions) ──
  // Семантика поля: null/отсутствует = мастеру разрешено ВСЁ (легаси-услуги без
  // ограничений работают как раньше), массив = белый список; пустой массив =
  // «только базовая услуга» / «без дополнений».

  restrictionsMap(svc) {
    const map = new Map();
    for (const r of svc?.restrictions || []) {
      if (!r?.personalDocId) continue;
      map.set(String(r.personalDocId), {
        variants: Array.isArray(r.allowedVariants) ? r.allowedVariants.map(String) : null,
        modifiers: Array.isArray(r.allowedModifiers) ? r.allowedModifiers.map(String) : null,
      });
    }
    return map;
  },

  employeeAllowsSelection(rule, variantLabel, modifierKeys) {
    if (!rule) return true;
    if (variantLabel && rule.variants && !rule.variants.includes(String(variantLabel))) return false;
    if (rule.modifiers) {
      for (const k of modifierKeys || []) if (!rule.modifiers.includes(String(k))) return false;
    }
    return true;
  },

  // Отсев мастеров, которым выбранная комбинация не разрешена. Применяется только
  // на публичных путях (сайт): у админа в календаре ограничение — подсказка, не запрет.
  filterEmployeesBySelection(svc, employees, variantLabel, modifierKeys) {
    const rules = this.restrictionsMap(svc);
    if (!rules.size) return employees;
    const keys = Array.isArray(modifierKeys) ? modifierKeys.filter(Boolean) : [];
    return employees.filter((e) => this.employeeAllowsSelection(rules.get(e.documentId), variantLabel, keys));
  },

  // variantLabel/modifierKeys — выбор клиента с шага /extras: мастера, которым эта
  // комбинация не разрешена, в список не попадают (hiddenByRestrictions — сколько отсеяно).
  async publicServiceEmployees(serviceDocId, variantLabel = null, modifierKeys = []) {
    const svc = await this.resolveService(serviceDocId);
    const all = await strapi.documents(PERSONAL_UID).findMany({
      status: 'published',
      filters: { isActive: true, ...WORKS_AS_MASTER_FILTER, services: { documentId: { $eq: svc.documentId } } },
      fields: ['name', 'tier', 'onlineBooking'],
      populate: { photo: true },
      limit: 100,
    });
    const visible = all.filter(showsOnline); // снятые с сайта (s361) не считаются и «скрытыми по варианту»
    const employees = this.filterEmployeesBySelection(svc, visible, variantLabel, modifierKeys);
    const nearest = await this._nearestDates(svc, employees, variantLabel, modifierKeys);
    return {
      serviceId: svc.documentId,
      hiddenByRestrictions: visible.length - employees.length,
      employees: employees.map((e) => ({
        documentId: e.documentId,
        name: e.name,
        tier: e.tier === 'junior' ? 'junior' : 'senior',
        photoUrl: e.photo?.formats?.thumbnail?.url || e.photo?.url || null,
        // ближайший свободный день; null — нет в ближайшие NEAREST_DAYS; undefined — посчитать не удалось
        nearestDate: nearest ? nearest.get(e.documentId) ?? null : undefined,
      })),
    };
  },

  // Ближайший свободный день каждого мастера (s361): Map documentId → YYYY-MM-DD.
  // Только подсказка в списке: не посчиталось — null, список отдаём без дат.
  async _nearestDates(svc, employees, variantLabel, modifierKeys) {
    if (!employees.length) return new Map();
    try {
      const today = pragueDateOf(new Date());
      const { days } = await this.getAvailability({
        serviceDocId: svc.documentId,
        variantLabel,
        modifierKeys,
        employee: 'any',
        fromDate: today,
        toDate: addDays(today, NEAREST_DAYS),
      });
      const out = new Map();
      for (const day of days) {
        for (const slot of day.slots) {
          for (const id of slot.employees) if (!out.has(id)) out.set(id, day.date);
        }
      }
      return out;
    } catch (e) {
      strapi.log.warn(`nearest dates failed: ${e.message}`);
      return null;
    }
  },

  resolveVariantAndModifiers(svc, variantLabel, modifierKeys) {
    let variant = null;
    if (variantLabel) {
      variant = (svc.variants || []).find((v) => v.label === variantLabel) || null;
      if (!variant) throw new EngineError(400, 'variant_not_found', `Varianta „${variantLabel}“ nenalezena`);
    }
    const keys = Array.isArray(modifierKeys) ? modifierKeys.filter(Boolean) : [];
    const byKey = new Map((svc.modifiers || []).map((m) => [m.key, m]));
    const mods = keys.map((k) => {
      const m = byKey.get(k);
      if (!m) throw new EngineError(400, 'modifier_not_found', `Doplněk „${k}“ nenalezen`);
      return m;
    });
    // взаимоисключающие группы: максимум один модификатор на группу (s55)
    const seenGroups = new Set();
    for (const m of mods) {
      if (!m.group) continue;
      if (seenGroups.has(m.group)) throw new EngineError(400, 'modifier_group_conflict', `Doplňky skupiny „${m.group}“ se navzájem vylučují`);
      seenGroups.add(m.group);
    }
    return { variant, modifiers: mods };
  },

  buildServiceSnapshot(svc, variant, modifiers, pricing) {
    const title = buildComboTitle(svc.title, [variant?.label, ...modifiers.map((m) => m.label)].filter(Boolean));
    return [
      {
        title,
        price: pricing.price,
        durationMin: pricing.durationMin,
        serviceDocId: svc.documentId,
        base: svc.title,
        variant: variant?.label || null,
        modifiers: modifiers.map((m) => m.key),
        seniorPrice: pricing.seniorPrice,
      },
    ];
  },

  async listEmployeesForService(serviceDocId) {
    return strapi.documents(PERSONAL_UID).findMany({
      status: 'published',
      filters: { isActive: true, ...WORKS_AS_MASTER_FILTER, services: { documentId: { $eq: serviceDocId } } },
      fields: ['name', 'tier', 'bookingPriority', 'noonaEmployeeId', 'onlineBooking'],
      limit: 100,
    });
  },

  async getEmployee(employeeDocId) {
    const p = await strapi.documents(PERSONAL_UID).findOne({
      documentId: employeeDocId,
      status: 'published',
      // ratePercent — доля мастера; нужна для списания с зарплаты за интерную услугу (s203)
      fields: ['name', 'tier', 'bookingPriority', 'noonaEmployeeId', 'isActive', 'ratePercent'],
    });
    if (!p || p.isActive === false) throw new EngineError(404, 'employee_not_found', 'Master nenalezen nebo není aktivní');
    return p;
  },

  // ── занятость: часы салона, блоки, брони, холды за окно дат ──

  // excludeBookingDocId — собственная бронь клиента при переносе: её интервал не считается
  // занятым (иначе нельзя сдвинуться на соседний слот, пересекающийся со старым).
  // opts.ignoreBlocks / opts.ignoreHolds — админ-операции (create/patch из календаря):
  // блоки (Nepracovní doba) и site-холды НЕ считаются занятостью, владелец/админ может
  // ставить бронь поверх них. Реальные active-брони остаются занятостью (+ DB EXCLUDE).
  // opts.ignoreSessionKey — сайт: свой же холд (вернулась «zpět» и выбирает другое время).
  async loadDayContexts(employees, fromDate, toDate, excludeBookingDocId = null, opts = {}) {
    const nowIso = new Date().toISOString();
    const [hours, blocks, bookings, holds] = await Promise.all([
      strapi.documents(SALON_HOUR_UID).findMany({
        filters: { date: { $gte: fromDate, $lte: toDate } },
        limit: 1000,
      }),
      strapi.documents(TIME_BLOCK_UID).findMany({
        // pending/rejected блоки НЕ занимают время — они ещё не подтверждены владельцем
        filters: {
          date: { $gte: fromDate, $lte: toDate },
          $or: [{ approvalStatus: { $null: true } }, { approvalStatus: BLOCK_APPROVED }],
        },
        populate: { employee: { fields: ['documentId'] } },
        limit: 10000,
      }),
      strapi.documents(BOOKING_UID).findMany({
        filters: occupancyFilters({ date: { $gte: fromDate, $lte: toDate } }),
        fields: ['date', 'startsAt', 'endsAt', 'noonaEmployeeId', 'engineEmployeeId'],
        populate: { employee: { fields: ['documentId'] } },
        limit: 10000,
      }),
      strapi.documents(SLOT_HOLD_UID).findMany({
        filters: { date: { $gte: fromDate, $lte: toDate }, expiresAt: { $gt: nowIso } },
        fields: ['date', 'startsAt', 'endsAt', 'employeeDocId', 'sessionKey'],
        limit: 1000,
      }),
    ]);

    const hoursByDate = new Map(hours.map((h) => [String(h.date), h]));
    // ключи матчинга занятости к мастеру: documentId + noonaEmployeeId (зеркальные записи)
    const empKeys = new Map(); // docId → Set(matchKeys)
    for (const e of employees) {
      const keys = new Set([e.documentId]);
      if (e.noonaEmployeeId) keys.add(e.noonaEmployeeId);
      empKeys.set(e.documentId, keys);
    }
    const belongs = (docId, item) => {
      const keys = empKeys.get(docId);
      return (
        (item.employee?.documentId && keys.has(item.employee.documentId)) ||
        (item.noonaEmployeeId && keys.has(item.noonaEmployeeId)) ||
        (item.engineEmployeeId && keys.has(item.engineEmployeeId)) ||
        (item.employeeDocId && keys.has(item.employeeDocId))
      );
    };

    // busy[date][docId] = Interval[]
    const busy = new Map();
    const push = (date, docId, startsAt, endsAt) => {
      if (!startsAt || !endsAt) return;
      const d = String(date);
      if (!busy.has(d)) busy.set(d, new Map());
      const perEmp = busy.get(d);
      if (!perEmp.has(docId)) perEmp.set(docId, []);
      perEmp.get(docId).push({
        startMin: utcToPragueMinClamped(startsAt, d),
        endMin: utcToPragueMinClamped(endsAt, d),
      });
    };
    const bookingsFiltered = excludeBookingDocId
      ? bookings.filter((b) => b.documentId !== excludeBookingDocId)
      : bookings;
    // админ-оверрайд: блоки/холды исключаем из занятости (см. коммент к сигнатуре)
    const sources = [bookingsFiltered];
    if (!opts.ignoreBlocks) sources.push(blocks);
    if (!opts.ignoreHolds) {
      // s341: собственный холд посетительницы (та же вкладка) занятостью не считаем
      sources.push(withoutOwnHolds(holds, opts.ignoreSessionKey));
    }
    for (const list of sources) {
      for (const item of list) {
        for (const e of employees) {
          if (belongs(e.documentId, item)) push(item.date, e.documentId, item.startsAt, item.endsAt);
        }
      }
    }
    return { hoursByDate, busy };
  },

  // ── availability ──

  async getAvailability({ serviceDocId, variantLabel, modifierKeys, employee, fromDate, toDate, publicOnly = true, excludeBookingDocId = null, ignoreSessionKey = null }) {
    if (!isDateStr(fromDate) || !isDateStr(toDate) || toDate < fromDate) {
      throw new EngineError(400, 'bad_range', 'from/to musí být YYYY-MM-DD, from ≤ to');
    }
    const svc = await this.resolveService(serviceDocId);
    if (publicOnly && svc.onlineBookable === false) throw new EngineError(404, 'service_not_bookable', 'Služba není dostupná pro online rezervaci');
    const { variant, modifiers } = this.resolveVariantAndModifiers(svc, variantLabel, modifierKeys);
    // длительность у senior/junior одинаковая (s95) → одна сетка для всех
    const { durationMin } = computePricing({
      basePrice: svc.price,
      baseDurationMin: svc.durationMin,
      variant,
      modifiers,
      tier: 'senior',
    });
    if (durationMin <= 0) throw new EngineError(400, 'bad_duration', 'Služba má nulovou délku');

    const assigned = await this.listEmployeesForService(svc.documentId);
    // ограничения по варианту/дополнениям — только публичный флоу (сайт); перенос
    // существующей брони и админ-пути (publicOnly:false) они не касаются
    const pool = publicOnly
      ? this.filterEmployeesBySelection(svc, assigned.filter(showsOnline), variantLabel, modifierKeys)
      : assigned;
    let employees = pool;
    if (employee && employee !== 'any') {
      employees = pool.filter((p) => p.documentId === employee);
      if (!employees.length) {
        const found = assigned.find((p) => p.documentId === employee);
        // снята с сайта (s361): старая ссылка или вкладка — сайт предложит «kohokoliv»
        if (found && publicOnly && !showsOnline(found)) {
          throw new EngineError(409, 'employee_offline', 'K této specialistce se teď online objednat nelze');
        }
        throw found
          ? new EngineError(400, 'employee_not_allowed', 'Master vybranou variantu nebo doplněk nedělá')
          : new EngineError(400, 'employee_service_mismatch', 'Master tuto službu nedělá');
      }
    }
    if (!employees.length) return { durationMin, days: [] };

    const dates = listDates(fromDate, toDate);
    const { hoursByDate, busy } = await this.loadDayContexts(employees, fromDate, toDate, excludeBookingDocId, { ignoreSessionKey });

    const todayPrague = pragueDateOf(new Date());
    const nowMin = pragueMinOf(new Date());

    const days = [];
    for (const date of dates) {
      const h = hoursByDate.get(date);
      const openMin = h?.openMin ?? null;
      const closeMin = h?.closeMin ?? null;
      const minStartMin = date === todayPrague ? nowMin + MIN_LEAD_MIN : 0;
      if (date < todayPrague) continue; // прошлое не отдаём

      const slotEmployees = new Map(); // startMin → [docId]
      for (const e of employees) {
        const starts = dayAvailability({
          openMin,
          closeMin,
          busy: busy.get(date)?.get(e.documentId) || [],
          durationMin,
          stepMin: STEP_MIN,
          minStartMin,
        });
        for (const s of starts) {
          if (!slotEmployees.has(s)) slotEmployees.set(s, []);
          slotEmployees.get(s).push(e.documentId);
        }
      }
      const slots = [...slotEmployees.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([startMin, emps]) => ({ startMin, time: minToHHMM(startMin), employees: emps }));
      if (slots.length) days.push({ date, slots });
    }
    return { durationMin, days };
  },

  // ── балансировка «any»: загрузка мастеров в окне ±3 дня ──

  async employeeLoadWindow(employees, centerDate) {
    const fromDate = addDays(centerDate, -LOAD_WINDOW_RADIUS_DAYS);
    const toDate = addDays(centerDate, LOAD_WINDOW_RADIUS_DAYS);
    const bookings = await strapi.documents(BOOKING_UID).findMany({
      filters: occupancyFilters({ date: { $gte: fromDate, $lte: toDate } }),
      fields: ['noonaEmployeeId', 'engineEmployeeId'],
      populate: { employee: { fields: ['documentId'] } },
      limit: 10000,
    });
    const load = new Map(employees.map((e) => [e.documentId, 0]));
    for (const b of bookings) {
      for (const e of employees) {
        if (
          b.employee?.documentId === e.documentId ||
          (b.noonaEmployeeId && b.noonaEmployeeId === e.noonaEmployeeId) ||
          b.engineEmployeeId === e.documentId
        ) {
          load.set(e.documentId, (load.get(e.documentId) || 0) + 1);
          break;
        }
      }
    }
    return load;
  },

  // ── holds ──

  // sessionKey — случайный ключ вкладки сайта (s341): новый выбор времени ЗАМЕНЯЕТ прежний холд
  // этой же вкладки. Раньше клиентка, вернувшаяся «zpět», 5 минут получала «obsazeno» от самой себя
  // (по журналу nginx 30.11–14.12 — 19 из 20 отказов).
  async createHold({ serviceDocId, variantLabel, modifierKeys, employee, date, time, sessionKey: rawSessionKey }) {
    const sessionKey = parseSessionKey(rawSessionKey);
    if (!isDateStr(date)) throw new EngineError(400, 'bad_date', 'date musí být YYYY-MM-DD');
    if (!/^\d{2}:\d{2}$/.test(String(time || ''))) throw new EngineError(400, 'bad_time', 'time musí být HH:MM');
    const startMin = Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

    const availability = await this.getAvailability({
      serviceDocId,
      variantLabel,
      modifierKeys,
      employee,
      fromDate: date,
      toDate: date,
      ignoreSessionKey: sessionKey,
    });
    const slot = availability.days[0]?.slots.find((s) => s.startMin === startMin);
    if (!slot) throw new EngineError(409, 'slot_taken', 'Termín je už obsazený nebo nedostupný');

    // кандидаты: конкретный мастер или балансировка среди свободных (порт selectMaster s75)
    let chosenDocId;
    const svc = await this.resolveService(serviceDocId);
    const allEmployees = await this.listEmployeesForService(svc.documentId);
    if (employee && employee !== 'any') {
      chosenDocId = employee;
    } else {
      const free = allEmployees.filter((e) => slot.employees.includes(e.documentId));
      const load = await this.employeeLoadWindow(free, date);
      chosenDocId = selectEmployee(
        free.map((e) => ({ id: e.documentId, load: load.get(e.documentId) || 0, boost: e.bookingPriority || 0 }))
      );
    }
    const chosen = allEmployees.find((e) => e.documentId === chosenDocId);
    if (!chosen) throw new EngineError(409, 'slot_taken', 'Master není dostupný');

    const { variant, modifiers } = this.resolveVariantAndModifiers(svc, variantLabel, modifierKeys);
    const pricing = computePricing({
      basePrice: svc.price,
      baseDurationMin: svc.durationMin,
      variant,
      modifiers,
      tier: chosen.tier === 'junior' ? 'junior' : 'senior',
    });
    const snapshot = this.buildServiceSnapshot(svc, variant, modifiers, pricing);

    const startsAt = pragueMinToUtcIso(date, startMin);
    const endsAt = pragueMinToUtcIso(date, startMin + pricing.durationMin);
    const expiresAt = new Date(Date.now() + HOLD_TTL_MIN * 60000);
    const documentId = genDocumentId();
    const now = new Date();

    const knex = strapi.db.connection;
    try {
      await knex.transaction(async (trx) => {
        // протухшие холды освобождают слоты сразу (EXCLUDE на slot_holds без WHERE)
        await trx('slot_holds').where('expires_at', '<', now).del();
        // прежний холд этой же вкладки (если вставка упадёт — откатится и он останется)
        if (sessionKey) await trx('slot_holds').where('session_key', sessionKey).del();
        await trx('slot_holds').insert({
          document_id: documentId,
          employee_doc_id: chosen.documentId,
          employee_name: chosen.name,
          date,
          starts_at: new Date(startsAt),
          ends_at: new Date(endsAt),
          services: JSON.stringify(snapshot),
          total_price: pricing.price,
          duration_min: pricing.durationMin,
          expires_at: expiresAt,
          session_key: sessionKey,
          created_at: now,
          updated_at: now,
          published_at: now,
        });
      });
    } catch (e) {
      if (e?.code === PG_EXCLUSION_VIOLATION) throw new EngineError(409, 'slot_taken', 'Termín právě někdo obsadil');
      throw e;
    }

    return {
      holdId: documentId,
      expiresAt: expiresAt.toISOString(),
      date,
      time: minToHHMM(startMin),
      startsAt,
      endsAt,
      durationMin: pricing.durationMin,
      price: pricing.price,
      seniorPrice: pricing.seniorPrice,
      employee: { documentId: chosen.documentId, name: chosen.name, tier: chosen.tier || 'senior' },
      services: snapshot,
    };
  },

  async getHold(holdId) {
    const hold = await strapi.documents(SLOT_HOLD_UID).findOne({ documentId: holdId });
    if (!hold) throw new EngineError(404, 'hold_not_found', 'Rezervace nenalezena');
    const expired = new Date(hold.expiresAt).getTime() < Date.now();
    return {
      holdId: hold.documentId,
      expired,
      expiresAt: hold.expiresAt,
      date: hold.date,
      time: hold.startsAt ? minToHHMM(utcToPragueMinClamped(hold.startsAt, String(hold.date))) : null,
      startsAt: hold.startsAt,
      endsAt: hold.endsAt,
      durationMin: hold.durationMin,
      price: Number(hold.totalPrice),
      employee: { documentId: hold.employeeDocId, name: hold.employeeName },
      services: hold.services,
    };
  },

  // ── клиенты ──

  // s202: бесплатную «Korekce do 5 dnů» с сайта даём только клиенту, у которого за
  // последние KOREKCE_WINDOW_DAYS дней (считая от даты коррекции) был визит той же
  // категории — к ЛЮБОМУ мастеру (гарантия салона). Клиента ищем как isNewClientRaw:
  // по id, телефону или e-mail (дубли карточек). Платный вариант (150 Kč) и брони
  // из админки гейт не проходят. Иначе 409 korekce_no_visit → сайт: «zavolejte».
  // Возвращает documentId ПОСЛЕДНЕГО квалифицирующего визита — к нему бронь коррекции
  // привязывается (s210: перенос доли мастера). undefined — бронь не бесплатная коррекция.
  async assertFreeKorekceAllowed(hold, client) {
    const r = await this._qualifyingKorekceVisit(hold, client);
    if (!r.applies) return undefined;
    if (r.docId) return r.docId;
    throw new EngineError(409, 'korekce_no_visit', 'Bezplatnou korekci lze rezervovat jen do 5 dnů po návštěvě');
  },

  // Общее правило гейта для сайта и календаря: { applies — это бесплатная коррекция,
  // docId — последний визит той же категории за 5 дней (или null) }.
  async _qualifyingKorekceVisit(hold, client) {
    const item = Array.isArray(hold.services) ? hold.services[0] : null;
    if (!isFreeKorekceItem(item, hold.totalPrice)) return { applies: false, docId: null };
    if (!client) return { applies: true, docId: null };

    const svc = item.serviceDocId
      ? await strapi.documents(SALON_SERVICE_UID).findOne({ documentId: item.serviceDocId, fields: ['title', 'category'] })
      : null;
    const bucket = classifyTitle(svc?.category) ?? classifyTitle(item.base || item.title);

    const knex = strapi.db.connection;
    const phone = String(client.phone || '').trim();
    const email = String(client.email || '').trim().toLowerCase();
    const rows = await knex('bookings as b')
      .join('bookings_client_lnk as bc', 'bc.booking_id', 'b.id')
      .join('clients as c', 'c.id', 'bc.client_id')
      // категория услуги — из каталога по serviceDocId снапшота (легаси без него → по названию)
      .leftJoin('salon_services as s', knex.raw("s.document_id = b.services->0->>'serviceDocId'"))
      .where((q) => {
        q.where('c.document_id', client.documentId);
        if (phone) q.orWhere('c.phone', phone);
        if (email) q.orWhereRaw('lower(trim(c.email)) = ?', [email]);
      })
      .where('b.date', '>=', korekceWindowStart(String(hold.date)))
      .select(
        'b.document_id as documentId',
        'b.status',
        'b.starts_at as startsAt',
        knex.raw("coalesce(s.title, b.services->0->>'base', b.services->0->>'title') as \"serviceTitle\""),
        's.category as serviceCategory',
      );
    const now = Date.now();
    const hits = rows
      .filter((r) => isQualifyingVisit(r, bucket, now))
      .sort((a, z) => new Date(z.startsAt).getTime() - new Date(a.startsAt).getTime());
    return { applies: true, docId: hits[0]?.documentId || null };
  },

  async findOrCreateClient({ name, phone, email }) {
    const normPhone = normalizePhone(phone);
    if (!normPhone) throw new EngineError(400, 'phone_required', 'Telefon je povinný');
    const found = await strapi.documents(CLIENT_UID).findMany({
      filters: { phone: normPhone },
      limit: 1,
    });
    if (found.length) {
      const c = found[0];
      // дообогащаем пустые поля (email появился и т.п.), имя не перетираем
      const patch = {};
      if (email && !c.email) patch.email = String(email).trim();
      if (Object.keys(patch).length) {
        await strapi.documents(CLIENT_UID).update({ documentId: c.documentId, data: patch });
      }
      return { ...c, ...patch };
    }
    return strapi.documents(CLIENT_UID).create({
      data: {
        name: String(name || '').trim() || 'Bez jména',
        phone: normPhone,
        email: String(email || '').trim(),
        source: 'site',
      },
    });
  },

  // ── raw-вставка брони (общая для site/admin) ──

  async personalRows(employeeDocId) {
    const knex = strapi.db.connection;
    const rows = await knex('personals')
      .select('id', 'name', 'noona_employee_id', 'published_at')
      .where('document_id', employeeDocId);
    if (!rows.length) throw new EngineError(404, 'employee_not_found', 'Master nenalezen');
    return rows;
  },

  // Новый клиент (s200): у человека нет ни одной прошлой брони, кроме отменённых. Ищем
  // по телефону ИЛИ e-mail, а не по id клиента — у одного человека бывают дубли карточек.
  // Считается ДО вставки, поэтому текущая бронь в выборку не попадает.
  async isNewClientRaw(trx, clientRow) {
    if (!clientRow) return null;
    const [c] = await trx('clients').select('phone', 'email').where('id', clientRow.id);
    const phone = String(c?.phone || '').trim();
    const email = String(c?.email || '').trim().toLowerCase();
    const prior = await trx('bookings as b')
      .join('bookings_client_lnk as bc', 'bc.booking_id', 'b.id')
      .join('clients as c', 'c.id', 'bc.client_id')
      .where((q) => {
        q.where('c.id', clientRow.id);
        if (phone) q.orWhere('c.phone', phone);
        if (email) q.orWhereRaw('lower(trim(c.email)) = ?', [email]);
      })
      .whereNot('b.status', 'cancelled')
      .first('b.id');
    return !prior;
  },

  async insertBookingRaw(trx, { documentId, clientRow, personalRowList, data }) {
    const now = new Date();
    const pub = personalRowList.find((r) => r.published_at) || personalRowList[0];
    const isNewClient = await this.isNewClientRaw(trx, clientRow);
    const [inserted] = await trx('bookings')
      .insert({
        document_id: documentId,
        client_name_raw: data.clientName || '',
        employee_name_raw: pub.name || '',
        noona_employee_id: pub.noona_employee_id || '',
        date: data.date,
        starts_at: new Date(data.startsAt),
        ends_at: new Date(data.endsAt),
        status: data.status || 'active',
        noona_status: '',
        services: JSON.stringify(data.services || []),
        total_price: data.totalPrice ?? null,
        comment: data.comment || '',
        customer_comment: data.customerComment || '',
        origin: data.origin,
        bs_channel: '',
        bs_group: '',
        cancel_token: data.cancelToken,
        engine_employee_id: data.employeeDocId,
        created_by_name: data.createdByName || '',
        // структурированная скидка (rebook −15% и т.п.) — управляется из admin-drawer
        discount: data.discount ? JSON.stringify(data.discount) : null,
        price_override: Boolean(data.priceOverride),
        // true только для админских броней поверх занятого времени (см. adminCreateBooking);
        // брони с сайта всегда false → остаются под защитой EXCLUDE-constraint
        overlap_allowed: Boolean(data.overlapAllowed),
        // источник брони с сайта (first/last касание) — отчёт «Источники броней», s200
        attribution: data.attribution ? JSON.stringify(data.attribution) : null,
        is_new_client: isNewClient,
        // интерная бронь (Interní rezervace, s203): время мастера НЕ занимает —
        // см. booking-kind.ts, фильтр занятости и предикат DB EXCLUDE
        internal: Boolean(data.internal),
        // бесплатная коррекция (s210): перенос доли мастера с исходного визита
        korekce: Boolean(data.korekce),
        created_at: now,
        updated_at: now,
        published_at: now,
      })
      .returning('id');
    const bookingId = inserted.id ?? inserted;

    if (clientRow) {
      const [{ maxOrd }] = await trx('bookings_client_lnk')
        .where('client_id', clientRow.id)
        .max('booking_ord as maxOrd');
      await trx('bookings_client_lnk').insert({
        booking_id: bookingId,
        client_id: clientRow.id,
        booking_ord: Number(maxOrd || 0) + 1,
      });
    }
    // documents API линкует бронь к ОБЕИМ версиям personal (draft+published) — повторяем
    for (const p of personalRowList) {
      await trx('bookings_employee_lnk').insert({ booking_id: bookingId, personal_id: p.id });
    }
    // получатель интерной услуги (кого обслуживают) — линк на ОБЕ версии personal,
    // как у employee выше
    if (data.internal && data.internalForRowList?.length) {
      const jt = joinTableOf(BOOKING_UID, 'internalFor');
      if (!jt) throw new Error('internalFor join table not found in strapi metadata');
      for (const r of data.internalForRowList) {
        await trx(jt.table).insert({ [jt.sourceCol]: bookingId, [jt.targetCol]: r.id });
      }
    }
    // исходный визит бесплатной коррекции (s210) — бронь не D&P, одна строка связи
    if (data.korekce && data.korekceOfDocId) {
      const jt = joinTableOf(BOOKING_UID, 'korekceOf');
      if (!jt) throw new Error('korekceOf join table not found in strapi metadata');
      const [target] = await trx('bookings').select('id').where('document_id', data.korekceOfDocId);
      if (target) await trx(jt.table).insert({ [jt.sourceCol]: bookingId, [jt.targetCol]: target.id });
    }
    return bookingId;
  },

  // ── бронь с сайта: hold → booking ──

  // s340: „Nepřeji si dostávat nabídky“ z formuláře. Čeká se na zápis (potvrzení pak nenabízí
  // odhlášení odhlášené), ale chyba rezervaci neshodí.
  async recordMarketing(args) {
    try {
      await strapi.service('api::unsubscribe.unsubscribe').applyNotice(args);
    } catch (e) {
      strapi.log.error(`marketing-notice ${args.source} (optOut ${args.entry?.optOut}): ${e.message}`);
    }
  },

  async createBooking({ holdId, name, phone, email, customerComment, attribution, marketing = null }) {
    const hold = await strapi.documents(SLOT_HOLD_UID).findOne({ documentId: holdId });
    if (!hold) throw new EngineError(404, 'hold_not_found', 'Rezervace nenalezena');
    if (new Date(hold.expiresAt).getTime() < Date.now()) {
      throw new EngineError(410, 'hold_expired', 'Rezervace vypršela');
    }

    const client = await this.findOrCreateClient({ name, phone, email });
    // серверный блэклист — дыра s94 закрывается по построению
    if (client.blacklisted) throw new EngineError(403, 'blacklisted', 'Rezervaci nelze vytvořit');
    // бесплатная коррекция — только после визита за последние 5 дней (s203);
    // найденный визит становится исходным для переноса доли мастера (s210)
    const korekceOfDocId = await this.assertFreeKorekceAllowed(hold, client);

    const knex = strapi.db.connection;
    const clientRow = (await knex('clients').select('id').where('document_id', client.documentId))[0];
    const personalRowList = await this.personalRows(hold.employeeDocId);

    const documentId = genDocumentId();
    const cancelToken = crypto.randomUUID();
    try {
      await knex.transaction(async (trx) => {
        await this.insertBookingRaw(trx, {
          documentId,
          clientRow,
          personalRowList,
          data: {
            clientName: client.name,
            date: String(hold.date),
            startsAt: hold.startsAt,
            endsAt: hold.endsAt,
            services: hold.services,
            totalPrice: Number(hold.totalPrice),
            customerComment,
            origin: 'site',
            cancelToken,
            employeeDocId: hold.employeeDocId,
            attribution: sanitizeAttribution(attribution),
            korekce: korekceOfDocId != null,
            korekceOfDocId,
          },
        });
        await trx('slot_holds').where('document_id', hold.documentId).del();
      });
    } catch (e) {
      if (e?.code === PG_EXCLUSION_VIOLATION) throw new EngineError(409, 'slot_taken', 'Termín právě někdo obsadil');
      throw e;
    }

    const notice = parseMarketing(marketing);
    if (notice) {
      await this.recordMarketing({ clientDocId: client.documentId, email, source: 'booking', entry: notice });
    }

    // нотификации fire-and-forget: подтверждение клиенту + Telegram салону;
    // сбой письма НЕ роняет уже созданную бронь
    strapi
      .service('api::booking-engine.booking-notify')
      .notifyBookingCreated(documentId)
      .catch((e) => strapi.log.error(`booking-notify created failed: ${e.message}`));
    // push мастеру: новая бронь к нему (fire-and-forget, гейт VAPID внутри)
    strapi
      .service('api::booking-engine.push-notify')
      .notifyBookingEvent(documentId, 'new')
      .catch((e) => strapi.log.error(`push new failed: ${e.message}`));

    return {
      bookingId: documentId,
      cancelToken,
      date: hold.date,
      time: hold.startsAt ? minToHHMM(utcToPragueMinClamped(hold.startsAt, String(hold.date))) : null,
      startsAt: hold.startsAt,
      endsAt: hold.endsAt,
      totalPrice: Number(hold.totalPrice),
      employee: { documentId: hold.employeeDocId, name: hold.employeeName },
      services: hold.services,
      client: { documentId: client.documentId, name: client.name },
    };
  },

  // ── админ: прямая бронь (без hold) ──

  async adminCreateBooking({ session, employee, date, time, serviceItems, client, clientDocId, priceOverride, comment, notify = false, sendMinLead = false, internal = false, internalFor = null }) {
    if (!isDateStr(date)) throw new EngineError(400, 'bad_date', 'date musí být YYYY-MM-DD');
    if (!/^\d{2}:\d{2}$/.test(String(time || ''))) throw new EngineError(400, 'bad_time', 'time musí být HH:MM');
    if (!Array.isArray(serviceItems) || !serviceItems.length) {
      throw new EngineError(400, 'services_required', 'Je potřeba alespoň jedna služba');
    }
    const emp = await this.getEmployee(employee);

    // снапшоты и суммы по всем услугам брони
    const snapshot = [];
    let totalPrice = 0;
    let totalDuration = 0;
    for (const item of serviceItems) {
      const svc = await this.resolveService(item.service);
      const { variant, modifiers } = this.resolveVariantAndModifiers(svc, item.variant, item.modifiers);
      const pricing = computePricing({
        basePrice: svc.price,
        baseDurationMin: svc.durationMin,
        variant,
        modifiers,
        tier: emp.tier === 'junior' ? 'junior' : 'senior',
      });
      const price = item.priceOverride != null ? Number(item.priceOverride) : pricing.price;
      snapshot.push({ ...this.buildServiceSnapshot(svc, variant, modifiers, pricing)[0], price });
      totalPrice += price;
      totalDuration += pricing.durationMin;
    }
    if (priceOverride != null) totalPrice = Number(priceOverride);
    if (totalDuration <= 0) throw new EngineError(400, 'bad_duration', 'Nulová délka');

    const startMin = Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
    const startsAt = pragueMinToUtcIso(date, startMin);
    const endsAt = pragueMinToUtcIso(date, startMin + totalDuration);

    // Занятость админа НЕ блокирует: он ставит и поверх блоков/холдов (ignoreBlocks/
    // ignoreHolds), и поверх другой active-брони — решает человек, который видит календарь
    // (клиента добивают в занятое время). Пересечение лишь помечаем флагом: он выводит
    // строку из-под DB EXCLUDE bookings_no_overlap, иначе Postgres физически не даст
    // записать. Site-брони флаг не ставят → защита от гонки двойной записи с сайта цела.
    const { busy } = await this.loadDayContexts([emp], date, date, null, { ignoreBlocks: true, ignoreHolds: true });
    const busyList = busy.get(date)?.get(emp.documentId) || [];
    const overlapAllowed = busyList.some((b) => b.startMin < startMin + totalDuration && startMin < b.endMin);

    // Интерная бронь (s203) — запись СОТРУДНИКА, карточки клиента у неё нет:
    // client остаётся NULL, и она сама выпадает из bitchcard, кабинета, дублей,
    // писем и напоминаний — там везде матч идёт по client.
    const isInternal = internal === true;
    let recipient = null;
    if (isInternal) {
      if (!internalFor) throw new EngineError(400, 'internal_for_required', 'Vyberte zaměstnance');
      recipient = await strapi.documents(PERSONAL_UID).findOne({
        documentId: internalFor,
        status: 'published',
        fields: ['name', 'isActive'],
      });
      if (!recipient || recipient.isActive === false) {
        throw new EngineError(404, 'internal_for_not_found', 'Zaměstnanec nenalezen nebo není aktivní');
      }
    }
    const clientDoc = isInternal
      ? null
      : clientDocId
        ? await strapi.documents(CLIENT_UID).findOne({ documentId: clientDocId })
        : await this.findOrCreateClient(client || {});
    if (!isInternal && !clientDoc) throw new EngineError(404, 'client_not_found', 'Klient nenalezen');
    const bookingName = isInternal ? recipient.name : clientDoc.name;

    // Бесплатная «Korekce do 5 dnů» из календаря (s210): признак коррекции ставится
    // сразу, исходный визит подставляется тем же правилом, что у гейта сайта
    // (без визита бронь всё равно создаётся — админ выберет визит в шторке).
    const korekceVisit = isInternal
      ? { applies: false, docId: null }
      : await this._qualifyingKorekceVisit({ services: snapshot, totalPrice, date }, clientDoc);

    const knex = strapi.db.connection;
    const clientRow = isInternal
      ? null
      : (await knex('clients').select('id').where('document_id', clientDoc.documentId))[0];
    const personalRowList = await this.personalRows(emp.documentId);
    const internalForRowList = isInternal ? await this.personalRows(recipient.documentId) : null;
    const documentId = genDocumentId();
    const cancelToken = crypto.randomUUID();

    try {
      await knex.transaction(async (trx) => {
        await this.insertBookingRaw(trx, {
          documentId,
          clientRow,
          personalRowList,
          data: {
            clientName: bookingName,
            date,
            startsAt,
            endsAt,
            services: snapshot,
            totalPrice,
            comment,
            origin: 'admin',
            cancelToken,
            employeeDocId: emp.documentId,
            createdByName: session?.username || '',
            priceOverride: priceOverride != null || serviceItems.some((i) => i.priceOverride != null),
            // Интерная бронь всегда вне EXCLUDE-индекса: предикат constraint её исключает
            // (миграция шага 3), а флаг страхует промежуток между деплоем и миграцией.
            overlapAllowed: isInternal ? true : overlapAllowed,
            internal: isInternal,
            internalForRowList,
            korekce: korekceVisit.applies,
            korekceOfDocId: korekceVisit.docId,
          },
        });
      });
    } catch (e) {
      if (e?.code === PG_EXCLUSION_VIOLATION) throw new EngineError(409, 'slot_taken', 'Master je v tuto dobu obsazený');
      throw e;
    }

    // Списание с зарплаты получателя (решение владельца §1а.2): салон с интерной
    // услуги не берёт ничего, мастеру — её процент, и ровно эта сумма сразу уходит
    // получателю черновиком `payroll`. Владелец публикует его на закрытии смены.
    // Ждём результат: бронь без записи списания салону не нужна — при сбое
    // откатываем её целиком (тот же приём, что у комиссии за дозапись, s197).
    let internalPayroll = null;
    if (isInternal) {
      const sum = internalPayrollSum({ price: totalPrice, ratePercent: emp.ratePercent });
      try {
        const res = await strapi.service('api::booking-engine.internal-payroll').createDraft({
          bookingDocId: documentId,
          recipientDocId: recipient.documentId,
          date,
          sum,
          comment: internalPayrollComment({
            serviceTitle: internalServiceTitles(snapshot),
            masterName: emp.name,
            date,
          }),
        });
        internalPayroll = res.created ? { kc: sum, payrollDocId: res.documentId } : null;
      } catch (e) {
        strapi.log.error(
          `internal-payroll: draft failed for ${documentId}, booking rolled back: ${e.message}`
        );
        try {
          await strapi.documents(BOOKING_UID).delete({ documentId });
        } catch (e2) {
          strapi.log.error(`internal-payroll: rollback of booking ${documentId} failed: ${e2.message}`);
        }
        throw new EngineError(500, 'internal_payroll_failed', 'Odpis ze mzdy se nepodařilo založit — rezervace nevytvořena');
      }
    }

    // чекбокс «отправить подтверждение» (роадмап §4.3): только письмо клиенту,
    // fire-and-forget — сбой письма не роняет уже созданную бронь.
    // У интерной брони адресата нет (client = NULL) — письмо не шлём никогда.
    if (notify && !isInternal) {
      strapi
        .service('api::booking-engine.booking-notify')
        .notifyBookingCreatedByAdmin(documentId)
        .catch((e) => strapi.log.error(`booking-notify admin-created failed: ${e.message}`));
    }
    // push мастеру всегда (независимо от чекбокса «уведомить клиента»)
    strapi
      .service('api::booking-engine.push-notify')
      .notifyBookingEvent(documentId, 'new')
      .catch((e) => strapi.log.error(`push admin-new failed: ${e.message}`));

    // журнал действий (owner-only просмотр в календаре) — fire-and-forget
    strapi
      .service('api::calendar-log.calendar-log')
      .write({
        action: 'booking_create',
        entityType: 'booking',
        actorName: session?.username || '',
        entityDocId: documentId,
        clientName: bookingName,
        employeeName: emp.name,
        summary: isInternal
          ? `Interní rezervace: ${bookingName} u ${emp.name} · ${fmtDay(date)} ${time}`
          : `Nová rezervace: ${bookingName} · ${fmtDay(date)} ${time} · ${emp.name}`,
        details: {
          datum: fmtDay(date),
          čas: time,
          mistr: emp.name,
          ...(isInternal ? { 'pro (interní)': bookingName } : { klient: bookingName }),
          služba: svcTitlesOf(snapshot) || '—',
          cena: fmtKcLog(totalPrice),
          ...(isInternal ? { 'odpis ze mzdy': internalPayroll ? fmtKcLog(internalPayroll.kc) : '—' } : {}),
        },
      })
      .catch((e) => strapi.log.error(`calendar-log create failed: ${e.message}`));

    return {
      bookingId: documentId,
      date,
      time,
      startsAt,
      endsAt,
      totalPrice,
      services: snapshot,
      employee: { documentId: emp.documentId, name: emp.name },
      client: isInternal ? null : { documentId: clientDoc.documentId, name: clientDoc.name },
      internal: isInternal,
      internalFor: isInternal ? { documentId: recipient.documentId, name: recipient.name } : null,
      internalPayroll,
    };
  },

  // ── админ: изменение брони (перенос / статус / коммент / цена) ──

  // Пересчёт УЖЕ ПРИМЕНЁННОЙ скидки при смене состава услуг (s174). Цена брони
  // собирается заново от каталога, поэтому скидку надо пересчитать от НОВОЙ суммы —
  // иначе она молча исчезала: клиент платил полную цену, а награда/скидка
  // оставалась записанной (жалоба клиентки 20.08.2026, 944 Kč вместо 755 Kč).
  //  • bitchcard-redemption: percent → тот же % от новой суммы, fixed → те же Kč
  //    (не больше суммы); discount_kc награды обновляется в той же транзакции;
  //  • −15 % за дозапис (booking.discount, applied): тот же % от новой суммы.
  // Правило салона «одна скидка на услугу» гарантирует, что активна максимум одна.
  // null — применённой скидки нет (обычная ветка каталожного пересчёта).
  async _repriceDiscountOnServiceChange(bookingDocId, booking, basePrice) {
    let used = null;
    try {
      used = await strapi.service('api::loyalty.loyalty').usedRedemptionForBooking(bookingDocId);
    } catch (e) {
      // Смену услуги из-за лояльности не роняем, но и цену тогда не трогаем:
      // безопаснее оставить полную (админ увидит и применит скидку заново).
      strapi.log.warn(`booking-engine: redemption lookup on service change failed: ${e?.message || e}`);
    }
    if (used?.reward) {
      const value = Number(used.reward.discountValue) || 0;
      const newPrice =
        used.reward.discountType === 'percent'
          ? Math.round(basePrice * (1 - value / 100))
          : Math.max(0, basePrice - Math.round(value));
      return {
        kind: 'bitchcard',
        label: used.reward.title || 'Bitchcard',
        code: used.code || null,
        totalPrice: newPrice,
        discountKc: basePrice - newPrice,
        redemptionDocId: used.documentId,
      };
    }
    const d = booking.discount;
    if (d && d.type === 'rebook' && d.applied && Number(d.percent) > 0) {
      const percent = Number(d.percent);
      const newPrice = Math.round(basePrice * (1 - percent / 100));
      return {
        kind: 'rebook',
        label: `Sleva za dozápis ${percent} %`,
        code: null,
        totalPrice: newPrice,
        discountKc: basePrice - newPrice,
        discount: { ...d, discountKc: basePrice - newPrice, originalPrice: basePrice },
      };
    }
    return null;
  },

  // Признак «Korekce» и исходный визит из шторки (s210). Менять можно, только пока
  // визит не закрыт записью: иначе перенос уже посчитан/применён. Новый исходный
  // визит обязан быть из списка кандидатов (тот же клиент, 14 дней, не отменён,
  // не коррекция, раньше этой брони) — один источник правды с селектом.
  async _resolveKorekcePatch(booking, patch) {
    const rec = await strapi.service('api::booking-engine.visit-close')._findByBooking(booking.documentId);
    if (rec) throw new EngineError(409, 'korekce_locked', 'Nejdřív zrušte uzavření návštěvy');
    if (booking.internal === true) {
      throw new EngineError(400, 'korekce_internal', 'Interní rezervace nemůže být korekcí');
    }
    const korekce = 'korekce' in patch ? patch.korekce === true : booking.korekce === true;
    const current = booking.korekceOf?.documentId || null;
    const target = korekce ? ('korekceOf' in patch ? patch.korekceOf || null : current) : null;
    let targetRowId = null;
    let targetInfo = null;
    if (target) {
      if (target !== current) {
        const { items } = await strapi.service('api::booking-engine.korekce-transfer').candidates(booking.documentId);
        targetInfo = items.find((i) => i.documentId === target) || null;
        if (!targetInfo) {
          throw new EngineError(400, 'korekce_bad_target', 'Vyberte návštěvu klientky ze seznamu (posledních 14 dní)');
        }
      }
      const [row] = await strapi.db.connection('bookings').select('id').where('document_id', target);
      targetRowId = row?.id || null;
    }
    return {
      korekce,
      targetDocId: target,
      targetRowId,
      targetInfo,
      changed: korekce !== (booking.korekce === true) || target !== current,
    };
  },

  async adminPatchBooking(bookingDocId, patch, session) {
    const booking = await strapi.documents(BOOKING_UID).findOne({
      documentId: bookingDocId,
      populate: { employee: { fields: ['documentId', 'name'] }, korekceOf: { fields: ['date'] } },
    });
    if (!booking) throw new EngineError(404, 'booking_not_found', 'Rezervace nenalezena');

    // снимок старого термина (для письма о переносе «Původní termín: …»)
    const fromInfo = {
      startsAt: booking.startsAt,
      date: String(booking.date),
      time: booking.startsAt ? minToHHMM(utcToPragueMinClamped(booking.startsAt, String(booking.date))) : '',
      employeeName: booking.employee?.name || booking.employeeNameRaw || '',
    };

    const knex = strapi.db.connection;
    const upd = { updated_at: new Date() };

    if (patch.status) {
      if (!['active', 'checkedOut', 'cancelled', 'noshow'].includes(patch.status)) {
        throw new EngineError(400, 'bad_status', 'Nepřípustný stav');
      }
      upd.status = patch.status;
      // когда и кто отменил (s345): отмена — отметка, вернули из «Zrušeno» — отметка снимается
      if (patch.status === 'cancelled' && booking.status !== 'cancelled') {
        upd.cancelled_at = new Date();
        upd.cancelled_by = session?.username || '';
      } else if (patch.status !== 'cancelled' && booking.status === 'cancelled') {
        upd.cancelled_at = null;
        upd.cancelled_by = null;
      }
      // «arrived» (клиент dorazil) синхронизируем со статусом, если явно не задан в patch:
      // checkedOut → точно пришёл; active/cancelled/noshow → сбрасываем (при обнове снова
      // покажется «Dorazila», отменённый/неявившийся не «пришёл»).
      if (!('arrived' in patch)) {
        upd.arrived = patch.status === 'checkedOut';
      }
    }
    // отметка «клиент dorazil» — промежуточный шаг перед «Proběhla» (checkedOut)
    if ('arrived' in patch) upd.arrived = !!patch.arrived;
    if (patch.comment != null) upd.comment = String(patch.comment);
    if (patch.totalPrice != null) {
      upd.total_price = Number(patch.totalPrice);
      upd.price_override = true;
    }
    // кастомный лейбл (снапшот {name, color}); label: null → снять
    if ('label' in patch) {
      if (patch.label == null) {
        upd.label = null;
      } else if (patch.label.name && patch.label.color) {
        upd.label = JSON.stringify({ name: String(patch.label.name), color: String(patch.label.color) });
      } else {
        throw new EngineError(400, 'bad_label', 'label musí být {name, color} nebo null');
      }
    }

    // смена услуги (админ-календарь): новый снапшот services + пересчёт цены и
    // длительности (endsAt пересчитается в блоке переноса ниже, с валидацией пересечений)
    let newDuration = null;
    // Итог пересчёта применённой скидки при смене состава услуг (s174); null —
    // скидки на брони нет либо состав не менялся.
    let discountReprice = null;
    if (patch.serviceItems != null) {
      if (!Array.isArray(patch.serviceItems) || !patch.serviceItems.length) {
        throw new EngineError(400, 'services_required', 'Je potřeba alespoň jedna služba');
      }
      const empDocIdForPricing = patch.employee || booking.employee?.documentId || booking.engineEmployeeId;
      if (!empDocIdForPricing) throw new EngineError(400, 'employee_required', 'Rezervace nemá mastera');
      const empForPricing = await this.getEmployee(empDocIdForPricing);
      const snapshot = [];
      let computedPrice = 0;
      let totalDuration = 0;
      for (const item of patch.serviceItems) {
        const svc = await this.resolveService(item.service);
        const { variant, modifiers } = this.resolveVariantAndModifiers(svc, item.variant, item.modifiers);
        const pricing = computePricing({
          basePrice: svc.price,
          baseDurationMin: svc.durationMin,
          variant,
          modifiers,
          tier: empForPricing.tier === 'junior' ? 'junior' : 'senior',
        });
        const price = item.priceOverride != null ? Number(item.priceOverride) : pricing.price;
        snapshot.push({ ...this.buildServiceSnapshot(svc, variant, modifiers, pricing)[0], price });
        computedPrice += price;
        totalDuration += pricing.durationMin;
      }
      if (totalDuration <= 0) throw new EngineError(400, 'bad_duration', 'Nulová délka');
      upd.services = JSON.stringify(snapshot);
      // явный patch.totalPrice (обработан выше) побеждает пересчитанную цену
      if (patch.totalPrice == null) {
        discountReprice = await this._repriceDiscountOnServiceChange(bookingDocId, booking, computedPrice);
        if (discountReprice) {
          discountReprice.from = booking.totalPrice != null ? Number(booking.totalPrice) : null;
          discountReprice.fullPrice = computedPrice;
          upd.total_price = discountReprice.totalPrice;
          upd.price_override = true; // цена со скидкой — не каталожная
          if (discountReprice.kind === 'rebook') upd.discount = JSON.stringify(discountReprice.discount);
        } else {
          upd.total_price = computedPrice;
          upd.price_override = patch.serviceItems.some((i) => i.priceOverride != null);
        }
      }
      newDuration = totalDuration;
    }

    // перенос: новые дата/время/мастер и/или новая длительность (смена услуги)
    let newPersonalRows = null;
    // Итог пересчёта цены при смене мастера senior↔junior (см. блок ниже).
    // null = смены мастера не было; {applied:false, reason} = пересчёт осознанно
    // пропущен (админ увидит подсказку в календаре).
    let repricing = null;
    const moving = patch.date != null || patch.time != null || patch.employee != null || newDuration != null;
    if (moving) {
      const date = patch.date ?? String(booking.date);
      if (!isDateStr(date)) throw new EngineError(400, 'bad_date', 'date musí být YYYY-MM-DD');
      const curStartMin = booking.startsAt ? utcToPragueMinClamped(booking.startsAt, date) : 0;
      const startMin = patch.time != null ? Number(patch.time.slice(0, 2)) * 60 + Number(patch.time.slice(3, 5)) : curStartMin;
      const durationMin =
        newDuration ??
        (booking.startsAt && booking.endsAt
          ? Math.round((new Date(booking.endsAt) - new Date(booking.startsAt)) / 60000)
          : 0);
      if (durationMin <= 0) throw new EngineError(400, 'bad_duration', 'Rezervace nemá délku');

      const empDocId = patch.employee || booking.employee?.documentId || booking.engineEmployeeId;
      if (!empDocId) throw new EngineError(400, 'employee_required', 'Rezervace nemá mastera — uveďte employee');
      const emp = await this.getEmployee(empDocId);

      // Админ-перенос/смена услуги ничем не блокируется: поверх блоков/холдов
      // (ignoreBlocks/ignoreHolds) и поверх чужой active-брони — решает админ.
      // Пересечение помечаем флагом (выводит строку из-под DB EXCLUDE), см. adminCreateBooking.
      const { busy } = await this.loadDayContexts([emp], date, date, null, { ignoreBlocks: true, ignoreHolds: true });
      const busyList = (busy.get(date)?.get(emp.documentId) || []).filter(
        // свою бронь из занятости исключаем (перенос в пределах своего слота)
        (b) => !(booking.startsAt && b.startMin === utcToPragueMinClamped(booking.startsAt, date) && b.endMin === utcToPragueMinClamped(booking.endsAt, date))
      );
      // флаг пересчитывается на каждом переносе: уехали на свободное время → снова false
      // (бронь возвращается под защиту constraint).
      // 🟥 Интерная бронь — исключение: она не занимает время и обязана оставаться ВНЕ
      // EXCLUDE-индекса. Иначе перенос вернул бы ей флаг false, строка попала бы под
      // constraint, и следующая бронь клиента поверх неё упала бы с 23P01 → клиент
      // увидел бы «slot_taken» на слоте, который календарь показывает свободным.
      upd.overlap_allowed = booking.internal === true
        ? true
        : busyList.some((b) => b.startMin < startMin + durationMin && startMin < b.endMin);

      // Смена мастера senior↔junior → пересчёт цены по СНАПШОТУ услуг брони: в нём
      // у каждой позиции лежит seniorPrice, поэтому цены каталога на момент брони
      // не «поедут» (junior = calcJuniorPrice(seniorPrice), senior = seniorPrice).
      // НЕ пересчитываем:
      //  • priceOverride — ручная цена админа И системные скидки (bitchcard-redemption,
      //    −15 % за дозапись тоже ставят этот флаг, s153) — иначе скидку бы стёрло;
      //  • явный patch.totalPrice / смена услуги (там свой расчёт выше);
      //  • зеркальные Noona-брони — в их снапшоте нет seniorPrice.
      if (patch.employee && patch.serviceItems == null && patch.totalPrice == null) {
        const tier = emp.tier === 'junior' ? 'junior' : 'senior';
        const snap = svcArrayOf(booking.services);
        if (booking.priceOverride) {
          repricing = { applied: false, reason: 'price_override', tier };
        } else if (!snap.length || snap.some((s) => !Number.isFinite(Number(s?.seniorPrice)))) {
          repricing = { applied: false, reason: 'no_snapshot', tier };
        } else {
          const next = snap.map((s) => ({
            ...s,
            price: tier === 'junior' ? calcJuniorPrice(Number(s.seniorPrice)) : Number(s.seniorPrice),
          }));
          const to = next.reduce((sum, s) => sum + Number(s.price), 0);
          const from = Number(booking.totalPrice) || 0;
          if (to !== from) {
            upd.services = JSON.stringify(next);
            upd.total_price = to;
            repricing = { applied: true, from, to, tier };
          }
        }
      }

      upd.date = date;
      upd.starts_at = new Date(pragueMinToUtcIso(date, startMin));
      upd.ends_at = new Date(pragueMinToUtcIso(date, startMin + durationMin));
      if (patch.employee) {
        newPersonalRows = await this.personalRows(emp.documentId);
        const pub = newPersonalRows.find((r) => r.published_at) || newPersonalRows[0];
        upd.engine_employee_id = emp.documentId;
        upd.noona_employee_id = pub.noona_employee_id || '';
        upd.employee_name_raw = pub.name || '';
      }
    }

    // перенос на другой календарный день (а не сдвиг времени / смена мастера) —
    // от него зависит судьба скидки за дозапись, см. блок после транзакции
    const movedToAnotherDay = moving && upd.date != null && String(upd.date) !== String(booking.date);

    // признак «Korekce» и исходный визит (s210)
    let korekceLink = null;
    if ('korekce' in patch || 'korekceOf' in patch) {
      korekceLink = await this._resolveKorekcePatch(booking, patch);
      upd.korekce = korekceLink.korekce;
    }

    const bookingRow = (await knex('bookings').select('id').where('document_id', bookingDocId))[0];
    try {
      await knex.transaction(async (trx) => {
        await trx('bookings').where('id', bookingRow.id).update(upd);
        // discount_kc награды должен совпадать с реально списанной суммой — его
        // читают сверка чекаута и доля мастера в календаре (s172)
        if (discountReprice?.redemptionDocId) {
          await trx('redemptions')
            .where('document_id', discountReprice.redemptionDocId)
            .update({ discount_kc: discountReprice.discountKc, updated_at: new Date() });
        }
        if (newPersonalRows) {
          await trx('bookings_employee_lnk').where('booking_id', bookingRow.id).del();
          for (const p of newPersonalRows) {
            await trx('bookings_employee_lnk').insert({ booking_id: bookingRow.id, personal_id: p.id });
          }
        }
        if (korekceLink) {
          const jt = joinTableOf(BOOKING_UID, 'korekceOf');
          if (!jt) throw new Error('korekceOf join table not found in strapi metadata');
          await trx(jt.table).where(jt.sourceCol, bookingRow.id).del();
          if (korekceLink.targetRowId) {
            await trx(jt.table).insert({ [jt.sourceCol]: bookingRow.id, [jt.targetCol]: korekceLink.targetRowId });
          }
        }
      });
    } catch (e) {
      if (e?.code === PG_EXCLUSION_VIOLATION) throw new EngineError(409, 'slot_taken', 'Master je v tuto dobu obsazený');
      throw e;
    }
    strapi.log.info(`booking-engine: admin ${session?.username || '?'} patched booking ${bookingDocId} ${JSON.stringify(Object.keys(patch))}`);

    // смена услуги у админской дозаписи: комиссия администратору — от новой полной
    // цены, как и скидка клиенту (ждём результат — он идёт в журнал календаря)
    if (discountReprice?.kind === 'rebook' && booking.discount?.source === 'admin') {
      try {
        discountReprice.commission = await strapi
          .service('api::booking-engine.upsell')
          .repriceCommissionDraft(bookingDocId, discountReprice.fullPrice);
      } catch (e) {
        strapi.log.error(`upsell commission reprice on service change failed: ${e.message}`);
      }
    }

    // отмена админом: применённая скидка bitchcard возвращается клиенту
    // (fire-and-forget, за гейтом LOYALTY_ENABLED; noshow скидку НЕ возвращает —
    // спорные случаи админ решает вручную в /global/loyalty)
    if (patch.status === 'cancelled' && booking.status !== 'cancelled') {
      strapi
        .service('api::loyalty.loyalty')
        .releaseRedemptionForBooking(bookingDocId)
        .catch((e) => strapi.log.error(`loyalty release on admin-cancel failed: ${e.message}`));
      // дозаписи, чьим якорем была эта бронь, теряют rebook-скидку (noshow НЕ трогает —
      // как и bitchcard, спорное админ решает вручную в drawer)
      strapi
        .service('api::booking-engine.rebook')
        .revokeDiscountsForAnchor(bookingDocId)
        .catch((e) => strapi.log.error(`rebook revoke on admin-cancel failed: ${e.message}`));
    }

    // Перенос САМОЙ дозаписи админом на ДРУГОЙ день (решение владельца, s201):
    // −15 % давались за окно «hned po vás», на другом дне его уже нет → скидка
    // снимается, цена возвращается к полной (у админской дозаписи revokeOwnDiscount
    // снимает и черновик комиссии). Если перенос по вине салона, админ оставляет
    // скидку галочкой в окне переноса → приходит keepRebookDiscount:true.
    // Перенос ВНУТРИ дня скидку не трогает. Ждём результат, а не fire-and-forget:
    // ответ этой же ручки несёт свежую цену, календарь рисует её сразу.
    let rebookDiscountRevoked = false;
    const hadAppliedRebook = booking.discount?.type === 'rebook' && Boolean(booking.discount?.applied);
    if (movedToAnotherDay && hadAppliedRebook && patch.keepRebookDiscount !== true) {
      try {
        rebookDiscountRevoked = await strapi
          .service('api::booking-engine.rebook')
          .revokeOwnDiscount(bookingDocId);
      } catch (e) {
        strapi.log.error(`rebook revoke on admin-move failed: ${e.message}`);
      }
    }

    // отмена/неявка админской дозаписи (s197): неопубликованная комиссия
    // администратору удаляется (fire-and-forget, как снятие скидок выше)
    if (
      (patch.status === 'cancelled' || patch.status === 'noshow') &&
      booking.status !== patch.status &&
      booking.discount?.source === 'admin'
    ) {
      strapi
        .service('api::booking-engine.upsell')
        .dropCommissionDraft(bookingDocId)
        .catch((e) => strapi.log.error(`upsell commission drop on admin-${patch.status} failed: ${e.message}`));
    }

    // Интерная бронь (s203): черновик списания с зарплаты живёт вместе с ней.
    //  • отмена/неявка — снимаем, услуги не было и списывать не за что;
    //  • перенос / смена услуги / цены / мастера — пересчитываем сумму, описание и ДАТУ
    //    (владелец публикует черновики дня на закрытии смены, поэтому дата обязана
    //    ехать вместе с бронью, иначе списание осталось бы в чужом дне).
    // Опубликованный черновик (смена уже закрыта) не трогается — см. internal-payroll.
    // ⚠️ Возврат отменённой брони в active черновик НЕ воскрешает — та же односторонность,
    // что у комиссии за дозапись выше; такие случаи владелец правит руками в CM.
    if (booking.internal === true) {
      const internalPayrollSvc = strapi.service('api::booking-engine.internal-payroll');
      if (
        (patch.status === 'cancelled' || patch.status === 'noshow') &&
        booking.status !== patch.status
      ) {
        internalPayrollSvc
          .dropDraft(bookingDocId)
          .catch((e) => strapi.log.error(`internal-payroll drop on admin-${patch.status} failed: ${e.message}`));
      } else if (moving || patch.totalPrice != null || patch.serviceItems != null) {
        internalPayrollSvc
          .resyncForBooking(bookingDocId)
          .catch((e) => strapi.log.error(`internal-payroll resync on admin-patch failed: ${e.message}`));
      }
    }

    // push мастеру всегда (независимо от чекбоксов): отмена > перенос
    const pushKind = patch.status === 'cancelled' ? 'cancel' : moving ? 'reschedule' : null;
    if (pushKind) {
      strapi
        .service('api::booking-engine.push-notify')
        .notifyBookingEvent(bookingDocId, pushKind, pushKind === 'reschedule' ? { from: fromInfo } : {})
        .catch((e) => strapi.log.error(`push admin-${pushKind} failed: ${e.message}`));
    }

    // чекбокс «уведомить клиента» при отмене админом (роадмап §4.2):
    // только письмо клиенту, fire-and-forget — отмена уже применена
    if (patch.notify && patch.status === 'cancelled') {
      strapi
        .service('api::booking-engine.booking-notify')
        .notifyBookingCancelledByAdmin(bookingDocId)
        .catch((e) => strapi.log.error(`booking-notify admin-cancelled failed: ${e.message}`));
    }

    // чекбокс «уведомить клиента» при переносе админом: письмо с новыми деталями + ICS
    if (moving && patch.notifyClient) {
      strapi
        .service('api::booking-engine.booking-notify')
        .notifyBookingRescheduledByAdmin(bookingDocId, fromInfo)
        .catch((e) => strapi.log.error(`booking-notify admin-rescheduled failed: ${e.message}`));
    }

    // журнал действий: один PATCH может делать несколько вещей → основной action
    // по приоритету move > status > service > edit; details несёт всё изменённое
    {
      const cn = booking.clientNameRaw || '';
      const movedTerm = patch.date != null || patch.time != null || patch.employee != null;
      const statusChanged = patch.status != null && patch.status !== booking.status;
      const serviceChanged = patch.serviceItems != null;
      const newDate = upd.date != null ? String(upd.date) : String(booking.date);
      const newTime = upd.starts_at != null ? minToHHMM(utcToPragueMinClamped(upd.starts_at, newDate)) : fromInfo.time;
      const newEmp = upd.employee_name_raw != null ? String(upd.employee_name_raw) : fromInfo.employeeName;
      const STATUS_CS = { active: 'Aktivní', checkedOut: 'Proběhla', cancelled: 'Zrušeno', noshow: 'Nedostavil/a se' };
      let logAction: string;
      let logSummary: string;
      let logDetails: Record<string, unknown>;
      // «Proběhla» (status=checkedOut) и «Dorazila» (arrived) в деньке НЕ логируем —
      // отметки «клиент пришёл / návštěva proběhla» не нужны (решение владельца).
      let shouldLog = true;
      if (movedTerm) {
        logAction = 'booking_move';
        const empPart = newEmp !== fromInfo.employeeName ? ` · ${fromInfo.employeeName} → ${newEmp}` : '';
        logSummary =
          fromInfo.date === newDate
            ? `Přesunuto: ${cn} · ${fmtDay(fromInfo.date)} ${fromInfo.time} → ${newTime}${empPart}`
            : `Přesunuto: ${cn} · ${fmtDay(fromInfo.date)} ${fromInfo.time} → ${fmtDay(newDate)} ${newTime}${empPart}`;
        logDetails = {
          from: { date: fmtDay(fromInfo.date), time: fromInfo.time, employee: fromInfo.employeeName },
          to: { date: fmtDay(newDate), time: newTime, employee: newEmp },
        };
        // что стало со скидкой за дозапись при переносе на другой день
        if (hadAppliedRebook && movedToAnotherDay) {
          logDetails['sleva'] = rebookDiscountRevoked
            ? 'Sleva za dozápis zrušena (přesun na jiný den)'
            : 'Sleva za dozápis ponechána (přesun kvůli salonu)';
        }
        // цену пересчитал переход senior↔junior — пишем «старое → новое»
        if (repricing?.applied) {
          logDetails['cena'] = `${arrowLog(fmtKcLog(repricing.from), fmtKcLog(repricing.to))} (${repricing.tier})`;
        }
      } else if (statusChanged) {
        if (patch.status === 'checkedOut') {
          shouldLog = false; // «Proběhla» — не пишем
        } else {
          logAction = 'booking_status';
          logSummary = `${STATUS_CS[patch.status] || patch.status}: ${cn} · ${fmtDay(fromInfo.date)} ${fromInfo.time}`;
          // в деталях — чешские подписи статусов (не сырой enum)
          logDetails = {
            prevStatus: STATUS_CS[booking.status] || booking.status,
            status: STATUS_CS[patch.status] || patch.status,
          };
        }
      } else if (serviceChanged) {
        logAction = 'booking_service';
        // «старое → новое»: снапшот до правки берём из документа брони (booking.services),
        // новый — из upd.services (строка JSON, записанная выше)
        const oldSvc = svcTitlesOf(booking.services) || '—';
        const newSvc = svcTitlesOf(upd.services) || '—';
        const oldTotal = booking.totalPrice;
        const newTotal = upd.total_price != null ? upd.total_price : oldTotal;
        logSummary = `Změna služby: ${cn} · ${fmtDay(fromInfo.date)} ${fromInfo.time} · ${oldSvc} → ${newSvc}`;
        logDetails = {
          služba: arrowLog(oldSvc, newSvc),
          cena: arrowLog(fmtKcLog(oldTotal), fmtKcLog(newTotal)),
        };
        if (discountReprice) {
          logDetails['sleva'] = `${discountReprice.label}: −${fmtKcLog(discountReprice.discountKc)} (z ${fmtKcLog(discountReprice.fullPrice)})`;
          if (discountReprice.commission) {
            logDetails['provize'] = arrowLog(fmtKcLog(discountReprice.commission.from), fmtKcLog(discountReprice.commission.to));
          }
        }
      } else {
        // «Dorazila» (arrived) не логируем; если в PATCH менялся ТОЛЬКО arrived —
        // не пишем вообще (иначе получилась бы пустая «Úprava»).
        const changed: string[] = [];
        if (patch.comment != null) changed.push('poznámka');
        if ('label' in patch) changed.push('štítek');
        if (patch.totalPrice != null) changed.push('cena');
        if (changed.length === 0) {
          shouldLog = false;
        } else {
          logAction = 'booking_edit';
          logSummary = `Úprava: ${cn} · ${changed.join(', ')}`;
          // детали по-чешски и всегда «старое → новое»
          logDetails = { změněno: changed.join(', ') };
          if (patch.comment != null) {
            logDetails['poznámka'] = arrowLog(booking.comment || '—', String(patch.comment) || '—');
          }
          if ('label' in patch) {
            const oldLabel = booking.label?.name || '—';
            const newLabel = patch.label?.name || '—';
            logDetails['štítek'] = arrowLog(oldLabel, newLabel);
          }
          if (patch.totalPrice != null) {
            logDetails['cena'] = arrowLog(fmtKcLog(booking.totalPrice), fmtKcLog(patch.totalPrice));
          }
        }
      }
      if (shouldLog) {
        strapi
          .service('api::calendar-log.calendar-log')
          .write({
            action: logAction,
            entityType: 'booking',
            actorName: session?.username || '',
            entityDocId: bookingDocId,
            clientName: cn,
            employeeName: newEmp,
            summary: logSummary,
            details: logDetails,
          })
          .catch((e) => strapi.log.error(`calendar-log patch failed: ${e.message}`));
      }
    }

    // журнал: признак коррекции / исходный визит (s210), отдельной записью
    if (korekceLink?.changed) {
      const cn = booking.clientNameRaw || '';
      const day = fmtDay(String(booking.date));
      const ti = korekceLink.targetInfo;
      const tDay = ti ? fmtDay(ti.date) : booking.korekceOf?.date ? fmtDay(String(booking.korekceOf.date)) : null;
      strapi
        .service('api::calendar-log.calendar-log')
        .write({
          action: 'korekce_link',
          entityType: 'korekce',
          actorName: session?.username || '',
          entityDocId: bookingDocId,
          clientName: cn,
          employeeName: booking.employee?.name || booking.employeeNameRaw || '',
          summary: !korekceLink.korekce
            ? `Korekce zrušena: ${cn} · ${day}`
            : korekceLink.targetDocId
              ? `Korekce: ${cn} · ${day} po návštěvě ${tDay || '—'}${ti?.master ? ` (${ti.master})` : ''}`
              : `Korekce: ${cn} · ${day} — bez původní návštěvy`,
          details: {
            korekce: korekceLink.korekce ? 'ano' : 'ne',
            'původní návštěva': ti ? `${fmtDay(ti.date)} · ${ti.master || '—'} · ${ti.services || '—'}` : tDay || '—',
          },
        })
        .catch((e) => strapi.log.error(`calendar-log korekce_link failed: ${e.message}`));
    }

    // + repricing: итог пересчёта цены при смене мастера (null — мастера не меняли),
    // календарь показывает по нему подсказку «Cena přepočítána …»
    const fresh = await strapi.documents(BOOKING_UID).findOne({
      documentId: bookingDocId,
      populate: {
        employee: { fields: ['name'] },
        client: { fields: ['name', 'phone'] },
        korekceOf: { fields: KOREKCE_OF_FIELDS },
      },
    });
    return { ...fresh, repricing, discountReprice };
  },

  // Полное удаление брони (корзина в drawer). ЖЁСТКОЕ удаление записи, НЕ отмена:
  // бронь исчезает из БД (link-строки чистит FK cascade). Удалять можно ЛЮБУЮ бронь,
  // включая зеркальные (Noona). Чтобы create-only синк зеркала не завёл удалённую
  // noona.app-бронь заново (для него её noonaEventId снова «не существует»), id
  // пишется в tombstone-список (core store booking-mirror/deletedEventIds) —
  // syncEvents такие id пропускает навсегда.
  async adminDeleteBooking(bookingDocId, session) {
    const booking = await strapi.documents(BOOKING_UID).findOne({ documentId: bookingDocId });
    if (!booking) throw new EngineError(404, 'booking_not_found', 'Rezervace nenalezena');
    if (booking.noonaEventId) {
      try {
        const store = strapi.store({ type: 'api', name: 'booking-mirror' });
        const dead = (await store.get({ key: 'deletedEventIds' })) || [];
        if (!dead.includes(booking.noonaEventId)) {
          dead.push(booking.noonaEventId);
          await store.set({ key: 'deletedEventIds', value: dead });
        }
      } catch (e) {
        strapi.log.warn(`booking-engine: tombstone write failed for ${booking.noonaEventId}: ${e.message}`);
      }
    }
    // применённая скидка bitchcard возвращается ДО удаления (бронь исчезает —
    // цену восстанавливать не нужно, только сам redemption used → available)
    try {
      await strapi
        .service('api::loyalty.loyalty')
        .releaseRedemptionForBooking(bookingDocId, { restorePrice: false });
    } catch (e) {
      strapi.log.error(`loyalty release on delete failed: ${e.message}`);
    }
    // удаляемая бронь могла быть якорем rebook-скидки — дозаписи на неё теряют −15%
    try {
      await strapi.service('api::booking-engine.rebook').revokeDiscountsForAnchor(bookingDocId);
    } catch (e) {
      strapi.log.error(`rebook revoke on delete failed: ${e.message}`);
    }
    // НЕопубликованная запись о закрытии визита уходит вместе с бронью: осиротевший
    // черновик без связи не прошёл бы pre-flight закрытия смены и заблокировал
    // публикацию. Опубликованную НЕ трогаем — смена уже посчитана, а все нужные
    // данные (клиент/дата/деньги) лежат на самой записи.
    try {
      await strapi.service('api::booking-engine.visit-close').removeDraftForBooking(bookingDocId);
    } catch (e) {
      strapi.log.error(`visit-close cleanup on delete failed: ${e.message}`);
    }
    // комиссия администратору за эту дозапись (s197) — до удаления брони,
    // иначе связь add-money → booking уже не найти
    if (booking.discount?.source === 'admin') {
      try {
        await strapi.service('api::booking-engine.upsell').dropCommissionDraft(bookingDocId);
      } catch (e) {
        strapi.log.error(`upsell commission drop on delete failed: ${e.message}`);
      }
    }
    // списание с зарплаты за интерную услугу (s203) — тоже ДО удаления брони,
    // иначе связь payroll → booking уже не найти
    if (booking.internal === true) {
      try {
        await strapi.service('api::booking-engine.internal-payroll').dropDraft(bookingDocId);
      } catch (e) {
        strapi.log.error(`internal-payroll drop on delete failed: ${e.message}`);
      }
    }
    await strapi.documents(BOOKING_UID).delete({ documentId: bookingDocId });
    strapi.log.info(
      `booking-engine: admin ${session?.username || '?'} DELETED booking ${bookingDocId} (${booking.clientNameRaw || ''} ${booking.date})`
    );
    strapi
      .service('api::calendar-log.calendar-log')
      .write({
        action: 'booking_delete',
        entityType: 'booking',
        actorName: session?.username || '',
        entityDocId: bookingDocId,
        clientName: booking.clientNameRaw || '',
        employeeName: booking.employeeNameRaw || '',
        summary: `Smazáno: ${booking.clientNameRaw || ''} · ${fmtDay(String(booking.date))}`,
        details: {
          datum: fmtDay(String(booking.date)),
          čas: booking.startsAt ? minToHHMM(utcToPragueMinClamped(booking.startsAt, String(booking.date))) : '—',
          mistr: booking.employeeNameRaw || '—',
          služba: svcTitlesOf(booking.services) || '—',
          cena: fmtKcLog(booking.totalPrice),
        },
      })
      .catch((e) => strapi.log.error(`calendar-log delete failed: ${e.message}`));
    return { deleted: 1 };
  },

  // ── админ: блоки времени ──

  // Разворачивает серию блоков в список дат (YYYY-MM-DD).
  // recurrence: {freq:'daily'|'weekly', until:'YYYY-MM-DD', weekdays?:number[]} (weekday 0=Ne..6=So, как getUTCDay).
  // Без recurrence → одна дата. Кап — 1 год от старта.
  _expandBlockDates(startDate, rec) {
    if (!rec || (rec.freq !== 'daily' && rec.freq !== 'weekly')) return [startDate];
    const until = isDateStr(rec.until) ? rec.until : startDate;
    const start = new Date(`${startDate}T00:00:00Z`);
    const end = new Date(`${until}T00:00:00Z`);
    if (end < start) return [startDate];
    const MAX_MS = 366 * 24 * 3600 * 1000;
    const cappedEnd = end.getTime() - start.getTime() > MAX_MS ? new Date(start.getTime() + MAX_MS) : end;
    const weekdays =
      Array.isArray(rec.weekdays) && rec.weekdays.length
        ? rec.weekdays.map(Number).filter((n) => n >= 0 && n <= 6)
        : [start.getUTCDay()];
    const out = [];
    for (let t = new Date(start); t <= cappedEnd; t.setUTCDate(t.getUTCDate() + 1)) {
      if (rec.freq === 'daily' || weekdays.includes(t.getUTCDay())) out.push(t.toISOString().slice(0, 10));
    }
    return out.length ? out : [startDate];
  },

  // Человеческое описание повтора для журнала: «každý den» / «Út, So, Ne» (порядок Po..Ne).
  // Weekly без weekdays — тот же фолбэк на день старта, что в _expandBlockDates.
  _recurrenceLabel(rec, startDate) {
    if (!rec || (rec.freq !== 'daily' && rec.freq !== 'weekly')) return '';
    if (rec.freq === 'daily') return 'každý den';
    const set = new Set(
      Array.isArray(rec.weekdays) && rec.weekdays.length
        ? rec.weekdays.map(Number).filter((n) => n >= 0 && n <= 6)
        : [new Date(`${startDate}T00:00:00Z`).getUTCDay()]
    );
    const order = [1, 2, 3, 4, 5, 6, 0];
    return order
      .filter((v) => set.has(v))
      .map((v) => CS_DOW[v][0].toUpperCase() + CS_DOW[v].slice(1))
      .join(', ');
  },

  async adminCreateBlock({ session, employee, date, startMin, endMin, title, recurrence }) {
    if (!isDateStr(date)) throw new EngineError(400, 'bad_date', 'date musí být YYYY-MM-DD');
    if (!(Number.isFinite(startMin) && Number.isFinite(endMin) && endMin > startMin)) {
      throw new EngineError(400, 'bad_interval', 'startMin/endMin jsou neplatné');
    }
    const emp = await this.getEmployee(employee);
    // общий ключ на всю серию (уникальный uuid) — каждый день = отдельная строка, но одна группа
    const key = `${OWN_BLOCK_PREFIX}${crypto.randomUUID()}`;
    // блок владельца действует сразу; блок администратора ждёт подтверждения владельца
    const isOwner = isManagementSession(session); // руководство (s213)
    const approval = isOwner
      ? { approvalStatus: BLOCK_APPROVED, approvedByName: session?.username || '', approvedAt: new Date().toISOString() }
      : { approvalStatus: BLOCK_PENDING, approvedByName: '', approvedAt: null };
    const titleStr = String(title || '').trim() || 'Blokace';
    const dates = this._expandBlockDates(date, recurrence);

    const created = [];
    for (const d of dates) {
      created.push(
        await strapi.documents(TIME_BLOCK_UID).create({
          data: {
            noonaKey: key,
            noonaBlockedId: '',
            noonaEmployeeId: emp.noonaEmployeeId || '',
            // связь объектом — documentId с ведущей цифрой Strapi принял бы за id (см. visit-close.rel)
            employee: { documentId: emp.documentId },
            employeeNameRaw: emp.name,
            date: d,
            startsAt: pragueMinToUtcIso(d, startMin),
            endsAt: pragueMinToUtcIso(d, endMin),
            title: titleStr,
            theme: '',
            createdByName: session?.username || '',
            ...approval,
          },
        })
      );
    }
    strapi.log.info(
      `booking-engine: admin ${session?.username || '?'} created ${created.length} block(s) ${key} (${date}${
        dates.length > 1 ? `..${dates[dates.length - 1]}` : ''
      } ${minToHHMM(startMin)}–${minToHHMM(endMin)} ${emp.name})`
    );
    const recLabel = this._recurrenceLabel(recurrence, date);
    const lastDate = dates[dates.length - 1];
    strapi
      .service('api::calendar-log.calendar-log')
      .write({
        action: 'block_create',
        entityType: 'block',
        actorName: session?.username || '',
        entityDocId: created[0]?.documentId || '',
        employeeName: emp.name,
        summary: `Nový blok: ${emp.name} · ${
          dates.length > 1
            ? `${recLabel ? `${recLabel} · ` : ''}${fmtDay(date)} – ${fmtDay(lastDate)} (${dates.length}×)`
            : fmtDay(date)
        } · ${minToHHMM(startMin)}–${minToHHMM(endMin)}${titleStr && titleStr !== 'Blokace' ? ` · ${titleStr}` : ''}${
          isOwner ? '' : ' · čeká na schválení'
        }`,
        details: {
          mistr: emp.name,
          opakování: recLabel ? (recurrence?.freq === 'daily' ? 'každý den' : `vybrané dny: ${recLabel}`) : null,
          od: fmtDay(date),
          do: dates.length > 1 ? fmtDay(lastDate) : null,
          počet: dates.length > 1 ? `${dates.length} ${blokPluralCs(dates.length)}` : null,
          čas: `${minToHHMM(startMin)}–${minToHHMM(endMin)}`,
          název: titleStr,
          dny: dates.length > 1 && dates.length <= 14 ? dates.map(fmtDay).join(', ') : null,
          schválení: isOwner ? 'schváleno (majitel)' : 'čeká na schválení majitele',
        },
      })
      .catch((e) => strapi.log.error(`calendar-log block-create failed: ${e.message}`));
    if (!isOwner) {
      this._notifyBlockPending({
        employeeName: emp.name,
        actorName: session?.username || '',
        dates,
        startMin,
        endMin,
        title: titleStr,
        recLabel,
      });
    }
    return { documentId: created[0]?.documentId, count: created.length, approvalStatus: approval.approvalStatus };
  },

  // Telegram владельцу: администратор завёл/изменил блок, тот ждёт подтверждения.
  // Fire-and-forget; гейты (ENGINE_NOTIFY_TELEGRAM_ENABLED / DRY) внутри booking-notify.
  _notifyBlockPending({ employeeName, actorName, dates, startMin, endMin, title, recLabel, edited = false }) {
    const first = dates[0];
    const last = dates[dates.length - 1];
    const when =
      dates.length > 1
        ? `${recLabel ? `${recLabel} · ` : ''}${fmtDay(first)} – ${fmtDay(last)} (${dates.length}×)`
        : fmtDay(first);
    const lines = [
      edited ? '🔒 <b>Upravený blok čeká na schválení</b>' : '🔒 <b>Nový blok čeká na schválení</b>',
      `💇 ${employeeName || '—'}`,
      `🗓 ${when}`,
      `🕐 ${minToHHMM(startMin)}–${minToHHMM(endMin)}`,
      title && title !== 'Blokace' ? `📝 ${title}` : '',
      `👤 zadal/a: ${actorName || '—'}`,
      '',
      'Schvalte v kalendáři — tlačítko «Ke schválení».',
    ].filter(Boolean);
    strapi
      .service('api::booking-engine.booking-notify')
      .sendTelegram(lines.join('\n'))
      .catch((e) => strapi.log.error(`block pending telegram failed: ${e.message}`));
  },

  // Имя мастера для журнала: зеркальные блоки из Noona-импорта создавались БЕЗ
  // employeeNameRaw (только relation employee + noonaEmployeeId) → фолбэки.
  async _blockEmployeeName(block) {
    if (block.employeeNameRaw) return block.employeeNameRaw;
    if (block.employee?.name) return block.employee.name;
    if (block.noonaEmployeeId) {
      const found = await strapi.documents(PERSONAL_UID).findMany({
        filters: { noonaEmployeeId: block.noonaEmployeeId },
        fields: ['name'],
        limit: 1,
      });
      if (found.length && found[0].name) return found[0].name;
    }
    return '';
  },

  // PATCH блока: время (в рамках его дня) и/или название. Только этот конкретный блок.
  // Любые блоки (включая исторические зеркальные из Noona) полностью управляемы:
  // синк блоков больше не существует, ничего их не перезапишет и не воскресит.
  async adminPatchBlock(blockDocId, { startMin, endMin, title }, session) {
    const block = await strapi.documents(TIME_BLOCK_UID).findOne({
      documentId: blockDocId,
      populate: { employee: { fields: ['name'] } },
    });
    if (!block) throw new EngineError(404, 'block_not_found', 'Blok nenalezen');
    assertNotPlanBlock(block);
    const data = {};
    if (startMin != null || endMin != null) {
      const s = Number(startMin);
      const e = Number(endMin);
      if (!(Number.isFinite(s) && Number.isFinite(e) && e > s)) {
        throw new EngineError(400, 'bad_interval', 'startMin/endMin jsou neplatné');
      }
      data.startsAt = pragueMinToUtcIso(String(block.date), s);
      data.endsAt = pragueMinToUtcIso(String(block.date), e);
    }
    if (title != null) data.title = String(title).trim() || 'Blokace';
    if (!Object.keys(data).length) return block;
    // 🟥 s218 (решение владельца): правка ДЕЙСТВУЮЩЕГО блока администратором — только
    // предложение. Блок продолжает занимать время как раньше, пока руководство не
    // согласует правку (раньше блок уходил в pending и выходной открывался для записи).
    const effective = block.approvalStatus == null || block.approvalStatus === BLOCK_APPROVED;
    if (!isManagementSession(session) && effective) {
      return this._proposeBlockChange(block, data, session);
    }
    // руководство правит напрямую — висящее предложение администратора этим отменяется
    if (block.proposedStartsAt || block.proposedEndsAt || block.proposedTitle) Object.assign(data, BLOCK_PROPOSAL_CLEAR);
    // правка администратором своего pending/rejected блока — снова ждёт согласования
    const resetApproval = !isManagementSession(session) && block.approvalStatus !== BLOCK_PENDING;
    if (resetApproval) {
      data.approvalStatus = BLOCK_PENDING;
      data.approvedByName = '';
      data.approvedAt = null;
    }
    const updated = await strapi.documents(TIME_BLOCK_UID).update({ documentId: blockDocId, data });
    strapi.log.info(`booking-engine: admin ${session?.username || '?'} patched block ${block.noonaKey} (${block.date})`);
    {
      const bDate = String(block.date);
      const fmtRange = (s: string | Date, e: string | Date) =>
        `${minToHHMM(utcToPragueMinClamped(s, bDate))}–${minToHHMM(utcToPragueMinClamped(e, bDate))}`;
      const oldTime = block.startsAt ? fmtRange(block.startsAt, block.endsAt) : '';
      const newTime = data.startsAt ? fmtRange(data.startsAt, data.endsAt) : oldTime;
      this._blockEmployeeName(block)
        .then((empName) =>
          strapi.service('api::calendar-log.calendar-log').write({
            action: 'block_edit',
            entityType: 'block',
            actorName: session?.username || '',
            entityDocId: blockDocId,
            employeeName: empName,
            summary: `Úprava bloku: ${empName ? `${empName} · ` : ''}${fmtDay(bDate)}${data.startsAt ? ` · ${oldTime} → ${newTime}` : ''}${data.title != null ? ` · ${data.title}` : ''}${resetApproval ? ' · čeká na schválení' : ''}`,
            details: {
              mistr: empName || null,
              date: fmtDay(bDate),
              before: { time: oldTime, title: block.title },
              after: { time: newTime, title: data.title != null ? data.title : block.title },
              schválení: resetApproval ? 'zrušeno — čeká na schválení majitele' : null,
            },
          })
        )
        .catch((e) => strapi.log.error(`calendar-log block-edit failed: ${e.message}`));
      if (resetApproval) {
        const startNow = utcToPragueMinClamped(data.startsAt || block.startsAt, bDate);
        const endNow = utcToPragueMinClamped(data.endsAt || block.endsAt, bDate);
        this._blockEmployeeName(block).then((empName) =>
          this._notifyBlockPending({
            employeeName: empName,
            actorName: session?.username || '',
            dates: [bDate],
            startMin: startNow,
            endMin: endNow,
            title: data.title != null ? data.title : block.title,
            recLabel: '',
            edited: true,
          })
        );
      }
    }
    return updated;
  },

  // Предложение правки действующего блока администратором (s218, F2). Блок не меняется:
  // новые время/название лежат в proposed*, решение — adminSetBlockApproval.
  async _proposeBlockChange(block, data, session) {
    const bDate = String(block.date);
    const curStart = utcToPragueMinClamped(block.startsAt, bDate);
    const curEnd = utcToPragueMinClamped(block.endsAt, bDate);
    const nextStartsAt = data.startsAt || block.startsAt;
    const nextEndsAt = data.endsAt || block.endsAt;
    const nextTitle = data.title != null ? data.title : block.title || 'Blokace';
    const newStart = utcToPragueMinClamped(nextStartsAt, bDate);
    const newEnd = utcToPragueMinClamped(nextEndsAt, bDate);
    if (newStart === curStart && newEnd === curEnd && nextTitle === (block.title || 'Blokace')) {
      // та же правка — снять висящее предложение, если было
      if (!block.proposedStartsAt) return block;
      return strapi.documents(TIME_BLOCK_UID).update({ documentId: block.documentId, data: BLOCK_PROPOSAL_CLEAR });
    }
    const updated = await strapi.documents(TIME_BLOCK_UID).update({
      documentId: block.documentId,
      data: {
        proposedStartsAt: nextStartsAt,
        proposedEndsAt: nextEndsAt,
        proposedTitle: nextTitle,
        proposedByName: session?.username || '',
        proposedAt: new Date().toISOString(),
      },
    });
    const oldTime = `${minToHHMM(curStart)}–${minToHHMM(curEnd)}`;
    const newTime = `${minToHHMM(newStart)}–${minToHHMM(newEnd)}`;
    const empName = await this._blockEmployeeName(block);
    strapi
      .service('api::calendar-log.calendar-log')
      .write({
        action: 'block_edit',
        entityType: 'block',
        actorName: session?.username || '',
        entityDocId: block.documentId,
        employeeName: empName,
        summary: `Návrh úpravy bloku: ${empName ? `${empName} · ` : ''}${fmtDay(bDate)} · ${oldTime} → ${newTime}${
          nextTitle !== (block.title || 'Blokace') ? ` · ${nextTitle}` : ''
        } · čeká na schválení`,
        details: {
          mistr: empName || null,
          date: fmtDay(bDate),
          before: { time: oldTime, title: block.title },
          after: { time: newTime, title: nextTitle },
          schválení: 'blok platí beze změny, dokud vedení návrh neschválí',
        },
      })
      .catch((e) => strapi.log.error(`calendar-log block-propose failed: ${e.message}`));
    this._notifyBlockPending({
      employeeName: empName,
      actorName: session?.username || '',
      dates: [bDate],
      startMin: newStart,
      endMin: newEnd,
      title: nextTitle,
      recLabel: '',
      edited: true,
    });
    return updated;
  },

  // Решение руководства по предложению правки блока: approved — применить, rejected — стереть.
  async _decideBlockChange(block, status, session) {
    const bDate = String(block.date);
    const fmt = (s, e) => `${minToHHMM(utcToPragueMinClamped(s, bDate))}–${minToHHMM(utcToPragueMinClamped(e, bDate))}`;
    const oldTime = fmt(block.startsAt, block.endsAt);
    const newTime = fmt(block.proposedStartsAt || block.startsAt, block.proposedEndsAt || block.endsAt);
    const approved = status === BLOCK_APPROVED;
    const data = approved
      ? {
          startsAt: block.proposedStartsAt || block.startsAt,
          endsAt: block.proposedEndsAt || block.endsAt,
          title: block.proposedTitle || block.title,
          approvalStatus: BLOCK_APPROVED,
          approvedByName: session?.username || '',
          approvedAt: new Date().toISOString(),
          ...BLOCK_PROPOSAL_CLEAR,
        }
      : { ...BLOCK_PROPOSAL_CLEAR };
    await strapi.documents(TIME_BLOCK_UID).update({ documentId: block.documentId, data });
    const empName = await this._blockEmployeeName(block);
    strapi
      .service('api::calendar-log.calendar-log')
      .write({
        action: approved ? 'block_approve' : 'block_reject',
        entityType: 'block',
        actorName: session?.username || '',
        entityDocId: block.documentId,
        employeeName: empName,
        summary: `${approved ? 'Úprava bloku schválena' : 'Úprava bloku zamítnuta'}: ${empName ? `${empName} · ` : ''}${fmtDay(bDate)} · ${oldTime} → ${newTime}`,
        details: {
          mistr: empName || null,
          datum: fmtDay(bDate),
          před: oldTime,
          návrh: newTime,
          název: block.proposedTitle || block.title,
          navrhl: block.proposedByName || null,
        },
      })
      .catch((e) => strapi.log.error(`calendar-log block-change-decision failed: ${e.message}`));
    return { updated: 1, status, change: true };
  },

  // Ключ серии блока: own-серия делит noonaKey, зеркальная rrule-серия — noonaBlockedId
  // (у зеркальных noonaKey per-date `id|date`, для группировки не годится).
  _blockSeriesFilter(block) {
    const isOwn = String(block.noonaKey || '').startsWith(OWN_BLOCK_PREFIX);
    return isOwn ? { noonaKey: block.noonaKey } : { noonaBlockedId: block.noonaBlockedId || '__none__' };
  },

  // Владелец подтверждает/отклоняет блок (series=true — всю серию повторений сразу).
  // approved → блок начинает занимать время; rejected → остаётся в календаре помеченным,
  // но слоты не блокирует (админ его видит и правит/удаляет сам).
  async adminSetBlockApproval(blockDocId, { status, series = false } = {}, session) {
    if (status !== BLOCK_APPROVED && status !== BLOCK_REJECTED) {
      throw new EngineError(400, 'bad_approval_status', 'status musí být approved|rejected');
    }
    const block = await strapi.documents(TIME_BLOCK_UID).findOne({
      documentId: blockDocId,
      populate: { employee: { fields: ['name'] } },
    });
    if (!block) throw new EngineError(404, 'block_not_found', 'Blok nenalezen');
    assertNotPlanBlock(block);
    // предложение правки действующего блока (s218) — решение касается только его
    if (block.proposedStartsAt || block.proposedEndsAt || block.proposedTitle) {
      return this._decideBlockChange(block, status, session);
    }

    const targets = series
      ? await strapi.documents(TIME_BLOCK_UID).findMany({ filters: this._blockSeriesFilter(block), limit: 1000 })
      : [block];
    const data = {
      approvalStatus: status,
      approvedByName: session?.username || '',
      approvedAt: new Date().toISOString(),
    };
    for (const b of targets) {
      await strapi.documents(TIME_BLOCK_UID).update({ documentId: b.documentId, data });
    }

    const empName = await this._blockEmployeeName(block);
    const bDate = String(block.date);
    const bTime = block.startsAt
      ? `${minToHHMM(utcToPragueMinClamped(block.startsAt, bDate))}–${minToHHMM(utcToPragueMinClamped(block.endsAt, bDate))}`
      : '';
    const approved = status === BLOCK_APPROVED;
    strapi.log.info(
      `booking-engine: owner ${session?.username || '?'} ${approved ? 'approved' : 'rejected'} ${targets.length} block(s) ${block.noonaKey}`
    );
    strapi
      .service('api::calendar-log.calendar-log')
      .write({
        action: approved ? 'block_approve' : 'block_reject',
        entityType: 'block',
        actorName: session?.username || '',
        entityDocId: blockDocId,
        employeeName: empName,
        summary: `${approved ? 'Blok schválen' : 'Blok zamítnut'}: ${empName ? `${empName} · ` : ''}${fmtDay(bDate)}${
          bTime ? ` · ${bTime}` : ''
        }${targets.length > 1 ? ` (série ${targets.length}×)` : ''}`,
        details: {
          mistr: empName || null,
          datum: fmtDay(bDate),
          čas: bTime,
          název: block.title,
          zadal: block.createdByName || null,
          počet: targets.length > 1 ? `${targets.length} ${blokPluralCs(targets.length)}` : null,
        },
      })
      .catch((e) => strapi.log.error(`calendar-log block-approval failed: ${e.message}`));
    return { updated: targets.length, status };
  },

  // Блоки, ждущие подтверждения владельца: от сегодняшнего дня (Прага) и дальше.
  // Прошлые pending-блоки не показываем — подтверждать их уже нечего.
  async adminPendingBlocks() {
    const today = pragueDateOf(new Date().toISOString());
    const [rows, changes, plan] = await Promise.all([
      strapi.documents(TIME_BLOCK_UID).findMany({
        filters: { approvalStatus: BLOCK_PENDING, date: { $gte: today } },
        populate: { employee: { fields: ['name'] } },
        sort: ['date:asc', 'startsAt:asc'],
        limit: 500,
      }),
      // предложения правок действующих блоков (s218, F2) — блок работает по-старому до решения
      strapi.documents(TIME_BLOCK_UID).findMany({
        filters: { proposedStartsAt: { $notNull: true }, date: { $gte: today } },
        populate: { employee: { fields: ['name'] } },
        sort: ['date:asc', 'startsAt:asc'],
        limit: 500,
      }),
      strapi.service('api::booking-engine.master-schedule').pendingRequests(),
    ]);
    const row = (b, kind) => {
      const d = String(b.date);
      const own = String(b.noonaKey || '').startsWith(OWN_BLOCK_PREFIX);
      return {
        kind,
        documentId: b.documentId,
        date: d,
        startMin: b.startsAt ? utcToPragueMinClamped(b.startsAt, d) : null,
        endMin: b.endsAt ? utcToPragueMinClamped(b.endsAt, d) : null,
        title: b.title || '',
        employeeName: b.employeeNameRaw || b.employee?.name || '',
        createdByName: b.createdByName || '',
        createdAt: b.createdAt || null,
        // s247: когда управляющей ушёл push «ждёт > 6 ч» (manager-notify)
        pushedAt: b.pendingPushAt || null,
        own,
        // предложение правки — всегда один блок, серии у него нет
        seriesKey: kind === 'change' ? `change|${b.documentId}` : own ? b.noonaKey : b.noonaBlockedId || b.documentId,
        ...(kind === 'change'
          ? {
              proposedStartMin: b.proposedStartsAt ? utcToPragueMinClamped(b.proposedStartsAt, d) : null,
              proposedEndMin: b.proposedEndsAt ? utcToPragueMinClamped(b.proposedEndsAt, d) : null,
              proposedTitle: b.proposedTitle || '',
              proposedByName: b.proposedByName || '',
              proposedAt: b.proposedAt || null,
            }
          : {}),
      };
    };
    const items = [...rows.map((b) => row(b, 'new')), ...changes.map((b) => row(b, 'change'))].sort(
      (a, b) => a.date.localeCompare(b.date) || (a.startMin ?? 0) - (b.startMin ?? 0)
    );
    return { items, planRequests: plan.items };
  },

  // series=true → удалить все повторения: own-серия делит noonaKey,
  // зеркальная rrule-серия делит noonaBlockedId (noonaKey у них per-date `id|date`).
  async adminDeleteBlock(blockDocId, { series = false } = {}, session) {
    const block = await strapi.documents(TIME_BLOCK_UID).findOne({
      documentId: blockDocId,
      populate: { employee: { fields: ['name'] } },
    });
    if (!block) throw new EngineError(404, 'block_not_found', 'Blok nenalezen');
    // удаление администратором — сразу, без согласования (решение владельца s218); план — только в Плане
    assertNotPlanBlock(block);

    // журнал: имя/время блока фиксируем ДО удаления (пишем один раз, count = 1 или série);
    // имя резолвим тоже ДО delete — после удаления relation уже не прочитать
    const empName = await this._blockEmployeeName(block);
    const bDate = String(block.date);
    const bTime = block.startsAt
      ? `${minToHHMM(utcToPragueMinClamped(block.startsAt, bDate))}–${minToHHMM(utcToPragueMinClamped(block.endsAt, bDate))}`
      : '';
    const logBlockDelete = (count) =>
      strapi
        .service('api::calendar-log.calendar-log')
        .write({
          action: 'block_delete',
          entityType: 'block',
          actorName: session?.username || '',
          entityDocId: blockDocId,
          employeeName: empName,
          summary: `Smazán blok: ${empName ? `${empName} · ` : ''}${fmtDay(bDate)}${bTime ? ` · ${bTime}` : ''}${count > 1 ? ` (série ${count}×)` : ''}`,
          details: { mistr: empName || null, date: fmtDay(bDate), time: bTime, title: block.title, seriesCount: count },
        })
        .catch((e) => strapi.log.error(`calendar-log block-delete failed: ${e.message}`));

    if (!series) {
      await strapi.documents(TIME_BLOCK_UID).delete({ documentId: blockDocId });
      logBlockDelete(1);
      return { deleted: 1 };
    }
    const isOwn = String(block.noonaKey || '').startsWith(OWN_BLOCK_PREFIX);
    const filters = isOwn ? { noonaKey: block.noonaKey } : { noonaBlockedId: block.noonaBlockedId || '__none__' };
    const all = await strapi.documents(TIME_BLOCK_UID).findMany({ filters, limit: 1000 });
    for (const b of all) await strapi.documents(TIME_BLOCK_UID).delete({ documentId: b.documentId });
    strapi.log.info(`booking-engine: deleted block series ${block.noonaKey} (${all.length} rows)`);
    logBlockDelete(all.length);
    return { deleted: all.length };
  },

  // ── отмена клиентом по токену ──

  async bookingByCancelToken(token) {
    const found = await strapi.documents(BOOKING_UID).findMany({
      filters: { cancelToken: token },
      populate: { employee: { fields: ['name'] } },
      limit: 1,
    });
    if (!found.length) throw new EngineError(404, 'booking_not_found', 'Rezervace nenalezena');
    return found[0];
  },

  cancelInfo(booking) {
    const startsMs = booking.startsAt ? new Date(booking.startsAt).getTime() : 0;
    const cancellable = booking.status === 'active' && startsMs - Date.now() > CANCEL_MIN_HOURS * 3600000;
    return {
      date: booking.date,
      time: booking.startsAt ? minToHHMM(utcToPragueMinClamped(booking.startsAt, String(booking.date))) : null,
      startsAt: booking.startsAt,
      status: booking.status,
      employeeName: booking.employee?.name || booking.employeeNameRaw || '',
      services: booking.services,
      totalPrice: booking.totalPrice != null ? Number(booking.totalPrice) : null,
      cancellable,
      cancelMinHours: CANCEL_MIN_HOURS,
    };
  },

  async getCancel(token) {
    const booking = await this.bookingByCancelToken(token);
    return this.cancelInfo(booking);
  },

  async postCancel(token, reason) {
    const booking = await this.bookingByCancelToken(token);
    return this.cancelBookingCore(booking, reason, 'link');
  },

  // Ядро отмены клиентом: принимает уже-зарезолвленный booking-документ.
  // Зовётся токен-флоу (postCancel) и кабинетом (К2, JWT) — правила/нотификации одни.
  // Работает и для зеркальных Noona-броней (cancelToken не нужен) — create-only
  // синк отменённую бронь не воскресит.
  // reason — необязательная причина отмены от клиента (страница /rezervace/{token}
  // и кабинет): дописывается к comment брони (видно в drawer календаря — карточка
  // «Poznámka», у мастера — статичный блок) + уходит в Telegram салону. Обрез 500 симв.
  // via (s345) — откуда отменила: 'link' (страница из письма) или 'cabinet' — в `cancelledBy`.
  async cancelBookingCore(booking, reason, via: 'link' | 'cabinet' = 'link') {
    const info = this.cancelInfo(booking);
    if (booking.status !== 'active') throw new EngineError(409, 'not_active', 'Rezervace už není aktivní');
    if (!info.cancellable) {
      throw new EngineError(409, 'too_late', `Rezervaci lze zrušit nejpozději ${CANCEL_MIN_HOURS} h předem`);
    }
    const cleanReason = typeof reason === 'string' ? reason.trim().slice(0, 500) : '';
    const data: { status: string; comment?: string; cancelledAt: Date; cancelledBy: string } = {
      status: 'cancelled',
      cancelledAt: new Date(),
      cancelledBy: via === 'cabinet' ? 'klientka — kabinet' : 'klientka — odkaz z e-mailu',
    };
    if (cleanReason) {
      const line = `Důvod zrušení (klient): ${cleanReason}`;
      data.comment = booking.comment ? `${booking.comment}\n${line}` : line;
    }
    await strapi.documents(BOOKING_UID).update({ documentId: booking.documentId, data });

    // применённая скидка bitchcard возвращается клиенту (used → available,
    // цена брони восстанавливается) — fire-and-forget, за гейтом LOYALTY_ENABLED
    strapi
      .service('api::loyalty.loyalty')
      .releaseRedemptionForBooking(booking.documentId)
      .catch((e) => strapi.log.error(`loyalty release on cancel failed: ${e.message}`));

    // анти-мухлёж дозаписи: отменённая бронь могла быть якорем rebook-скидки —
    // дозаписи на неё теряют −15% (иначе клиент оставил бы только скидочную бронь)
    strapi
      .service('api::booking-engine.rebook')
      .revokeDiscountsForAnchor(booking.documentId)
      .catch((e) => strapi.log.error(`rebook revoke on cancel failed: ${e.message}`));

    // клиент отменил САМУ админскую дозапись (s197) — комиссия администратору уходит
    if (booking.discount?.source === 'admin') {
      strapi
        .service('api::booking-engine.upsell')
        .dropCommissionDraft(booking.documentId)
        .catch((e) => strapi.log.error(`upsell commission drop on cancel failed: ${e.message}`));
    }

    // письмо клиенту + Telegram салону (fire-and-forget — отмена уже применена)
    strapi
      .service('api::booking-engine.booking-notify')
      .notifyBookingCancelled(booking.documentId, cleanReason)
      .catch((e) => strapi.log.error(`booking-notify cancelled failed: ${e.message}`));
    // push мастеру: клиент отменил его бронь
    strapi
      .service('api::booking-engine.push-notify')
      .notifyBookingEvent(booking.documentId, 'cancel')
      .catch((e) => strapi.log.error(`push client-cancel failed: ${e.message}`));

    return { cancelled: true, ...info, status: 'cancelled' };
  },

  // ── управление бронью клиентом по токену: страница /rezervace/{token} ──
  // Самостоятельный перенос термина (тот же мастер, та же услуга). Ядро переиспользуется
  // будущим личным кабинетом (CLIENT_CABINET_PLAN.md) — там гейт будет JWT вместо токена.

  // Селекция для availability из снапшота брони. null → перенос онлайн невозможен
  // (нет serviceDocId у легаси-снапшота / нет мастера) — клиенту «volejte do salonu».
  _rescheduleSelection(booking) {
    const item = Array.isArray(booking.services) ? booking.services[0] : null;
    const employee = booking.employee?.documentId || booking.engineEmployeeId || null;
    if (!item?.serviceDocId || !employee) return null;
    return {
      serviceDocId: item.serviceDocId,
      variantLabel: item.variant || null,
      modifierKeys: Array.isArray(item.modifiers) ? item.modifiers : [],
      employee,
    };
  },

  manageInfo(booking) {
    const info = this.cancelInfo(booking);
    const rescheduleCount = Number(booking.rescheduleCount) || 0;
    return {
      ...info,
      rescheduleCount,
      rescheduleLimit: RESCHEDULE_LIMIT,
      // перенос по тем же правилам, что отмена (3ч) + лимит + техвозможность
      reschedulable:
        info.cancellable && rescheduleCount < RESCHEDULE_LIMIT && Boolean(this._rescheduleSelection(booking)),
    };
  },

  async getManage(token) {
    const booking = await this.bookingByCancelToken(token);
    return this.manageInfo(booking);
  },

  // Бросает EngineError с точной причиной, почему перенос недоступен.
  _assertReschedulable(booking) {
    if (booking.status !== 'active') throw new EngineError(409, 'not_active', 'Rezervace už není aktivní');
    const startsMs = booking.startsAt ? new Date(booking.startsAt).getTime() : 0;
    if (startsMs - Date.now() <= CANCEL_MIN_HOURS * 3600000) {
      throw new EngineError(409, 'too_late', `Termín lze změnit nejpozději ${CANCEL_MIN_HOURS} h předem`);
    }
    if ((Number(booking.rescheduleCount) || 0) >= RESCHEDULE_LIMIT) {
      throw new EngineError(409, 'reschedule_limit', 'Vyčerpán limit online přesunů — volejte do salonu');
    }
    const sel = this._rescheduleSelection(booking);
    if (!sel) throw new EngineError(409, 'reschedule_unavailable', 'Tuto rezervaci nelze přesunout online');
    return sel;
  },

  // Мастер снят с сайта (s361) → клиентка сама к нему не переносит: сайт отправит звонить в салон.
  async _assertEmployeeOnline({ employee }) {
    const p = await strapi.documents(PERSONAL_UID).findOne({ documentId: employee, status: 'published', fields: ['onlineBooking'] });
    if (p && !showsOnline(p)) throw new EngineError(409, 'reschedule_unavailable', 'Tuto rezervaci nelze přesunout online');
  },

  // Слоты для переноса: услуга/вариант/допы/мастер берутся из самой брони,
  // её собственный интервал исключён из занятости (excludeBookingDocId).
  async manageAvailability(token, fromDate, toDate) {
    const booking = await this.bookingByCancelToken(token);
    return this.manageAvailabilityCore(booking, fromDate, toDate);
  },

  // Ядро availability для переноса по уже-зарезолвленной брони (токен-флоу + кабинет).
  async manageAvailabilityCore(booking, fromDate, toDate) {
    const sel = this._assertReschedulable(booking);
    await this._assertEmployeeOnline(sel);
    return this.getAvailability({
      ...sel,
      fromDate,
      toDate,
      publicOnly: false, // услугу могли снять с онлайн-записи — существующей брони это не касается
      excludeBookingDocId: booking.documentId,
    });
  },

  async postReschedule(token, { date, time }) {
    const booking = await this.bookingByCancelToken(token);
    return this.rescheduleBookingCore(booking, { date, time });
  },

  // Ядро переноса по уже-зарезолвленной брони (токен-флоу + кабинет): валидация слота
  // через ту же availability, что видит клиент, raw UPDATE под EXCLUDE-constraint,
  // сброс remindersSent, письмо + Telegram + push — как в токен-флоу.
  async rescheduleBookingCore(booking, { date, time }) {
    const sel = this._assertReschedulable(booking);
    await this._assertEmployeeOnline(sel);
    if (!isDateStr(date)) throw new EngineError(400, 'bad_date', 'date musí být YYYY-MM-DD');
    if (!/^\d{2}:\d{2}$/.test(String(time || ''))) throw new EngineError(400, 'bad_time', 'time musí být HH:MM');
    const startMin = Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

    // слот валиден ⇔ он есть в той же availability, что видит клиент в календаре
    const availability = await this.getAvailability({
      ...sel,
      fromDate: date,
      toDate: date,
      publicOnly: false,
      excludeBookingDocId: booking.documentId,
    });
    const slot = availability.days[0]?.slots.find((s) => s.startMin === startMin);
    if (!slot) throw new EngineError(409, 'slot_taken', 'Termín je už obsazený nebo nedostupný');

    // снимок старого термина для письма «Původní termín: …» и Telegram
    const fromInfo = {
      startsAt: booking.startsAt,
      date: String(booking.date),
      time: booking.startsAt ? minToHHMM(utcToPragueMinClamped(booking.startsAt, String(booking.date))) : '',
      employeeName: booking.employee?.name || booking.employeeNameRaw || '',
    };

    const startsAt = pragueMinToUtcIso(date, startMin);
    const endsAt = pragueMinToUtcIso(date, startMin + availability.durationMin);
    const upd = {
      date,
      starts_at: new Date(startsAt),
      ends_at: new Date(endsAt),
      reschedule_count: (Number(booking.rescheduleCount) || 0) + 1,
      updated_at: new Date(),
    };
    // бронь переехала → старая отметка reminder недействительна (крон отправит новую к новой дате)
    if (Array.isArray(booking.remindersSent) && booking.remindersSent.length) {
      upd.reminders_sent = JSON.stringify([]);
    }

    const knex = strapi.db.connection;
    try {
      await knex('bookings').where('document_id', booking.documentId).update(upd);
    } catch (e) {
      if (e?.code === PG_EXCLUSION_VIOLATION) throw new EngineError(409, 'slot_taken', 'Termín právě někdo obsadil');
      throw e;
    }
    strapi.log.info(
      `booking-engine: client rescheduled booking ${booking.documentId} ${fromInfo.date} ${fromInfo.time} → ${date} ${time}`
    );

    // анти-мухлёж дозаписи (fire-and-forget): перенесённая клиентом бронь перестаёт
    // быть «hned po vás» — её собственная rebook-скидка снимается; и если она была
    // якорем чьей-то дозаписи, та тоже теряет −15%. Админский перенос это НЕ трогает
    // (adminPatchBooking — админ управляет скидкой из drawer сам).
    strapi
      .service('api::booking-engine.rebook')
      .revokeOwnDiscount(booking.documentId)
      .catch((e) => strapi.log.error(`rebook self-revoke on reschedule failed: ${e.message}`));
    strapi
      .service('api::booking-engine.rebook')
      .revokeDiscountsForAnchor(booking.documentId)
      .catch((e) => strapi.log.error(`rebook revoke on reschedule failed: ${e.message}`));

    // письмо клиенту + Telegram салону (fire-and-forget — перенос уже применён)
    strapi
      .service('api::booking-engine.booking-notify')
      .notifyBookingRescheduledByClient(booking.documentId, fromInfo)
      .catch((e) => strapi.log.error(`booking-notify client-rescheduled failed: ${e.message}`));
    // push мастеру: клиент перенёс его бронь
    strapi
      .service('api::booking-engine.push-notify')
      .notifyBookingEvent(booking.documentId, 'reschedule', { from: fromInfo })
      .catch((e) => strapi.log.error(`push client-reschedule failed: ${e.message}`));

    // рефетч по documentId (не по токену — ядро общее для токен- и JWT-флоу)
    const freshRows = await strapi.documents(BOOKING_UID).findMany({
      filters: { documentId: { $eq: booking.documentId } },
      populate: { employee: { fields: ['name'] } },
      limit: 1,
    });
    return { rescheduled: true, ...this.manageInfo(freshRows[0] || booking) };
  },

  // ── день календаря с фильтрацией по роли (s182) ──

  // Брони дня для сетки календаря админки.
  //
  // 🟥 ЗАЧЕМ. Раньше админка тянула /api/bookings напрямую, и мастеру приезжали
  // e-mail, телефон и суммы ВСЕХ броней дня — скрытие жило только в рендере
  // (`hidePrice`, `readOnly`), то есть открывалось из DevTools одной строкой.
  // Здесь тот же список режется НА СЕРВЕРЕ: что не отдали, то не утечёт.
  //
  // Правило видимости повторяет то, что и так показывает интерфейс:
  //   owner / administrator — всё как раньше, байт в байт;
  //   master — дневной график всего салона (кто, когда, какая услуга), но
  //            контакты клиентов не приходят вообще, а деньги и снапшот цен —
  //            только по СВОИМ броням.
  // noonaEmployeeId мастера из сессии: карточка — по связи учётки (s229, §5а.1),
  // у учётки без связи — по имени (session.username = personal.name, как раньше).
  // null = мастер не найден в каталоге: тогда своих броней у него нет и деньги не
  // показываются нигде.
  async _ownNoonaIdForSession(session) {
    if (!session || session.role !== 'master') return null;
    try {
      const mine = await findSessionPersonal(strapi, session, { fields: ['name', 'noonaEmployeeId'] });
      return mine?.noonaEmployeeId || null;
    } catch (e) {
      strapi.log.error('booking-engine: personal lookup for session failed', e);
      return null;
    }
  },

  // Сумма применённой награды bitchcard по броням — раньше её отдельным
  // запросом добирала админка (`/api/redemptions`). Считаем на сервере, чтобы
  // мастеру не приходили скидки чужих броней и чтобы коллекцию можно было
  // закрыть для его сессии целиком.
  async _redemptionKcByBooking(docIds) {
    if (!docIds.length) return {};
    try {
      const map = await strapi.service('api::loyalty.loyalty').usedRedemptionsForBookings(docIds);
      const out = {};
      for (const [docId, r] of Object.entries(map || {})) {
        if (r && r.discountKc != null) out[docId] = Number(r.discountKc);
      }
      return out;
    } catch (e) {
      // лояльность выключена / сбой — считаем без bitchcard-скидок, как раньше
      return {};
    }
  },

  // Добавки к броням календаря, от которых зависит показ денег: сумма награды
  // bitchcard и причина ручной цены «меньшая работа» у закрытого визита (s241) —
  // доля мастера на плитке считается по тому же правилу, что при закрытии визита.
  async _withPricingExtras(list) {
    const ids = list.map((b) => b.documentId).filter(Boolean);
    const kc = await this._redemptionKcByBooking(ids);
    const paid = new Set(await strapi.service('api::booking-engine.visit-close').paidBasisBookingIds(ids));
    return list.map((b) => {
      const extra = {
        ...(kc[b.documentId] ? { redemptionKc: kc[b.documentId] } : {}),
        ...(paid.has(b.documentId) ? { priceBasis: 'paid' } : {}),
      };
      return Object.keys(extra).length ? { ...b, ...extra } : b;
    });
  },

  // Когда и кто отменил (s345). Отмены до s345 отметки не имеют: отмену администратором
  // восстанавливаем из журнала календаря (последняя запись «Zrušeno»); отмены клиенткой
  // тогда нигде не записывались — остаются без времени. Сбой журнала — брони как есть.
  async _withCancelInfo(list) {
    const ids = list.filter((b) => b.status === 'cancelled' && !b.cancelledAt && b.documentId).map((b) => b.documentId);
    if (!ids.length) return list;
    try {
      const logs = await strapi.db.query('api::calendar-log.calendar-log').findMany({
        where: { entityType: 'booking', action: 'booking_status', entityDocId: { $in: ids }, summary: { $startsWith: 'Zrušeno' } },
        select: ['entityDocId', 'actorName', 'createdAt'],
        orderBy: { createdAt: 'asc' },
        limit: ids.length * 5,
      });
      const last = new Map(logs.map((l) => [l.entityDocId, l]));
      return list.map((b) => {
        const l = !b.cancelledAt && b.status === 'cancelled' ? last.get(b.documentId) : null;
        return l ? { ...b, cancelledAt: l.createdAt, cancelledBy: l.actorName || null } : b;
      });
    } catch (e) {
      strapi.log.error(`calendar cancel info failed: ${e.message}`);
      return list;
    }
  },

  // Урезание брони под роль. Мастер видит расписание всего салона, но:
  //   контакты клиента — не приходят вообще (интерфейс их мастеру и не рисует);
  //   заметка о клиентке (`clientNote`, s267) — только у своих броней;
  //   деньги и снапшот цен — только по СВОИМ броням.
  _scopeBookingForMaster(b, ownNoonaId) {
    const own = !!ownNoonaId && b.noonaEmployeeId === ownNoonaId;
    // исходный визит коррекции (s210) мастеру — без денег: это чужой визит
    const out = { ...b, client: undefined, ...(b.korekceOf ? { korekceOf: korekceOfForMaster(b.korekceOf) } : {}) };
    // заметка о клиентке (s267) — мастеру только у СВОЕЙ брони (ему её делать)
    if (own) return out;
    out.clientNote = null;
    const services = Array.isArray(b.services)
      ? b.services.map((it) => {
          if (!it || typeof it !== 'object') return it;
          const { price, seniorPrice, priceOverride, ...rest } = it;
          return rest;
        })
      : b.services;
    return { ...out, totalPrice: null, priceOverride: null, discount: null, redemptionKc: null, priceBasis: null, services };
  },

  async calendarDayForSession({ date, session }) {
    const rows = await strapi.documents(BOOKING_UID).findMany({
      filters: { date },
      sort: 'startsAt:asc',
      populate: {
        client: { fields: ['name', 'email', 'phone', 'blacklisted', 'blacklistReason', 'notes'] },
        // кого обслуживают по интерной брони — бейдж «🤝 Interní · pro: …» в шторке
        internalFor: { fields: ['name'] },
        // исходный визит бесплатной коррекции — карточка «Korekce po návštěvě» (s210)
        korekceOf: { fields: KOREKCE_OF_FIELDS },
      },
      pagination: { pageSize: 200 },
    });
    // заметка о клиентке (s267) → `clientNote`, сырое `client.notes` не отдаём
    const list = await this._withCancelInfo((Array.isArray(rows) ? rows : []).map(withBookingClientNote));
    const withKc = await this._withPricingExtras(list);
    if (!session || session.role !== 'master') return withKc;
    const ownNoonaId = await this._ownNoonaIdForSession(session);
    return withKc.map((b) => this._scopeBookingForMaster(b, ownNoonaId));
  },

  // Неделя одного мастера. Мастеру чужую неделю не отдаём вообще: запрошенный
  // employee подменяется на его собственного (раньше фильтр ставила админка, то
  // есть подмена id в запросе показывала бы чужие брони с ценами).
  async calendarWeekForSession({ monday, sunday, employee, session }) {
    let empId = employee;
    if (session?.role === 'master') {
      const own = await this._ownNoonaIdForSession(session);
      if (!own) return [];
      empId = own;
    }
    if (!empId) return [];
    const rows = await strapi.documents(BOOKING_UID).findMany({
      filters: { date: { $gte: monday, $lte: sunday }, noonaEmployeeId: { $eq: empId } },
      sort: 'startsAt:asc',
      populate: {
        client: { fields: ['name', 'email', 'phone', 'blacklisted', 'blacklistReason', 'notes'] },
        korekceOf: { fields: KOREKCE_OF_FIELDS },
      },
      pagination: { pageSize: 300 },
    });
    // неделя мастера — только его брони, поэтому `clientNote` остаётся у всех
    const list = await this._withCancelInfo((Array.isArray(rows) ? rows : []).map(withBookingClientNote));
    const withKc = await this._withPricingExtras(list);
    if (session?.role !== 'master') return withKc;
    return withKc.map((b) => ({
      ...b,
      client: undefined,
      ...(b.korekceOf ? { korekceOf: korekceOfForMaster(b.korekceOf) } : {}),
    }));
  },

  // История визитов клиента для drawer. Мастеру — только его собственные визиты
  // с этим клиентом: ограничение переехало из query админки на сервер.
  async clientHistoryForSession({ clientDocId, clientName, session }) {
    const filters = {};
    if (clientDocId) filters.client = { documentId: { $eq: clientDocId } };
    else if (clientName) filters.clientNameRaw = { $eq: clientName };
    else return [];
    if (session?.role === 'master') {
      const own = await this._ownNoonaIdForSession(session);
      if (!own) return [];
      filters.noonaEmployeeId = { $eq: own };
    }
    const rows = await strapi.documents(BOOKING_UID).findMany({
      filters,
      sort: 'startsAt:desc',
      fields: ['date', 'startsAt', 'status', 'employeeNameRaw', 'services', 'totalPrice'],
      pagination: { pageSize: 200 },
    });
    return Array.isArray(rows) ? rows : [];
  },

  // ── крон: чистка протухших холдов ──

  async cleanupHolds() {
    const knex = strapi.db.connection;
    try {
      const n = await knex('slot_holds').where('expires_at', '<', new Date()).del();
      if (n > 0) strapi.log.info(`booking-engine: cleaned ${n} expired holds`);
      return n;
    } catch (e) {
      // до первого schema-sync таблицы может не быть — не шумим
      return 0;
    }
  },
};
