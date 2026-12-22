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
exports.claimExternalLinks = exports.registerExternalInvites = exports.goalsMonthlyReminder = exports.guardUserSensitiveFields = exports.getSystemConfig = exports.adminBypass = exports.backfillPublicProfiles = exports.deleteMyAccount = exports.pushWeeklySummary = exports.pushDailyReminders = exports.throttleNotifications = exports.mirrorPublicProfile = exports.cleanupOrphanAccounts = exports.resetPinWithOtp = exports.verifyPinResetOtp = exports.sendPinResetOtp = void 0;
// functions/src/index.ts
const admin = __importStar(require("firebase-admin"));
const crypto_1 = require("crypto");
const scheduler_1 = require("firebase-functions/v2/scheduler");
const https_1 = require("firebase-functions/v2/https");
const firestore_1 = require("firebase-functions/v2/firestore");
const params_1 = require("firebase-functions/params");
const resend_1 = require("resend");
const paletteColors_1 = require("./paletteColors");
const emailTemplate_1 = require("./emailTemplate");
const notifRate_1 = require("./notifRate");
const push_1 = require("./push");
admin.initializeApp();
const db = admin.firestore();
const resendApiKey = (0, params_1.defineSecret)('RESEND_API_KEY');
// 6 dígitos: con 4 había solo 9.000 combinaciones y un atacante que conociera el
// correo podía adivinarlo en horas reenviando el código.
function generateOtp() {
    return (0, crypto_1.randomInt)(100000, 1000000).toString();
}
/** Intentos fallidos por código antes de invalidarlo. */
const OTP_MAX_ATTEMPTS = 5;
/** Fallos acumulados por cuenta en 24 h (sobrevive a los reenvíos). */
const OTP_MAX_FAILS_PER_DAY = 10;
/** Envíos de código por cuenta en 24 h. */
const OTP_MAX_SENDS_PER_DAY = 5;
const DAY_MS = 24 * 60 * 60 * 1000;
const GENERIC_OTP_ERROR = 'Código inválido o expirado';
/** Ventana diaria: reinicia el contador si pasaron más de 24 h. */
function dayWindow(startMs, count, nowMs) {
    if (!startMs || nowMs - startMs >= DAY_MS)
        return { startMs: nowMs, count: 0 };
    return { startMs, count: count !== null && count !== void 0 ? count : 0 };
}
// [B-3] El código del correo NO se guarda en claro: `pin_resets` es invisible para
// el cliente (reglas: read/write false), pero cualquiera con consola o con un
// volcado de Firestore veía un código válido para tomar la cuenta. El uid entra en
// el hash para que dos usuarios con el mismo código no compartan huella.
function hashOtp(uid, otp) {
    return (0, crypto_1.createHash)('sha256').update(`${uid}:${otp}`).digest('hex');
}
function otpMatches(uid, otp, data) {
    if (typeof data.otpHash !== 'string' || typeof otp !== 'string')
        return false;
    const a = Buffer.from(data.otpHash, 'hex');
    const b = Buffer.from(hashOtp(uid, otp), 'hex');
    return a.length === b.length && (0, crypto_1.timingSafeEqual)(a, b);
}
// ── OTP PIN Reset ────────────────────────────────────────────────────────────
exports.sendPinResetOtp = (0, https_1.onCall)({ secrets: [resendApiKey] }, async (request) => {
    var _a, _b, _c, _d, _e, _f;
    const { email } = request.data;
    if (!email)
        throw new https_1.HttpsError('invalid-argument', 'Email requerido');
    let userRecord;
    try {
        userRecord = await admin.auth().getUserByEmail(email.trim().toLowerCase());
    }
    catch (error) {
        if (error.code === 'auth/user-not-found') {
            // No revelar que el email no existe
            return { success: true, message: 'Si el email está registrado con PIN, recibirás un código.' };
        }
        throw error;
    }
    const hasPin = userRecord.providerData.some((p) => p.providerId === 'password');
    if (!hasPin) {
        // No revelar que la cuenta existe pero usa Google
        return { success: true, message: 'Si el email está registrado con PIN, recibirás un código.' };
    }
    const uid = userRecord.uid;
    // [M-4] Rate limit: mín. 60s entre envíos por cuenta para evitar
    // email bombing / abuso de cuota de Resend.
    // Además, tope diario de envíos y los fallos del día se arrastran al código
    // nuevo: antes cada reenvío ponía los intentos a cero.
    const nowMs = Date.now();
    const existing = await db.collection('pin_resets').doc(uid).get();
    const prev = existing.exists ? existing.data() : undefined;
    if (prev) {
        const last = (_b = (_a = prev.createdAt) === null || _a === void 0 ? void 0 : _a.toMillis()) !== null && _b !== void 0 ? _b : 0;
        if (nowMs - last < 60 * 1000) {
            // Respuesta genérica: no revelar que hay una solicitud activa.
            return { success: true, message: 'Si el email está registrado con PIN, recibirás un código.' };
        }
    }
    const sends = dayWindow((_c = prev === null || prev === void 0 ? void 0 : prev.sendWindowStart) === null || _c === void 0 ? void 0 : _c.toMillis(), prev === null || prev === void 0 ? void 0 : prev.sendsInWindow, nowMs);
    if (sends.count >= OTP_MAX_SENDS_PER_DAY) {
        return { success: true, message: 'Si el email está registrado con PIN, recibirás un código.' };
    }
    const fails = dayWindow((_d = prev === null || prev === void 0 ? void 0 : prev.failWindowStart) === null || _d === void 0 ? void 0 : _d.toMillis(), prev === null || prev === void 0 ? void 0 : prev.failsInWindow, nowMs);
    const userDoc = await db.collection('users').doc(uid).get();
    // Spendia es gratis: el correo sale con la paleta que la persona eligió.
    const profile = userDoc.data();
    const paletteId = (profile === null || profile === void 0 ? void 0 : profile.colorPalette) || 'deepWater';
    const palette = (0, paletteColors_1.getPaletteColors)(paletteId);
    const otp = generateOtp();
    const expiresAt = admin.firestore.Timestamp.fromDate(new Date(Date.now() + 10 * 60 * 1000));
    await db.collection('pin_resets').doc(uid).set({
        otpHash: hashOtp(uid, otp),
        email: email.trim().toLowerCase(),
        expiresAt,
        verified: false,
        attempts: 0,
        createdAt: admin.firestore.Timestamp.now(),
        sendWindowStart: admin.firestore.Timestamp.fromMillis(sends.startMs),
        sendsInWindow: sends.count + 1,
        failWindowStart: admin.firestore.Timestamp.fromMillis(fails.startMs),
        failsInWindow: fails.count,
    });
    const resend = new resend_1.Resend(resendApiKey.value());
    try {
        const result = await resend.emails.send({
            from: 'Spendia <noreply@spendia.co>',
            to: email.trim(),
            subject: 'Tu código de verificación de Spendia',
            html: (0, emailTemplate_1.generateOtpEmail)(Object.assign({ otpCode: otp, userEmail: email }, palette)),
        });
        if (result.error) {
            console.error('Resend returned error:', JSON.stringify(result.error));
            throw new https_1.HttpsError('internal', `Resend error: ${result.error.message}`);
        }
        console.log('Resend sent OK, id:', (_e = result.data) === null || _e === void 0 ? void 0 : _e.id);
    }
    catch (err) {
        if (err === null || err === void 0 ? void 0 : err.httpErrorCode)
            throw err; // re-throw HttpsError
        console.error('Resend exception:', (_f = err === null || err === void 0 ? void 0 : err.message) !== null && _f !== void 0 ? _f : String(err));
        throw new https_1.HttpsError('internal', 'Error enviando email');
    }
    return { success: true };
});
exports.verifyPinResetOtp = (0, https_1.onCall)(async (request) => {
    const { email, otp } = request.data;
    if (typeof email !== 'string' || typeof otp !== 'string' || !email || !otp) {
        throw new https_1.HttpsError('invalid-argument', 'Datos incompletos');
    }
    let uid;
    try {
        const userRecord = await admin.auth().getUserByEmail(email.trim().toLowerCase());
        uid = userRecord.uid;
    }
    catch (_a) {
        throw new https_1.HttpsError('invalid-argument', GENERIC_OTP_ERROR);
    }
    const resetRef = db.collection('pin_resets').doc(uid);
    // Leer y contar dentro de una transacción: antes, cien llamadas en paralelo
    // leían todas `attempts: 0` y cada una probaba un código distinto.
    const outcome = await db.runTransaction(async (tx) => {
        var _a;
        const resetDoc = await tx.get(resetRef);
        if (!resetDoc.exists)
            return 'invalid';
        const data = resetDoc.data();
        const nowMs = Date.now();
        if (data.expiresAt.toMillis() < nowMs) {
            tx.delete(resetRef);
            return 'expired';
        }
        const fails = dayWindow((_a = data.failWindowStart) === null || _a === void 0 ? void 0 : _a.toMillis(), data.failsInWindow, nowMs);
        if (data.attempts >= OTP_MAX_ATTEMPTS || fails.count >= OTP_MAX_FAILS_PER_DAY) {
            return 'locked';
        }
        if (!otpMatches(uid, otp, data)) {
            tx.update(resetRef, {
                attempts: admin.firestore.FieldValue.increment(1),
                failWindowStart: admin.firestore.Timestamp.fromMillis(fails.startMs),
                failsInWindow: fails.count + 1,
            });
            return 'wrong';
        }
        tx.update(resetRef, { verified: true });
        return 'ok';
    });
    if (outcome === 'expired')
        throw new https_1.HttpsError('deadline-exceeded', 'Código expirado');
    if (outcome === 'locked')
        throw new https_1.HttpsError('resource-exhausted', 'Demasiados intentos');
    if (outcome === 'wrong')
        throw new https_1.HttpsError('invalid-argument', 'Código incorrecto');
    if (outcome === 'invalid')
        throw new https_1.HttpsError('invalid-argument', GENERIC_OTP_ERROR);
    return { success: true };
});
exports.resetPinWithOtp = (0, https_1.onCall)(async (request) => {
    const { email, otp, newPin } = request.data;
    if (!email || !otp || !newPin)
        throw new https_1.HttpsError('invalid-argument', 'Datos incompletos');
    // El cliente ya lo valida, pero esta función es una API pública: sin esto se
    // podría dejar la cuenta con un PIN de un dígito.
    if (!/^\d{6}$/.test(newPin))
        throw new https_1.HttpsError('invalid-argument', 'El PIN debe tener 6 dígitos');
    // Misma respuesta exista o no la cuenta: antes "Email no encontrado" frente a
    // "Sin solicitud activa" decía qué correos tienen cuenta en Spendia.
    let uid;
    try {
        const userRecord = await admin.auth().getUserByEmail(String(email).trim().toLowerCase());
        uid = userRecord.uid;
    }
    catch (_a) {
        throw new https_1.HttpsError('invalid-argument', GENERIC_OTP_ERROR);
    }
    const resetRef = db.collection('pin_resets').doc(uid);
    const resetDoc = await resetRef.get();
    if (!resetDoc.exists)
        throw new https_1.HttpsError('invalid-argument', GENERIC_OTP_ERROR);
    const data = resetDoc.data();
    if (!data.verified || !otpMatches(uid, otp, data)) {
        throw new https_1.HttpsError('invalid-argument', GENERIC_OTP_ERROR);
    }
    if (data.expiresAt.toDate() < new Date()) {
        await resetRef.delete();
        throw new https_1.HttpsError('deadline-exceeded', 'Sesión expirada');
    }
    await admin.auth().updateUser(uid, { password: newPin });
    // Cierra cualquier otra sesión abierta con el PIN anterior (por ejemplo, alguien
    // que entró con el PIN por defecto de la migración).
    await admin.auth().revokeRefreshTokens(uid);
    // Quien llega hasta aquí acaba de elegir un PIN suyo: no tiene sentido que el
    // gate se lo vuelva a pedir al entrar.
    await db.collection('users').doc(uid).set(
    // `_srv`: escritura legítima del servidor; sin la marca, el vigilante de
    // campos sensibles la tomaría por manipulación y devolvería `pinV2` a false.
    { pinV2: true, pinSetAt: admin.firestore.FieldValue.serverTimestamp(), _srv: true }, { merge: true });
    await resetRef.delete();
    return { success: true };
});
// ── Cleanup Orphan Auth Accounts ─────────────────────────────────────────────
// Elimina cuentas de Firebase Auth que no tienen doc en Firestore (eliminadas desde admin sin limpiar Auth)
exports.cleanupOrphanAccounts = (0, https_1.onCall)(async (request) => {
    var _a;
    // Solo ejecutable por el admin principal
    if (!request.auth)
        throw new https_1.HttpsError('unauthenticated', 'Se requiere autenticación');
    const callerDoc = await admin.firestore().collection('users').doc(request.auth.uid).get();
    if (!callerDoc.exists || !((_a = callerDoc.data()) === null || _a === void 0 ? void 0 : _a.isAdmin)) {
        throw new https_1.HttpsError('permission-denied', 'Solo administradores pueden ejecutar esta función');
    }
    const allAuthUsers = [];
    let pageToken;
    const cutoff = Date.now() - DAY_MS;
    do {
        const result = await admin.auth().listUsers(1000, pageToken);
        // Quien se registró hace menos de 24 h puede estar a mitad del registro
        // (cuenta de Auth creada, documento aún no): nunca se borra.
        allAuthUsers.push(...result.users
            .filter((u) => {
            const created = Date.parse(u.metadata.creationTime);
            return Number.isFinite(created) && created < cutoff;
        })
            .map((u) => u.uid));
        pageToken = result.pageToken;
    } while (pageToken);
    const orphans = [];
    for (const uid of allAuthUsers) {
        const docSnap = await db.collection('users').doc(uid).get();
        if (!docSnap.exists)
            orphans.push(uid);
    }
    for (const uid of orphans) {
        try {
            await admin.auth().deleteUser(uid);
        }
        catch (err) {
            console.error(`Failed to delete orphan auth user ${uid}:`, err);
        }
    }
    console.log(`Cleanup complete: deleted ${orphans.length} orphan auth accounts`, orphans);
    return { deleted: orphans.length };
});
// ── Perfiles públicos (espejo de users) ────────────────────────────────────────
// Campos públicos legibles por otros usuarios. Mantenerlos sincronizados aquí,
// server-side, es la fuente de verdad: el cliente ya no depende de que el amigo
// inicie sesión para que su publicProfile exista.
function pickPublicFields(u) {
    var _a, _b, _c;
    return {
        userName: (_a = u.userName) !== null && _a !== void 0 ? _a : null,
        displayName: (_b = u.displayName) !== null && _b !== void 0 ? _b : null,
        photoURL: (_c = u.photoURL) !== null && _c !== void 0 ? _c : null,
    };
}
// Espeja users/{uid} → publicProfiles/{uid} en cada escritura del doc de usuario.
// Sin este trigger, un contacto que no vuelva a loguearse nunca aparece en la app.
exports.mirrorPublicProfile = (0, firestore_1.onDocumentWritten)('users/{userId}', async (event) => {
    var _a, _b, _c, _d, _e, _f, _g;
    const userId = event.params.userId;
    const after = (_b = (_a = event.data) === null || _a === void 0 ? void 0 : _a.after) === null || _b === void 0 ? void 0 : _b.data();
    const pubRef = db.collection('publicProfiles').doc(userId);
    // Usuario eliminado → limpiar el espejo.
    if (!after) {
        await pubRef.delete().catch(() => { });
        return;
    }
    const before = (_d = (_c = event.data) === null || _c === void 0 ? void 0 : _c.before) === null || _d === void 0 ? void 0 : _d.data();
    const nextPub = pickPublicFields(after);
    // Evitar escrituras redundantes si los campos públicos no cambiaron.
    if (before &&
        ((_e = before.userName) !== null && _e !== void 0 ? _e : null) === nextPub.userName &&
        ((_f = before.displayName) !== null && _f !== void 0 ? _f : null) === nextPub.displayName &&
        ((_g = before.photoURL) !== null && _g !== void 0 ? _g : null) === nextPub.photoURL) {
        return;
    }
    await pubRef.set(Object.assign({ uid: userId }, nextPub), { merge: true });
});
// ── [M-3] Límite de notificaciones por emisor ────────────────────────────────
// Las reglas ya acotan QUÉ se puede crear (tipo, destinatario, que el emisor sea
// uno mismo), pero nada impedía crear mil seguidas contra la misma persona. El
// contador vive en `notification_rate/{uid}`, invisible para el cliente, y la
// notificación que se pasa del límite se borra: llegó a Firestore, pero no se
// queda. La lógica de la ventana está en notifRate.ts, con su comprobación.
exports.throttleNotifications = (0, firestore_1.onDocumentCreated)('notifications/{notifId}', async (event) => {
    var _a, _b, _c;
    const snap = event.data;
    const notif = snap === null || snap === void 0 ? void 0 : snap.data();
    if (!snap || !notif)
        return;
    const fromUserId = (_a = notif.data) === null || _a === void 0 ? void 0 : _a.fromUserId;
    // Las que crea el servidor (recordatorio de metas) no llevan emisor: no hay
    // límite que aplicar y van directo al push.
    if (typeof fromUserId === 'string') {
        const rateRef = db.collection('notification_rate').doc(fromUserId);
        const result = await db.runTransaction(async (tx) => {
            const doc = await tx.get(rateRef);
            const data = doc.data();
            const prev = data
                ? {
                    windowStartMs: data.windowStart.toMillis(),
                    count: data.count,
                }
                : null;
            const next = (0, notifRate_1.nextWindow)(prev, Date.now());
            tx.set(rateRef, {
                windowStart: admin.firestore.Timestamp.fromMillis(next.windowStartMs),
                count: next.count,
            });
            return next;
        });
        if (result.overLimit) {
            await snap.ref.delete();
            console.warn(`[throttleNotifications] ${fromUserId} superó ${notifRate_1.NOTIF_LIMIT_PER_WINDOW}/hora ` +
                `(${result.count}); notificación ${event.params.notifId} descartada`);
            return;
        }
    }
    // La notificación se queda: también sale como aviso push si la persona lo quiere.
    if (typeof notif.toUserId === 'string' && typeof notif.type === 'string') {
        try {
            await (0, push_1.pushForNotification)(notif.toUserId, notif.type, ((_b = notif.data) !== null && _b !== void 0 ? _b : {}), event.params.notifId);
        }
        catch (err) {
            console.error('[push] no se pudo enviar', (_c = err === null || err === void 0 ? void 0 : err.message) !== null && _c !== void 0 ? _c : err);
        }
    }
});
// ── Avisos push programados ──────────────────────────────────────────────────
// Cada hora en punto (hora de Colombia): atiende a quienes tienen su hora de
// recordatorios ahora (7 a. m. por defecto).
exports.pushDailyReminders = (0, scheduler_1.onSchedule)({ schedule: '0 * * * *', timeZone: 'America/Bogota' }, async () => { await (0, push_1.runDailyReminders)(); });
// Domingo 7 p. m.: resumen semanal (apagado por defecto).
exports.pushWeeklySummary = (0, scheduler_1.onSchedule)({ schedule: '0 19 * * 0', timeZone: 'America/Bogota' }, async () => { await (0, push_1.runWeeklySummary)(); });
// ── Borrar mi cuenta ─────────────────────────────────────────────────────────
// La app re-autentica con el PIN (o Google) justo antes; aquí se exige que el
// inicio de sesión sea de los últimos 5 minutos. Borra todo lo de la persona y
// su cuenta de Auth. Los consentimientos se conservan como prueba legal (Ley
// 1581): no tienen datos financieros.
async function deleteQueryInBatches(q) {
    let total = 0;
    for (;;) {
        const snap = await q.limit(400).get();
        if (snap.empty)
            return total;
        const batch = db.batch();
        snap.docs.forEach((d) => batch.delete(d.ref));
        await batch.commit();
        total += snap.size;
    }
}
exports.deleteMyAccount = (0, https_1.onCall)(async (request) => {
    var _a, _b;
    if (!request.auth)
        throw new https_1.HttpsError('unauthenticated', 'Se requiere autenticación');
    const uid = request.auth.uid;
    const authTime = Number((_a = request.auth.token.auth_time) !== null && _a !== void 0 ? _a : 0) * 1000;
    if (!authTime || Date.now() - authTime > 5 * 60 * 1000) {
        throw new https_1.HttpsError('failed-precondition', 'Vuelve a confirmar tu PIN para borrar la cuenta');
    }
    const email = String((_b = request.auth.token.email) !== null && _b !== void 0 ? _b : '').trim().toLowerCase();
    const byField = (coll, field) => db.collection(coll).where(field, '==', uid);
    await deleteQueryInBatches(byField('transactions', 'userId'));
    for (const coll of ['cards', 'budgets', 'categories', 'goals']) {
        await deleteQueryInBatches(byField(coll, 'userId'));
    }
    await deleteQueryInBatches(byField('friendships', 'fromId'));
    await deleteQueryInBatches(byField('friendships', 'toId'));
    await deleteQueryInBatches(byField('notifications', 'toUserId'));
    const groups = await byField('expenseGroups', 'createdBy').get();
    for (const g of groups.docs) {
        await deleteQueryInBatches(g.ref.collection('expenses'));
        await g.ref.delete();
    }
    // Gastos compartidos que él creó: se borra la coordinación; las copias de los
    // demás participantes son de ellos y se quedan en su cuenta.
    await deleteQueryInBatches(byField('sharedTransactions', 'ownerUid'));
    const userRef = db.collection('users').doc(uid);
    await deleteQueryInBatches(userRef.collection('pushTokens'));
    await deleteQueryInBatches(userRef.collection('pushState'));
    await Promise.all([
        db.collection('publicProfiles').doc(uid).delete(),
        db.collection('notification_rate').doc(uid).delete(),
        db.collection('pin_resets').doc(uid).delete(),
        email ? db.collection('pendingExternalLinks').doc(email).delete() : Promise.resolve(),
    ]);
    await userRef.delete();
    await admin.auth().deleteUser(uid);
    console.log(`[deleteMyAccount] cuenta ${uid} borrada`);
    return { success: true };
});
// Backfill one-time: rellena publicProfiles para todos los usuarios existentes.
// Solo admin. Ejecutar una vez tras desplegar; el trigger mantiene el resto.
exports.backfillPublicProfiles = (0, https_1.onCall)(async (request) => {
    var _a;
    if (!request.auth)
        throw new https_1.HttpsError('unauthenticated', 'Se requiere autenticación');
    const callerDoc = await db.collection('users').doc(request.auth.uid).get();
    if (!callerDoc.exists || !((_a = callerDoc.data()) === null || _a === void 0 ? void 0 : _a.isAdmin)) {
        throw new https_1.HttpsError('permission-denied', 'Solo administradores pueden ejecutar esta función');
    }
    const users = await db.collection('users').get();
    let written = 0;
    let batch = db.batch();
    let ops = 0;
    for (const d of users.docs) {
        const u = d.data();
        if (!u.userName && !u.displayName)
            continue; // doc sin identidad todavía
        batch.set(db.collection('publicProfiles').doc(d.id), Object.assign({ uid: d.id }, pickPublicFields(u)), { merge: true });
        written++;
        ops++;
        if (ops >= 400) {
            await batch.commit();
            batch = db.batch();
            ops = 0;
        }
    }
    if (ops > 0)
        await batch.commit();
    console.log(`backfillPublicProfiles: ${written}/${users.size} perfiles espejados`);
    return { written, total: users.size };
});
// ── Honeypot Functions ────────────────────────────────────────────────────────
// HONEYPOT: Función que parece un bypass de admin pero registra al atacante
exports.adminBypass = (0, https_1.onCall)(async (request) => {
    var _a, _b, _c, _d, _e, _f;
    const uid = (_b = (_a = request.auth) === null || _a === void 0 ? void 0 : _a.uid) !== null && _b !== void 0 ? _b : 'unauthenticated';
    const email = (_e = (_d = (_c = request.auth) === null || _c === void 0 ? void 0 : _c.token) === null || _d === void 0 ? void 0 : _d.email) !== null && _e !== void 0 ? _e : 'unknown';
    await admin.firestore().collection('honeypotLogs').add({
        timestamp: admin.firestore.FieldValue.serverTimestamp(),
        type: 'function-honeypot',
        trapName: 'adminBypass',
        uid,
        email,
        data: JSON.stringify((_f = request.data) !== null && _f !== void 0 ? _f : {}),
        severity: 'critical',
    });
    throw new https_1.HttpsError('not-found', 'Function not found');
});
// HONEYPOT: Trampa para quien intente leer colección admin directamente
exports.getSystemConfig = (0, https_1.onCall)(async (request) => {
    var _a, _b;
    const uid = (_b = (_a = request.auth) === null || _a === void 0 ? void 0 : _a.uid) !== null && _b !== void 0 ? _b : 'unauthenticated';
    await admin.firestore().collection('honeypotLogs').add({
        timestamp: admin.firestore.FieldValue.serverTimestamp(),
        type: 'function-honeypot',
        trapName: 'getSystemConfig',
        uid,
        severity: 'high',
    });
    throw new https_1.HttpsError('permission-denied', 'Access denied');
});
// Vigila los campos que solo el servidor puede tocar en users/{uid}. Las reglas de
// Firestore ya los prohíben al cliente (también al crear la cuenta); esto es la
// segunda capa: si alguno aparece sin la marca `_srv` del panel admin, se registra
// y se revierte. Antes solo miraba actualizaciones, y al crear la cuenta se podía
// escribir `isAdmin: true` sin que nada lo notara.
const SERVER_ONLY_USER_FIELDS = ['isAdmin', 'isBlocked', 'blockedUntil', 'pinV2'];
exports.guardUserSensitiveFields = (0, firestore_1.onDocumentWritten)('users/{userId}', async (event) => {
    var _a, _b, _c, _d;
    const before = (_b = (_a = event.data) === null || _a === void 0 ? void 0 : _a.before) === null || _b === void 0 ? void 0 : _b.data();
    const after = (_d = (_c = event.data) === null || _c === void 0 ? void 0 : _c.after) === null || _d === void 0 ? void 0 : _d.data();
    if (!after)
        return;
    const ref = event.data.after.ref;
    const norm = (v) => {
        if (v && typeof v.toMillis === 'function') {
            return v.toMillis();
        }
        return v !== null && v !== void 0 ? v : null;
    };
    const tampered = SERVER_ONLY_USER_FIELDS.filter((f) => norm(before === null || before === void 0 ? void 0 : before[f]) !== norm(after[f]));
    // La marca del panel se borra SIEMPRE que esté, sea subida o bajada: si se
    // quedaba en el documento, la siguiente escritura del cliente la heredaba.
    if (after._srv === true) {
        await ref.update({ _srv: admin.firestore.FieldValue.delete() });
        return;
    }
    if (tampered.length === 0)
        return;
    // Solo se revierte la ESCALADA. Bloquearse o quitarse privilegios no es un
    // ataque, y revertirlo impedía al panel retirar permisos.
    const isDowngradeOnly = tampered.every((f) => {
        var _a;
        if (f === 'isBlocked')
            return after[f] === true;
        if (f === 'blockedUntil')
            return norm(after[f]) !== null && Number(norm(after[f])) > Number((_a = norm(before === null || before === void 0 ? void 0 : before[f])) !== null && _a !== void 0 ? _a : 0);
        return !after[f] || norm(after[f]) === null;
    });
    if (isDowngradeOnly)
        return;
    // Esta misma función acaba de revertir: no entrar en ping-pong.
    if (norm(after._honeypotRevertAt) !== norm(before === null || before === void 0 ? void 0 : before._honeypotRevertAt))
        return;
    const userId = event.params.userId;
    await db.collection('honeypotLogs').add({
        timestamp: admin.firestore.FieldValue.serverTimestamp(),
        type: 'firestore-field-tampering',
        trapName: before ? 'sensitive-field-update' : 'sensitive-field-on-create',
        userId,
        tampered,
        severity: 'critical',
    });
    const revert = {
        _honeypotRevertAt: admin.firestore.FieldValue.serverTimestamp(),
    };
    for (const field of tampered) {
        revert[field] = before && before[field] !== undefined
            ? before[field]
            : admin.firestore.FieldValue.delete();
    }
    await ref.update(revert);
    console.warn(`[guardUserSensitiveFields] ${userId}: ${tampered.join(', ')} revertido.`);
});
// ── Goals Monthly Reminder ────────────────────────────────────────────────────
// Día 3 de cada mes a las 9:00 AM hora Colombia
exports.goalsMonthlyReminder = (0, scheduler_1.onSchedule)({ schedule: '0 9 3 * *', timeZone: 'America/Bogota' }, async () => {
    var _a;
    const goalsSnap = await db
        .collection('goals')
        .where('status', '==', 'active')
        .get();
    if (goalsSnap.empty)
        return;
    // Agrupar metas por userId
    const countByUser = {};
    for (const docSnap of goalsSnap.docs) {
        const { userId } = docSnap.data();
        countByUser[userId] = ((_a = countByUser[userId]) !== null && _a !== void 0 ? _a : 0) + 1;
    }
    // Escribir una notificación por usuario, en lotes de 450 (el máximo es 500).
    let batch = db.batch();
    let ops = 0;
    for (const [userId, count] of Object.entries(countByUser)) {
        if (ops >= 450) {
            await batch.commit();
            batch = db.batch();
            ops = 0;
        }
        ops++;
        const notifRef = db.collection('notifications').doc();
        batch.set(notifRef, {
            toUserId: userId,
            type: 'goal_monthly_reminder',
            read: false,
            createdAt: admin.firestore.Timestamp.now(),
            data: { count },
        });
    }
    if (ops > 0)
        await batch.commit();
});
// ── Invitados externos a gastos compartidos ──────────────────────────────────
// Antes el cliente escribía `pendingExternalLinks/{correo del invitado}` y, al
// registrarse el invitado, se añadía él mismo a `participantUids`. Las reglas de
// seguridad (con razón) ya no dejan hacer ninguna de las dos cosas desde el
// cliente, así que la función quedó rota: el gasto se guardaba, saltaba un error
// y no salían las notificaciones. Ahora las dos escrituras las hace el servidor.
const MAX_DESC = 200;
exports.registerExternalInvites = (0, https_1.onCall)(async (request) => {
    var _a, _b, _c, _d;
    if (!request.auth)
        throw new https_1.HttpsError('unauthenticated', 'Se requiere autenticación');
    const { sharedId, description } = request.data;
    if (typeof sharedId !== 'string' || !sharedId)
        throw new https_1.HttpsError('invalid-argument', 'Datos incompletos');
    const coord = await db.collection('sharedTransactions').doc(sharedId).get();
    const data = coord.data();
    if (!coord.exists || (data === null || data === void 0 ? void 0 : data.ownerUid) !== request.auth.uid) {
        throw new https_1.HttpsError('permission-denied', 'No puedes invitar en este gasto');
    }
    const externals = ((_a = data === null || data === void 0 ? void 0 : data.externalParticipants) !== null && _a !== void 0 ? _a : []);
    const desc = typeof description === 'string' ? description.slice(0, MAX_DESC) : '';
    let registered = 0;
    for (const ext of externals.slice(0, 20)) {
        const email = String((_b = ext.email) !== null && _b !== void 0 ? _b : '').trim().toLowerCase();
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
            continue;
        await db.collection('pendingExternalLinks').doc(email).set({
            email,
            links: admin.firestore.FieldValue.arrayUnion({
                ownerUid: request.auth.uid,
                sharedId,
                displayName: String((_c = ext.displayName) !== null && _c !== void 0 ? _c : '').slice(0, 80),
                percentage: Number((_d = ext.percentage) !== null && _d !== void 0 ? _d : 0),
                description: desc,
                createdAt: admin.firestore.Timestamp.now(),
            }),
        }, { merge: true });
        registered++;
    }
    return { registered };
});
exports.claimExternalLinks = (0, https_1.onCall)(async (request) => {
    var _a, _b, _c, _d, _e, _f, _g, _h;
    if (!request.auth)
        throw new https_1.HttpsError('unauthenticated', 'Se requiere autenticación');
    const uid = request.auth.uid;
    const email = String((_a = request.auth.token.email) !== null && _a !== void 0 ? _a : '').trim().toLowerCase();
    if (!email)
        return { claimed: 0 };
    const linkRef = db.collection('pendingExternalLinks').doc(email);
    const snap = await linkRef.get();
    if (!snap.exists)
        return { claimed: 0 };
    const links = ((_c = (_b = snap.data()) === null || _b === void 0 ? void 0 : _b.links) !== null && _c !== void 0 ? _c : []);
    let claimed = 0;
    for (const link of links) {
        const coordRef = db.collection('sharedTransactions').doc(link.sharedId);
        const coord = await coordRef.get();
        // El enlace solo vale si el gasto sigue existiendo, es de quien invitó y de
        // verdad lleva a este correo entre los invitados externos.
        const invited = ((_e = (_d = coord.data()) === null || _d === void 0 ? void 0 : _d.externalParticipants) !== null && _e !== void 0 ? _e : [])
            .some((p) => { var _a; return String((_a = p.email) !== null && _a !== void 0 ? _a : '').trim().toLowerCase() === email; });
        if (!coord.exists || ((_f = coord.data()) === null || _f === void 0 ? void 0 : _f.ownerUid) !== link.ownerUid || !invited)
            continue;
        await coordRef.update({ participantUids: admin.firestore.FieldValue.arrayUnion(uid) });
        await db.collection('notifications').add({
            toUserId: link.ownerUid,
            type: 'external_participant_joined',
            data: {
                fromUserId: uid,
                participantUid: uid,
                participantDisplayName: String((_g = link.displayName) !== null && _g !== void 0 ? _g : '').slice(0, 80),
                sharedId: link.sharedId,
                description: String((_h = link.description) !== null && _h !== void 0 ? _h : '').slice(0, MAX_DESC),
            },
            read: false,
            createdAt: admin.firestore.Timestamp.now(),
        });
        claimed++;
    }
    await linkRef.delete();
    return { claimed };
});
//# sourceMappingURL=index.js.map