// Lógica pura de los avisos push: preferencias, horario, qué toca recordar hoy y
// cuánto va gastado de un presupuesto. Sin Firestore, para poder comprobarla:
//   npm run build && node lib/pushLogic.js
import { strict as assert } from 'assert';

export interface NotifPrefs {
  enabled: boolean;
  cards: boolean;
  fixed: boolean;
  budget: boolean;
  friends: boolean;
  goals: boolean;
  weekly: boolean;
  reminderHour: number;
  quietStart: number;
  quietEnd: number;
}

export type PushKind = 'cards' | 'fixed' | 'budget' | 'friends' | 'goals' | 'weekly';

// Mismos valores por defecto que hooks/useNotifPrefs.ts en la app.
export const DEFAULT_PREFS: NotifPrefs = {
  enabled: true,
  cards: true,
  fixed: true,
  budget: true,
  friends: true,
  goals: true,
  weekly: true,
  reminderHour: 7,
  quietStart: 22,
  quietEnd: 7,
};

const hourOr = (v: unknown, d: number) =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 23 ? v : d;
const boolOr = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);

/** Sin `notifPrefs` la persona nunca activó los avisos: `enabled` queda en false. */
export function normalizePrefs(raw: unknown): NotifPrefs {
  // Activos por defecto: quien nunca tocó sus preferencias recibe todos los avisos
  // (si su dispositivo dio el permiso). Quien los apagó tiene enabled: false guardado.
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_PREFS };
  const r = raw as Record<string, unknown>;
  const d = DEFAULT_PREFS;
  return {
    enabled: boolOr(r.enabled, d.enabled),
    cards: boolOr(r.cards, d.cards),
    fixed: boolOr(r.fixed, d.fixed),
    budget: boolOr(r.budget, d.budget),
    friends: boolOr(r.friends, d.friends),
    goals: boolOr(r.goals, d.goals),
    weekly: boolOr(r.weekly, d.weekly),
    reminderHour: hourOr(r.reminderHour, d.reminderHour),
    quietStart: hourOr(r.quietStart, d.quietStart),
    quietEnd: hourOr(r.quietEnd, d.quietEnd),
  };
}

/** No molestar es [quietStart, quietEnd). Iguales = apagado (así lo guarda la app). */
export function inQuietHours(hour: number, p: Pick<NotifPrefs, 'quietStart' | 'quietEnd'>): boolean {
  const { quietStart: s, quietEnd: e } = p;
  if (s === e) return false;
  return s < e ? hour >= s && hour < e : hour >= s || hour < e;
}

export function wants(p: NotifPrefs, kind: PushKind): boolean {
  return p.enabled && p[kind];
}

// ── Fechas en hora de Colombia ──────────────────────────────────────────────
// Bogotá es UTC-5 todo el año (sin horario de verano). La app guarda las fechas
// con la hora local del teléfono, así que "hoy" y "este mes" se miden aquí.
export const BOGOTA_OFFSET_MS = 5 * 60 * 60 * 1000;

export interface LocalDay { year: number; month: number; day: number; hour: number; weekday: number }

export function bogotaNow(nowMs: number): LocalDay {
  const d = new Date(nowMs - BOGOTA_OFFSET_MS);
  return {
    year: d.getUTCFullYear(), month: d.getUTCMonth(), day: d.getUTCDate(),
    hour: d.getUTCHours(), weekday: d.getUTCDay(),
  };
}

/** Instante UTC en que empieza ese día (o mes) en Bogotá. */
export function bogotaStartMs(year: number, month: number, day = 1): number {
  return Date.UTC(year, month, day) + BOGOTA_OFFSET_MS;
}

export function toBogota(ms: number): { year: number; month: number; day: number } {
  const d = new Date(ms - BOGOTA_OFFSET_MS);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth(), day: d.getUTCDate() };
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
}

/** Clave de mes que usa la app en fixedSkipMonths / fixedPaidMonths: "2026_11". */
export const monthKey = (year: number, month: number) => `${year}_${month}`;

// ── Movimientos ─────────────────────────────────────────────────────────────

export interface TxLite {
  type: 'expense' | 'income';
  amount: number;
  category: string;
  dateMs: number;
  isFixed?: boolean;
  isInstallment?: boolean;
  isShared?: boolean;
  sharedAmount?: number | null;
  fixedCancelledFromMs?: number | null;
  fixedSkipMonths?: string[];
  fixedPaidMonths?: string[];
  description?: string;
}

/** Igual que `effectiveAmount` de la app (utils/sharedCalc.ts). */
export function effectiveAmount(tx: Pick<TxLite, 'amount' | 'isShared' | 'isInstallment' | 'sharedAmount'>): number {
  if (tx.isShared && !tx.isInstallment && tx.sharedAmount != null) return tx.sharedAmount;
  return tx.amount;
}

/**
 * ¿Este movimiento cuenta en el mes (year, month)? Replica las dos consultas de
 * hooks/useTransactions.ts: los del mes (los fijos, salvo cancelados u omitidos)
 * y las copias virtuales de fijos creados en meses anteriores.
 */
export function countsInMonth(tx: TxLite, year: number, month: number): boolean {
  const start = bogotaStartMs(year, month, 1);
  const end = bogotaStartMs(year, month + 1, 1);
  const key = monthKey(year, month);
  const cancelled = tx.fixedCancelledFromMs != null && start >= tx.fixedCancelledFromMs;
  const skipped = (tx.fixedSkipMonths ?? []).includes(key);

  if (tx.dateMs >= start && tx.dateMs < end) {
    if (!tx.isFixed) return true;
    return !cancelled && !skipped;
  }
  if (tx.isFixed && !tx.isInstallment && tx.dateMs < start) return !cancelled && !skipped;
  return false;
}

/** Gasto del mes en una categoría, como lo cuenta la pantalla de presupuestos. */
export function spentInCategory(txs: TxLite[], category: string, year: number, month: number): number {
  return txs
    .filter((t) => t.type === 'expense' && t.category === category && countsInMonth(t, year, month))
    .reduce((s, t) => s + effectiveAmount(t), 0);
}

/** Gastos fijos que tocan HOY y no están marcados como pagados este mes. */
export function fixedDueToday(txs: TxLite[], today: LocalDay): TxLite[] {
  const key = monthKey(today.year, today.month);
  const dim = daysInMonth(today.year, today.month);
  return txs.filter((t) => {
    if (!t.isFixed || t.isInstallment || t.type !== 'expense') return false;
    if (!countsInMonth(t, today.year, today.month)) return false;
    if ((t.fixedPaidMonths ?? []).includes(key)) return false;
    const day = Math.min(toBogota(t.dateMs).day, dim);
    return day === today.day;
  });
}

/** Umbral de presupuesto alcanzado: 100, 80 o null. */
export function budgetThreshold(spent: number, limit: number): 100 | 80 | null {
  if (!(limit > 0)) return null;
  if (spent >= limit) return 100;
  if (spent >= limit * 0.8) return 80;
  return null;
}

/** Corte de tarjeta: 'today', 'tomorrow' o null. El día se ajusta a meses cortos. */
export function cutoffStatus(cutoffDay: unknown, today: LocalDay): 'today' | 'tomorrow' | null {
  if (typeof cutoffDay !== 'number' || cutoffDay < 1 || cutoffDay > 31) return null;
  const dim = daysInMonth(today.year, today.month);
  const thisMonth = Math.min(cutoffDay, dim);
  if (thisMonth === today.day) return 'today';
  // Mañana puede ser el 1 del mes siguiente.
  if (today.day === dim) {
    const nextDim = daysInMonth(today.year, today.month + 1);
    return Math.min(cutoffDay, nextDim) === 1 ? 'tomorrow' : null;
  }
  return thisMonth === today.day + 1 ? 'tomorrow' : null;
}

export function formatCop(n: number): string {
  const v = Math.round(Math.abs(n));
  return '$ ' + v.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** Texto plano corto para la pantalla de bloqueo (sin saltos ni caracteres raros). */
export function clip(s: unknown, max: number): string {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1) + '…' : t;
}

if (require.main === module) {
  // Preferencias
  assert.equal(normalizePrefs(undefined).enabled, true);
  assert.equal(normalizePrefs(undefined).weekly, true);
  assert.equal(normalizePrefs({ enabled: false }).enabled, false);
  assert.equal(normalizePrefs({ weekly: false }).weekly, false);
  assert.equal(normalizePrefs({ enabled: true, reminderHour: 30 }).reminderHour, 7);

  // No molestar
  const q = { quietStart: 22, quietEnd: 7 };
  assert.equal(inQuietHours(23, q), true);
  assert.equal(inQuietHours(3, q), true);
  assert.equal(inQuietHours(7, q), false);
  assert.equal(inQuietHours(12, q), false);
  assert.equal(inQuietHours(3, { quietStart: 5, quietEnd: 5 }), false);
  assert.equal(inQuietHours(14, { quietStart: 13, quietEnd: 15 }), true);

  // Hora de Bogotá: 2026-12-22 03:00 UTC = 21 de diciembre, 22:00 en Bogotá.
  const b = bogotaNow(Date.UTC(2026, 11, 22, 3));
  assert.deepEqual([b.year, b.month, b.day, b.hour], [2026, 11, 21, 22]);

  // Mes de diciembre 2026
  const dec = (d: number) => bogotaStartMs(2026, 11, d) + 12 * 3600e3;
  const nov = (d: number) => bogotaStartMs(2026, 10, d) + 12 * 3600e3;
  const txs: TxLite[] = [
    { type: 'expense', amount: 100, category: 'food', dateMs: dec(3) },
    { type: 'expense', amount: 50, category: 'food', dateMs: nov(10), isFixed: true },                 // fijo viejo: cuenta
    { type: 'expense', amount: 70, category: 'food', dateMs: nov(10), isFixed: true, fixedSkipMonths: ['2026_11'] }, // omitido
    { type: 'expense', amount: 90, category: 'food', dateMs: nov(10), isFixed: true, fixedCancelledFromMs: bogotaStartMs(2026, 11, 1) }, // cancelado
    { type: 'expense', amount: 30, category: 'food', dateMs: nov(10) },                                // otro mes: no
    { type: 'expense', amount: 400, category: 'food', dateMs: dec(5), isShared: true, sharedAmount: 200 }, // compartido: su parte
    { type: 'income', amount: 999, category: 'food', dateMs: dec(5) },
    { type: 'expense', amount: 10, category: 'home', dateMs: dec(5) },
    { type: 'expense', amount: 60, category: 'food', dateMs: nov(9), isFixed: true, isInstallment: true }, // cuota: no se repite
  ];
  assert.equal(spentInCategory(txs, 'food', 2026, 11), 100 + 50 + 200);

  // Fijos de hoy (10 de diciembre)
  const today: LocalDay = { year: 2026, month: 11, day: 10, hour: 7, weekday: 4 };
  const due = fixedDueToday([
    { type: 'expense', amount: 1, category: 'home', dateMs: nov(10), isFixed: true },
    { type: 'expense', amount: 2, category: 'home', dateMs: nov(10), isFixed: true, fixedPaidMonths: ['2026_11'] },
    { type: 'expense', amount: 3, category: 'home', dateMs: nov(11), isFixed: true },
  ], today);
  assert.equal(due.length, 1);
  assert.equal(due[0].amount, 1);
  // Fijo del 31 en un mes de 30 días toca el 30.
  const sep30: LocalDay = { year: 2026, month: 8, day: 30, hour: 7, weekday: 3 };
  assert.equal(fixedDueToday([{ type: 'expense', amount: 1, category: 'x', dateMs: bogotaStartMs(2026, 6, 31) + 1, isFixed: true }], sep30).length, 1);

  // Presupuesto
  assert.equal(budgetThreshold(79, 100), null);
  assert.equal(budgetThreshold(80, 100), 80);
  assert.equal(budgetThreshold(100, 100), 100);
  assert.equal(budgetThreshold(5, 0), null);

  // Corte
  assert.equal(cutoffStatus(10, today), 'today');
  assert.equal(cutoffStatus(11, today), 'tomorrow');
  assert.equal(cutoffStatus(15, today), null);
  assert.equal(cutoffStatus(31, { year: 2027, month: 1, day: 28, hour: 7, weekday: 0 }), 'today'); // febrero
  assert.equal(cutoffStatus(1, { year: 2026, month: 11, day: 31, hour: 7, weekday: 4 }), 'tomorrow');

  assert.equal(formatCop(1234567), '$ 1.234.567');
  assert.equal(clip('a\n b', 10), 'a b');
  console.log('pushLogic OK');
}
