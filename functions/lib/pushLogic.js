"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.monthKey = exports.BOGOTA_OFFSET_MS = exports.DEFAULT_PREFS = void 0;
exports.normalizePrefs = normalizePrefs;
exports.inQuietHours = inQuietHours;
exports.wants = wants;
exports.bogotaNow = bogotaNow;
exports.bogotaStartMs = bogotaStartMs;
exports.toBogota = toBogota;
exports.daysInMonth = daysInMonth;
exports.effectiveAmount = effectiveAmount;
exports.countsInMonth = countsInMonth;
exports.spentInCategory = spentInCategory;
exports.fixedDueToday = fixedDueToday;
exports.budgetThreshold = budgetThreshold;
exports.cutoffStatus = cutoffStatus;
exports.formatCop = formatCop;
exports.clip = clip;
// Lógica pura de los avisos push: preferencias, horario, qué toca recordar hoy y
// cuánto va gastado de un presupuesto. Sin Firestore, para poder comprobarla:
//   npm run build && node lib/pushLogic.js
const assert_1 = require("assert");
// Mismos valores por defecto que hooks/useNotifPrefs.ts en la app.
exports.DEFAULT_PREFS = {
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
const hourOr = (v, d) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 23 ? v : d;
const boolOr = (v, d) => (typeof v === 'boolean' ? v : d);
/** Sin `notifPrefs` la persona nunca activó los avisos: `enabled` queda en false. */
function normalizePrefs(raw) {
    // Activos por defecto: quien nunca tocó sus preferencias recibe todos los avisos
    // (si su dispositivo dio el permiso). Quien los apagó tiene enabled: false guardado.
    if (!raw || typeof raw !== 'object')
        return Object.assign({}, exports.DEFAULT_PREFS);
    const r = raw;
    const d = exports.DEFAULT_PREFS;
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
function inQuietHours(hour, p) {
    const { quietStart: s, quietEnd: e } = p;
    if (s === e)
        return false;
    return s < e ? hour >= s && hour < e : hour >= s || hour < e;
}
function wants(p, kind) {
    return p.enabled && p[kind];
}
// ── Fechas en hora de Colombia ──────────────────────────────────────────────
// Bogotá es UTC-5 todo el año (sin horario de verano). La app guarda las fechas
// con la hora local del teléfono, así que "hoy" y "este mes" se miden aquí.
exports.BOGOTA_OFFSET_MS = 5 * 60 * 60 * 1000;
function bogotaNow(nowMs) {
    const d = new Date(nowMs - exports.BOGOTA_OFFSET_MS);
    return {
        year: d.getUTCFullYear(), month: d.getUTCMonth(), day: d.getUTCDate(),
        hour: d.getUTCHours(), weekday: d.getUTCDay(),
    };
}
/** Instante UTC en que empieza ese día (o mes) en Bogotá. */
function bogotaStartMs(year, month, day = 1) {
    return Date.UTC(year, month, day) + exports.BOGOTA_OFFSET_MS;
}
function toBogota(ms) {
    const d = new Date(ms - exports.BOGOTA_OFFSET_MS);
    return { year: d.getUTCFullYear(), month: d.getUTCMonth(), day: d.getUTCDate() };
}
function daysInMonth(year, month) {
    return new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
}
/** Clave de mes que usa la app en fixedSkipMonths / fixedPaidMonths: "2026_11". */
const monthKey = (year, month) => `${year}_${month}`;
exports.monthKey = monthKey;
/** Igual que `effectiveAmount` de la app (utils/sharedCalc.ts). */
function effectiveAmount(tx) {
    if (tx.isShared && !tx.isInstallment && tx.sharedAmount != null)
        return tx.sharedAmount;
    return tx.amount;
}
/**
 * ¿Este movimiento cuenta en el mes (year, month)? Replica las dos consultas de
 * hooks/useTransactions.ts: los del mes (los fijos, salvo cancelados u omitidos)
 * y las copias virtuales de fijos creados en meses anteriores.
 */
function countsInMonth(tx, year, month) {
    var _a;
    const start = bogotaStartMs(year, month, 1);
    const end = bogotaStartMs(year, month + 1, 1);
    const key = (0, exports.monthKey)(year, month);
    const cancelled = tx.fixedCancelledFromMs != null && start >= tx.fixedCancelledFromMs;
    const skipped = ((_a = tx.fixedSkipMonths) !== null && _a !== void 0 ? _a : []).includes(key);
    if (tx.dateMs >= start && tx.dateMs < end) {
        if (!tx.isFixed)
            return true;
        return !cancelled && !skipped;
    }
    if (tx.isFixed && !tx.isInstallment && tx.dateMs < start)
        return !cancelled && !skipped;
    return false;
}
/** Gasto del mes en una categoría, como lo cuenta la pantalla de presupuestos. */
function spentInCategory(txs, category, year, month) {
    return txs
        .filter((t) => t.type === 'expense' && t.category === category && countsInMonth(t, year, month))
        .reduce((s, t) => s + effectiveAmount(t), 0);
}
/** Gastos fijos que tocan HOY y no están marcados como pagados este mes. */
function fixedDueToday(txs, today) {
    const key = (0, exports.monthKey)(today.year, today.month);
    const dim = daysInMonth(today.year, today.month);
    return txs.filter((t) => {
        var _a;
        if (!t.isFixed || t.isInstallment || t.type !== 'expense')
            return false;
        if (!countsInMonth(t, today.year, today.month))
            return false;
        if (((_a = t.fixedPaidMonths) !== null && _a !== void 0 ? _a : []).includes(key))
            return false;
        const day = Math.min(toBogota(t.dateMs).day, dim);
        return day === today.day;
    });
}
/** Umbral de presupuesto alcanzado: 100, 80 o null. */
function budgetThreshold(spent, limit) {
    if (!(limit > 0))
        return null;
    if (spent >= limit)
        return 100;
    if (spent >= limit * 0.8)
        return 80;
    return null;
}
/** Corte de tarjeta: 'today', 'tomorrow' o null. El día se ajusta a meses cortos. */
function cutoffStatus(cutoffDay, today) {
    if (typeof cutoffDay !== 'number' || cutoffDay < 1 || cutoffDay > 31)
        return null;
    const dim = daysInMonth(today.year, today.month);
    const thisMonth = Math.min(cutoffDay, dim);
    if (thisMonth === today.day)
        return 'today';
    // Mañana puede ser el 1 del mes siguiente.
    if (today.day === dim) {
        const nextDim = daysInMonth(today.year, today.month + 1);
        return Math.min(cutoffDay, nextDim) === 1 ? 'tomorrow' : null;
    }
    return thisMonth === today.day + 1 ? 'tomorrow' : null;
}
function formatCop(n) {
    const v = Math.round(Math.abs(n));
    return '$ ' + v.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}
/** Texto plano corto para la pantalla de bloqueo (sin saltos ni caracteres raros). */
function clip(s, max) {
    const t = String(s !== null && s !== void 0 ? s : '').replace(/\s+/g, ' ').trim();
    return t.length > max ? t.slice(0, max - 1) + '…' : t;
}
if (require.main === module) {
    // Preferencias
    assert_1.strict.equal(normalizePrefs(undefined).enabled, true);
    assert_1.strict.equal(normalizePrefs(undefined).weekly, true);
    assert_1.strict.equal(normalizePrefs({ enabled: false }).enabled, false);
    assert_1.strict.equal(normalizePrefs({ weekly: false }).weekly, false);
    assert_1.strict.equal(normalizePrefs({ enabled: true, reminderHour: 30 }).reminderHour, 7);
    // No molestar
    const q = { quietStart: 22, quietEnd: 7 };
    assert_1.strict.equal(inQuietHours(23, q), true);
    assert_1.strict.equal(inQuietHours(3, q), true);
    assert_1.strict.equal(inQuietHours(7, q), false);
    assert_1.strict.equal(inQuietHours(12, q), false);
    assert_1.strict.equal(inQuietHours(3, { quietStart: 5, quietEnd: 5 }), false);
    assert_1.strict.equal(inQuietHours(14, { quietStart: 13, quietEnd: 15 }), true);
    // Hora de Bogotá: 2026-12-22 03:00 UTC = 21 de diciembre, 22:00 en Bogotá.
    const b = bogotaNow(Date.UTC(2026, 11, 22, 3));
    assert_1.strict.deepEqual([b.year, b.month, b.day, b.hour], [2026, 11, 21, 22]);
    // Mes de diciembre 2026
    const dec = (d) => bogotaStartMs(2026, 11, d) + 12 * 3600e3;
    const nov = (d) => bogotaStartMs(2026, 10, d) + 12 * 3600e3;
    const txs = [
        { type: 'expense', amount: 100, category: 'food', dateMs: dec(3) },
        { type: 'expense', amount: 50, category: 'food', dateMs: nov(10), isFixed: true }, // fijo viejo: cuenta
        { type: 'expense', amount: 70, category: 'food', dateMs: nov(10), isFixed: true, fixedSkipMonths: ['2026_11'] }, // omitido
        { type: 'expense', amount: 90, category: 'food', dateMs: nov(10), isFixed: true, fixedCancelledFromMs: bogotaStartMs(2026, 11, 1) }, // cancelado
        { type: 'expense', amount: 30, category: 'food', dateMs: nov(10) }, // otro mes: no
        { type: 'expense', amount: 400, category: 'food', dateMs: dec(5), isShared: true, sharedAmount: 200 }, // compartido: su parte
        { type: 'income', amount: 999, category: 'food', dateMs: dec(5) },
        { type: 'expense', amount: 10, category: 'home', dateMs: dec(5) },
        { type: 'expense', amount: 60, category: 'food', dateMs: nov(9), isFixed: true, isInstallment: true }, // cuota: no se repite
    ];
    assert_1.strict.equal(spentInCategory(txs, 'food', 2026, 11), 100 + 50 + 200);
    // Fijos de hoy (10 de diciembre)
    const today = { year: 2026, month: 11, day: 10, hour: 7, weekday: 4 };
    const due = fixedDueToday([
        { type: 'expense', amount: 1, category: 'home', dateMs: nov(10), isFixed: true },
        { type: 'expense', amount: 2, category: 'home', dateMs: nov(10), isFixed: true, fixedPaidMonths: ['2026_11'] },
        { type: 'expense', amount: 3, category: 'home', dateMs: nov(11), isFixed: true },
    ], today);
    assert_1.strict.equal(due.length, 1);
    assert_1.strict.equal(due[0].amount, 1);
    // Fijo del 31 en un mes de 30 días toca el 30.
    const sep30 = { year: 2026, month: 8, day: 30, hour: 7, weekday: 3 };
    assert_1.strict.equal(fixedDueToday([{ type: 'expense', amount: 1, category: 'x', dateMs: bogotaStartMs(2026, 6, 31) + 1, isFixed: true }], sep30).length, 1);
    // Presupuesto
    assert_1.strict.equal(budgetThreshold(79, 100), null);
    assert_1.strict.equal(budgetThreshold(80, 100), 80);
    assert_1.strict.equal(budgetThreshold(100, 100), 100);
    assert_1.strict.equal(budgetThreshold(5, 0), null);
    // Corte
    assert_1.strict.equal(cutoffStatus(10, today), 'today');
    assert_1.strict.equal(cutoffStatus(11, today), 'tomorrow');
    assert_1.strict.equal(cutoffStatus(15, today), null);
    assert_1.strict.equal(cutoffStatus(31, { year: 2027, month: 1, day: 28, hour: 7, weekday: 0 }), 'today'); // febrero
    assert_1.strict.equal(cutoffStatus(1, { year: 2026, month: 11, day: 31, hour: 7, weekday: 4 }), 'tomorrow');
    assert_1.strict.equal(formatCop(1234567), '$ 1.234.567');
    assert_1.strict.equal(clip('a\n b', 10), 'a b');
    console.log('pushLogic OK');
}
//# sourceMappingURL=pushLogic.js.map