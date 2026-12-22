import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
  sendPasswordResetEmail,
  updateProfile,
  updatePassword,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  EmailAuthProvider,
  GoogleAuthProvider,
  onAuthStateChanged as firebaseOnAuthStateChanged,
  User,
} from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { Platform } from 'react-native';
import { auth, functions } from '../config/firebase';

export interface AuthUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
}

function toAuthUser(user: User): AuthUser {
  return { uid: user.uid, email: user.email, displayName: user.displayName, photoURL: user.photoURL };
}

// El PIN ES la contraseña de Firebase. Cuando era de 4 dígitos había que
// rellenarlo con '00' para llegar al mínimo de 6 que exige Firebase; con 6
// dígitos ese apaño sobra. Todas las cuentas anteriores se reescriben en la
// migración a 6 dígitos (scripts/migrate-pin-v2.js), así que no queda ninguna
// contraseña con el sufijo viejo.
export async function registerWithEmailAndPin(
  name: string,
  email: string,
  pin: string
): Promise<void> {
  const { user } = await createUserWithEmailAndPassword(auth, email, pin);
  await updateProfile(user, { displayName: name });
}

export async function loginWithEmailAndPin(email: string, pin: string): Promise<void> {
  await signInWithEmailAndPassword(auth, email, pin);
}

export async function signOut(): Promise<void> {
  await firebaseSignOut(auth);
}

export async function updateDisplayName(name: string): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('No hay sesión activa');
  await updateProfile(user, { displayName: name });
}

export async function changePin(currentPin: string, newPin: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.email) throw new Error('No hay sesión activa');
  const credential = EmailAuthProvider.credential(user.email, currentPin);
  await reauthenticateWithCredential(user, credential);
  await updatePassword(user, newPin);
}

/** Cómo confirma esta cuenta que es su dueño antes de algo irreversible. */
export function reauthMethod(): 'pin' | 'google' | 'none' {
  const ids = auth.currentUser?.providerData.map((p) => p.providerId) ?? [];
  if (ids.includes('password')) return 'pin';
  if (ids.includes('google.com') && Platform.OS === 'web') return 'google';
  return 'none';
}

/**
 * Borra la cuenta entera. El borrado lo hace el servidor (callable
 * `deleteMyAccount`, sin parámetros); antes se exige una sesión recién
 * confirmada: con el PIN, o con el popup de Google si la cuenta no tiene PIN.
 * Sin esa confirmación, cualquiera con el teléfono desbloqueado podría borrarla.
 *
 * El popup de Google tiene que abrirse dentro del toque: no poner awaits antes.
 */
export async function deleteMyAccount(pin?: string): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('No hay sesión activa');
  const method = reauthMethod();
  if (method === 'pin') {
    if (!user.email || !pin) throw Object.assign(new Error('PIN requerido'), { code: 'auth/missing-password' });
    await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, pin));
  } else if (method === 'google') {
    await reauthenticateWithPopup(user, new GoogleAuthProvider());
  } else {
    throw Object.assign(new Error('Sin forma de confirmar la cuenta'), { code: 'auth/reauth-unavailable' });
  }
  await httpsCallable(functions, 'deleteMyAccount')();
  await firebaseSignOut(auth).catch(() => {});
}

export async function sendPinResetEmail(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email);
}

export async function sendOtpEmail(email: string): Promise<void> {
  const fn = httpsCallable(functions, 'sendPinResetOtp');
  await fn({ email });
}

export async function verifyOtp(email: string, otp: string): Promise<void> {
  const fn = httpsCallable(functions, 'verifyPinResetOtp');
  await fn({ email, otp });
}

export async function resetPinWithOtp(email: string, otp: string, newPin: string): Promise<void> {
  const fn = httpsCallable(functions, 'resetPinWithOtp');
  await fn({ email, otp, newPin });
}

export function onAuthStateChanged(callback: (user: AuthUser | null) => void) {
  return firebaseOnAuthStateChanged(auth, (user) => {
    callback(user ? toAuthUser(user) : null);
  });
}

