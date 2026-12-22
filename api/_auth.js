// Puerta común de las funciones de IA de /api (ocr, categorize, insight,
// suggest-icon). El prefijo "_" evita que Vercel lo exponga como ruta.
//
// Antes estaban abiertas: sin sesión, sin límite y con CORS "*". Cualquiera podía
// gastar la cuota gratuita de Gemini y dejar el escaneo de recibos y los consejos
// caídos para todos. Ahora:
//   1. Exigen el ID token de Firebase de una sesión de Spendia (firma RS256
//      comprobada contra las claves públicas de Google, sin dependencias nuevas).
//   2. Limitan las llamadas por cuenta (memoria de cada instancia: frena el abuso
//      de una sola sesión; no es un contador global).
//   3. CORS solo para spendia.co. La app nativa no manda Origin y no le afecta.

import { createPublicKey, createVerify } from 'crypto';

const PROJECT_ID =
  process.env.FIREBASE_PROJECT_ID ||
  process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID ||
  'spendiapp-159e7';
const JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const ALLOWED_ORIGINS = new Set(['https://spendia.co', 'https://www.spendia.co']);

let jwksCache = { keys: null, expiresAt: 0 };

async function getKeys() {
  if (jwksCache.keys && Date.now() < jwksCache.expiresAt) return jwksCache.keys;
  const r = await fetch(JWKS_URL, { signal: AbortSignal.timeout(5000) });
  if (!r.ok) throw new Error(`jwks_${r.status}`);
  const { keys } = await r.json();
  const maxAge = Number(/max-age=(\d+)/.exec(r.headers.get('cache-control') || '')?.[1] || 3600);
  jwksCache = { keys, expiresAt: Date.now() + maxAge * 1000 };
  return keys;
}

function b64urlJson(part) {
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
}

/** Devuelve el uid si el token es válido para este proyecto; si no, null. */
export async function verifyIdToken(token) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  let header, payload;
  try {
    header = b64urlJson(parts[0]);
    payload = b64urlJson(parts[1]);
  } catch {
    return null;
  }
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') return null;

  const now = Math.floor(Date.now() / 1000);
  if (payload.aud !== PROJECT_ID) return null;
  if (payload.iss !== `https://securetoken.google.com/${PROJECT_ID}`) return null;
  if (typeof payload.sub !== 'string' || !payload.sub) return null;
  if (typeof payload.exp !== 'number' || payload.exp < now - 30) return null;
  if (typeof payload.iat !== 'number' || payload.iat > now + 300) return null;

  const keys = await getKeys();
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) return null;
  const verifier = createVerify('RSA-SHA256');
  verifier.update(`${parts[0]}.${parts[1]}`);
  const ok = verifier.verify(createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(parts[2], 'base64url'));
  return ok ? payload.sub : null;
}

const WINDOW_MS = 60_000;
const hits = new Map();

function overLimit(uid, perMinute) {
  const now = Date.now();
  const list = (hits.get(uid) || []).filter((t) => now - t < WINDOW_MS);
  list.push(now);
  hits.set(uid, list);
  if (hits.size > 5000) hits.clear();
  return list.length > perMinute;
}

/**
 * Aplica CORS, método, sesión y límite. Devuelve el uid si la petición puede
 * seguir, o `null` si ya respondió (el handler debe hacer `return`).
 */
export async function guard(req, res, { perMinute = 20 } = {}) {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.status(204).end();
    return null;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'method_not_allowed' });
    return null;
  }

  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  let uid = null;
  try {
    uid = await verifyIdToken(token);
  } catch (e) {
    console.error('[auth] no se pudo verificar el token:', e?.message || e);
    res.status(503).json({ error: 'auth_unavailable' });
    return null;
  }
  if (!uid) {
    res.status(401).json({ error: 'unauthorized' });
    return null;
  }
  if (overLimit(uid, perMinute)) {
    res.status(429).json({ error: 'rate_limited' });
    return null;
  }
  return uid;
}
