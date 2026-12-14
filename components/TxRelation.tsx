// components/TxRelation.tsx
// Relación social de una transacción (gasto compartido, cobro, o ingreso enviado/recibido).
// Un solo sitio resuelve texto + tono + iniciales, y expone la pieza visual que consumen el
// card del home y del historial: TxRelationLine, avatar con iniciales + frase al pie del card.
import { View, Text, StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../context/ThemeContext';
import { Fonts } from '../config/fonts';
import type { Transaction } from '../types/transaction';
import { initialsOf, readableOn, contrastRatio, splitByPerson } from '../utils/txRelation';

export interface TxRelation {
  label: string;
  icon: 'people-outline' | 'gift-outline' | 'send-outline';
  tone: 'primary' | 'secondary';
  /** 1-2 iniciales del amigo, con sufijo `+n` cuando hay más participantes. */
  initials: string;
  /** El nombre tal cual se interpoló en `label`, para poder resaltarlo. */
  person: string;
}

/** Devuelve la relación de la transacción, o `null` si es un movimiento propio y normal. */
export function useTxRelation(item: Transaction): TxRelation | null {
  const { t } = useTranslation();

  // Ingreso que un amigo te envió
  if (item.isSentIncome && item.sentByName) {
    return {
      label: t('sentIncome.chip.sentBy', { name: item.sentByName }),
      icon: 'gift-outline',
      tone: 'secondary',
      initials: initialsOf(item.sentByName),
      person: item.sentByName,
    };
  }

  // Gasto tuyo que salió como ingreso para un amigo
  if (item.sentIncomeTransactionId && item.sentIncomeToName) {
    return {
      label: t('sentIncome.chip.sentTo', { name: item.sentIncomeToName }),
      icon: 'send-outline',
      tone: 'primary',
      initials: initialsOf(item.sentIncomeToName),
      person: item.sentIncomeToName,
    };
  }

  if (!item.isShared) return null;

  // Gasto compartido / cobro entre amigos
  const isClaim = item.sharedType === 'income_claim';
  const participants = item.sharedParticipants ?? [];
  const nameOf = (p: { displayName?: string; userName?: string }) => p.displayName || p.userName || '…';
  const isOwner = item.sharedOwnerUid === item.userId;

  if (isOwner) {
    const others = participants.filter((p) => p.uid !== item.userId);
    // Docs legacy sin participantes: mejor sin franja que "Compartido con —".
    if (others.length === 0) return null;
    const extra = others.length > 1 ? `+${others.length - 1}` : '';
    const person = others.length <= 2
      ? others.map(nameOf).join(` ${t('common.and')} `)
      : nameOf(others[0]);
    const label = others.length <= 2
      ? t(isClaim ? 'sharedExpense.chip.owesYou' : 'sharedExpense.chip.sharedWith', { name: person })
      : t(isClaim ? 'sharedExpense.chip.owesYouMore' : 'sharedExpense.chip.sharedWithMore', {
          name: person,
          count: others.length - 1,
        });
    return {
      label,
      icon: 'people-outline',
      tone: 'primary',
      initials: initialsOf(nameOf(others[0])) + extra,
      person,
    };
  }

  // El dueño del compartido puede faltar en `sharedParticipants` de docs viejos → fallbacks.
  const owner = participants.find((p) => p.uid === item.sharedOwnerUid)
    ?? participants.find((p) => p.uid !== item.userId && p.displayName);
  const name = (owner ? nameOf(owner) : '') || item.sharedOwnerUserName || '…';
  return {
    label: t(isClaim ? 'sharedExpense.chip.youOwe' : 'sharedExpense.chip.sharedBy', { name }),
    icon: 'people-outline',
    tone: 'primary',
    initials: initialsOf(name),
    person: name,
  };
}

// ── Pieza visual ─────────────────────────────────────────────────────────────

/**
 * Línea de relación al pie del card: avatar con las iniciales del amigo y la frase, con el
 * nombre en negrita. Va bajo la fila de categoría/monto, a todo el ancho del card (diseño C:
 * sin columna de ícono, así que ya no hay notch ni indentación que alinear).
 *
 * `isPaid` importa para el contraste: la fila pagada tiñe el fondo con `primaryLight`.
 */
export function TxRelationLine({ relation, isPaid }: { relation: TxRelation; isPaid?: boolean }) {
  const { colors } = useTheme();
  const tint = relation.tone === 'primary' ? colors.primary : colors.secondary;
  const deep = relation.tone === 'primary' ? colors.primaryDark : colors.secondaryDark;
  const bg = isPaid ? colors.primaryLight : colors.surface;
  // Hay tonos medios (p.ej. deepWater light secondary) donde ni el texto claro ni el oscuro
  // llegan a 4.5:1 sobre el tono: en ese caso el avatar pasa al tono oscuro, que sí admite texto.
  const avatarInk = [colors.surface, colors.textPrimary];
  const fill = contrastRatio(readableOn(tint, avatarInk), tint) >= 4.5 ? tint : deep;
  const color = readableOn(bg, [deep, colors.textPrimary]);
  const { before, name, after } = splitByPerson(relation.label, relation.person);
  return (
    <View style={styles.line}>
      <View style={[styles.avatar, { backgroundColor: fill }]}>
        <Text style={[styles.avatarText, { color: readableOn(fill, avatarInk) }]} numberOfLines={1}>
          {relation.initials}
        </Text>
      </View>
      {/* Una sola línea: un nombre de 40+ caracteres no debe hacer crecer la fila. */}
      <Text style={[styles.lineText, { color }]} numberOfLines={1}>
        {before}
        {!!name && <Text style={styles.lineName}>{name}</Text>}
        {after}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 },
  avatar: {
    minWidth: 20,
    height: 18,
    paddingHorizontal: 5,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  avatarText: { fontSize: 9.5, fontFamily: Fonts.bold, letterSpacing: 0.2 },
  lineText: { fontSize: 12, lineHeight: 16, fontFamily: Fonts.regular, flexShrink: 1 },
  lineName: { fontFamily: Fonts.bold },
});
