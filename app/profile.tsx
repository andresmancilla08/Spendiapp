import { type ReactNode } from 'react';
import { scrollFadeMask } from '../components/ScrollFadeEdges';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Pressable,
  Image,
  Modal,
  TextInput,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import AppIcon from '../components/AppIcon';
import { useState, useRef, useEffect } from 'react';
import { Animated } from 'react-native';
import { useAuthStore } from '../store/authStore';
import { useTheme } from '../context/ThemeContext';
import { accentInk, readableTint } from '../utils/contrast';
import { signOut, updateDisplayName, changePin, deleteMyAccount, reauthMethod } from '../hooks/useAuth';
import { ThemeMode } from '../context/ThemeContext';
import { useTranslation } from 'react-i18next';
import { LANGUAGES, changeLanguage } from '../config/i18n';
import AppHeader from '../components/AppHeader';
import AppButton from '../components/AppButton';
import BottomSheet from '../components/BottomSheet';
import PinInput from '../components/PinInput';
import { GroupHeader, RowDivider, SettingsCard, SettingsRow } from '../components/SettingsList';
import { router } from 'expo-router';
import { goBack } from '../utils/nav';
import { avatarUrl } from '../utils/avatarUrl';
import { isPinComplete } from '../constants/pin';
import AppDialog, { DialogType } from '../components/AppDialog';
import ScreenBackground from '../components/ScreenBackground';
import ScreenTransition, { ScreenTransitionRef } from '../components/ScreenTransition';
import { Fonts } from '../config/fonts';
import { getUserProfile, updateUserDisplayName } from '../hooks/useUserProfile';
import { useFriends } from '../hooks/useFriends';
import { useCards } from '../hooks/useCards';
import { usePushNotifications, disablePushOnThisDevice, type PushStatus } from '../hooks/usePushNotifications';
import { buildUserExport, downloadJson } from '../utils/exportUserData';
import * as Clipboard from 'expo-clipboard';
import { useToast } from '../context/ToastContext';
import { useFlags } from '../context/FeatureFlagsContext';
import appConfig from '../app.json';

const IS_WEB = Platform.OS === 'web';

// ── Modal cambiar PIN (3 pasos) ─────────────────────────────────────────────
type PinStep = 'current' | 'new' | 'confirm';

interface ChangePinModalProps {
  visible: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

function ChangePinModal({ visible, onClose, onSuccess }: ChangePinModalProps) {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const [step, setStep] = useState<PinStep>('current');
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const stepTitles: Record<PinStep, string> = {
    current: t('profile.changePin.current'),
    new: t('profile.changePin.new'),
    confirm: t('profile.changePin.confirm'),
  };

  const handleReset = () => {
    setStep('current');
    setCurrentPin('');
    setNewPin('');
    setConfirmPin('');
    setError('');
    setLoading(false);
  };

  const handleClose = () => {
    handleReset();
    onClose();
  };

  const handleNext = async (value: string) => {
    setError('');

    if (!isPinComplete(value)) {
      setError(t('profile.changePin.minLength'));
      return;
    }

    if (step === 'current') {
      setCurrentPin(value);
      setStep('new');
      return;
    }

    if (step === 'new') {
      setNewPin(value);
      setStep('confirm');
      return;
    }

    // step === 'confirm'
    if (value !== newPin) {
      setError(t('profile.changePin.mismatch'));
      setConfirmPin('');
      return;
    }

    setLoading(true);
    try {
      await changePin(currentPin, newPin);
      handleReset();
      onClose();
      onSuccess();
    } catch (e: any) {
      if (e.code === 'auth/wrong-password' || e.code === 'auth/invalid-credential') {
        setError(t('profile.changePin.wrongCurrent'));
        setStep('current');
        setCurrentPin('');
        setNewPin('');
        setConfirmPin('');
      } else {
        setError(t('profile.changePin.genericError'));
      }
    } finally {
      setLoading(false);
    }
  };

  const activeValue = step === 'current' ? currentPin : step === 'new' ? newPin : confirmPin;
  const setActiveValue = step === 'current' ? setCurrentPin : step === 'new' ? setNewPin : setConfirmPin;

  return (
    <Modal visible={visible} transparent animationType="slide" onShow={handleReset}>
      <KeyboardAvoidingView
        style={[styles.modalOverlay, { backgroundColor: colors.overlay }]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={[styles.modalCard, { backgroundColor: colors.surface }]}>
          <View style={styles.stepRow}>
            {(['current', 'new', 'confirm'] as PinStep[]).map((s) => (
              <View
                key={s}
                style={[styles.stepDot, { backgroundColor: s === step ? colors.primary : colors.border }]}
              />
            ))}
          </View>

          <Text style={[styles.modalTitle, { color: colors.textPrimary }]}>{stepTitles[step]}</Text>

          <TextInput
            key={step}
            style={[styles.modalInput, { color: colors.textPrimary, borderColor: error ? colors.error : colors.border, backgroundColor: colors.backgroundSecondary }]}
            placeholder="••••"
            placeholderTextColor={colors.textTertiary}
            value={activeValue}
            onChangeText={setActiveValue}
            secureTextEntry
            keyboardType="numeric"
            maxLength={8}
            autoFocus
          />

          {error ? (
            <Text style={[styles.errorText, { color: colors.error }]}>{error}</Text>
          ) : null}

          <View style={styles.modalButtons}>
            <TouchableOpacity
              style={[styles.modalBtn, { backgroundColor: colors.surface, borderColor: colors.primary, borderWidth: 1.5 }]}
              onPress={handleClose}
              activeOpacity={0.8}
            >
              <Text style={[styles.modalBtnText, { color: accentInk(colors, 'primary', colors.surface) }]}>{t('common.cancel')}</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.modalBtn, { backgroundColor: colors.primary }]}
              onPress={() => handleNext(activeValue)}
              activeOpacity={0.8}
              disabled={loading}
            >
              {loading
                ? <ActivityIndicator size="small" color={colors.onPrimary} />
                : <Text style={[styles.modalBtnText, { color: colors.onPrimary }]}>
                    {step === 'confirm' ? t('common.save') : t('common.next')}
                  </Text>
              }
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// ── Modal selector de idioma (overlay fade + sheet spring) ─────────────────
function LangModal({ visible, onClose, colors, i18n, t }: {
  visible: boolean; onClose: () => void;
  colors: any; i18n: any; t: any;
}) {
  const translateY = useRef(new Animated.Value(400)).current;
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      translateY.setValue(400);
      opacity.setValue(0);
      Animated.parallel([
        Animated.timing(opacity, { toValue: 1, duration: 250, useNativeDriver: Platform.OS !== 'web' }),
        Animated.spring(translateY, { toValue: 0, damping: 20, stiffness: 200, useNativeDriver: Platform.OS !== 'web' }),
      ]).start();
    } else {
      Animated.parallel([
        Animated.timing(opacity, { toValue: 0, duration: 200, useNativeDriver: Platform.OS !== 'web' }),
        Animated.timing(translateY, { toValue: 400, duration: 200, useNativeDriver: Platform.OS !== 'web' }),
      ]).start();
    }
  }, [visible]);

  return (
    <Modal visible={visible} transparent animationType="none">
      <Animated.View style={[styles.langOverlay, { opacity, backgroundColor: colors.overlay }]}>
        <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={onClose} />
        <Animated.View style={[styles.langSheet, { backgroundColor: colors.surface, transform: [{ translateY }] }]}>
          <View style={[styles.langHandle, { backgroundColor: colors.border }]} />
          <View style={[styles.langIconWrap, { backgroundColor: colors.primaryLight }]}>
            <AppIcon name="language" size={28} color={colors.primary} />
          </View>
          <Text style={[styles.langTitle, { color: colors.textPrimary }]}>{t('profile.language.title')}</Text>
          <Text style={[styles.langSubtitle, { color: colors.textSecondary }]}>{t('profile.language.subtitle')}</Text>
          <View style={styles.langOptions}>
            {LANGUAGES.map((lang) => {
              const isSelected = i18n.language === lang.code;
              return (
                <TouchableOpacity
                  key={lang.code}
                  style={[styles.langOption, { borderColor: isSelected ? colors.primary : colors.border }, isSelected && { backgroundColor: colors.primaryLight }]}
                  onPress={() => { changeLanguage(lang.code); onClose(); }}
                  activeOpacity={0.8}
                >
                  <Text style={styles.langFlag}>{lang.flag}</Text>
                  <Text style={[styles.langName, { color: isSelected ? colors.primary : colors.textPrimary }]}>{lang.label}</Text>
                  {isSelected && <AppIcon name="checkmark-circle" size={20} color={colors.primary} />}
                </TouchableOpacity>
              );
            })}
          </View>
          <TouchableOpacity
            style={[styles.langCancelBtn, { backgroundColor: colors.surface, borderColor: colors.primary }]}
            onPress={onClose}
            activeOpacity={0.8}
          >
            <Text style={[styles.langCancelText, { color: accentInk(colors, 'primary', colors.surface) }]}>{t('common.cancel')}</Text>
          </TouchableOpacity>
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}

// ── Estado de dialogs ───────────────────────────────────────────────────────
interface DialogState {
  visible: boolean;
  type: DialogType;
  title: string;
  description: string | ReactNode;
  primaryLabel: string;
  secondaryLabel?: string;
  onPrimary: () => void;
  onSecondary?: () => void;
}

const DIALOG_CLOSED: DialogState = {
  visible: false, type: 'info', title: '', description: '',
  primaryLabel: 'OK', onPrimary: () => {},
};

// ── Hoja: Apariencia (tema + paleta) ────────────────────────────────────────
function AppearanceSheet({ visible, onClose, paletteLabel }: { visible: boolean; onClose: () => void; paletteLabel: string }) {
  const { colors, themeMode, setThemeMode, isDark } = useTheme();
  const { t } = useTranslation();
  const modes: ThemeMode[] = ['system', 'light', 'dark'];
  const onInk = isDark ? colors.background : '#FFFFFF';
  return (
    <BottomSheet visible={visible} onClose={onClose} title={t('profile.appearance.title')}>
      <Text style={[styles.sheetLabel, { color: colors.textSecondary }]}>{t('profile.appearance.theme')}</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel={t('profile.appearance.theme')}
        style={[styles.seg, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border }]}>
        {modes.map((m) => {
          const on = themeMode === m;
          return (
            <Pressable
              key={m}
              onPress={() => setThemeMode(m)}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              style={[styles.segBtn, on && { backgroundColor: colors.textPrimary }]}
            >
              <Text style={[styles.segText, { color: on ? onInk : readableTint(colors.textSecondary, colors.surfaceSecondary) }]}>{t(`profile.theme.${m}`)}</Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={[styles.sheetLabel, { color: colors.textSecondary }]}>{t('profile.appearance.palette')}</Text>
      <SettingsCard>
        <SettingsRow
          icon="color-palette-outline"
          label={paletteLabel}
          value={t('profile.appearance.paletteHint')}
          onPress={() => { onClose(); router.push('/personalization'); }}
        />
      </SettingsCard>
      <AppButton label={t('profile.appearance.done')} onPress={onClose} style={{ marginTop: 8 }} />
    </BottomSheet>
  );
}

// ── Hoja: Privacidad y términos ─────────────────────────────────────────────
function LegalSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const go = (path: '/privacy' | '/terms') => { onClose(); router.push(path); };
  return (
    <BottomSheet visible={visible} onClose={onClose} title={t('profile.legal.title')}>
      <SettingsCard>
        <SettingsRow icon="shield-checkmark-outline" label={t('profile.legal.privacy')} onPress={() => go('/privacy')} />
        <RowDivider />
        <SettingsRow icon="document-text-outline" label={t('profile.legal.terms')} onPress={() => go('/terms')} />
      </SettingsCard>
    </BottomSheet>
  );
}

// ── Hoja: Descargar mis datos (solo web) ────────────────────────────────────
function DownloadSheet({ visible, onClose, uid }: { visible: boolean; onClose: () => void; uid: string }) {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);

  const handle = async () => {
    setBusy(true);
    try {
      const data = await buildUserExport(uid, appConfig.expo.version);
      const day = new Date().toISOString().slice(0, 10);
      downloadJson(data, `spendia-datos-${day}.json`);
      showToast(t('profile.download.ready'), 'success');
      onClose();
    } catch {
      showToast(t('profile.download.error'), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} dismissable={!busy} title={t('profile.download.title')} description={t('profile.download.desc')}>
      <AppButton label={t('profile.download.cta')} icon="download-outline" onPress={handle} loading={busy} style={{ marginTop: 8 }} />
      <AppButton label={t('common.cancel')} variant="secondary" onPress={onClose} disabled={busy} />
    </BottomSheet>
  );
}

// ── Hoja: Borrar mi cuenta ──────────────────────────────────────────────────
function DeleteAccountSheet({ visible, onClose, onDownload, uid }: {
  visible: boolean; onClose: () => void; onDownload?: () => void; uid: string;
}) {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const { showToast } = useToast();
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const method = reauthMethod();
  const ready = method === 'google' || (method === 'pin' && isPinComplete(pin));

  useEffect(() => { if (visible) { setPin(''); setError(''); setBusy(false); } }, [visible]);

  // Sin await antes de `deleteMyAccount`: con Google abre un popup, y el
  // navegador lo bloquea si se pierde el gesto del toque.
  const handle = () => {
    if (!ready || busy) return;
    setBusy(true);
    setError('');
    deleteMyAccount(method === 'pin' ? pin : undefined)
      .then(async () => {
        await disablePushOnThisDevice(uid).catch(() => {});
        await signOut().catch(() => {});
        onClose();
        router.replace('/(auth)/login' as never);
        showToast(t('profile.delete.done'), 'success');
      })
      .catch((e: { code?: string }) => {
        setBusy(false);
        const code = e?.code ?? '';
        if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
          setPin('');
          setError(t('profile.delete.wrongPin'));
        } else if (code === 'auth/too-many-requests') {
          setError(t('profile.delete.tooMany'));
        } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
          // El usuario cerró el popup de Google: no es un error.
        } else {
          setError(t('profile.delete.error'));
        }
      });
  };

  const items = [t('profile.delete.item1'), t('profile.delete.item2'), t('profile.delete.item3')];
  const errInk = readableTint(colors.error, colors.surface);

  return (
    <BottomSheet visible={visible} onClose={onClose} dismissable={!busy} title={t('profile.delete.title')} description={t('profile.delete.desc')}>
      <View style={[styles.warnList, { backgroundColor: colors.errorLight }]}>
        {items.map((it) => (
          <View key={it} style={styles.warnItem}>
            <AppIcon name="close" size={16} color={readableTint(colors.error, colors.errorLight)} />
            <Text style={[styles.warnText, { color: colors.textPrimary }]}>{it}</Text>
          </View>
        ))}
      </View>
      {onDownload ? (
        <AppButton label={t('profile.delete.downloadFirst')} icon="download-outline" variant="ghost" onPress={onDownload} disabled={busy} />
      ) : null}

      {method === 'pin' && (
        <>
          <Text style={[styles.pinLabel, { color: colors.textPrimary }]}>{t('profile.delete.pinLabel')}</Text>
          <PinInput value={pin} onChange={(v) => { setPin(v); if (error) setError(''); }} error={!!error} grouped />
        </>
      )}
      {method === 'google' && (
        <Text style={[styles.pinHint, { color: colors.textSecondary }]}>{t('profile.delete.googleHint')}</Text>
      )}
      {method === 'none' && (
        <Text style={[styles.pinHint, { color: colors.textSecondary }]}>{t('profile.delete.noMethod')}</Text>
      )}
      {error ? <Text accessibilityLiveRegion="polite" style={[styles.pinError, { color: errInk }]}>{error}</Text> : null}

      <AppButton label={t('profile.delete.confirm')} variant="danger" onPress={handle} disabled={!ready} loading={busy} style={{ marginTop: 6 }} />
      <AppButton label={t('common.cancel')} variant="secondary" onPress={onClose} disabled={busy} />
    </BottomSheet>
  );
}

const PUSH_LABEL: Record<PushStatus, string> = {
  checking: '',
  unavailable: 'notifSettings.short.unavailable',
  'needs-install': 'notifSettings.short.install',
  unsupported: 'notifSettings.short.unsupported',
  denied: 'notifSettings.short.denied',
  ready: 'notifSettings.short.ready',
  enabled: 'notifSettings.short.enabled',
};

// ── Pantalla principal ──────────────────────────────────────────────────────
export default function ProfileScreen() {
  const { user, setUser } = useAuthStore();
  const uid = user?.uid ?? '';
  const { incomingRequests, acceptedFriends, loading: friendsLoading } = useFriends(uid);
  const { cards, loading: cardsLoading } = useCards(uid);
  const push = usePushNotifications(uid);
  const { colors, themeMode, isDark, paletteId, customPalettes } = useTheme();
  const { t, i18n } = useTranslation();
  const { showToast } = useToast();
  const { flags } = useFlags();

  // Una paleta propia no tiene clave de traducción: su nombre lo puso el usuario.
  // Sin esto, aquí salía el id crudo — «profile.palette.custom_1788476033485».
  //
  // El `?? t('profile.palette.custom')` del final es la red: un id `custom_*`
  // que ya no está en la lista (borrado desde otro dispositivo, o la lista
  // remota todavía sin llegar) NO puede acabar pintando la clave i18n en la
  // fila. `t()` devuelve la clave tal cual cuando no existe.
  const paletteLabel = customPalettes.find((c) => c.id === paletteId)?.name
    ?? (paletteId.startsWith('custom_')
      ? t('profile.palette.custom')
      : t(`profile.palette.${paletteId}`));

  const [nameInput, setNameInput] = useState('');
  const [nameInputError, setNameInputError] = useState('');
  const [editNameVisible, setEditNameVisible] = useState(false);
  const [editNameLoading, setEditNameLoading] = useState(false);
  const [changePinVisible, setChangePinVisible] = useState(false);
  const [langVisible, setLangVisible] = useState(false);
  const [sheet, setSheet] = useState<'look' | 'legal' | 'download' | 'delete' | null>(null);
  const [dialog, setDialog] = useState<DialogState>(DIALOG_CLOSED);
  const [userName, setUserName] = useState<string>('');
  const [fullName, setFullName] = useState<string>('');

  useEffect(() => {
    if (!user?.uid) return;
    let cancelled = false;
    getUserProfile(user.uid)
      .then((profile) => {
        if (!cancelled && profile) {
          setUserName(profile.userName);
          setFullName(profile.fullName ?? '');
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [user?.uid]);

  const closeDialog = () => setDialog((d) => ({ ...d, visible: false }));

  const showSuccess = (title: string, description: string | ReactNode) =>
    setDialog({ visible: true, type: 'success', title, description, primaryLabel: t('common.great'), onPrimary: closeDialog });

  const profileDisplayName = fullName || user?.displayName || t('profile.defaultName');
  const photoUrl = user?.photoURL;
  const method = reauthMethod();

  const themeLabels: Record<ThemeMode, string> = {
    system: t('profile.theme.system'),
    light: t('profile.theme.light'),
    dark: t('profile.theme.dark'),
  };

  const currentLang = LANGUAGES.find((l) => l.code === i18n.language) ?? LANGUAGES[0];

  const openEditName = () => {
    setNameInput(fullName || user?.displayName || '');
    setNameInputError('');
    setEditNameVisible(true);
  };

  const handleSaveName = async () => {
    const trimmed = nameInput.trim();
    if (!trimmed) {
      setNameInputError(t('profile.editName.error.empty.title'));
      return;
    }
    setNameInputError('');
    setEditNameLoading(true);
    try {
      await updateDisplayName(trimmed);
      if (user) await updateUserDisplayName(user.uid, trimmed);
      if (user) setUser({ ...user, displayName: trimmed });
      setFullName(trimmed);
      setEditNameVisible(false);
      showSuccess(t('profile.editName.success.title'), t('profile.editName.success.desc'));
    } catch {
      setNameInputError(t('profile.editName.error.generic.desc'));
    } finally {
      setEditNameLoading(false);
    }
  };

  const handleSignOut = () => {
    setDialog({
      visible: true,
      type: 'warning',
      title: t('profile.signOut.title'),
      description: (
        <Text style={{ fontSize: 15, lineHeight: 22, textAlign: 'center', color: colors.textSecondary }}>
          {t('profile.signOut.descPart1')}
          <Text style={{ fontFamily: Fonts.bold, color: colors.textPrimary }}>{t('profile.signOut.descBold')}</Text>
          {t('profile.signOut.descPart2')}
        </Text>
      ),
      primaryLabel: t('profile.signOut.confirm'),
      secondaryLabel: t('common.cancel'),
      onPrimary: () => {
        closeDialog();
        // Este dispositivo deja de recibir avisos de una cuenta que ya no está abierta
        // en él. Sin red eso no termina nunca: a los 3 s se cierra la sesión igual.
        Promise.race([
          disablePushOnThisDevice(uid).catch(() => {}),
          new Promise((r) => setTimeout(r, 3000)),
        ]).finally(() => signOut());
      },
      onSecondary: closeDialog,
    });
  };

  const transitionRef = useRef<ScreenTransitionRef>(null);

  if (!user) return null;

  const handleBack = () => {
    if (transitionRef.current) {
      transitionRef.current.animateOut(() => goBack());
    } else {
      goBack();
    }
  };

  // Shadow dinámico para el hero card (no puede ir en StyleSheet por dep isDark)
  const heroCardShadow = Platform.OS === 'web'
    ? ({
        boxShadow: isDark
          ? `0 4px 24px -6px ${colors.primary}30`
          : `0 4px 18px -4px rgba(0,0,0,0.09)`,
      } as any)
    : {
        shadowColor: colors.primary,
        shadowOpacity: isDark ? 0.14 : 0.07,
        shadowRadius: 16,
        shadowOffset: { width: 0, height: 4 },
        elevation: 3,
      };

  const chipInk = accentInk(colors, 'primary', colors.primaryLight);
  // Ninguna cifra antes de tenerla: con la lista aún vacía decía «0 tarjetas».
  const friendsValue = friendsLoading ? '' : [
    t('profile.space.friendsCount', { count: acceptedFriends.length }),
    incomingRequests.length ? t('profile.space.requestsCount', { count: incomingRequests.length }) : '',
  ].filter(Boolean).join(' · ');
  const pushLabel = PUSH_LABEL[push.status] ? t(PUSH_LABEL[push.status]) : '';

  return (
    <ScreenTransition ref={transitionRef}>
    <SafeAreaView style={styles.safeArea}>
      <ScreenBackground>
      <AppHeader showBack onBack={handleBack} />

      <ScrollView
        style={scrollFadeMask(0, 0)} contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>

        {/* ── Hero card de perfil ─────────────────────────────────────── */}
        <View
          accessibilityLabel={t('profile.heroLabel')}
          style={[
            styles.profileCard,
            { backgroundColor: colors.surface, borderColor: colors.primary + '20' },
            heroCardShadow,
          ]}
        >
          {/* Gradiente de fondo — corner approach (seguro con overflow:hidden) */}
          <LinearGradient
            colors={[colors.primary + (isDark ? '28' : '1C'), colors.tertiary + (isDark ? '12' : '08'), 'transparent']}
            start={{ x: 1, y: 0 }}
            end={{ x: 0, y: 1 }}
            style={StyleSheet.absoluteFill}
          />

          <View style={styles.profileTopRow}>
            <View style={styles.avatarSection}>
              {/* Halo blob — sin blur, solo tinte circular (evita bug overflow:hidden en web) */}
              <View style={[styles.avatarHalo, { backgroundColor: colors.primary + (isDark ? '18' : '0C') }]} />
              <View style={[styles.avatarRing, { borderColor: colors.primary + '55', backgroundColor: colors.surface }]}>
                {photoUrl ? (
                  <Image source={{ uri: avatarUrl(photoUrl, 60) }} style={styles.avatar} />
                ) : (
                  <View style={[styles.avatarFallback, { backgroundColor: colors.primaryLight }]}>
                    <AppIcon name="person" size={30} color={colors.primary} />
                  </View>
                )}
              </View>
            </View>

            <View style={styles.profileMeta}>
              <Text style={[styles.profileName, { color: colors.textPrimary, fontFamily: Fonts.bold }]} numberOfLines={1} ellipsizeMode="tail">
                {profileDisplayName}
              </Text>
              {user?.email ? (
                <Text style={[styles.profileEmail, { color: colors.textSecondary }]} numberOfLines={1} ellipsizeMode="tail">
                  {user.email}
                </Text>
              ) : null}
            </View>

            <Pressable
              onPress={openEditName}
              accessibilityRole="button"
              accessibilityLabel={t('profile.editName.label')}
              style={({ pressed }) => [styles.editBtn, pressed && { backgroundColor: colors.surfaceSecondary }]}
            >
              <AppIcon name="pencil-outline" size={18} color={chipInk} />
            </Pressable>
          </View>

          <View style={styles.profileChipsRow}>
            {userName ? (
              <TouchableOpacity
                style={[styles.userNameChip, { backgroundColor: colors.primaryLight, borderColor: colors.primary + '50' }]}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={t('profile.copyUserName', { userName })}
                onPress={async () => {
                  await Clipboard.setStringAsync(userName);
                  showToast(t('profile.userNameCopied'), 'success');
                }}
              >
                <Text style={[styles.userNameChipAt, { color: chipInk }]}>@</Text>
                <Text style={[styles.userNameChipText, { color: chipInk }]}>{userName}</Text>
                <AppIcon name="copy-outline" size={12} color={chipInk} style={{ marginLeft: 4 }} />
              </TouchableOpacity>
            ) : null}
            <View style={[styles.providerBadge, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <AppIcon name={method === 'google' ? 'logo-google' : 'mail-outline'} size={12} color={colors.textSecondary} />
              <Text style={[styles.providerText, { color: colors.textSecondary }]}>
                {method === 'google' ? t('profile.providerGoogle') : t('profile.providerEmail')}
              </Text>
            </View>
          </View>
        </View>

        {/* ── TU ESPACIO ─────────────────────────────────────────────── */}
        {(flags.cardsEnabled || flags.friendsEnabled) && (
          <>
            <GroupHeader label={t('profile.sections.space')} />
            <SettingsCard>
              {flags.cardsEnabled && (
                <SettingsRow
                  icon="card-outline"
                  label={t('profile.cards.label')}
                  value={cardsLoading ? '' : t('profile.space.cardsCount', { count: cards.length })}
                  onPress={() => router.push('/cards')}
                />
              )}
              {flags.cardsEnabled && flags.friendsEnabled && <RowDivider />}
              {flags.friendsEnabled && (
                <SettingsRow
                  icon="people-outline"
                  label={t('profile.friends.label')}
                  value={friendsValue}
                  badge={incomingRequests.length || undefined}
                  onPress={() => router.push('/friends')}
                />
              )}
            </SettingsCard>
          </>
        )}

        {/* ── PREFERENCIAS ───────────────────────────────────────────── */}
        <GroupHeader label={t('profile.sections.preferences')} />
        <SettingsCard>
          <SettingsRow
            icon="notifications-outline"
            label={t('profile.notif.label')}
            value={pushLabel}
            onPress={() => router.push('/notification-settings')}
          />
          <RowDivider />
          <SettingsRow
            icon="color-palette-outline"
            label={t('profile.appearance.label')}
            value={`${themeLabels[themeMode]} · ${paletteLabel}`}
            onPress={() => setSheet('look')}
          />
          <RowDivider />
          <SettingsRow
            icon="language-outline"
            label={t('profile.language.label')}
            value={`${currentLang.flag} ${t(`profile.language.names.${currentLang.code}`)}`}
            onPress={() => setLangVisible(true)}
          />
        </SettingsCard>

        {/* ── SEGURIDAD Y DATOS ──────────────────────────────────────── */}
        <GroupHeader label={t('profile.sections.security')} />
        <SettingsCard>
          {method === 'pin' && (
            <>
              <SettingsRow icon="lock-closed-outline" label={t('profile.changePin.label')} onPress={() => setChangePinVisible(true)} />
              <RowDivider />
            </>
          )}
          {IS_WEB && (
            <>
              <SettingsRow
                icon="download-outline"
                label={t('profile.download.label')}
                value={t('profile.download.value')}
                onPress={() => setSheet('download')}
              />
              <RowDivider />
            </>
          )}
          <SettingsRow icon="shield-checkmark-outline" label={t('profile.legal.label')} onPress={() => setSheet('legal')} />
        </SettingsCard>

        {/* ── AYUDA ──────────────────────────────────────────────────── */}
        <GroupHeader label={t('profile.sections.help')} />
        <SettingsCard>
          <SettingsRow
            icon="help-circle-outline"
            label={t('profile.faq.label')}
            value={t('profile.faq.value')}
            onPress={() => router.push('/support')}
          />
        </SettingsCard>

        {/* ── Cuenta: cerrar sesión y borrar ──────────────────────────── */}
        <View style={styles.accActions}>
          <AppButton label={t('profile.signOut.button')} icon="log-out-outline" variant="secondary" onPress={handleSignOut} />
          <Pressable
            onPress={() => setSheet('delete')}
            accessibilityRole="button"
            style={({ pressed }) => [styles.deleteBtn, pressed && { opacity: 0.7 }]}
          >
            <AppIcon name="trash-outline" size={16} color={readableTint(colors.error, colors.background)} />
            <Text style={[styles.deleteText, { color: readableTint(colors.error, colors.background) }]}>{t('profile.delete.button')}</Text>
          </Pressable>
        </View>

        <Text style={[styles.version, { color: colors.textTertiary }]}>{t('profile.version', { version: appConfig.expo.version })}</Text>
      </ScrollView>

      {/* Dialog: Editar nombre */}
      <AppDialog
        visible={editNameVisible}
        type="info"
        title={t('profile.editName.title')}
        primaryLabel={t('common.save')}
        secondaryLabel={t('common.cancel')}
        onPrimary={handleSaveName}
        onSecondary={() => setEditNameVisible(false)}
        loading={editNameLoading}
        inputValue={nameInput}
        onInputChange={setNameInput}
        inputPlaceholder={t('profile.editName.placeholder')}
        inputType="name"
        inputError={nameInputError}
      />

      {/* Modal: Cambiar PIN */}
      <ChangePinModal
        visible={changePinVisible}
        onClose={() => setChangePinVisible(false)}
        onSuccess={() => showSuccess(t('profile.changePin.success.title'), t('profile.changePin.success.desc'))}
      />

      {/* Modal: Selector de idioma */}
      <LangModal
        visible={langVisible}
        onClose={() => setLangVisible(false)}
        colors={colors}
        i18n={i18n}
        t={t}
      />

      <AppearanceSheet visible={sheet === 'look'} onClose={() => setSheet(null)} paletteLabel={paletteLabel} />
      <LegalSheet visible={sheet === 'legal'} onClose={() => setSheet(null)} />
      {IS_WEB && <DownloadSheet visible={sheet === 'download'} onClose={() => setSheet(null)} uid={uid} />}
      <DeleteAccountSheet
        visible={sheet === 'delete'}
        onClose={() => setSheet(null)}
        onDownload={IS_WEB ? () => setSheet('download') : undefined}
        uid={uid}
      />

      {/* Dialog global */}
      <AppDialog
        visible={dialog.visible}
        type={dialog.type}
        title={dialog.title}
        description={dialog.description}
        primaryLabel={dialog.primaryLabel}
        secondaryLabel={dialog.secondaryLabel}
        onPrimary={dialog.onPrimary}
        onSecondary={dialog.onSecondary}
      />
      </ScreenBackground>
    </SafeAreaView>
    </ScreenTransition>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  scroll: {
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 32,
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
  },

  // ── Profile hero card — horizontal compacto: avatar izq + identidad der ──
  profileCard: {
    borderRadius: 24,
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
    marginBottom: 2,
    padding: 16,
  },
  profileTopRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  avatarSection: { position: 'relative' },
  // Halo circular detrás del avatar: sin blur, solo color translúcido (seguro en overflow:hidden)
  avatarHalo: { position: 'absolute', top: -8, left: -8, width: 84, height: 84, borderRadius: 42 },
  avatarRing: { width: 68, height: 68, borderRadius: 34, borderWidth: 2.5, alignItems: 'center', justifyContent: 'center' },
  avatar: { width: 60, height: 60, borderRadius: 30 },
  avatarFallback: { width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center' },
  profileMeta: { flex: 1, minWidth: 0 },
  profileName: { fontSize: 19, includeFontPadding: false },
  profileEmail: { fontSize: 12.5, fontFamily: Fonts.regular, marginTop: 2 },
  editBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  profileChipsRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 14, flexWrap: 'wrap' },
  userNameChip: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, minHeight: 36, borderRadius: 20, borderWidth: 1 },
  userNameChipAt: { fontSize: 13, fontFamily: Fonts.bold },
  userNameChipText: { fontSize: 13, fontFamily: Fonts.semiBold },
  providerBadge: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, minHeight: 36, borderRadius: 20, borderWidth: 1 },
  providerText: { fontSize: 12, fontFamily: Fonts.semiBold },

  // ── Cerrar sesión / borrar cuenta ─────────────────────────────────────────
  accActions: { marginTop: 26, gap: 6 },
  deleteBtn: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 24 },
  deleteText: { fontSize: 14, fontFamily: Fonts.semiBold },

  // ── Versión ───────────────────────────────────────────────────────────────
  version: { textAlign: 'center', fontSize: 12, fontFamily: Fonts.regular, marginTop: 12 },

  // ── Hojas ─────────────────────────────────────────────────────────────────
  sheetLabel: { fontSize: 12, fontFamily: Fonts.bold, letterSpacing: 1.2, textTransform: 'uppercase', marginTop: 6 },
  seg: { flexDirection: 'row', gap: 4, padding: 4, borderRadius: 24, borderWidth: 1 },
  segBtn: { flex: 1, minHeight: 44, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  segText: { fontSize: 14, fontFamily: Fonts.semiBold },
  warnList: { borderRadius: 16, padding: 14, gap: 10, marginTop: 4 },
  warnItem: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  warnText: { flex: 1, fontSize: 13.5, lineHeight: 19, fontFamily: Fonts.medium },
  pinLabel: { fontSize: 14, fontFamily: Fonts.semiBold, textAlign: 'center', marginTop: 8 },
  pinHint: { fontSize: 13, lineHeight: 19, fontFamily: Fonts.regular, textAlign: 'center', marginTop: 8 },
  pinError: { fontSize: 13, fontFamily: Fonts.semiBold, textAlign: 'center' },

  // ── ChangePinModal ────────────────────────────────────────────────────────
  modalOverlay: { flex: 1, justifyContent: 'flex-end' },
  modalCard: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 24,
    paddingTop: 28,
    paddingBottom: 40,
    gap: 16,
  },
  modalTitle: { fontSize: 18, fontFamily: Fonts.bold, textAlign: 'center' },
  modalInput: {
    borderWidth: 1.5,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 20,
    letterSpacing: 8,
    textAlign: 'center',
    fontFamily: Fonts.regular,
  },
  modalButtons: { flexDirection: 'row', gap: 12 },
  modalBtn: {
    flex: 1,
    height: 52,
    borderRadius: 50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBtnText: { fontSize: 15, fontFamily: Fonts.semiBold },

  // ── LangModal ─────────────────────────────────────────────────────────────
  langOverlay: { flex: 1, justifyContent: 'flex-end' },
  langSheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: 24,
    paddingBottom: 40,
    alignItems: 'center',
    gap: 8,
  },
  langHandle: { width: 40, height: 4, borderRadius: 2, marginBottom: 8 },
  langIconWrap: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  langTitle: { fontSize: 18, fontFamily: Fonts.bold },
  langSubtitle: { fontSize: 13, fontFamily: Fonts.regular, textAlign: 'center', marginBottom: 8 },
  langOptions: { width: '100%', gap: 10, marginBottom: 8 },
  langOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    borderRadius: 16,
    borderWidth: 1.5,
  },
  langFlag: { fontSize: 24 },
  langName: { flex: 1, fontSize: 15, fontFamily: Fonts.semiBold },
  langCancelBtn: {
    width: '100%',
    paddingVertical: 16,
    borderRadius: 50,
    borderWidth: 1.5,
    alignItems: 'center',
    marginTop: 4,
  },
  langCancelText: { fontSize: 15, fontFamily: Fonts.semiBold },

  // ── PIN steps ─────────────────────────────────────────────────────────────
  stepRow: { flexDirection: 'row', justifyContent: 'center', gap: 8 },
  stepDot: { width: 8, height: 8, borderRadius: 4 },
  errorText: { fontSize: 13, fontFamily: Fonts.regular, textAlign: 'center', marginTop: -8 },
});
