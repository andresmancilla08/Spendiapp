/**
 * Cuándo mostrar el banner que pide activar los avisos (solo web).
 *
 * Los avisos vienen activos para todos, pero el navegador exige que la persona
 * dé el permiso con un toque. El banner lo pide; si toca «Ahora no» se esconde
 * unos días, y si apagó los avisos a propósito en Avisos no vuelve a salir.
 */
const SNOOZE_DAYS = 7;
const snoozeKey = (uid: string) => `spendia.pushPrompt.snoozedUntil.${uid}`;
const optOutKey = (uid: string) => `spendia.pushPrompt.optOut.${uid}`;

function storage(): Storage | null {
  try { return typeof window !== 'undefined' ? window.localStorage : null; } catch { return null; }
}

export function pushPromptHidden(uid: string, now = Date.now()): boolean {
  const s = storage();
  if (!s || !uid) return true;
  if (s.getItem(optOutKey(uid)) === '1') return true;
  const until = Number(s.getItem(snoozeKey(uid)) || 0);
  return until > now;
}

export function snoozePushPrompt(uid: string, now = Date.now()): void {
  storage()?.setItem(snoozeKey(uid), String(now + SNOOZE_DAYS * 24 * 60 * 60 * 1000));
}

/** La persona apagó los avisos de este dispositivo en la pantalla Avisos. */
export function markPushOptOut(uid: string): void {
  storage()?.setItem(optOutKey(uid), '1');
}

/** Los volvió a encender: el banner puede salir otra vez si hiciera falta. */
export function clearPushOptOut(uid: string): void {
  storage()?.removeItem(optOutKey(uid));
}
