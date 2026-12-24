"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.sendToTokens = sendToTokens;
exports.messageFor = messageFor;
exports.pushForNotification = pushForNotification;
exports.runDailyReminders = runDailyReminders;
exports.runWeeklySummary = runWeeklySummary;
// Avisos push (Web Push por Firebase Cloud Messaging).
//
// La app guarda un token por dispositivo en `users/{uid}/pushTokens/{token}` y
// las preferencias en `users/{uid}.notifPrefs` (ver hooks/usePushNotifications.ts
// y hooks/useNotifPrefs.ts). Aquí se decide QUÉ se manda y CUÁNDO:
//   - Cada notificación interna nueva (amigos, gastos compartidos, metas) sale
//     también como push, salvo en el horario de No molestar.
//   - A la hora de recordatorios de cada persona (7 a. m. por defecto): corte de
//     tarjeta, gastos fijos del día y presupuestos al 80 % y al 100 %.
//   - Domingo 7 p. m.: resumen semanal, solo para quien lo encendió.
// El mensaje va solo con datos (title, body, url, tag): el service worker de la
// app (public/sw.js) arma la notificación.
const admin = __importStar(require("firebase-admin"));
const pushLogic_1 = require("./pushLogic");
const db = () => admin.firestore();
const DEAD_TOKEN_CODES = new Set([
    'messaging/registration-token-not-registered',
    'messaging/invalid-registration-token',
    'messaging/invalid-argument',
]);
/** Manda un push a todos los dispositivos de la persona y limpia los tokens muertos. */
async function sendToTokens(uid, msg) {
    const snap = await db().collection('users').doc(uid).collection('pushTokens').limit(10).get();
    if (snap.empty)
        return 0;
    const tokens = snap.docs.map((d) => { var _a; return String((_a = d.data().token) !== null && _a !== void 0 ? _a : d.id); });
    const res = await admin.messaging().sendEach(tokens.map((token) => ({
        token,
        data: {
            title: (0, pushLogic_1.clip)(msg.title, 80),
            body: (0, pushLogic_1.clip)(msg.body, 180),
            url: msg.url,
            tag: msg.tag,
        },
        webpush: { headers: { Urgency: 'normal', TTL: String(24 * 3600) } },
    })));
    const dead = [];
    res.responses.forEach((r, i) => {
        if (!r.success && r.error && DEAD_TOKEN_CODES.has(r.error.code)) {
            dead.push(snap.docs[i].ref.delete());
        }
    });
    await Promise.all(dead);
    return res.successCount;
}
async function prefsOf(uid) {
    var _a;
    const u = await db().collection('users').doc(uid).get();
    return (0, pushLogic_1.normalizePrefs)((_a = u.data()) === null || _a === void 0 ? void 0 : _a.notifPrefs);
}
// ── Notificaciones internas → push ──────────────────────────────────────────
function kindOf(type) {
    if (type === 'goal_monthly_reminder')
        return 'goals';
    if ([
        'friend_request', 'friend_accepted',
        'shared_transaction_added', 'shared_transaction_updated', 'shared_transaction_deleted',
        'income_claim_added', 'shared_delete_request',
        'sent_income', 'sent_income_deleted', 'sent_income_delete_request',
        'external_participant_joined',
    ].includes(type))
        return 'friends';
    return null;
}
/** Texto del push a partir de la notificación interna. Todo es texto plano acotado. */
function messageFor(type, data) {
    var _a, _b, _c;
    const who = (0, pushLogic_1.clip)((_c = (_b = (_a = data.fromDisplayName) !== null && _a !== void 0 ? _a : data.fromUserName) !== null && _b !== void 0 ? _b : data.participantDisplayName) !== null && _c !== void 0 ? _c : 'Alguien', 40);
    const desc = (0, pushLogic_1.clip)(data.description, 60);
    const amount = typeof data.sharedAmount === 'number' ? (0, pushLogic_1.formatCop)(data.sharedAmount)
        : typeof data.amount === 'number' ? (0, pushLogic_1.formatCop)(data.amount) : '';
    const tag = `notif-${type}`;
    switch (type) {
        case 'friend_request':
            return { title: `${who} te envió una solicitud de amistad`, body: 'Toca para aceptarla o dejarla para después.', url: '/notifications', tag };
        case 'friend_accepted':
            return { title: `${who} aceptó tu solicitud`, body: 'Ya pueden compartir gastos.', url: '/friends', tag };
        case 'shared_transaction_added':
            return { title: `${who} compartió un gasto contigo`, body: amount ? `${desc} · te toca ${amount}` : desc, url: '/notifications', tag };
        case 'shared_transaction_updated':
            return { title: `${who} cambió un gasto compartido`, body: desc, url: '/notifications', tag };
        case 'shared_transaction_deleted':
            return { title: `${who} borró un gasto compartido`, body: desc, url: '/notifications', tag };
        case 'shared_delete_request':
            return { title: `${who} pide borrar un gasto compartido`, body: desc, url: '/notifications', tag };
        case 'income_claim_added':
            return { title: `${who} registró que te debe`, body: amount ? `${desc} · ${amount}` : desc, url: '/notifications', tag };
        case 'sent_income':
            return { title: `${who} te envió un ingreso`, body: amount ? `${desc} · ${amount}` : desc, url: '/notifications', tag };
        case 'sent_income_deleted':
            return { title: `${who} borró un ingreso que te envió`, body: desc, url: '/notifications', tag };
        case 'sent_income_delete_request':
            return { title: `${who} pide borrar un ingreso enviado`, body: desc, url: '/notifications', tag };
        case 'external_participant_joined':
            return { title: `${who} se unió a tu gasto compartido`, body: desc, url: '/notifications', tag };
        case 'goal_monthly_reminder': {
            const n = typeof data.count === 'number' ? data.count : 0;
            return { title: 'Tus metas de este mes', body: n === 1 ? 'Guarda algo para tu meta activa.' : `Guarda algo para tus ${n} metas activas.`, url: '/goals', tag };
        }
        default:
            return null;
    }
}
async function pushForNotification(toUserId, type, data, notifId, nowMs = Date.now()) {
    const kind = kindOf(type);
    const msg = messageFor(type, data);
    if (!kind || !msg)
        return;
    // Un tag por notificación: con un tag por tipo, el segundo gasto compartido
    // reemplazaba al primero en la pantalla de bloqueo.
    msg.tag = `notif-${notifId}`;
    const prefs = await prefsOf(toUserId);
    if (!(0, pushLogic_1.wants)(prefs, kind))
        return;
    // En No molestar no se manda push: la notificación sigue en la app.
    if ((0, pushLogic_1.inQuietHours)((0, pushLogic_1.bogotaNow)(nowMs).hour, prefs))
        return;
    await sendToTokens(toUserId, msg);
}
// ── Recordatorios del día ───────────────────────────────────────────────────
function txFromDoc(d) {
    var _a, _b;
    const date = d.date;
    if (!date || typeof d.amount !== 'number')
        return null;
    const cancelled = d.fixedCancelledFrom;
    return {
        type: d.type === 'income' ? 'income' : 'expense',
        amount: d.amount,
        category: String((_a = d.category) !== null && _a !== void 0 ? _a : ''),
        dateMs: date.toMillis(),
        isFixed: d.isFixed === true,
        isInstallment: d.isInstallment === true,
        isShared: d.isShared === true,
        sharedAmount: typeof d.sharedAmount === 'number' ? d.sharedAmount : null,
        fixedCancelledFromMs: cancelled ? cancelled.toMillis() : null,
        fixedSkipMonths: Array.isArray(d.fixedSkipMonths) ? d.fixedSkipMonths : [],
        fixedPaidMonths: Array.isArray(d.fixedPaidMonths) ? d.fixedPaidMonths : [],
        description: String((_b = d.description) !== null && _b !== void 0 ? _b : ''),
    };
}
async function monthTransactions(uid, today) {
    const start = admin.firestore.Timestamp.fromMillis((0, pushLogic_1.bogotaStartMs)(today.year, today.month, 1));
    const end = admin.firestore.Timestamp.fromMillis((0, pushLogic_1.bogotaStartMs)(today.year, today.month + 1, 1));
    const [inMonth, fixed] = await Promise.all([
        db().collection('transactions').where('userId', '==', uid)
            .where('date', '>=', start).where('date', '<', end).get(),
        db().collection('transactions').where('userId', '==', uid).where('isFixed', '==', true).get(),
    ]);
    const seen = new Set();
    const out = [];
    for (const d of [...inMonth.docs, ...fixed.docs]) {
        if (seen.has(d.id))
            continue;
        seen.add(d.id);
        const t = txFromDoc(d.data());
        if (t)
            out.push(t);
    }
    return out;
}
async function cardReminder(uid, today) {
    const cards = await db().collection('cards').where('userId', '==', uid).get();
    const todayNames = [];
    const tomorrowNames = [];
    for (const c of cards.docs) {
        const d = c.data();
        if (d.type !== 'credit')
            continue;
        const s = (0, pushLogic_1.cutoffStatus)(d.cutoffDay, today);
        const name = (0, pushLogic_1.clip)(d.nickname || d.bankName || 'tu tarjeta', 30);
        if (s === 'today')
            todayNames.push(name);
        if (s === 'tomorrow')
            tomorrowNames.push(name);
    }
    if (todayNames.length === 0 && tomorrowNames.length === 0)
        return null;
    const tag = `cards-${today.year}-${today.month}-${today.day}`;
    if (todayNames.length) {
        return { title: `Hoy es el corte de ${todayNames.join(', ')}`, body: 'Lo que compres desde mañana entra en el siguiente extracto.', url: '/cards', tag };
    }
    return { title: `Mañana es el corte de ${tomorrowNames.join(', ')}`, body: 'Revisa lo que llevas en este extracto.', url: '/cards', tag };
}
function fixedReminder(txs, today) {
    const due = (0, pushLogic_1.fixedDueToday)(txs, today);
    if (due.length === 0)
        return null;
    const total = due.reduce((s, t) => s + (0, pushLogic_1.effectiveAmount)(t), 0);
    const tag = `fixed-${today.year}-${today.month}-${today.day}`;
    if (due.length === 1) {
        return { title: `Hoy toca pagar ${(0, pushLogic_1.clip)(due[0].description, 40)}`, body: `Gasto fijo de ${(0, pushLogic_1.formatCop)(total)}. Márcalo como pagado cuando lo hagas.`, url: '/history', tag };
    }
    return { title: `Hoy tocan ${due.length} gastos fijos`, body: `Suman ${(0, pushLogic_1.formatCop)(total)}. Márcalos como pagados cuando los hagas.`, url: '/history', tag };
}
async function budgetReminder(uid, txs, today) {
    var _a, _b;
    const budgets = await db().collection('budgets').where('userId', '==', uid)
        .where('year', '==', today.year).where('month', '==', today.month).get();
    if (budgets.empty)
        return null;
    const stateRef = db().collection('users').doc(uid).collection('pushState').doc('budgets');
    const state = (_a = (await stateRef.get()).data()) !== null && _a !== void 0 ? _a : {};
    const updates = {};
    const lines = [];
    for (const b of budgets.docs) {
        const d = b.data();
        const limit = Number(d.limitAmount) || 0;
        const spent = (0, pushLogic_1.spentInCategory)(txs, String((_b = d.categoryId) !== null && _b !== void 0 ? _b : ''), today.year, today.month);
        const level = (0, pushLogic_1.budgetThreshold)(spent, limit);
        const key = `${today.year}_${today.month}_${b.id}`;
        if (!level || (Number(state[key]) || 0) >= level)
            continue;
        updates[key] = level;
        lines.push({ name: (0, pushLogic_1.clip)(d.categoryName || 'un presupuesto', 30), level, left: limit - spent });
    }
    if (lines.length === 0)
        return null;
    await stateRef.set(updates, { merge: true });
    const tag = `budget-${today.year}-${today.month}`;
    const over = lines.filter((l) => l.level === 100);
    if (over.length) {
        return { title: `Te pasaste en ${over.map((l) => l.name).join(', ')}`, body: 'Ya gastaste todo el presupuesto de este mes.', url: '/budget', tag };
    }
    const l = lines[0];
    return {
        title: lines.length === 1 ? `${l.name} va en 80 %` : `${lines.length} presupuestos van en 80 %`,
        body: lines.length === 1 ? `Te quedan ${(0, pushLogic_1.formatCop)(l.left)} este mes.` : lines.map((x) => x.name).join(', '),
        url: '/budget', tag,
    };
}
/**
 * Cuentas con al menos un dispositivo que dio el permiso. Los avisos vienen
 * activos por defecto, así que no se filtra por `notifPrefs.enabled`: quien nunca
 * tocó sus preferencias también cuenta, y quien los apagó se salta con `wants`.
 */
async function usersWithPush() {
    const tokens = await db().collectionGroup('pushTokens').select().get();
    const uids = [...new Set(tokens.docs.map((d) => { var _a; return (_a = d.ref.parent.parent) === null || _a === void 0 ? void 0 : _a.id; }).filter((x) => !!x))];
    const out = [];
    for (let i = 0; i < uids.length; i += 100) {
        const refs = uids.slice(i, i + 100).map((id) => db().collection('users').doc(id));
        out.push(...(await db().getAll(...refs)).filter((d) => d.exists));
    }
    return out;
}
/** Corre cada hora: atiende a quienes tienen su hora de recordatorios ahora. */
async function runDailyReminders(nowMs = Date.now()) {
    var _a, _b;
    const today = (0, pushLogic_1.bogotaNow)(nowMs);
    const users = await usersWithPush();
    let sent = 0;
    for (const u of users) {
        const prefs = (0, pushLogic_1.normalizePrefs)((_a = u.data()) === null || _a === void 0 ? void 0 : _a.notifPrefs);
        if (prefs.reminderHour !== today.hour)
            continue;
        try {
            const msgs = [];
            if ((0, pushLogic_1.wants)(prefs, 'cards')) {
                const m = await cardReminder(u.id, today);
                if (m)
                    msgs.push(m);
            }
            if ((0, pushLogic_1.wants)(prefs, 'fixed') || (0, pushLogic_1.wants)(prefs, 'budget')) {
                const txs = await monthTransactions(u.id, today);
                if ((0, pushLogic_1.wants)(prefs, 'fixed')) {
                    const m = fixedReminder(txs, today);
                    if (m)
                        msgs.push(m);
                }
                if ((0, pushLogic_1.wants)(prefs, 'budget')) {
                    const m = await budgetReminder(u.id, txs, today);
                    if (m)
                        msgs.push(m);
                }
            }
            for (const m of msgs)
                sent += await sendToTokens(u.id, m);
        }
        catch (err) {
            console.error(`[pushDailyReminders] ${u.id}:`, (_b = err === null || err === void 0 ? void 0 : err.message) !== null && _b !== void 0 ? _b : err);
        }
    }
    console.log(`[pushDailyReminders] ${today.hour}h: ${sent} avisos enviados`);
}
/** Domingo en la noche: cuánto se gastó en los últimos 7 días y en qué. */
async function runWeeklySummary(nowMs = Date.now()) {
    var _a, _b, _c;
    const users = await usersWithPush();
    const from = admin.firestore.Timestamp.fromMillis(nowMs - 7 * 24 * 3600e3);
    const to = admin.firestore.Timestamp.fromMillis(nowMs);
    for (const u of users) {
        const prefs = (0, pushLogic_1.normalizePrefs)((_a = u.data()) === null || _a === void 0 ? void 0 : _a.notifPrefs);
        if (!(0, pushLogic_1.wants)(prefs, 'weekly'))
            continue;
        try {
            const snap = await db().collection('transactions').where('userId', '==', u.id)
                .where('date', '>=', from).where('date', '<', to).get();
            const byCat = {};
            let total = 0;
            for (const d of snap.docs) {
                const t = txFromDoc(d.data());
                if (!t || t.type !== 'expense')
                    continue;
                const v = (0, pushLogic_1.effectiveAmount)(t);
                total += v;
                byCat[t.category] = ((_b = byCat[t.category]) !== null && _b !== void 0 ? _b : 0) + v;
            }
            const top = Object.entries(byCat).sort((a, b) => b[1] - a[1])[0];
            await sendToTokens(u.id, {
                title: total > 0 ? `Esta semana gastaste ${(0, pushLogic_1.formatCop)(total)}` : 'Esta semana no registraste gastos',
                body: total > 0 && top ? 'Toca para ver en qué se fue.' : 'Si gastaste algo, regístralo para no perder la cuenta.',
                url: '/history',
                tag: 'weekly-summary',
            });
        }
        catch (err) {
            console.error(`[pushWeeklySummary] ${u.id}:`, (_c = err === null || err === void 0 ? void 0 : err.message) !== null && _c !== void 0 ? _c : err);
        }
    }
}
//# sourceMappingURL=push.js.map