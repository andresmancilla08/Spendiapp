import { forwardRef, useCallback, useImperativeHandle, useRef } from 'react';
import { Animated, Easing, Platform, ViewStyle } from 'react-native';
import { useFocusEffect } from 'expo-router';

export interface ScreenTransitionRef {
  animateOut: (callback: () => void) => void;
}

interface Props {
  children: React.ReactNode;
  style?: ViewStyle;
}

const ScreenTransition = forwardRef<ScreenTransitionRef, Props>(
  ({ children, style }, ref) => {
    const opacity = useRef(new Animated.Value(0)).current;
    const translateY = useRef(new Animated.Value(18)).current;
    const activeAnimation = useRef<Animated.CompositeAnimation | null>(null);

    useFocusEffect(
      useCallback(() => {
        opacity.setValue(0);
        translateY.setValue(18);
        const animation = Animated.parallel([
          Animated.timing(opacity, {
            toValue: 1,
            duration: 300,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: Platform.OS !== 'web',
          }),
          Animated.timing(translateY, {
            toValue: 0,
            duration: 300,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: Platform.OS !== 'web',
          }),
        ]);
        activeAnimation.current = animation;
        animation.start(({ finished }) => {
          if (!finished) {
            opacity.setValue(1);
            translateY.setValue(0);
          }
        });
        return () => {
          animation.stop();
        };
      }, []),
    );

    useImperativeHandle(ref, () => ({
      animateOut: (callback: () => void) => {
        if (activeAnimation.current) activeAnimation.current.stop();
        const animation = Animated.parallel([
          Animated.timing(opacity, {
            toValue: 0,
            duration: 220,
            easing: Easing.in(Easing.cubic),
            useNativeDriver: Platform.OS !== 'web',
          }),
          Animated.timing(translateY, {
            toValue: -12,
            duration: 220,
            easing: Easing.in(Easing.cubic),
            useNativeDriver: Platform.OS !== 'web',
          }),
        ]);
        activeAnimation.current = animation;
        animation.start(() => callback());
      },
    }));

    // En web NO se transforma.
    //
    // WebKit rasteriza una capa transformada UNA vez, al tamaño y la posición con
    // que nace, y luego reescala esa textura. La capa nacía en scale 0.985 y
    // translateY 18, así que al asentarse en 1/0 el contenido se quedaba borroso
    // — y como esto envuelve TODAS las vistas, era toda la app. En Safari con
    // barra de URL se recomponía y no se notaba; en la PWA instalada la capa
    // queda promovida y el desenfoque no se va nunca.
    //
    // Es el mismo problema que HomeHeader ya había documentado para `scale`
    // (ver su comentario): allí se resolvió quitándolo en web. Aquí seguía vivo,
    // y además con translateY, que promueve la capa igual.
    //
    // El fade se queda: la opacidad no rasteriza geometría.
    const transform = Platform.OS === 'web' ? [] : [{ translateY }];

    return (
      <Animated.View style={[{ flex: 1, opacity, transform }, style]}>
        {children}
      </Animated.View>
    );
  },
);

ScreenTransition.displayName = 'ScreenTransition';

export default ScreenTransition;
