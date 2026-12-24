/**
 * Avisos: los push de la PWA en este dispositivo.
 *
 * Una pantalla por estado de `usePushNotifications` (ver el hook):
 *   needs-install → cómo agregar Spendia al inicio del iPhone
 *   ready         → qué avisa y el botón que pide el permiso
 *   denied        → cómo reactivarlos desde Ajustes
 *   enabled       → qué avisos, a qué hora, No molestar y apagar este dispositivo
 *   unavailable / unsupported → explicación sin botón que no lleva a nada
 */
import { useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import AppHeader from '../components/AppHeader';
import AppButton from '../components/AppButton';
import AppIcon, { type AppIconName } from '../components/AppIcon';
import BottomSheet from '../components/BottomSheet';
import ScreenBackground from '../components/ScreenBackground';
import ScreenTransition, { ScreenTransitionRef } from '../components/ScreenTransition';
import { GroupHeader, RowDivider, RowIconChip, SettingsCard, SettingsRow, SwitchRow, type RowTone } from '../components/SettingsList';
import { scrollFadeMask } from '../components/ScrollFadeEdges';
import { useAuthStore } from '../store/authStore';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { usePushNotifications } from '../hooks/usePushNotifications';
import { markPushOptOut, clearPushOptOut } from '../utils/pushPrompt';
import { useNotifPrefs, type NotifToggleKey } from '../hooks/useNotifPrefs';
import { readableTint } from '../utils/contrast';
import { formatTime } from '../utils/dateLocale';
import { goBack } from '../utils/nav';
import { Fonts } from '../config/fonts';

const REMINDER_HOURS = [6, 7, 8, 9, 12, 18, 20];
const QUIET_FROM = [20, 21, 22, 23, 0];
const QUIET_TO = [5, 6, 7, 8, 9];

const TOGGLES: { key: NotifToggleKey; icon: AppIconName; tone?: RowTone }[] = [
  { key: 'cards', icon: 'card-outline', tone: 'warning' },
  { key: 'fixed', icon: 'repeat' },
  { key: 'budget', icon: 'pie-chart-outline', tone: 'warning' },
  { key: 'friends', icon: 'people-outline' },
  { key: 'goals', icon: 'flag-outline' },
  { key: 'weekly', icon: 'stats-chart-outline', tone: 'success' },
];

function hourLabel(h: number, lang: string): string {
  return formatTime(new Date(2000, 0, 1, h, 0), { hour: 'numeric', minute: '2-digit' }, lang);
}

export default function NotificationSettingsScreen() {
  const { user } = useAuthStore();
  const uid = user?.uid;
  const { colors } = useTheme();
  const { t, i18n } = useTranslation();
  const { showToast } = useToast();
  const push = usePushNotifications(uid);
  const { prefs, update } = useNotifPrefs(uid);
  const [sheet, setSheet] = useState<'hour' | 'quiet' | null>(null);
  const transitionRef = useRef<ScreenTransitionRef>(null);

  const device = push.isIOS ? t('notifSettings.device.iphone') : t('notifSettings.device.generic');
  const lang = i18n.language;
  const quietOn = prefs.quietStart !== prefs.quietEnd;

  const handleBack = () => {
    const back = () => goBack('/profile');
    if (transitionRef.current) transitionRef.current.animateOut(back);
    else back();
  };

  const save = (patch: Parameters<typeof update>[0]) =>
    update(patch).catch(() => showToast(t('notifSettings.saveError'), 'error'));

  // Sin `async` aquí: el permiso tiene que pedirse en el mismo tick del toque.
  const handleEnable = () => {
    push.enable()
      .then((s) => {
        if (s === 'enabled') {
          if (uid) clearPushOptOut(uid);
          save({ enabled: true });
          showToast(t('notifSettings.enabledToast'), 'success');
        }
      })
      .catch(() => showToast(t('notifSettings.enableError'), 'error'));
  };

  const handleDisable = () => {
    if (uid) markPushOptOut(uid);
    push.disable()
      .then(() => showToast(t('notifSettings.disabledToast', { device }), 'info'))
      .catch(() => showToast(t('notifSettings.saveError'), 'error'));
  };

  const handleTest = () => {
    push.sendTest(t('notifSettings.test.title'), t('notifSettings.test.body'))
      .catch(() => showToast(t('notifSettings.test.error'), 'error'));
  };

  let body: ReactNode;
  switch (push.status) {
    case 'checking':
      body = <ActivityIndicator style={{ marginTop: 80 }} color={colors.primary} accessibilityLabel={t('notifSettings.loading')} />;
      break;

    case 'unavailable':
      body = (
        <>
          <Hero icon="notifications-off-outline" tone="neutral" title={t('notifSettings.unavailable.title')} text={t('notifSettings.unavailable.text')} />
          <Actions><AppButton label={t('common.understood')} onPress={handleBack} /></Actions>
        </>
      );
      break;

    case 'unsupported':
      body = (
        <>
          <Hero icon="notifications-off-outline" tone="neutral" title={t('notifSettings.unsupported.title')} text={t('notifSettings.unsupported.text')} />
          <Note text={t('notifSettings.iosVersionNote')} />
          <Actions><AppButton label={t('common.understood')} onPress={handleBack} /></Actions>
        </>
      );
      break;

    case 'needs-install':
      body = (
        <>
          <Hero icon="notifications-outline" title={t('notifSettings.install.title')} text={t('notifSettings.install.text')} />
          <Steps
            label={t('notifSettings.install.stepsLabel')}
            steps={[
              {
                title: t('notifSettings.install.step1Title'),
                text: t('notifSettings.install.step1Text'),
                keys: [
                  { icon: 'share-outline', label: t('notifSettings.install.keyShare') },
                  { icon: 'add-square-outline', label: t('notifSettings.install.keyAdd') },
                ],
              },
              { title: t('notifSettings.install.step2Title'), text: t('notifSettings.install.step2Text') },
              { title: t('notifSettings.install.step3Title'), text: t('notifSettings.install.step3Text') },
            ]}
          />
          <Note text={t('notifSettings.iosVersionNote')} />
          <Actions><AppButton label={t('common.understood')} onPress={handleBack} /></Actions>
        </>
      );
      break;

    case 'denied':
      body = (
        <>
          <Hero icon="notifications-off-outline" tone="warning" title={t('notifSettings.denied.title')} text={t(push.isIOS ? 'notifSettings.denied.textIos' : 'notifSettings.denied.textWeb')} />
          <Steps
            steps={push.isIOS
              ? [
                { title: t('notifSettings.denied.ios1Title'), text: t('notifSettings.denied.ios1Text') },
                { title: t('notifSettings.denied.ios2Title'), text: t('notifSettings.denied.ios2Text') },
                { title: t('notifSettings.denied.ios3Title'), text: t('notifSettings.denied.ios3Text') },
              ]
              : [
                { title: t('notifSettings.denied.web1Title'), text: t('notifSettings.denied.web1Text') },
                { title: t('notifSettings.denied.web2Title'), text: t('notifSettings.denied.web2Text') },
              ]}
          />
          <Actions><AppButton label={t('common.understood')} onPress={handleBack} /></Actions>
        </>
      );
      break;

    case 'ready':
      body = (
        <>
          <Hero icon="notifications-outline" title={t('notifSettings.ready.title')} text={t('notifSettings.ready.text')} />
          <View style={styles.previewList} accessibilityLabel={t('notifSettings.ready.examples')}>
            <Preview icon="card-outline" tone="warning" title={t('notifSettings.ready.ex1Title')} text={t('notifSettings.ready.ex1Text')} />
            <Preview icon="pie-chart-outline" tone="warning" title={t('notifSettings.ready.ex2Title')} text={t('notifSettings.ready.ex2Text')} />
            <Preview icon="people-outline" title={t('notifSettings.ready.ex3Title')} text={t('notifSettings.ready.ex3Text')} />
          </View>
          <Actions>
            <AppButton label={t('notifSettings.ready.cta')} icon="notifications-outline" onPress={handleEnable} loading={push.busy} />
            <AppButton label={t('notifSettings.ready.later')} variant="ghost" onPress={handleBack} />
          </Actions>
        </>
      );
      break;

    case 'enabled':
      body = (
        <>
          <View style={styles.titleBlock}>
            <Text accessibilityRole="header" style={[styles.h1, { color: colors.textPrimary }]}>{t('notifSettings.title')}</Text>
            <Text style={[styles.lead, { color: colors.textSecondary }]}>{t('notifSettings.subtitle', { device })}</Text>
          </View>

          <View style={[styles.status, { backgroundColor: colors.successLight }]}>
            <AppIcon name="notifications-outline" size={22} color={readableTint(colors.success, colors.successLight)} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[styles.statusTitle, { color: colors.textPrimary }]}>{t('notifSettings.status.on')}</Text>
              <Text style={[styles.statusSub, { color: readableTint(colors.textSecondary, colors.successLight) }]}>{t('notifSettings.status.onSub', { device })}</Text>
            </View>
            <Pressable
              onPress={handleTest}
              accessibilityRole="button"
              accessibilityHint={t('notifSettings.test.hint')}
              style={({ pressed }) => [styles.testBtn, { backgroundColor: colors.surface, borderColor: colors.border }, pressed && { opacity: 0.7 }]}
            >
              <Text style={[styles.testText, { color: colors.textPrimary }]}>{t('notifSettings.test.button')}</Text>
            </Pressable>
          </View>

          <GroupHeader label={t('notifSettings.groups.what')} />
          <SettingsCard>
            {TOGGLES.map((item, i) => (
              <View key={item.key}>
                {i > 0 && <RowDivider />}
                <SwitchRow
                  icon={item.icon}
                  tone={item.tone}
                  label={t(`notifSettings.types.${item.key}.label`)}
                  description={t(`notifSettings.types.${item.key}.desc`)}
                  value={prefs[item.key]}
                  onChange={(v) => save({ [item.key]: v })}
                />
              </View>
            ))}
          </SettingsCard>

          <GroupHeader label={t('notifSettings.groups.when')} />
          <SettingsCard>
            <SettingsRow
              icon="time-outline"
              label={t('notifSettings.hour.label')}
              value={t('notifSettings.hour.desc')}
              trailing={hourLabel(prefs.reminderHour, lang)}
              onPress={() => setSheet('hour')}
            />
            <RowDivider />
            <SwitchRow
              icon="moon-outline"
              label={t('notifSettings.quiet.label')}
              description={quietOn
                ? t('notifSettings.quiet.descOn', { from: hourLabel(prefs.quietStart, lang), to: hourLabel(prefs.quietEnd, lang) })
                : t('notifSettings.quiet.descOff')}
              value={quietOn}
              onChange={(v) => save(v ? { quietStart: 22, quietEnd: 7 } : { quietStart: 0, quietEnd: 0 })}
            />
            {quietOn && (
              <>
                <RowDivider />
                <SettingsRow
                  icon="calendar-outline"
                  label={t('notifSettings.quiet.range')}
                  trailing={`${hourLabel(prefs.quietStart, lang)} – ${hourLabel(prefs.quietEnd, lang)}`}
                  onPress={() => setSheet('quiet')}
                />
              </>
            )}
          </SettingsCard>

          <Actions>
            <Pressable
              onPress={handleDisable}
              disabled={push.busy}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.offBtn,
                { backgroundColor: colors.errorLight, borderColor: colors.error + '30' },
                (pressed || push.busy) && { opacity: 0.7 },
              ]}
            >
              <AppIcon name="notifications-off-outline" size={18} color={readableTint(colors.error, colors.errorLight)} />
              <Text style={[styles.offText, { color: readableTint(colors.error, colors.errorLight) }]}>
                {t('notifSettings.turnOff', { device })}
              </Text>
            </Pressable>
          </Actions>
          <Text style={[styles.hint, { color: colors.textSecondary }]}>{t('notifSettings.turnOffHint')}</Text>
        </>
      );
      break;
  }

  return (
    <ScreenTransition ref={transitionRef}>
      <SafeAreaView style={styles.safeArea}>
        <ScreenBackground>
          <AppHeader showBack onBack={handleBack} backFallback="/profile" />
          <ScrollView style={scrollFadeMask(0, 0)} contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
            {body}
          </ScrollView>

          <BottomSheet visible={sheet === 'hour'} onClose={() => setSheet(null)} title={t('notifSettings.hour.label')} description={t('notifSettings.hour.sheetDesc')}>
            <View accessibilityRole="radiogroup" style={styles.options}>
              {REMINDER_HOURS.map((h) => (
                <Option key={h} label={hourLabel(h, lang)} selected={prefs.reminderHour === h} onPress={() => { save({ reminderHour: h }); setSheet(null); }} />
              ))}
            </View>
          </BottomSheet>

          <BottomSheet visible={sheet === 'quiet'} onClose={() => setSheet(null)} title={t('notifSettings.quiet.label')} description={t('notifSettings.quiet.sheetDesc')}>
            <HourChips title={t('notifSettings.quiet.from')} hours={QUIET_FROM} value={prefs.quietStart} lang={lang} onPick={(h) => save({ quietStart: h })} />
            <HourChips title={t('notifSettings.quiet.to')} hours={QUIET_TO} value={prefs.quietEnd} lang={lang} onPick={(h) => save({ quietEnd: h })} />
            <AppButton label={t('notifSettings.done')} onPress={() => setSheet(null)} style={{ marginTop: 8 }} />
          </BottomSheet>
        </ScreenBackground>
      </SafeAreaView>
    </ScreenTransition>
  );
}

// ── Piezas ─────────────────────────────────────────────────────────────────

function Hero({ icon, title, text, tone = 'accent' }: { icon: AppIconName; title: string; text: string; tone?: 'accent' | 'warning' | 'neutral' }) {
  const { colors } = useTheme();
  const bg = tone === 'warning' ? colors.warningLight : tone === 'neutral' ? colors.surfaceSecondary : colors.primaryLight;
  const fg = tone === 'warning'
    ? readableTint(colors.warning, bg, 3)
    : tone === 'neutral' ? colors.textSecondary : readableTint(colors.primary, bg, 3);
  return (
    <View style={styles.hero}>
      <View style={[styles.heroIcon, { backgroundColor: bg }]}>
        <AppIcon name={icon} size={34} color={fg} />
      </View>
      <Text accessibilityRole="header" style={[styles.heroTitle, { color: colors.textPrimary }]}>{title}</Text>
      <Text style={[styles.heroText, { color: colors.textSecondary }]}>{text}</Text>
    </View>
  );
}

interface Step { title: string; text: string; keys?: { icon: AppIconName; label: string }[] }

function Steps({ steps, label }: { steps: Step[]; label?: string }) {
  const { colors, isDark } = useTheme();
  const ink = colors.textPrimary;
  const onInk = isDark ? colors.background : '#FFFFFF';
  return (
    <SettingsCard style={{ marginTop: 20 }}>
      <View accessibilityRole="list" accessibilityLabel={label}>
        {steps.map((s, i) => (
          <View key={i} accessibilityRole={'listitem' as never} style={[styles.step, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }]}>
            <View style={[styles.stepN, { backgroundColor: ink }]} importantForAccessibility="no-hide-descendants">
              <Text style={[styles.stepNText, { color: onInk }]}>{i + 1}</Text>
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[styles.stepTitle, { color: colors.textPrimary }]}>{s.title}</Text>
              <Text style={[styles.stepText, { color: colors.textSecondary }]}>{s.text}</Text>
              {s.keys ? (
                <View style={styles.keys}>
                  {s.keys.map((k) => (
                    <View key={k.label} style={[styles.kbd, { backgroundColor: colors.surfaceSecondary }]}>
                      <AppIcon name={k.icon} size={14} color={readableTint(colors.primary, colors.surfaceSecondary, 3)} />
                      <Text style={[styles.kbdText, { color: colors.textPrimary }]}>{k.label}</Text>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          </View>
        ))}
      </View>
    </SettingsCard>
  );
}

function Note({ text }: { text: string }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.note, { backgroundColor: colors.surfaceElevated, borderColor: colors.border }]}>
      <AppIcon name="information-circle-outline" size={16} color={readableTint(colors.primary, colors.surfaceElevated, 3)} />
      <Text style={[styles.noteText, { color: colors.textSecondary }]}>{text}</Text>
    </View>
  );
}

function Preview({ icon, title, text, tone }: { icon: AppIconName; title: string; text: string; tone?: RowTone }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.preview, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <RowIconChip name={icon} tone={tone} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[styles.previewTitle, { color: colors.textPrimary }]}>{title}</Text>
        <Text style={[styles.previewText, { color: colors.textSecondary }]}>{text}</Text>
      </View>
    </View>
  );
}

function Actions({ children }: { children: ReactNode }) {
  return <View style={styles.actions}>{children}</View>;
}

function Option({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  const accent = readableTint(colors.primary, colors.surface, 3);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      style={({ pressed }) => [
        styles.option,
        { borderColor: selected ? accent : colors.border, backgroundColor: selected ? colors.primaryLight : colors.surface },
        pressed && { opacity: 0.75 },
      ]}
    >
      <Text style={[styles.optionText, { color: colors.textPrimary }]}>{label}</Text>
      <View style={[styles.radio, { borderColor: selected ? accent : colors.textTertiary }]}>
        {selected && <View style={[styles.radioDot, { backgroundColor: accent }]} />}
      </View>
    </Pressable>
  );
}

function HourChips({ title, hours, value, lang, onPick }: { title: string; hours: number[]; value: number; lang: string; onPick: (h: number) => void }) {
  const { colors } = useTheme();
  const list = hours.includes(value) ? hours : [...hours, value];
  return (
    <View style={{ gap: 8, marginTop: 6 }}>
      <Text style={[styles.chipsTitle, { color: colors.textSecondary }]}>{title}</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel={title} style={styles.chips}>
        {list.map((h) => {
          const on = h === value;
          return (
            <Pressable
              key={h}
              onPress={() => onPick(h)}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              style={[styles.hourChip, on
                ? { backgroundColor: colors.textPrimary, borderColor: colors.textPrimary }
                : { backgroundColor: colors.surface, borderColor: colors.border }]}
            >
              <Text style={[styles.hourChipText, { color: on ? colors.surface : colors.textPrimary }]}>{hourLabel(h, lang)}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  scroll: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 48, width: '100%', maxWidth: 640, alignSelf: 'center' },

  hero: { alignItems: 'center', paddingHorizontal: 8, paddingTop: 8 },
  heroIcon: { width: 76, height: 76, borderRadius: 26, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  heroTitle: { fontSize: 24, lineHeight: 30, fontFamily: Fonts.bold, textAlign: 'center', letterSpacing: -0.4 },
  heroText: { fontSize: 14.5, lineHeight: 21, fontFamily: Fonts.regular, textAlign: 'center', marginTop: 8 },

  step: { flexDirection: 'row', gap: 14, paddingHorizontal: 16, paddingVertical: 14, alignItems: 'flex-start' },
  stepN: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  stepNText: { fontSize: 13, fontFamily: Fonts.extraBold },
  stepTitle: { fontSize: 14.5, lineHeight: 20, fontFamily: Fonts.bold },
  stepText: { fontSize: 13, lineHeight: 19, fontFamily: Fonts.regular, marginTop: 3 },
  keys: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  kbd: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
  kbdText: { fontSize: 12.5, fontFamily: Fonts.semiBold },

  note: { flexDirection: 'row', gap: 10, marginTop: 14, padding: 14, borderRadius: 16, borderWidth: 1, alignItems: 'flex-start' },
  noteText: { flex: 1, fontSize: 12.5, lineHeight: 18, fontFamily: Fonts.regular },

  previewList: { marginTop: 20, gap: 8 },
  preview: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 18, borderWidth: 1 },
  previewTitle: { fontSize: 13.5, fontFamily: Fonts.bold },
  previewText: { fontSize: 12, lineHeight: 17, fontFamily: Fonts.regular, marginTop: 2 },

  actions: { marginTop: 24, gap: 10 },

  titleBlock: { paddingTop: 2, paddingBottom: 12 },
  h1: { fontSize: 28, fontFamily: Fonts.bold, letterSpacing: -0.6 },
  lead: { fontSize: 14, lineHeight: 20, fontFamily: Fonts.regular, marginTop: 4 },

  status: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 14, borderRadius: 20 },
  statusTitle: { fontSize: 14, fontFamily: Fonts.bold },
  statusSub: { fontSize: 12, fontFamily: Fonts.regular, marginTop: 2 },
  testBtn: { minHeight: 44, paddingHorizontal: 14, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  testText: { fontSize: 13, fontFamily: Fonts.bold },

  offBtn: { minHeight: 56, borderRadius: 28, borderWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 20 },
  offText: { fontSize: 15, fontFamily: Fonts.bold, flexShrink: 1, textAlign: 'center' },
  hint: { fontSize: 12.5, lineHeight: 18, fontFamily: Fonts.regular, textAlign: 'center', marginTop: 10 },

  options: { gap: 8, marginTop: 4 },
  option: { minHeight: 52, borderRadius: 16, borderWidth: 1.5, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, gap: 12 },
  optionText: { flex: 1, fontSize: 15, fontFamily: Fonts.semiBold },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 10, height: 10, borderRadius: 5 },

  chipsTitle: { fontSize: 12, fontFamily: Fonts.bold, letterSpacing: 1.2, textTransform: 'uppercase' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  hourChip: { minHeight: 44, minWidth: 64, paddingHorizontal: 14, borderRadius: 22, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  hourChipText: { fontSize: 13.5, fontFamily: Fonts.semiBold },
});
