import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { useEnergySaver } from './useEnergySaver';

/**
 * Decide si la app puede mover cosas: entradas, gráficos animados, previews.
 *
 * - animate: hay permiso para animar.
 * - reduceMotion: el usuario o el teléfono piden quietud.
 *
 * El movimiento se apaga por dos motivos, ninguno de los cuales exige que el
 * usuario configure nada: porque ha pedido reducir movimiento en el sistema, o
 * porque al teléfono le queda poca batería (ver `useEnergySaver`). Antes esto
 * era un interruptor dentro de la app; que el usuario tenga que acordarse de
 * apagar los efectos cuando se está quedando sin batería es hacerle a él el
 * trabajo que puede hacer la app.
 */
export function useMotion() {
  const [systemReduceMotion, setSystemReduceMotion] = useState(false);

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => { if (mounted) setSystemReduceMotion(v); })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setSystemReduceMotion);
    return () => { mounted = false; sub.remove(); };
  }, []);

  const energySaver = useEnergySaver();
  const reduceMotion = systemReduceMotion || energySaver;
  return { animate: !reduceMotion, reduceMotion };
}
