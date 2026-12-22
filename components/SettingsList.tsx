/**
 * Piezas de las pantallas de ajustes (Perfil, Avisos): título de grupo, tarjeta
 * que agrupa filas, fila que navega y fila con interruptor.
 *
 * Toda fila mide ≥ 56 px de alto (objetivo táctil de 44 de sobra) y expone su rol:
 * `button` la que navega, `switch` con `checked` la del interruptor — la fila
 * entera es el control, no solo el pulgar.
 */
import { type ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import AppIcon, { type AppIconName } from './AppIcon';
import { useTheme } from '../context/ThemeContext';
import { readableTint } from '../utils/contrast';
import { Fonts } from '../config/fonts';

export type RowTone = 'accent' | 'warning' | 'success' | 'danger';

function toneColor(colors: ReturnType<typeof useTheme>['colors'], tone: RowTone) {
  if (tone === 'warning') return colors.warning;
  if (tone === 'success') return colors.success;
  if (tone === 'danger') return colors.error;
  return colors.primary;
}

/** Ícono en una pastilla tintada. El trazo se mide a 3:1 contra la superficie. */
export function RowIconChip({ name, tone = 'accent', size = 40 }: { name: AppIconName; tone?: RowTone; size?: number }) {
  const { colors } = useTheme();
  const base = toneColor(colors, tone);
  return (
    <View style={[styles.chip, { width: size, height: size, borderRadius: size * 0.35, backgroundColor: base + '1E' }]}>
      <AppIcon name={name} size={18} color={readableTint(base, colors.surface, 3)} />
    </View>
  );
}

export function GroupHeader({ label }: { label: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.grp}>
      <Text accessibilityRole="header" style={[styles.grpText, { color: colors.textTertiary }]}>{label.toUpperCase()}</Text>
      <View style={[styles.grpLine, { backgroundColor: colors.border }]} />
    </View>
  );
}

export function SettingsCard({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { colors, isDark } = useTheme();
  const shadow = Platform.OS === 'web'
    ? ({ boxShadow: isDark ? `0 2px 14px -4px ${colors.primary}22` : '0 2px 10px -3px rgba(0,0,0,0.06)' } as ViewStyle)
    : { shadowColor: colors.primary, shadowOpacity: isDark ? 0.1 : 0.05, shadowRadius: 10, shadowOffset: { width: 0, height: 3 }, elevation: 2 };
  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.primary + '24' }, shadow, style]}>
      {children}
    </View>
  );
}

export function RowDivider() {
  const { colors } = useTheme();
  return <View style={[styles.divider, { backgroundColor: colors.border }]} />;
}

interface SettingsRowProps {
  icon: AppIconName;
  label: string;
  value?: string;
  tone?: RowTone;
  badge?: number;
  /** Lo que se ve a la derecha en vez de solo la flecha (p. ej. la hora elegida). */
  trailing?: string;
  onPress: () => void;
  accessibilityHint?: string;
  danger?: boolean;
}

export function SettingsRow({ icon, label, value, tone, badge, trailing, onPress, accessibilityHint, danger }: SettingsRowProps) {
  const { colors } = useTheme();
  const a11y = [label, value, trailing, badge ? String(badge) : ''].filter(Boolean).join(', ');
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      accessibilityHint={accessibilityHint}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surfaceSecondary }]}
    >
      <RowIconChip name={icon} tone={danger ? 'danger' : tone} />
      <View style={styles.meta}>
        <Text style={[styles.label, { color: danger ? readableTint(colors.error, colors.surface) : colors.textPrimary }]}>{label}</Text>
        {value ? <Text style={[styles.value, { color: colors.textSecondary }]} numberOfLines={2}>{value}</Text> : null}
      </View>
      {badge ? (
        <View style={[styles.badge, { backgroundColor: colors.error }]}>
          <Text style={styles.badgeText}>{badge > 9 ? '9+' : badge}</Text>
        </View>
      ) : null}
      {trailing ? <Text style={[styles.trailing, { color: colors.textSecondary }]}>{trailing}</Text> : null}
      <AppIcon name="chevron-forward" size={16} color={colors.textTertiary} />
    </Pressable>
  );
}

interface SwitchRowProps {
  icon: AppIconName;
  label: string;
  description?: string;
  value: boolean;
  onChange: (v: boolean) => void;
  tone?: RowTone;
  disabled?: boolean;
}

export function SwitchRow({ icon, label, description, value, onChange, tone, disabled }: SwitchRowProps) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={() => !disabled && onChange(!value)}
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityHint={description}
      accessibilityState={{ checked: value, disabled }}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surfaceSecondary }, disabled && { opacity: 0.5 }]}
    >
      <RowIconChip name={icon} tone={tone} />
      <View style={styles.meta}>
        <Text style={[styles.label, { color: colors.textPrimary }]}>{label}</Text>
        {description ? <Text style={[styles.value, { color: colors.textSecondary }]}>{description}</Text> : null}
      </View>
      <SwitchTrack value={value} />
    </Pressable>
  );
}

/** Solo dibujo: el control accesible es la fila. */
export function SwitchTrack({ value }: { value: boolean }) {
  const { colors } = useTheme();
  // El pulgar encendido va sobre el color de la paleta; apagado, la pista se
  // distingue del fondo por un borde (≥3:1 en las paletas claras).
  const on = readableTint(colors.primary, colors.surface, 3);
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.track,
        value
          ? { backgroundColor: on, borderColor: on }
          : { backgroundColor: colors.surfaceSecondary, borderColor: readableTint(colors.border, colors.surface, 2) },
      ]}
    >
      <View style={[styles.knob, { alignSelf: value ? 'flex-end' : 'flex-start', backgroundColor: '#FFFFFF' }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  chip: { alignItems: 'center', justifyContent: 'center' },
  grp: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 18, marginBottom: 10, paddingHorizontal: 2 },
  grpText: { fontSize: 11, fontFamily: Fonts.bold, letterSpacing: 1.6 },
  grpLine: { flex: 1, height: 1 },
  card: { borderRadius: 20, borderWidth: 1, overflow: 'hidden' },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: 68 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 14, minHeight: 64 },
  meta: { flex: 1, minWidth: 0, gap: 2 },
  label: { fontSize: 14.5, fontFamily: Fonts.semiBold },
  value: { fontSize: 12.5, lineHeight: 17, fontFamily: Fonts.regular },
  trailing: { fontSize: 13, fontFamily: Fonts.semiBold },
  badge: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: '#fff', fontSize: 11, fontFamily: Fonts.bold },
  track: { width: 50, height: 30, borderRadius: 15, borderWidth: 1.5, padding: 2, justifyContent: 'center' },
  knob: { width: 23, height: 23, borderRadius: 12, shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 2, shadowOffset: { width: 0, height: 1 }, elevation: 2 },
});
