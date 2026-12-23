/**
 * Stub nativo de `utils/fcm.web.ts`. Los avisos push de Spendia son de la PWA;
 * en una build nativa harían falta expo-notifications y APNs/FCM nativos.
 */
export async function fcmSupported(): Promise<boolean> {
  return false;
}

export async function fcmGetToken(_vapidKey: string | undefined, _registration: unknown): Promise<string> {
  throw new Error('push-unavailable');
}

export async function fcmDeleteToken(_vapidKey: string | undefined, _registration: unknown): Promise<void> {
  // nada que borrar
}
