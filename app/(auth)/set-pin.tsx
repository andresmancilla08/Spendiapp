import { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { scrollFadeMask } from '../../components/ScrollFadeEdges';
import { PIN_LENGTH } from '../../constants/pin';
import ScreenTransition from '../../components/ScreenTransition';
import ScreenBackground from '../../components/ScreenBackground';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';
import { Fonts } from '../../config/fonts';
import AppIcon from '../../components/AppIcon';
import { sendOtpEmail, signOut } from '../../hooks/useAuth';
import { useAuthStore } from '../../store/authStore';

/**
 * Cuentas que siguen con el PIN temporal de la migración a 6 dígitos.
 *
 * Antes aquí se elegía el PIN nuevo sin más: quien conociera el correo de alguien
 * entraba con el PIN temporal (público) y se quedaba con la cuenta. Ahora hay que
 * probar que el correo es tuyo: se manda el código y se sigue por el mismo flujo
 * de «¿Olvidaste tu PIN?», que es el único que marca el PIN como propio.
 *
 * No lleva AppHeader ni forma de saltarla. Lo único que se ofrece es cerrar sesión.
 */
export default function SetPinScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const email = useAuthStore((s) => s.user?.email ?? '');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSend = async () => {
    if (!email || loading) return;
    setLoading(true);
    setError(null);
    try {
      await sendOtpEmail(email.trim().toLowerCase());
      router.replace({
        pathname: '/(auth)/forgot-pin-otp',
        params: { email: email.trim().toLowerCase(), sent: '1' },
      });
    } catch {
      setError(t('setPin.errors.generic'));
      setLoading(false);
    }
  };

  const handleSignOut = async () => {
    await signOut();
    router.replace('/(auth)/login');
  };

  return (
    <ScreenTransition>
      <SafeAreaView style={styles.safe}>
        <ScreenBackground>
          <ScrollView
            style={scrollFadeMask(0, 0)}
            contentContainerStyle={styles.scroll}
            showsVerticalScrollIndicator={false}
          >
            <View style={[styles.iconCircle, { backgroundColor: colors.primaryLight }]}>
              <AppIcon name="lock-closed-outline" size={28} color={colors.primary} />
            </View>

            <Text style={[styles.title, { color: colors.textPrimary }]} accessibilityRole="header">
              {t('setPin.title')}
            </Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
              {t('setPin.subtitle', { email, count: PIN_LENGTH })}
            </Text>

            {!!error && (
              <Text style={[styles.hint, { color: colors.error }]} accessibilityLiveRegion="polite">
                {error}
              </Text>
            )}
          </ScrollView>

          <View style={styles.footer}>
            <TouchableOpacity
              style={[styles.btn, { backgroundColor: colors.primary, opacity: email && !loading ? 1 : 0.4 }]}
              onPress={handleSend}
              activeOpacity={0.85}
              disabled={!email || loading}
              accessibilityRole="button"
            >
              {loading
                ? <ActivityIndicator color={colors.onPrimary} />
                : <Text style={[styles.btnText, { color: colors.onPrimary }]}>
                    {t('setPin.send')}
                  </Text>
              }
            </TouchableOpacity>
            <TouchableOpacity onPress={handleSignOut} activeOpacity={0.7} style={styles.signOut} accessibilityRole="button">
              <Text style={[styles.signOutText, { color: colors.textTertiary }]}>
                {t('setPin.signOut')}
              </Text>
            </TouchableOpacity>
          </View>
        </ScreenBackground>
      </SafeAreaView>
    </ScreenTransition>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: {
    flexGrow: 1,
    paddingHorizontal: 24,
    paddingVertical: 24,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    alignItems: 'center',
    // Centrado vertical del contenido: el CTA vive fuera del scroll, así que
    // esto no lo mueve. Con flexGrow:1 el contenedor ocupa el alto libre y el
    // bloque queda a media altura en vez de pegado arriba.
    justifyContent: 'center',
  },
  iconCircle: {
    width: 60, height: 60, borderRadius: 30,
    alignItems: 'center', justifyContent: 'center', marginBottom: 20,
  },
  title: { fontSize: 24, fontFamily: Fonts.bold, textAlign: 'center' },
  subtitle: {
    fontSize: 14, fontFamily: Fonts.regular, textAlign: 'center',
    marginTop: 8, lineHeight: 20,
  },
  hint: { fontSize: 12, fontFamily: Fonts.medium, textAlign: 'center', marginTop: 10 },
  footer: {
    paddingHorizontal: 24,
    paddingTop: 12,
    paddingBottom: 16,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
  },
  btn: {
    height: 56,
    borderRadius: 50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnText: { fontSize: 17, fontFamily: Fonts.bold },
  signOut: { marginTop: 12, paddingVertical: 8, alignItems: 'center' },
  signOutText: { fontSize: 13, fontFamily: Fonts.medium },
});
