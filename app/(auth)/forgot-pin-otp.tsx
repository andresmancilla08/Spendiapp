import { useState, useRef, useEffect, useCallback } from 'react';
import { scrollFadeMask } from '../../components/ScrollFadeEdges';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Animated,
  Easing,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { goBack } from '../../utils/nav';
import { isPinComplete, OTP_LENGTH } from '../../constants/pin';
import ScreenTransition, { ScreenTransitionRef } from '../../components/ScreenTransition';
import ScreenBackground from '../../components/ScreenBackground';
import AppHeader from '../../components/AppHeader';
import PinInput from '../../components/PinInput';
import AuthField from '../../components/auth/AuthField';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../context/ThemeContext';
import { accentInk } from '../../utils/contrast';
import { authTokens } from '../../utils/authTheme';
import { Fonts } from '../../config/fonts';
import AppIcon from '../../components/AppIcon';
import { sendOtpEmail, verifyOtp } from '../../hooks/useAuth';
import { useToast } from '../../context/ToastContext';

const RESEND_COOLDOWN = 60;

export default function ForgotPinOtpScreen() {
  // `sent=1`: el código ya salió (lo mandó la pantalla del PIN temporal).
  const { email: emailParam, sent } = useLocalSearchParams<{ email?: string; sent?: string }>();
  const { t } = useTranslation();
  const { colors, isDark } = useTheme();
  const tk = authTokens(colors, isDark);
  const { showToast } = useToast();
  const transitionRef = useRef<ScreenTransitionRef>(null);

  const [email, setEmail] = useState(emailParam || '');
  const [emailFocused, setEmailFocused] = useState(false);
  const [phase, setPhase] = useState<'email' | 'otp'>(sent === '1' && emailParam ? 'otp' : 'email');
  const [otp, setOtp] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resendTimer, setResendTimer] = useState(0);
  const [canResend, setCanResend] = useState(false);

  const shakeAnim = useRef(new Animated.Value(0)).current;
  const resendOpacity = useRef(new Animated.Value(0)).current;
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const isEmailValid = email.trim().length > 0 && email.includes('@');
  const isOtpComplete = isPinComplete(otp, OTP_LENGTH);

  useEffect(() => () => { if (timerRef.current) clearInterval(timerRef.current); }, []);

  // Llegando con el código ya enviado, el temporizador de reenvío arranca aquí.
  useEffect(() => {
    if (sent === '1' && emailParam) startResendTimer();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startResendTimer = useCallback(() => {
    setResendTimer(RESEND_COOLDOWN);
    setCanResend(false);
    resendOpacity.setValue(0);
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      setResendTimer((prev) => {
        if (prev <= 1) {
          clearInterval(timerRef.current!);
          setCanResend(true);
          Animated.timing(resendOpacity, {
            toValue: 1,
            duration: 300,
            useNativeDriver: Platform.OS !== 'web',
            easing: Easing.out(Easing.cubic),
          }).start();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  }, [resendOpacity]);

  const formatTimer = (s: number) =>
    `${Math.floor(s / 60).toString().padStart(2, '0')}:${(s % 60).toString().padStart(2, '0')}`;

  const triggerShake = useCallback(() => {
    Animated.sequence([
      Animated.timing(shakeAnim, { toValue: -8, duration: 57, useNativeDriver: Platform.OS !== 'web', easing: Easing.linear }),
      Animated.timing(shakeAnim, { toValue: 8,  duration: 57, useNativeDriver: Platform.OS !== 'web', easing: Easing.linear }),
      Animated.timing(shakeAnim, { toValue: -6, duration: 57, useNativeDriver: Platform.OS !== 'web', easing: Easing.linear }),
      Animated.timing(shakeAnim, { toValue: 6,  duration: 57, useNativeDriver: Platform.OS !== 'web', easing: Easing.linear }),
      Animated.timing(shakeAnim, { toValue: -4, duration: 57, useNativeDriver: Platform.OS !== 'web', easing: Easing.linear }),
      Animated.timing(shakeAnim, { toValue: 4,  duration: 57, useNativeDriver: Platform.OS !== 'web', easing: Easing.linear }),
      Animated.timing(shakeAnim, { toValue: 0,  duration: 57, useNativeDriver: Platform.OS !== 'web', easing: Easing.linear }),
    ]).start(() => setOtp(''));
  }, [shakeAnim]);

  const handleSendOtp = async () => {
    setLoading(true);
    setError(null);
    try {
      await sendOtpEmail(email.trim().toLowerCase());
      setPhase('otp');
      startResendTimer();
    } catch {
      setError(t('forgotPinOtp.errorEmailCheck'));
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    setLoading(true);
    setError(null);
    try {
      await sendOtpEmail(email.trim().toLowerCase());
      setOtp('');
      startResendTimer();
      showToast(t('forgotPinOtp.resentSuccess'), 'success');
    } catch {
      setError(t('errors.genericError'));
    } finally {
      setLoading(false);
    }
  };

  const handleVerify = async () => {
    if (!isOtpComplete || loading) return;
    setLoading(true);
    setError(null);
    try {
      await verifyOtp(email.trim().toLowerCase(), otp);
      transitionRef.current?.animateOut(() => {
        router.replace({
          pathname: '/(auth)/forgot-pin-reset',
          params: { email: email.trim().toLowerCase(), otp },
        });
      });
    } catch (e: any) {
      const code = String(e?.code ?? '');
      if (code.endsWith('deadline-exceeded')) {
        setError(t('forgotPinOtp.errorExpired'));
      } else if (code.endsWith('resource-exhausted')) {
        setError(t('forgotPinOtp.errorTooMany'));
      } else {
        setError(t('forgotPinOtp.errorWrong'));
        triggerShake();
      }
    } finally {
      setLoading(false);
    }
  };

  const handleBack = () => {
    if (phase === 'otp') {
      setPhase('email');
      setOtp('');
      setError(null);
      if (timerRef.current) clearInterval(timerRef.current);
      return;
    }
    transitionRef.current?.animateOut(() => goBack('/(auth)/login'));
  };

  return (
    <ScreenTransition ref={transitionRef}>
      <SafeAreaView style={styles.safe}>
        <ScreenBackground>
          <AppHeader onBack={handleBack} />
          <KeyboardAvoidingView
            style={styles.kav}
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          >
            <ScrollView
        style={scrollFadeMask(0, 0)}
              contentContainerStyle={styles.scroll}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {/* Icon */}
              <View style={[styles.iconCircle, { backgroundColor: tk.soft }]}>
                <AppIcon
                  name={phase === 'otp' ? 'mail-open-outline' : 'lock-closed-outline'}
                  size={28}
                  color={tk.accent}
                />
              </View>

              {/* Title */}
              <Text style={[styles.title, { color: colors.textPrimary }]}>
                {phase === 'otp' ? t('forgotPinOtp.title') : t('loginEmail.forgotDialog.title')}
              </Text>

              {phase === 'email' ? (
                <>
                  <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                    {t('forgotPinOtp.stepsIntro')}
                  </Text>

                  <View style={styles.inputGroup}>
                    <AuthField
                      label={t('forgotPinOtp.emailLabel')}
                      icon="mail-outline"
                      focused={emailFocused}
                      error={!!error}
                      errorText={error ?? undefined}
                      placeholder={t('loginEmail.emailPlaceholder')}
                      keyboardType="email-address"
                      autoCapitalize="none"
                      autoCorrect={false}
                      value={email}
                      onChangeText={(v) => { setEmail(v); setError(null); }}
                      onFocus={() => setEmailFocused(true)}
                      onBlur={() => setEmailFocused(false)}
                      returnKeyType="send"
                      onSubmitEditing={isEmailValid ? handleSendOtp : undefined}
                    />
                  </View>

                  {/* Los tres pasos ocupan el hueco que antes era media pantalla en
                      blanco, y de paso quitan la duda de cuánto falta para volver. */}
                  <View style={styles.steps}>
                    {(['step1', 'step2', 'step3'] as const).map((k, i) => (
                      <View key={k} style={styles.step}>
                        <View style={[styles.stepNum, { backgroundColor: tk.soft }]}>
                          <Text style={[styles.stepNumText, { color: tk.accent }]}>{i + 1}</Text>
                        </View>
                        <Text style={[styles.stepText, { color: colors.textSecondary }]}>
                          {t(`forgotPinOtp.${k}`)}
                        </Text>
                      </View>
                    ))}
                  </View>
                </>
              ) : (
                <>
                  {/* Email display */}
                  <View style={styles.subtitleWrap}>
                    <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                      {t('forgotPinOtp.subtitle')}{' '}
                      <Text
                        style={{ color: accentInk(colors, 'primary', colors.background), fontFamily: Fonts.semiBold }}
                        numberOfLines={1}
                        ellipsizeMode="middle"
                      >
                        {email}
                      </Text>
                    </Text>
                  </View>

                  {/* OTP input with shake */}
                  <Animated.View
                    style={[styles.otpContainer, { transform: [{ translateX: shakeAnim }] }]}
                  >
                    <PinInput
                      value={otp}
                      onChange={(v) => { setOtp(v); setError(null); }}
                      error={!!error}
                      defaultVisible
                      length={OTP_LENGTH}
                    />
                  </Animated.View>

                  {/* Timer / Resend */}
                  <View style={styles.timerRow}>
                    {!canResend ? (
                      <Text style={[styles.timerText, { color: colors.textTertiary }]}>
                        {t('forgotPinOtp.timerExpires', { time: formatTimer(resendTimer) })}
                      </Text>
                    ) : (
                      <Animated.View style={[styles.resendRow, { opacity: resendOpacity }]}>
                        <Text style={[styles.timerText, { color: colors.textSecondary }]}>
                          {t('forgotPinOtp.resendPrompt')}{' '}
                        </Text>
                        <TouchableOpacity onPress={handleResend} activeOpacity={0.7} disabled={loading}>
                          <Text style={[styles.timerText, {
                            color: accentInk(colors, 'primary', colors.background),
                            fontFamily: Fonts.semiBold,
                            textDecorationLine: 'underline',
                          }]}>
                            {t('forgotPinOtp.resendLink')}
                          </Text>
                        </TouchableOpacity>
                      </Animated.View>
                    )}
                  </View>

                  {error && (
                    <Text style={[styles.errorCenter, { color: colors.error }]}>{error}</Text>
                  )}
                </>
              )}
            </ScrollView>

            {/* Fixed bottom button */}
            <View style={styles.footer}>
              <TouchableOpacity
                style={[styles.btn, {
                  backgroundColor: tk.ink,
                  opacity: ((phase === 'email' ? isEmailValid : isOtpComplete) && !loading) ? 1 : 0.4,
                }]}
                onPress={phase === 'email' ? handleSendOtp : handleVerify}
                activeOpacity={0.85}
                disabled={(phase === 'email' ? !isEmailValid : !isOtpComplete) || loading}
              >
                {loading
                  ? <ActivityIndicator color={tk.onInk} />
                  : <Text style={[styles.btnText, { color: tk.onInk }]}>
                      {phase === 'email'
                        ? t('forgotPinOtp.sendButton')
                        : t('forgotPinOtp.verifyButton')}
                    </Text>
                }
              </TouchableOpacity>

              <TouchableOpacity style={styles.backBtn} onPress={handleBack} activeOpacity={0.7}>
                <Text style={[styles.backText, { color: colors.textPrimary }]}>
                  {t('forgotPinOtp.backToLogin')}
                </Text>
              </TouchableOpacity>
            </View>
          </KeyboardAvoidingView>
        </ScreenBackground>
      </SafeAreaView>
    </ScreenTransition>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  kav: { flex: 1 },
  scroll: {
    flexGrow: 1,
    paddingHorizontal: 24,
    paddingTop: 8,
    paddingBottom: 16,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
  },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 24,
    marginBottom: 20,
  },
  title: {
    fontSize: 26,
    lineHeight: 32,
    fontFamily: Fonts.bold,
    letterSpacing: -0.3,
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: Fonts.medium,
  },
  subtitleWrap: {
    paddingHorizontal: 8,
    marginBottom: 4,
  },
  inputGroup: {
    width: '100%',
    marginTop: 26,
  },
  steps: { marginTop: 22, gap: 14 },
  step: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  stepNum: {
    width: 24, height: 24, borderRadius: 12,
    alignItems: 'center', justifyContent: 'center', marginTop: 1,
  },
  stepNumText: { fontSize: 12, fontFamily: Fonts.extraBold },
  stepText: { flex: 1, fontSize: 13.5, lineHeight: 19, fontFamily: Fonts.regular },
  backBtn: { alignItems: 'center', paddingVertical: 12, marginTop: 2 },
  backText: { fontSize: 14, fontFamily: Fonts.semiBold, textDecorationLine: 'underline' },
  inputLabel: {
    fontSize: 14,
    fontFamily: Fonts.semiBold,
  },
  inputWrapper: {
    position: 'relative',
    justifyContent: 'center',
  },
  inputIcon: {
    position: 'absolute',
    left: 14,
    zIndex: 1,
  },
  input: {
    height: 52,
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingLeft: 44,
    fontSize: 16,
    fontFamily: Fonts.regular,
  },
  otpContainer: {
    marginTop: 36,
    alignSelf: 'stretch',
  },
  timerRow: {
    marginTop: 20,
    minHeight: 24,
    alignItems: 'center',
  },
  resendRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  timerText: {
    fontSize: 13,
    fontFamily: Fonts.medium,
  },
  errorText: {
    fontSize: 13,
    fontFamily: Fonts.medium,
    marginTop: 4,
  },
  errorCenter: {
    fontSize: 13,
    fontFamily: Fonts.medium,
    textAlign: 'center',
    marginTop: 12,
  },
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
  btnText: {
    fontSize: 17,
    fontFamily: Fonts.bold,
  },
});
