/**
 * Avisos push de la PWA (FCM web).
 *
 * Cada dispositivo guarda su token en `users/{uid}/pushTokens/{token}` (el id del
 * documento es el token). Desde ahí el servidor sabe a quién mandarle qué; las
 * preferencias por tipo viven en `users/{uid}.notifPrefs` (ver `useNotifPrefs`).
 *
 * Estados, en el orden en que se deciden:
 *   unavailable    nativo → "todavía no disponibles"
 *   needs-install  iPhone/iPad en Safari: iOS solo da push a la app agregada al inicio
 *   unsupported    el navegador no tiene Push API (o iOS < 16.4)
 *   denied         el usuario dijo «No permitir»: solo se arregla en Ajustes
 *   enabled        hay permiso y este dispositivo tiene su token guardado
 *   ready          se puede activar con un toque
 *
 * El permiso se pide SOLO dentro de `enable()`, que tiene que llamarse desde el
 * toque del usuario y sin ningún `await` antes: iOS rechaza la petición si se
 * pierde la activación del gesto (mismo motivo que `navigator.share`).
 */
import { useCallback, useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db } from '../config/firebase';
import { fcmDeleteToken, fcmGetToken, fcmSupported } from '../utils/fcm';

export type PushStatus =
  | 'checking'
  | 'unavailable'
  | 'needs-install'
  | 'unsupported'
  | 'denied'
  | 'ready'
  | 'enabled';

// Clave VAPID propia, opcional. Sin ella, el SDK de Firebase usa la clave pública
// por defecto de FCM y el servidor envía igual con el Admin SDK, así que no hace
// falta generar nada en la consola para que los avisos funcionen.
const VAPID_KEY = process.env.EXPO_PUBLIC_FCM_VAPID_KEY || undefined;
const IS_WEB = Platform.OS === 'web';

// ── Entorno ────────────────────────────────────────────────────────────────

function hasPushApis(): boolean {
  return IS_WEB
    && typeof navigator !== 'undefined'
    && 'serviceWorker' in navigator
    && typeof window !== 'undefined'
    && 'PushManager' in window
    && 'Notification' in window;
}

export function isIOSDevice(): boolean {
  if (!IS_WEB || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  // iPadOS se presenta como Mac; lo delata la pantalla táctil.
  return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints ?? 0) > 1);
}

export function isStandaloneApp(): boolean {
  if (!IS_WEB || typeof window === 'undefined') return false;
  try {
    return window.matchMedia?.('(display-mode: standalone)').matches
      || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  } catch {
    return false;
  }
}

function permission(): NotificationPermission {
  return typeof Notification === 'undefined' ? 'default' : Notification.permission;
}

// ── Token local (qué token es el de este dispositivo para este usuario) ────

const tokenKey = (uid: string) => `spendia:pushToken:${uid}`;

function readLocalToken(uid: string): string | null {
  if (!IS_WEB || !uid) return null;
  try { return window.localStorage.getItem(tokenKey(uid)); } catch { return null; }
}

function writeLocalToken(uid: string, token: string | null) {
  if (!IS_WEB || !uid) return;
  try {
    if (token) window.localStorage.setItem(tokenKey(uid), token);
    else window.localStorage.removeItem(tokenKey(uid));
  } catch { /* modo privado: el token vive solo en Firestore */ }
}

// ── Estado compartido entre pantallas (Perfil, Avisos, Notificaciones) ─────

let fcmOk: boolean | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

function computeStatus(uid: string): PushStatus {
  if (!IS_WEB) return 'unavailable';
  if (isIOSDevice() && !isStandaloneApp()) return 'needs-install';
  if (!hasPushApis() || fcmOk === false) return 'unsupported';
  if (fcmOk === null) return 'checking';
  const p = permission();
  if (p === 'denied') return 'denied';
  if (p === 'granted' && readLocalToken(uid)) return 'enabled';
  return 'ready';
}

async function swRegistration(): Promise<ServiceWorkerRegistration> {
  // `register` es idempotente: devuelve el registro que ya hizo el <head>.
  await navigator.serviceWorker.register('/sw.js');
  return navigator.serviceWorker.ready;
}

async function saveToken(uid: string, token: string) {
  await setDoc(doc(db, 'users', uid, 'pushTokens', token), {
    token,
    platform: 'web',
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 300) : '',
    createdAt: serverTimestamp(),
    lastSeenAt: serverTimestamp(),
  });
}

/** Activa los avisos en este dispositivo. Llamar desde el toque, sin await antes. */
async function enablePush(uid: string): Promise<PushStatus> {
  if (!uid || !hasPushApis()) return computeStatus(uid);
  // Lo primero, en el mismo tick del toque: si hubiera un await antes, iOS lo rechaza.
  const asked = Notification.requestPermission();
  const result = await asked;
  if (result !== 'granted') {
    notify();
    return result === 'denied' ? 'denied' : 'ready';
  }
  const reg = await swRegistration();
  const token = await fcmGetToken(VAPID_KEY, reg);
  const old = readLocalToken(uid);
  if (old && old !== token) await deleteDoc(doc(db, 'users', uid, 'pushTokens', old)).catch(() => {});
  await saveToken(uid, token);
  writeLocalToken(uid, token);
  notify();
  return 'enabled';
}

/**
 * Apaga los avisos en ESTE dispositivo: borra su token de FCM y su documento. Las
 * preferencias y los demás dispositivos no cambian. También se llama al cerrar
 * sesión, para que el teléfono no siga recibiendo avisos de una cuenta que ya no
 * está abierta en él.
 */
export async function disablePushOnThisDevice(uid: string): Promise<void> {
  const token = readLocalToken(uid);
  if (!IS_WEB || !token) return;
  writeLocalToken(uid, null);
  notify();
  await deleteDoc(doc(db, 'users', uid, 'pushTokens', token)).catch(() => {});
  if (hasPushApis()) {
    try {
      const reg = await swRegistration();
      await fcmDeleteToken(VAPID_KEY, reg);
    } catch { /* el documento ya no existe: el servidor no volverá a usarlo */ }
  }
}

/**
 * Al abrir la app con los avisos activos: confirma el token (FCM puede rotarlo) y
 * refresca `lastSeenAt`, que el servidor usa para olvidar dispositivos viejos.
 */
export async function refreshPushToken(uid: string): Promise<void> {
  if (!uid || !hasPushApis() || permission() !== 'granted') return;
  const stored = readLocalToken(uid);
  if (!stored) return;
  if (!(await ensureFcmChecked())) return;
  const reg = await swRegistration();
  const token = await fcmGetToken(VAPID_KEY, reg);
  if (token !== stored) {
    await deleteDoc(doc(db, 'users', uid, 'pushTokens', stored)).catch(() => {});
    await saveToken(uid, token);
    writeLocalToken(uid, token);
    notify();
    return;
  }
  try {
    await updateDoc(doc(db, 'users', uid, 'pushTokens', token), { lastSeenAt: serverTimestamp() });
  } catch {
    // El documento desapareció (el servidor lo limpió): se vuelve a crear.
    await saveToken(uid, token);
  }
}

async function ensureFcmChecked(): Promise<boolean> {
  if (fcmOk === null) {
    fcmOk = hasPushApis() ? await fcmSupported() : false;
    notify();
  }
  return fcmOk;
}

/** Aviso de prueba local: confirma que este dispositivo puede mostrarlos. */
async function showTestNotification(title: string, body: string): Promise<void> {
  const reg = await swRegistration();
  await reg.showNotification(title, {
    body,
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: 'spendia-test',
    data: { url: '/notifications' },
  });
}

export function usePushNotifications(uid: string | undefined) {
  const id = uid ?? '';
  const [status, setStatus] = useState<PushStatus>(() => computeStatus(id));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const update = () => setStatus(computeStatus(id));
    listeners.add(update);
    update();
    if (IS_WEB) ensureFcmChecked().catch(() => {});
    // Al volver de Ajustes (permiso cambiado ahí) la app no recibe ningún evento:
    // se recalcula cuando vuelve a estar visible.
    const onVisible = () => { if (document.visibilityState === 'visible') update(); };
    if (IS_WEB && typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible);
    return () => {
      listeners.delete(update);
      if (IS_WEB && typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible);
    };
  }, [id]);

  /** Sin `async` delante del permiso: ver el comentario de `enablePush`. */
  const enable = useCallback((): Promise<PushStatus> => {
    setBusy(true);
    return enablePush(id)
      .catch((e) => { notify(); throw e; })
      .finally(() => setBusy(false));
  }, [id]);

  const disable = useCallback(async () => {
    setBusy(true);
    try { await disablePushOnThisDevice(id); } finally { setBusy(false); }
  }, [id]);

  const sendTest = useCallback((title: string, body: string) => showTestNotification(title, body), []);

  return {
    status,
    busy,
    isIOS: isIOSDevice(),
    isStandalone: isStandaloneApp(),
    enable,
    disable,
    sendTest,
  };
}
