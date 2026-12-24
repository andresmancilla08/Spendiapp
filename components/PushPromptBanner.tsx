/**
 * Banner del inicio que pide activar los avisos con un toque (solo web).
 *
 * Donde el navegador lo permite (Chrome, Edge, Firefox) el permiso se pide solo
 * al abrir la app, una vez por sesión. En Safari hace falta un toque, así que ahí
 * queda el banner. El banner también es el respaldo si la persona cierra el
 * cuadro sin elegir. Sale cuando este dispositivo puede recibir avisos y el permiso aún no se ha
 * pedido. En iPhone eso solo pasa en la app agregada al inicio; en Safari manda
 * `PwaInstallBanner`. No sale si la persona apagó los avisos en Avisos o en sus
 * preferencias, ni durante unos días después de «Ahora no».
 */
import { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';
import AppIcon from './AppIcon';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { Fonts } from '../config/fonts';
import { usePushNotifications } from '../hooks/usePushNotifications';
import { useNotifPrefs } from '../hooks/useNotifPrefs';
import { pushPromptHidden, snoozePushPrompt, clearPushOptOut, permissionNeedsGesture, takeAutoAskTurn } from '../utils/pushPrompt';

export default function PushPromptBanner({ uid }: { uid: string }) {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const { showToast } = useToast();
  const push = usePushNotifications(uid);
  const { prefs, loading, update } = useNotifPrefs(uid);
  const [hidden, setHidden] = useState(() => pushPromptHidden(uid));

  useEffect(() => { setHidden(pushPromptHidden(uid)); }, [uid]);

  const canAsk = !hidden && !loading && push.status === 'ready' && prefs.enabled;

  // Al abrir: pedirlo solo donde no hace falta un toque. Si lo niega, el estado
  // pasa a 'denied' y no se vuelve a pedir; si cierra el cuadro, queda el banner.
  useEffect(() => {
    if (!canAsk || permissionNeedsGesture() || !takeAutoAskTurn()) return;
    const t = setTimeout(() => {
      push.enable()
        .then((s) => {
          if (s === 'enabled') {
            clearPushOptOut(uid);
            update({ enabled: true }).catch(() => {});
          }
        })
        .catch(() => {});
    }, 1200);
    return () => clearTimeout(t);
  }, [canAsk, uid]); // eslint-disable-line react-hooks/exhaustive-deps

  if (hidden || loading || push.status !== 'ready' || !prefs.enabled) return null;

  // Sin `async` aquí: el permiso tiene que pedirse en el mismo tick del toque.
  const handleEnable = () => {
    push.enable()
      .then((s) => {
        if (s === 'enabled') {
          clearPushOptOut(uid);
          update({ enabled: true }).catch(() => {});
          showToast(t('pushPrompt.enabledToast'), 'success');
        } else if (s === 'ready') {
          // Cerró el cuadro del navegador sin elegir: se vuelve a ofrecer más adelante.
          snoozePushPrompt(uid);
          setHidden(true);
        }
      })
      .catch(() => showToast(t('pushPrompt.error'), 'error'));
  };

  const handleLater = () => {
    snoozePushPrompt(uid);
    setHidden(true);
  };

  return (
    <View
      style={[styles.banner, { backgroundColor: colors.primaryLight, borderLeftColor: colors.primary }]}
      accessibilityRole="summary"
    >
      <AppIcon name="notifications-outline" size={24} color={colors.primary} />
      <View style={styles.textBlock}>
        <Text style={[styles.title, { color: colors.textPrimary }]}>{t('pushPrompt.title')}</Text>
        <Text style={[styles.subtitle, { color: colors.textSecondary }]}>{t('pushPrompt.subtitle')}</Text>
        <View style={styles.actions}>
          <TouchableOpacity
            onPress={handleEnable}
            disabled={push.busy}
            style={[styles.primary, { backgroundColor: colors.primary, opacity: push.busy ? 0.6 : 1 }]}
            accessibilityRole="button"
          >
            <Text style={[styles.primaryText, { color: colors.onPrimary }]}>{t('pushPrompt.enable')}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={handleLater} style={styles.secondary} accessibilityRole="button">
            <Text style={[styles.secondaryText, { color: colors.textSecondary }]}>{t('pushPrompt.later')}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    borderLeftWidth: 3,
    borderRadius: 12,
    padding: 14,
    marginBottom: 16,
  },
  textBlock: { flex: 1 },
  title: { fontSize: 14, fontFamily: Fonts.semiBold, marginBottom: 2 },
  subtitle: { fontSize: 12, fontFamily: Fonts.regular, lineHeight: 17 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
  primary: { paddingHorizontal: 16, minHeight: 36, borderRadius: 18, justifyContent: 'center' },
  primaryText: { fontSize: 13, fontFamily: Fonts.semiBold },
  secondary: { paddingHorizontal: 12, minHeight: 36, justifyContent: 'center' },
  secondaryText: { fontSize: 13, fontFamily: Fonts.medium },
});
