/**
 * Qué avisos push quiere recibir el usuario y cuándo. Vive en
 * `users/{uid}.notifPrefs` y lo lee el servidor al decidir si manda algo; vale
 * para todos sus dispositivos (encender o apagar un dispositivo es otra cosa:
 * ver `usePushNotifications`).
 *
 * No molestar es la ventana [quietStart, quietEnd). Apagado = las dos horas
 * iguales (ventana vacía): el contrato no tiene un booleano propio para eso.
 */
import { useCallback, useEffect, useState } from 'react';
import { doc, onSnapshot, updateDoc } from 'firebase/firestore';
import { db } from '../config/firebase';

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

export type NotifToggleKey = 'cards' | 'fixed' | 'budget' | 'friends' | 'goals' | 'weekly';

export const DEFAULT_NOTIF_PREFS: NotifPrefs = {
  enabled: true,
  cards: true,
  fixed: true,
  budget: true,
  friends: true,
  goals: true,
  weekly: false,
  reminderHour: 7,
  quietStart: 22,
  quietEnd: 7,
};

const hour = (v: unknown, fallback: number) =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 23 ? v : fallback;
const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);

/** Lo que haya en Firestore, completado con los valores por defecto. */
export function normalizeNotifPrefs(raw: unknown): NotifPrefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_NOTIF_PREFS;
  return {
    enabled: bool(r.enabled, d.enabled),
    cards: bool(r.cards, d.cards),
    fixed: bool(r.fixed, d.fixed),
    budget: bool(r.budget, d.budget),
    friends: bool(r.friends, d.friends),
    goals: bool(r.goals, d.goals),
    weekly: bool(r.weekly, d.weekly),
    reminderHour: hour(r.reminderHour, d.reminderHour),
    quietStart: hour(r.quietStart, d.quietStart),
    quietEnd: hour(r.quietEnd, d.quietEnd),
  };
}

export function useNotifPrefs(uid: string | undefined) {
  const [prefs, setPrefs] = useState<NotifPrefs>(DEFAULT_NOTIF_PREFS);
  const [loading, setLoading] = useState(true);
  const [stored, setStored] = useState(false);

  useEffect(() => {
    if (!uid) { setLoading(false); return; }
    const unsub = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        const raw = snap.data()?.notifPrefs;
        setStored(!!raw);
        setPrefs(normalizeNotifPrefs(raw));
        setLoading(false);
      },
      () => setLoading(false),
    );
    return unsub;
  }, [uid]);

  /** Cambia uno o varios campos. Optimista: la pantalla no espera a la red. */
  const update = useCallback(async (patch: Partial<NotifPrefs>) => {
    if (!uid) return;
    setPrefs((p) => ({ ...p, ...patch }));
    const fields: Record<string, unknown> = {};
    // La primera vez se escribe el objeto entero, con los valores por defecto,
    // para que el servidor nunca lea un notifPrefs a medias.
    if (!stored) {
      fields.notifPrefs = { ...prefs, ...patch };
    } else {
      for (const [k, v] of Object.entries(patch)) fields[`notifPrefs.${k}`] = v;
    }
    try {
      await updateDoc(doc(db, 'users', uid), fields);
    } catch (e) {
      setPrefs((p) => ({ ...p, ...Object.fromEntries(Object.keys(patch).map((k) => [k, prefs[k as keyof NotifPrefs]])) }));
      throw e;
    }
  }, [uid, stored, prefs]);

  return { prefs, loading, update };
}
