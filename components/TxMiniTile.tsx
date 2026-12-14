// components/TxMiniTile.tsx
// Icono de categoría en miniatura (22px) para la fila de abajo del card de movimiento
// (diseño C: el nombre va arriba a todo el ancho y ya no hay columna de ícono).
import { View, StyleSheet } from 'react-native';
import CategoryIcon from './CategoryIcon';

export default function TxMiniTile({ icon, tint }: { icon: string; tint: string }) {
  return (
    <View style={[styles.tile, { backgroundColor: `${tint}1E` }]}>
      <CategoryIcon icon={icon} size={13} color={tint} />
    </View>
  );
}

const styles = StyleSheet.create({
  tile: {
    width: 22,
    height: 22,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
});
