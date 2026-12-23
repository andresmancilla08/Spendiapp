/**
 * Firebase Cloud Messaging en web. Solo se importa en web (Metro elige este
 * archivo por la extensión `.web.ts`); en nativo vale `utils/fcm.ts`, que no
 * carga `firebase/messaging` — ese módulo toca `navigator`/`self` y no tiene
 * sentido fuera del navegador.
 */
import { getMessaging, getToken, deleteToken, isSupported, type Messaging } from 'firebase/messaging';
import { firebaseApp } from '../config/firebase';

let messaging: Messaging | null = null;
function instance(): Messaging {
  if (!messaging) messaging = getMessaging(firebaseApp);
  return messaging;
}

export async function fcmSupported(): Promise<boolean> {
  try {
    return await isSupported();
  } catch {
    return false;
  }
}

/** Token de este navegador. Requiere el permiso ya concedido. */
export async function fcmGetToken(vapidKey: string | undefined, registration: ServiceWorkerRegistration): Promise<string> {
  // Sin `vapidKey`, el SDK usa la clave pública por defecto de FCM.
  return getToken(instance(), vapidKey ? { vapidKey, serviceWorkerRegistration: registration } : { serviceWorkerRegistration: registration });
}

/**
 * Da de baja el token en FCM. Antes se vuelve a pedir el token con NUESTRO
 * service worker: `deleteToken` usa el registro que recuerda la instancia y, si
 * en esta sesión no hubo `getToken`, intentaría registrar `firebase-messaging-sw.js`,
 * que aquí no existe.
 */
export async function fcmDeleteToken(vapidKey: string | undefined, registration: ServiceWorkerRegistration): Promise<void> {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  await fcmGetToken(vapidKey, registration);
  await deleteToken(instance());
}
