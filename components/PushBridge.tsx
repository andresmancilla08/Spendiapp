/**
 * Puente entre el service worker y la app (solo web).
 *
 * - Al tocar un aviso con la app abierta, el SW manda `spendia:navigate` y aquí
 *   se navega con el router, sin recargar (ver `public/sw.js`).
 * - Al abrir la app con los avisos activos, refresca el token y su `lastSeenAt`.
 *
 * La app cerrada que se abre desde un aviso no pasa por aquí: esa ruta la toma
 * `AppGuard` con `initialPushRoute()`.
 */
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { router } from 'expo-router';
import { useAuthStore } from '../store/authStore';
import { refreshPushToken } from '../hooks/usePushNotifications';
import { safePushRoute } from '../utils/pushRoute';

export default function PushBridge() {
  const uid = useAuthStore((s) => s.user?.uid);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const onMessage = (e: MessageEvent) => {
      const data = e.data as { type?: string; url?: unknown } | null;
      if (data?.type !== 'spendia:navigate') return;
      const route = safePushRoute(data.url);
      // Sin sesión no se navega: AppGuard ya está mandando al login.
      if (route && useAuthStore.getState().user) router.push(route as never);
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'web' || !uid) return;
    refreshPushToken(uid).catch(() => {});
  }, [uid]);

  return null;
}
