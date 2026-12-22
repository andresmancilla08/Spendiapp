/**
 * «Descargar mis datos»: un JSON con todo lo del usuario que la app guarda a su
 * nombre — perfil, tarjetas, categorías, presupuestos, metas y movimientos.
 *
 * Solo web (la PWA). Lo lee el propio cliente con las mismas consultas que ya
 * permiten las reglas (`where userId == uid`), así que no necesita servidor.
 */
import { collection, doc, getDoc, getDocs, query, Timestamp, where } from 'firebase/firestore';
import { db } from '../config/firebase';

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

/** Timestamps a ISO y nada que JSON no sepa escribir. */
function plain(value: unknown): Json {
  if (value === null || value === undefined) return null;
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(plain);
  if (typeof value === 'object') {
    const out: { [k: string]: Json } = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = plain(v);
    return out;
  }
  if (typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean') return value;
  return null;
}

async function owned(name: string, uid: string): Promise<Json[]> {
  const snap = await getDocs(query(collection(db, name), where('userId', '==', uid)));
  return snap.docs.map((d) => ({ id: d.id, ...(plain(d.data()) as { [k: string]: Json }) }));
}

export async function buildUserExport(uid: string, appVersion: string) {
  const [profileSnap, cards, categories, budgets, goals, transactions] = await Promise.all([
    getDoc(doc(db, 'users', uid)),
    owned('cards', uid),
    owned('categories', uid),
    owned('budgets', uid),
    owned('goals', uid),
    owned('transactions', uid),
  ]);
  // Los campos internos (`_srv`, marcas del servidor) no son datos del usuario.
  const profile = Object.fromEntries(
    Object.entries((plain(profileSnap.data() ?? {}) as { [k: string]: Json })).filter(([k]) => !k.startsWith('_')),
  );
  return {
    app: 'Spendia',
    appVersion,
    exportedAt: new Date().toISOString(),
    profile,
    cards,
    categories,
    budgets,
    goals,
    transactions,
  };
}

/**
 * Descarga el archivo. `application/octet-stream` a propósito: con
 * `application/json`, el navegador (iOS sobre todo) abre el visor en vez de
 * guardar — ver errores-conocidos.md, «Descargar en la PWA».
 */
export function downloadJson(data: unknown, filename: string) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
