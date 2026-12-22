/**
 * Rutas que puede abrir un aviso push. El `url` viaja desde el servidor en el
 * mensaje, así que se trata como dato: solo se acepta una ruta interna de esta
 * lista, nunca una dirección completa ni una ruta inventada.
 *
 * Todas existen en `app/`: `/history` es `app/(tabs)/history.tsx` (los grupos
 * no forman parte de la URL), el resto son pantallas raíz.
 */
const PUSH_ROUTES = ['/notifications', '/history', '/budget', '/goals', '/cards', '/recurring', '/friends'];

/** Devuelve la ruta si es una de las permitidas (con su query, sin `src`), o null. */
export function safePushRoute(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) return null;
  const [path, query = ''] = raw.split('?');
  const clean = path.length > 1 ? path.replace(/\/+$/, '') : path;
  if (!PUSH_ROUTES.includes(clean)) return null;
  const params = query.split('&').filter((p) => p && !p.startsWith('src='));
  return params.length ? `${clean}?${params.join('&')}` : clean;
}

/**
 * Ruta con la que se abrió la app desde un aviso (el service worker añade
 * `src=push` cuando la app estaba cerrada). Se lee una vez al cargar el módulo:
 * después la URL ya la ha cambiado el router.
 */
const INITIAL_PUSH_ROUTE: string | null = (() => {
  if (typeof window === 'undefined' || !window.location) return null;
  try {
    const { pathname, search } = window.location;
    if (!/[?&]src=push(&|$)/.test(search)) return null;
    return safePushRoute(pathname + search);
  } catch {
    return null;
  }
})();

export function initialPushRoute(): string | null {
  return INITIAL_PUSH_ROUTE;
}
