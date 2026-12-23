// app/notifications.tsx
//
// Bandeja de notificaciones dentro de la app. Según el prototipo aprobado:
// grupos Hoy / Esta semana / Antes, filtros, punto de no leída, Aceptar / Ahora no
// en solicitudes de amistad, borrar con un botón visible de 44 px (y deslizando
// en nativo) y un aviso arriba para activar los push si este dispositivo puede.
import { useMemo, useRef, useState } from 'react';
import { scrollFadeMask } from '../components/ScrollFadeEdges';
import {
  Animated, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AppIcon, { AppIconName } from '../components/AppIcon';
import { useTranslation } from 'react-i18next';
import { Timestamp } from 'firebase/firestore';
import { router } from 'expo-router';
import { goBack } from '../utils/nav';
import { useAuthStore } from '../store/authStore';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { readableTint, splitByPerson } from '../utils/contrast';
import { useNotifications } from '../hooks/useNotifications';
import { useFriends, acceptFriendRequest } from '../hooks/useFriends';
import { getUserProfile } from '../hooks/useUserProfile';
import { usePushNotifications } from '../hooks/usePushNotifications';
import { NotificationDoc, NotificationType, SharedTransactionNotificationData, NotificationData } from '../types/friend';
import AppHeader from '../components/AppHeader';
import ScreenTransition, { ScreenTransitionRef } from '../components/ScreenTransition';
import ScreenBackground from '../components/ScreenBackground';
import { Skeleton } from '../components/Skeleton';
import { Fonts } from '../config/fonts';

type Filter = 'all' | 'unread' | 'friends';
type Tone = 'accent' | 'success';

const IS_NATIVE = Platform.OS !== 'web';
const BANNER_KEY = 'spendia:pushBannerDismissed';

function timeAgoLabel(createdAt: Timestamp | undefined, t: any): string {
  if (!createdAt) return '';
  const date = createdAt.toDate();
  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return t('notifications.timeAgo.justNow');
  if (diffMin < 60) return t('notifications.timeAgo.minutesAgo', { n: diffMin });
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return t('notifications.timeAgo.hoursAgo', { n: diffH });
  const startToday = new Date(); startToday.setHours(0, 0, 0, 0);
  if (date.getTime() >= startToday.getTime() - 86_400_000) return t('notifications.timeAgo.yesterday');
  return t('notifications.timeAgo.daysAgo', { n: Math.floor(diffH / 24) });
}

const NOTIF_ICONS: Record<NotificationType, AppIconName> = {
  friend_request: 'person-add-outline',
  friend_accepted: 'people-outline',
  shared_transaction_added: 'people-circle-outline',
  shared_transaction_updated: 'create-outline',
  shared_transaction_deleted: 'trash-outline',
  income_claim_added: 'cash-outline',
  shared_delete_request: 'trash-outline',
  goal_monthly_reminder: 'flag-outline',
  sent_income: 'send-outline',
  sent_income_deleted: 'close-circle-outline',
  sent_income_delete_request: 'mail-outline',
  external_participant_joined: 'person-add-outline',
};

// Each notification type gets a distinct color accent
const NOTIF_TONES: Record<NotificationType, Tone> = {
  friend_request: 'accent',
  friend_accepted: 'success',
  shared_transaction_added: 'accent',
  shared_transaction_updated: 'accent',
  shared_transaction_deleted: 'accent',
  income_claim_added: 'success',
  shared_delete_request: 'accent',
  goal_monthly_reminder: 'accent',
  sent_income: 'success',
  sent_income_deleted: 'accent',
  sent_income_delete_request: 'accent',
  external_participant_joined: 'success',
};

/** Todo lo que no es un recordatorio propio viene de un amigo. */
const isFriendsType = (type: NotificationType) => type !== 'goal_monthly_reminder';

function getNotificationRoute(notif: NotificationDoc): string | null {
  switch (notif.type) {
    case 'friend_request':
      return '/friends?tab=requests';
    case 'friend_accepted':
      return '/friends';
    case 'shared_transaction_added':
    case 'shared_transaction_updated':
    case 'shared_transaction_deleted':
    case 'income_claim_added':
    case 'shared_delete_request':
    case 'sent_income':
    case 'sent_income_deleted':
    case 'sent_income_delete_request':
    case 'external_participant_joined': {
      // Al mes en el que está el movimiento, no al actual: un gasto que un amigo
      // te comparte con fecha de otro mes no aparece al abrir el historial.
      const { txYear, txMonth } = notif.data as SharedTransactionNotificationData;
      return txYear != null && txMonth != null
        ? `/(tabs)/history?year=${txYear}&month=${txMonth}`
        : '/(tabs)/history';
    }
    case 'goal_monthly_reminder':
      return '/goals';
    default:
      return null;
  }
}

/** Texto de la notificación y el nombre que va en negrita dentro de él. */
function notifText(notif: NotificationDoc, t: any): { text: string; person: string } {
  const data = notif.data as any;
  if (notif.type === 'goal_monthly_reminder') {
    return { text: t('notifications.goal_monthly_reminder', { count: data.count }), person: '' };
  }
  if (notif.type === 'sent_income') {
    const name = data.fromUserName ?? data.fromDisplayName ?? '';
    return { text: t('notifications.sent_income', { name, description: data.description, amount: data.amount }), person: name };
  }
  if (notif.type === 'external_participant_joined') {
    const name = data.participantDisplayName ?? '';
    return { text: t('notifications.external_participant_joined', { participantDisplayName: name, description: data.description }), person: name };
  }
  const name = data.fromDisplayName ?? data.fromUserName ?? '';
  return {
    text: t(`notifications.${notif.type}`, { name, fromDisplayName: data.fromDisplayName, description: data.description }),
    person: name,
  };
}

type GroupKey = 'today' | 'week' | 'earlier';

function groupOf(n: NotificationDoc, startToday: number): GroupKey {
  const ms = n.createdAt?.toMillis?.() ?? Date.now();
  if (ms >= startToday) return 'today';
  if (ms >= startToday - 6 * 86_400_000) return 'week';
  return 'earlier';
}

// ── Fila ───────────────────────────────────────────────────────────────────

interface RowProps {
  notif: NotificationDoc;
  /** Solicitud de amistad aún pendiente y sin leer: muestra Aceptar / Ahora no. */
  showRequestActions: boolean;
  requestAccepted: boolean;
  busy: boolean;
  onOpen: () => void;
  onDelete: () => void;
  onAccept: () => void;
  onLater: () => void;
}

function NotifRow({ notif, showRequestActions, requestAccepted, busy, onOpen, onDelete, onAccept, onLater }: RowProps) {
  const { colors, isDark } = useTheme();
  const { t } = useTranslation();
  const tone = NOTIF_TONES[notif.type] ?? 'accent';
  const base = tone === 'success' ? colors.success : colors.primary;
  const chipBg = tone === 'success' ? colors.successLight : colors.primaryLight;
  const unread = !notif.read;
  // Fondo de la fila sin leer: un velo del tinte, OPACO para poder medir contra él.
  const rowBg = unread ? (isDark ? colors.surfaceElevated : colors.primaryLight) : colors.surface;
  const accentOnRow = readableTint(colors.primary, rowBg);
  // `textSecondary` cae a ~3.9:1 sobre el tinte de las paletas vivas: se oscurece lo justo.
  const mutedOnRow = readableTint(colors.textSecondary, rowBg);
  const { text, person } = notifText(notif, t);
  const parts = splitByPerson(text, person);
  const time = timeAgoLabel(notif.createdAt, t);
  const a11y = [text, time, unread ? t('notifications.unreadA11y') : ''].filter(Boolean).join('. ');

  // ── Deslizar para borrar (solo nativo; en web el botón visible basta) ──
  // El valor viaja por Animated con el driver nativo, nunca por el estado.
  const x = useRef(new Animated.Value(0)).current;
  const deleteRef = useRef(onDelete);
  deleteRef.current = onDelete;
  const pan = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_e, g) => IS_NATIVE && Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
    onPanResponderMove: (_e, g) => x.setValue(Math.min(0, g.dx)),
    onPanResponderRelease: (_e, g) => {
      if (g.dx < -90) {
        Animated.timing(x, { toValue: -600, duration: 150, useNativeDriver: true }).start(() => deleteRef.current());
      } else {
        Animated.timing(x, { toValue: 0, duration: 150, useNativeDriver: true }).start();
      }
    },
    onPanResponderTerminate: () => { Animated.timing(x, { toValue: 0, duration: 150, useNativeDriver: true }).start(); },
  }), [x]);

  return (
    <View style={styles.swipeWrap}>
      {IS_NATIVE && (
        <View style={[StyleSheet.absoluteFill, styles.under, { backgroundColor: colors.error }]} importantForAccessibility="no-hide-descendants">
          <AppIcon name="trash-outline" size={18} color="#FFFFFF" />
          <Text style={styles.underText}>{t('notifications.deleteShort')}</Text>
        </View>
      )}
      <Animated.View
        {...(IS_NATIVE ? pan.panHandlers : {})}
        style={[styles.row, { backgroundColor: rowBg, transform: [{ translateX: x }] }]}
      >
        <View style={[styles.iconWrap, { backgroundColor: unread ? colors.surface : chipBg }]}>
          <AppIcon name={NOTIF_ICONS[notif.type] ?? 'notifications-outline'} size={18} color={readableTint(base, unread ? colors.surface : chipBg, 3)} />
        </View>

        <View style={styles.main}>
          <Pressable
            onPress={onOpen}
            accessibilityRole="button"
            accessibilityLabel={a11y}
            style={({ pressed }) => [styles.openArea, pressed && { opacity: 0.7 }]}
          >
            <Text style={[styles.text, { color: colors.textPrimary }]}>
              {parts.before}
              {parts.name ? <Text style={{ fontFamily: Fonts.bold }}>{parts.name}</Text> : null}
              {parts.after}
            </Text>
            <View style={styles.meta}>
              <Text style={[styles.time, { color: mutedOnRow }]}>{time}</Text>
              {unread && <Text style={[styles.newTag, { color: accentOnRow }]}>· {t('notifications.newTag')}</Text>}
              {requestAccepted && (
                <Text style={[styles.time, { color: mutedOnRow }]}>· {t('notifications.requestAccepted')}</Text>
              )}
            </View>
          </Pressable>

          {showRequestActions && (
            <View style={styles.reqActions}>
              <Pressable
                onPress={onAccept}
                disabled={busy}
                accessibilityRole="button"
                accessibilityLabel={person ? t('notifications.acceptA11y', { name: person }) : t('notifications.accept')}
                style={({ pressed }) => [styles.reqBtn, { backgroundColor: colors.textPrimary }, (pressed || busy) && { opacity: 0.7 }]}
              >
                <Text style={[styles.reqText, { color: isDark ? colors.background : '#FFFFFF' }]}>{t('notifications.accept')}</Text>
              </Pressable>
              <Pressable
                onPress={onLater}
                disabled={busy}
                accessibilityRole="button"
                style={({ pressed }) => [styles.reqBtn, { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }, (pressed || busy) && { opacity: 0.7 }]}
              >
                <Text style={[styles.reqText, { color: colors.textPrimary }]}>{t('notifications.later')}</Text>
              </Pressable>
            </View>
          )}
        </View>

        {unread && <View style={[styles.dot, { backgroundColor: accentOnRow }]} importantForAccessibility="no" />}

        <Pressable
          onPress={onDelete}
          accessibilityRole="button"
          accessibilityLabel={t('notifications.delete')}
          style={({ pressed }) => [styles.delBtn, pressed && { backgroundColor: colors.errorLight }]}
        >
          <AppIcon name="trash-outline" size={16} color={mutedOnRow} />
        </Pressable>
      </Animated.View>
    </View>
  );
}

function RowSkeleton() {
  return (
    <View style={styles.row}>
      <Skeleton width={40} height={40} borderRadius={14} />
      <View style={{ flex: 1, gap: 8 }}>
        <Skeleton width="88%" height={13} />
        <Skeleton width="60%" height={13} />
        <Skeleton width={70} height={10} />
      </View>
    </View>
  );
}

// ── Pantalla ───────────────────────────────────────────────────────────────

export default function NotificationsScreen() {
  const { user } = useAuthStore();
  const { colors, isDark } = useTheme();
  const { t } = useTranslation();
  const { showToast } = useToast();
  const uid = user?.uid ?? '';
  const { notifications, loading, unreadCount, markAsRead, markAllAsRead, deleteNotification } = useNotifications(uid);
  const { incomingRequests, acceptedFriends } = useFriends(uid);
  const push = usePushNotifications(uid);
  const [filter, setFilter] = useState<Filter>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [bannerHidden, setBannerHidden] = useState(() => {
    if (Platform.OS !== 'web') return true;
    try { return window.localStorage.getItem(BANNER_KEY) === '1'; } catch { return false; }
  });

  const transitionRef = useRef<ScreenTransitionRef>(null);
  const handleBack = () => {
    if (transitionRef.current) {
      transitionRef.current.animateOut(() => goBack());
    } else {
      goBack();
    }
  };

  const pendingIds = useMemo(() => new Set(incomingRequests.map((f) => f.id)), [incomingRequests]);
  const acceptedIds = useMemo(() => new Set(acceptedFriends.map((f) => f.id)), [acceptedFriends]);

  const filtered = useMemo(() => notifications.filter((n) => (
    filter === 'all' ? true : filter === 'unread' ? !n.read : isFriendsType(n.type)
  )), [notifications, filter]);

  const groups = useMemo(() => {
    const start = new Date(); start.setHours(0, 0, 0, 0);
    const out: Record<GroupKey, NotificationDoc[]> = { today: [], week: [], earlier: [] };
    filtered.forEach((n) => out[groupOf(n, start.getTime())].push(n));
    return (['today', 'week', 'earlier'] as GroupKey[]).filter((k) => out[k].length).map((k) => ({ key: k, items: out[k] }));
  }, [filtered]);

  const handleOpen = (n: NotificationDoc) => {
    if (!n.read) markAsRead(n.id).catch(() => {});
    const route = getNotificationRoute(n);
    if (route) router.push(route as any);
  };

  const handleDelete = (n: NotificationDoc) => {
    deleteNotification(n.id)
      .then(() => showToast(t('notifications.deleted'), 'info'))
      .catch(() => showToast(t('notifications.actionError'), 'error'));
  };

  const handleAccept = async (n: NotificationDoc) => {
    const data = n.data as NotificationData;
    if (!data?.friendshipId || !data.fromUserId) return;
    setBusyId(n.id);
    try {
      const me = await getUserProfile(uid);
      await acceptFriendRequest(data.friendshipId, uid, {
        userName: me?.userName ?? '',
        displayName: me?.displayName ?? user?.displayName ?? '',
      }, data.fromUserId);
      await markAsRead(n.id).catch(() => {});
      showToast(t('friends.toasts.accepted'), 'success');
    } catch {
      showToast(t('friends.toasts.error'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  // «Ahora no» no rechaza: la solicitud sigue pendiente en Mis amigos ›
  // Solicitudes. Solo se marca el aviso como leído para que deje de pedir atención.
  const handleLater = (n: NotificationDoc) => {
    markAsRead(n.id).catch(() => {});
    showToast(t('notifications.laterToast'), 'info');
  };

  const dismissBanner = () => {
    setBannerHidden(true);
    try { window.localStorage.setItem(BANNER_KEY, '1'); } catch { /* sin almacenamiento: vuelve a salir */ }
  };

  const showBanner = !bannerHidden && (push.status === 'ready' || push.status === 'needs-install');
  const chipOnInk = isDark ? colors.background : '#FFFFFF';
  const linkInk = readableTint(colors.primary, colors.background);

  const filters: { key: Filter; label: string; count?: number }[] = [
    { key: 'all', label: t('notifications.filters.all'), count: notifications.length },
    { key: 'unread', label: t('notifications.filters.unread'), count: unreadCount },
    { key: 'friends', label: t('notifications.filters.friends') },
  ];

  return (
    <ScreenTransition ref={transitionRef}>
    <SafeAreaView style={styles.safeArea}>
      <ScreenBackground>
        <AppHeader showBack onBack={handleBack} />

        <View style={styles.top}>
          <View style={styles.titleRow}>
            <Text accessibilityRole="header" style={[styles.h1, { color: colors.textPrimary }]}>{t('notifications.title')}</Text>
            {unreadCount > 0 && (
              <Pressable
                onPress={() => { markAllAsRead().catch(() => showToast(t('notifications.actionError'), 'error')); }}
                accessibilityRole="button"
                style={({ pressed }) => [styles.linkBtn, pressed && { opacity: 0.7 }]}
              >
                <AppIcon name="checkmark-done-outline" size={16} color={linkInk} />
                <Text style={[styles.linkText, { color: linkInk }]}>{t('notifications.readAll')}</Text>
              </Pressable>
            )}
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
            <View accessibilityRole="tablist" style={styles.filtersInner}>
              {filters.map((f) => {
                const on = filter === f.key;
                return (
                  <Pressable
                    key={f.key}
                    onPress={() => setFilter(f.key)}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: on }}
                    style={[styles.fchip, on
                      ? { backgroundColor: colors.textPrimary, borderColor: colors.textPrimary }
                      : { backgroundColor: colors.surface, borderColor: colors.border }]}
                  >
                    <Text style={[styles.fchipText, { color: on ? chipOnInk : colors.textSecondary }]}>{f.label}</Text>
                    {f.count != null && !loading ? (
                      <Text style={[styles.fchipCount, { color: on ? chipOnInk : colors.textSecondary }]}>{f.count}</Text>
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          </ScrollView>
        </View>

        <ScrollView
          style={scrollFadeMask(0, 0)}
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
        >
          {showBanner && (
            <View style={[styles.banner, { backgroundColor: colors.surface, borderColor: colors.primary + '40' }]}>
              <Pressable
                onPress={() => router.push('/notification-settings')}
                accessibilityRole="button"
                accessibilityHint={t('notifications.pushBanner.hint')}
                style={({ pressed }) => [styles.bannerMain, pressed && { opacity: 0.75 }]}
              >
                <View style={[styles.iconWrap, { backgroundColor: colors.primaryLight }]}>
                  <AppIcon name="notifications-outline" size={18} color={readableTint(colors.primary, colors.primaryLight, 3)} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[styles.bannerTitle, { color: colors.textPrimary }]}>{t('notifications.pushBanner.title')}</Text>
                  <Text style={[styles.bannerCta, { color: readableTint(colors.primary, colors.surface) }]}>{t('notifications.pushBanner.cta')}</Text>
                </View>
              </Pressable>
              <Pressable
                onPress={dismissBanner}
                accessibilityRole="button"
                accessibilityLabel={t('notifications.pushBanner.dismiss')}
                style={styles.closeBtn}
              >
                <AppIcon name="close" size={16} color={colors.textSecondary} />
              </Pressable>
            </View>
          )}

          {loading ? (
            <View accessibilityLabel={t('notifications.loading')} accessibilityState={{ busy: true }}>
              {[3, 2].map((n, gi) => (
                <View key={gi} style={styles.group}>
                  <Skeleton width={gi ? 90 : 60} height={10} style={{ marginHorizontal: 4, marginBottom: 10 }} />
                  <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                    {Array.from({ length: n }).map((_, i) => <RowSkeleton key={i} />)}
                  </View>
                </View>
              ))}
            </View>
          ) : groups.length === 0 ? (
            <View style={styles.emptyState}>
              <View style={[styles.emptyIconWrap, { backgroundColor: colors.surfaceSecondary }]}>
                <AppIcon name={filter === 'unread' ? 'checkmark-done-outline' : 'notifications-off-outline'} size={32} color={colors.textSecondary} />
              </View>
              <Text style={[styles.emptyText, { color: colors.textPrimary }]}>
                {filter === 'unread' ? t('notifications.emptyUnread') : t('notifications.empty')}
              </Text>
              <Text style={[styles.emptySub, { color: colors.textSecondary }]}>
                {filter === 'unread' ? t('notifications.emptyUnreadSub') : t('notifications.emptySub')}
              </Text>
            </View>
          ) : (
            <>
              {groups.map((g) => (
                <View key={g.key} style={styles.group}>
                  <Text accessibilityRole="header" style={[styles.groupTitle, { color: colors.textSecondary }]}>
                    {t(`notifications.groups.${g.key}`).toUpperCase()}
                  </Text>
                  <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                    {g.items.map((n, i) => {
                      const fid = (n.data as NotificationData)?.friendshipId;
                      const isReq = n.type === 'friend_request' && !!fid;
                      return (
                        <View key={n.id} style={i > 0 ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border } : undefined}>
                          <NotifRow
                            notif={n}
                            showRequestActions={isReq && !n.read && pendingIds.has(fid)}
                            requestAccepted={isReq && acceptedIds.has(fid)}
                            busy={busyId === n.id}
                            onOpen={() => handleOpen(n)}
                            onDelete={() => handleDelete(n)}
                            onAccept={() => handleAccept(n)}
                            onLater={() => handleLater(n)}
                          />
                        </View>
                      );
                    })}
                  </View>
                </View>
              ))}
              {IS_NATIVE && (
                <View style={styles.swipeHint}>
                  <AppIcon name="arrow-back" size={14} color={colors.textSecondary} />
                  <Text style={[styles.swipeHintText, { color: colors.textSecondary }]}>{t('notifications.swipeHint')}</Text>
                </View>
              )}
            </>
          )}
        </ScrollView>
      </ScreenBackground>
    </SafeAreaView>
    </ScreenTransition>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },

  top: { width: '100%', maxWidth: 768, alignSelf: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 8, paddingHorizontal: 20, paddingTop: 2, paddingBottom: 12 },
  h1: { fontSize: 28, fontFamily: Fonts.bold, letterSpacing: -0.6, flexShrink: 1 },
  linkBtn: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 6 },
  linkText: { fontSize: 13, fontFamily: Fonts.semiBold },
  filters: { paddingHorizontal: 20, paddingBottom: 8 },
  filtersInner: { flexDirection: 'row', gap: 8 },
  fchip: { minHeight: 44, paddingHorizontal: 14, borderRadius: 22, borderWidth: 1.5, flexDirection: 'row', alignItems: 'center', gap: 6 },
  fchipText: { fontSize: 13, fontFamily: Fonts.semiBold },
  fchipCount: { fontSize: 11, fontFamily: Fonts.extraBold },

  scroll: {
    paddingHorizontal: 20,
    paddingBottom: Platform.OS === 'web' ? 120 : 40,
    width: '100%',
    maxWidth: 768,
    alignSelf: 'center',
  },

  banner: { flexDirection: 'row', alignItems: 'center', borderRadius: 20, borderWidth: 1, marginTop: 8, paddingRight: 6 },
  bannerMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  bannerTitle: { fontSize: 13.5, lineHeight: 19, fontFamily: Fonts.semiBold },
  bannerCta: { fontSize: 12.5, fontFamily: Fonts.bold, marginTop: 3 },
  closeBtn: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },

  group: { marginTop: 14 },
  groupTitle: { fontSize: 11, fontFamily: Fonts.bold, letterSpacing: 1.6, marginHorizontal: 4, marginBottom: 8 },
  card: { borderRadius: 20, borderWidth: 1, overflow: 'hidden' },

  swipeWrap: { position: 'relative', overflow: 'hidden' },
  under: { alignItems: 'flex-end', justifyContent: 'center', paddingRight: 24, gap: 2 },
  underText: { color: '#FFFFFF', fontSize: 12, fontFamily: Fonts.bold },

  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingLeft: 14, paddingRight: 6, paddingVertical: 14 },
  iconWrap: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  main: { flex: 1, minWidth: 0 },
  openArea: { borderRadius: 10, minHeight: 40 },
  text: { fontSize: 14, lineHeight: 19.5, fontFamily: Fonts.medium },
  meta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 4, marginTop: 4 },
  time: { fontSize: 12, fontFamily: Fonts.regular },
  newTag: { fontSize: 12, fontFamily: Fonts.bold },
  reqActions: { flexDirection: 'row', gap: 8, marginTop: 10 },
  reqBtn: { minHeight: 44, paddingHorizontal: 18, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  reqText: { fontSize: 13, fontFamily: Fonts.bold },
  dot: { width: 9, height: 9, borderRadius: 5, marginTop: 6 },
  delBtn: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginTop: -6 },

  swipeHint: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 16 },
  swipeHintText: { fontSize: 12, fontFamily: Fonts.regular },

  // Empty state
  emptyState: { alignItems: 'center', paddingTop: 70, gap: 10, paddingHorizontal: 20 },
  emptyIconWrap: { width: 72, height: 72, borderRadius: 24, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  emptyText: { fontSize: 16, fontFamily: Fonts.semiBold, textAlign: 'center' },
  emptySub: { fontSize: 13, fontFamily: Fonts.regular, textAlign: 'center', lineHeight: 19 },
});
