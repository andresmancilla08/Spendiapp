/**
 * Hoja inferior genérica: fondo que se oscurece, hoja que sube desde abajo,
 * título y descripción opcionales. La usan Perfil (apariencia, descargar datos,
 * borrar cuenta) y Avisos (hora, No molestar).
 *
 * Movimiento corto (180 ms) y nada con reduce-motion. Ancho tope 768 y centrada,
 * como pide la convención de hojas (docs/contexto/convenciones.md).
 */
import { useEffect, useRef, type ReactNode } from 'react';
import {
  Animated, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../context/ThemeContext';
import { useMotion } from '../hooks/useMotion';
import { Fonts } from '../config/fonts';

interface BottomSheetProps {
  visible: boolean;
  onClose: () => void;
  title: string;
  description?: string | ReactNode;
  children?: ReactNode;
  /** Mientras algo se está guardando, tocar fuera no cierra. */
  dismissable?: boolean;
}

const NATIVE = Platform.OS !== 'web';

export default function BottomSheet({
  visible, onClose, title, description, children, dismissable = true,
}: BottomSheetProps) {
  const { colors } = useTheme();
  const { reduceMotion } = useMotion();
  const insets = useSafeAreaInsets();
  const y = useRef(new Animated.Value(400)).current;
  const fade = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!visible) return;
    if (reduceMotion) {
      y.setValue(0);
      fade.setValue(1);
      return;
    }
    y.setValue(400);
    fade.setValue(0);
    const anim = Animated.parallel([
      Animated.timing(fade, { toValue: 1, duration: 180, useNativeDriver: NATIVE }),
      Animated.timing(y, { toValue: 0, duration: 180, useNativeDriver: NATIVE }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [visible, reduceMotion]);

  const close = () => { if (dismissable) onClose(); };

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={close} statusBarTranslucent>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.overlay, opacity: fade }]}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={close}
          accessibilityRole="button"
          accessibilityLabel={title}
          importantForAccessibility="no"
        />
      </Animated.View>
      <KeyboardAvoidingView
        style={styles.layer}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        pointerEvents="box-none"
      >
        <Animated.View
          accessibilityViewIsModal
          style={[
            styles.sheet,
            { backgroundColor: colors.surface, paddingBottom: Math.max(insets.bottom, 16) + 12, transform: [{ translateY: y }] },
          ]}
        >
          <View style={[styles.grab, { backgroundColor: colors.border }]} />
          <ScrollView bounces={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
            <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>{title}</Text>
            {description ? (
              typeof description === 'string'
                ? <Text style={[styles.desc, { color: colors.textSecondary }]}>{description}</Text>
                : description
            ) : null}
            {children}
          </ScrollView>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  layer: { flex: 1, justifyContent: 'flex-end', alignItems: 'center' },
  sheet: {
    width: '100%',
    maxWidth: 768,
    maxHeight: '92%',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingTop: 10,
  },
  grab: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, marginBottom: 8 },
  content: { paddingHorizontal: 22, paddingTop: 6, gap: 10 },
  title: { fontSize: 19, fontFamily: Fonts.bold, textAlign: 'center' },
  desc: { fontSize: 14, lineHeight: 21, fontFamily: Fonts.regular, textAlign: 'center' },
});
