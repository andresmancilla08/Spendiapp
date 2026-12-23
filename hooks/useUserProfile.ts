import {
  doc, getDoc, setDoc, updateDoc, query, collection, where, getDocs, limit,
  serverTimestamp,
} from 'firebase/firestore';
import { db, functions } from '../config/firebase';
import { httpsCallable } from 'firebase/functions';
import { UserProfile, PublicProfile } from '../types/friend';
import { generateUserName } from '../utils/generateUserName';

/** Detecta userNames que son solo iniciales mayúsculas con sufijo numérico opcional
 *  (e.g. "AM", "AM2", "ADM3") — señal de que se generaron de un displayName abreviado. */
const ABBREVIATED_PATTERN = /^[A-Z]{1,3}\d*$/;

/**
 * Crea o actualiza el perfil en Firestore.
 * - Nuevo perfil: guarda displayName como fullName y genera userName a partir de él.
 * - Perfil existente sin fullName o con userName abreviado: actualiza fullName con el
 *   displayName actual (nombre completo de Google/registro) y regenera el userName.
 */
export async function createUserProfile(
  uid: string,
  displayName: string,
  photoURL: string | null,
  email?: string | null,
  forceUpdate?: boolean,
): Promise<void> {
  const userRef = doc(db, 'users', uid);
  const existing = await getDoc(userRef);

  if (existing.exists()) {
    const data = existing.data() as UserProfile;
    const needsUpdate = forceUpdate || !data.fullName || ABBREVIATED_PATTERN.test(data.userName);

    if (needsUpdate) {
      const newUserName = await generateUniqueUserName(displayName);
      await updateDoc(userRef, { displayName, fullName: displayName, userName: newUserName, photoURL });
      await syncPublicProfile(uid, { userName: newUserName, displayName, photoURL });
    } else {
      // Backfill/refresco del perfil público en cada login (sin trigger de Functions).
      await syncPublicProfile(uid, { userName: data.userName, displayName: data.displayName, photoURL: data.photoURL ?? null });
    }
    // Intentar vincular gastos externos pendientes (no crítico)
    if (email) claimExternalLinks(email, uid).catch(() => {});
    return;
  }

  const userName = await generateUniqueUserName(displayName);
  await setDoc(userRef, {
    uid,
    displayName,
    fullName: displayName,
    userName,
    photoURL,
    createdAt: serverTimestamp(),
    whatsNewSeen: false,
  });
  await syncPublicProfile(uid, { userName, displayName, photoURL });

  // Nuevo usuario: vincular gastos externos donde aparezca este email
  if (email) claimExternalLinks(email, uid).catch(() => {});
}

/**
 * Suma esta cuenta a los gastos compartidos a los que la invitaron por correo
 * antes de registrarse. Lo hace el servidor (`claimExternalLinks`): desde el
 * cliente las reglas no dejan tocar un gasto ajeno, y con razón. El correo sale
 * del token de la sesión, no de un parámetro.
 */
async function claimExternalLinks(_email: string, _uid: string): Promise<void> {
  await httpsCallable(functions, 'claimExternalLinks')({});
}

async function generateUniqueUserName(name: string): Promise<string> {
  const base = generateUserName(name);
  if (!(await userNameExists(base))) return base;
  for (let i = 2; i <= 99; i++) {
    const candidate = `${base}${i}`;
    if (!(await userNameExists(candidate))) return candidate;
  }
  return `${base}${Date.now()}`;
}

async function userNameExists(userName: string): Promise<boolean> {
  const q = query(collection(db, 'publicProfiles'), where('userName', '==', userName), limit(1));
  const snap = await getDocs(q);
  return !snap.empty;
}

/** Espeja los campos públicos del perfil en la colección `publicProfiles`,
 *  la única legible por otros usuarios. Se invoca en cada login (backfill). */
export async function syncPublicProfile(
  uid: string,
  p: { userName: string; displayName: string; photoURL: string | null },
): Promise<void> {
  await setDoc(doc(db, 'publicProfiles', uid), { uid, ...p }, { merge: true });
}

/** Obtiene el perfil PÚBLICO de otro usuario por UID (sin PII sensible). */
export async function getPublicProfile(uid: string): Promise<PublicProfile | null> {
  const snap = await getDoc(doc(db, 'publicProfiles', uid));
  if (!snap.exists()) return null;
  return snap.data() as PublicProfile;
}

/** Guarda la paleta de colores elegida por el usuario. */
export async function updateUserColorPalette(uid: string, paletteId: string): Promise<void> {
  await updateDoc(doc(db, 'users', uid), { colorPalette: paletteId });
}

/** Sincroniza las paletas propias con la cuenta, para que te sigan de un
 *  dispositivo a otro. */
export async function updateCustomPalettes(
  uid: string,
  palettes: NonNullable<UserProfile['customPalettes']>,
): Promise<void> {
  await updateDoc(doc(db, 'users', uid), { customPalettes: palettes });
}

/** Guarda la lista completa de ingresos en moneda extranjera.
 *  Se escribe la lista ENTERA, no el elemento: `users` es un documento y no hay
 *  subcolección para esto (son 10 como máximo). */
export async function updateFxIncomes(
  uid: string,
  incomes: NonNullable<UserProfile['fxIncomes']>,
): Promise<void> {
  await updateDoc(doc(db, 'users', uid), { fxIncomes: incomes });
}

/** Guarda el escenario del Simulador de sueldo. Nunca toca `transactions`. */
export async function updateSalarySim(
  uid: string,
  scenario: NonNullable<UserProfile['salarySim']>,
): Promise<void> {
  await updateDoc(doc(db, 'users', uid), { salarySim: scenario });
}

/** Sincroniza las preferencias de personalización con la cuenta. */
export async function updateUserPersonalization(
  uid: string,
  prefs: NonNullable<UserProfile['personalization']>,
): Promise<void> {
  await updateDoc(doc(db, 'users', uid), { personalization: prefs });
}

/** Marca si el usuario ya vio la pantalla de novedades. */
export async function setWhatsNewSeen(uid: string, version: string): Promise<void> {
  await updateDoc(doc(db, 'users', uid), { whatsNewSeen: version });
}

/** ¿Ya creó su propio PIN de 6 dígitos? Ante cualquier fallo de lectura se
 *  responde `true`: dejar entrar a alguien que ya migró es preferible a
 *  encerrar a toda la base de usuarios si Firestore falla. */
export async function hasOwnPin(uid: string): Promise<boolean> {
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return true;
    return snap.data().pinV2 === true;
  } catch {
    return true;
  }
}

/** Obtiene el perfil de un usuario por UID. */
export async function getUserProfile(uid: string): Promise<UserProfile | null> {
  const snap = await getDoc(doc(db, 'users', uid));
  if (!snap.exists()) return null;
  return snap.data() as UserProfile;
}

/** Guarda la versión de la app instalada por el usuario. */
export async function updateAppVersion(uid: string, version: string): Promise<void> {
  await updateDoc(doc(db, 'users', uid), { appVersion: version });
}

/** Cambia el displayName en `users` y lo espeja en `publicProfiles` (lo que ven
 *  los amigos). Sin el trigger server-side, este espejo debe hacerse aquí o el
 *  nombre nuevo no se propaga a los contactos hasta un relogin. */
export async function updateUserDisplayName(uid: string, displayName: string): Promise<void> {
  await updateDoc(doc(db, 'users', uid), { displayName });
  const snap = await getDoc(doc(db, 'users', uid));
  const data = snap.data() as UserProfile | undefined;
  await syncPublicProfile(uid, {
    userName: data?.userName ?? '',
    displayName,
    photoURL: data?.photoURL ?? null,
  });
}

/** Busca un perfil PÚBLICO por userName exacto (case-sensitive). */
export async function searchUserByUserName(userName: string): Promise<PublicProfile | null> {
  const q = query(collection(db, 'publicProfiles'), where('userName', '==', userName), limit(1));
  const snap = await getDocs(q);
  if (snap.empty) return null;
  return snap.docs[0].data() as PublicProfile;
}
