// `getAuth()` y no `config/firebase`: así los tests de Node que importan los
// helpers de IA no arrastran React Native. En la app devuelve la misma instancia
// que `config/firebase` ya inicializó.
import { getApps } from 'firebase/app';
import { getAuth } from 'firebase/auth';

/**
 * Cabeceras para las funciones de IA de spendia.co/api (OCR, categorías, consejo
 * del mes, icono). Desde la v2.76 exigen la sesión: sin token responden 401.
 * Sin sesión devuelve solo el content-type y la llamada falla como cualquier
 * otro error de red (cada caller ya tiene su respaldo).
 */
export async function aiHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  try {
    const token = getApps().length ? await getAuth().currentUser?.getIdToken() : undefined;
    if (token) headers.authorization = `Bearer ${token}`;
  } catch {
    // sin token: el servidor responderá 401 y el caller usa su respaldo
  }
  return headers;
}
