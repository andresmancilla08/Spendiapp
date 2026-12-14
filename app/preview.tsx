import { ScrollView, View, Text, TouchableOpacity } from 'react-native';
import { PALETTES } from '../config/palettes';
import { useTheme } from '../context/ThemeContext';
import { HistoryRow } from './(tabs)/history';
import { HomeRow } from './(tabs)/index';

const ME = 'me';
const now = new Date();
const ago = (min: number) => new Date(now.getTime() - min * 60000);
const base = (o: any) => ({ id: Math.random().toString(36), userId: ME, type: 'expense', category: 'food', description: 'x', amount: 1000, date: ago(30), createdAt: ago(30), ...o });
const cards: any = {
  deb: { bankName: 'Bancolombia', nickname: 'Nómina', type: 'debit' },
  deb2: { bankName: 'Bancolombia', nickname: '', type: 'debit' },
  cre: { bankName: 'Visa', nickname: 'Platinum', type: 'credit' },
  long: { bankName: 'Banco de Bogotá', nickname: 'Tarjeta viajes', type: 'credit' },
  nq: { bankName: 'Nequi', nickname: '', type: 'debit' },
};
const custom: any = { pets: { id: 'pets', name: 'Mascotas', icon: '🐾' } };
const p = (uid: string, displayName: string) => ({ uid, displayName, userName: displayName, percentage: 50 });

const GROUPS: [string, any[]][] = [
  ['Tipos y montos', [
    base({ description: 'Café', amount: 8500 }),
    base({ description: 'Mercado del mes', amount: 486300, cardId: 'deb' }),
    base({ description: 'Tenis para correr', category: 'shopping', amount: 389900, cardId: 'cre' }),
    base({ description: 'Plan celular', category: 'other', amount: 42000, isFixed: true, cardId: 'deb2' }),
    base({ description: 'Salario', type: 'income', category: 'salary', amount: 4200000, cardId: 'deb' }),
    base({ description: 'Arriendo del local', type: 'income', category: 'home', amount: 1200000, isFixed: true }),
    base({ description: 'Cuota inicial del apartamento', category: 'home', amount: 125000000, cardId: 'deb2' }),
    base({ description: 'Concentrado de Luna', category: 'pets', amount: 74900, cardId: 'nq' }),
    base({ description: 'Seguro todo riesgo', category: 'transport', amount: 12450000, isFixed: true, cardId: 'long' }),
  ]],
  ['Nombres y cuotas', [
    base({ description: 'Uber', category: 'transport', amount: 18200, cardId: 'cre' }),
    base({ description: 'Mantenimiento anual del carro y cambio de llantas', category: 'transport', amount: 1380000, cardId: 'deb2' }),
    base({ description: 'Televisor 55 pulgadas', category: 'shopping', amount: 216600, cardId: 'cre', isInstallment: true, installmentNumber: 3, installmentTotal: 12 }),
    base({ description: 'Abono a la deuda de la tarjeta por la compra de los muebles de la sala, el comedor, la habitación principal y el estudio de la casa nueva', category: 'home', amount: 2500000, cardId: 'cre' }),
    base({ description: 'Pago_factura_EPM_noviembre_2026_apto_301', category: 'home', amount: 187450, isFixed: true, cardId: 'deb2' }),
  ]],
  ['Con amigos', [
    base({ description: 'Cena de cumpleaños', amount: 150000, isShared: true, sharedType: 'expense_share', sharedOwnerUid: ME, sharedAmount: 75000, sharedParticipants: [p(ME, 'Andres'), p('u1', 'Laura Gómez')], cardId: 'cre' }),
    base({ description: 'Viaje a Cartagena', category: 'entertainment', amount: 3600000, isShared: true, sharedType: 'expense_share', sharedOwnerUid: ME, sharedAmount: 900000, sharedParticipants: [p(ME, 'Andres'), p('u1', 'Laura Gómez'), p('u2', 'Pedro Ruiz'), p('u3', 'Ana Díaz')] }),
    base({ description: 'Gasolina paseo', category: 'transport', amount: 80000, isShared: true, sharedType: 'expense_share', sharedOwnerUid: 'u2', sharedAmount: 40000, sharedParticipants: [p('u2', 'Pedro Ruiz'), p(ME, 'Andres')] }),
    base({ description: 'Préstamo para el arriendo', type: 'income', category: 'other', amount: 500000, isShared: true, sharedType: 'income_claim', sharedOwnerUid: ME, sharedParticipants: [p(ME, 'Andres'), p('u1', 'Laura Gómez')] }),
    base({ description: 'Regalo de Navidad', type: 'income', category: 'other', amount: 200000, isSentIncome: true, sentByName: 'Mamá' }),
    base({ description: 'Mesada', amount: 300000, sentIncomeTransactionId: 'x', sentIncomeToName: 'Sofía', cardId: 'nq' }),
  ]],
  ['Estados', [
    base({ description: 'Arriendo del apartamento', category: 'home', amount: 1800000, isFixed: true, isPaid: true, cardId: 'deb' }),
    base({ description: 'Cena de cumpleaños pagada', amount: 150000, isPaid: true, isShared: true, sharedType: 'expense_share', sharedOwnerUid: ME, sharedAmount: 75000, sharedParticipants: [p(ME, 'Andres'), p('u1', 'Laura Gómez')], cardId: 'cre' }),
    base({ description: 'Netflix', category: 'entertainment', amount: 44900, isFixed: true, cardId: 'cre', __loading: true }),
  ]],
];

export default function Preview() {
  const { colors, isDark, setThemeMode, setPaletteId, paletteId } = useTheme() as any;
  const noop = () => {};
  const Section = ({ title, children }: any) => (
    <View style={{ marginBottom: 18 }}>
      <Text style={{ color: colors.textSecondary, fontSize: 11, fontWeight: '700', marginBottom: 6, marginLeft: 4 }}>{title}</Text>
      <View style={{ borderRadius: 20, overflow: 'hidden', backgroundColor: colors.surface }}>{children}</View>
    </View>
  );
  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ padding: 16, width: '100%', maxWidth: 390, alignSelf: 'center' }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
        {[['Claro', () => setThemeMode('light')], ['Oscuro', () => setThemeMode('dark')]].map(([l, f]: any) => (
          <TouchableOpacity key={l} onPress={f} accessibilityRole="button" style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: colors.primary }}>
            <Text style={{ color: '#fff', fontSize: 12 }}>{l}</Text>
          </TouchableOpacity>
        ))}
        {PALETTES.slice(0, 6).map((p: any) => (
          <TouchableOpacity key={p.id} onPress={() => setPaletteId(p.id)} accessibilityRole="button" style={{ paddingHorizontal: 8, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: p.id === paletteId ? colors.primaryLight : colors.surface }}>
            <Text style={{ color: colors.textPrimary, fontSize: 11 }}>{p.id}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <Text style={{ color: colors.textSecondary, fontSize: 11, marginBottom: 10 }}>{`Prueba visual del card C · ${isDark ? 'oscuro' : 'claro'} · ${paletteId}`}</Text>
      {GROUPS.map(([title, rows]) => (
        <Section key={title} title={`Historial · ${title}`}>
          {rows.map((r, i) => (
            <HistoryRow key={r.id} item={r} isLast={i === rows.length - 1} onPress={noop} onLongPress={noop}
              cardsMap={cards} customCatMap={custom} paidLoading={!!r.__loading} onTogglePaid={noop} onDelete={noop} />
          ))}
        </Section>
      ))}
      <Section title="Home">
        {[GROUPS[0][1][1], GROUPS[0][1][4], GROUPS[1][1][3], GROUPS[2][1][0], GROUPS[2][1][4]].map((r, i, a) => (
          <HomeRow key={r.id + 'h'} item={{ ...r, date: ago([5, 180, 1500, 4000, 9000][i]) }} isLast={i === a.length - 1} onPress={noop} cardsMap={cards} customCatMap={custom} />
        ))}
      </Section>
    </ScrollView>
  );
}
