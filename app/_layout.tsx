import Preview from './preview';
import '../config/i18n';
import { ThemeProvider } from '../context/ThemeContext';
import { useFonts, Montserrat_400Regular, Montserrat_500Medium, Montserrat_600SemiBold, Montserrat_700Bold, Montserrat_800ExtraBold } from '@expo-google-fonts/montserrat';
import { DMMono_400Regular, DMMono_500Medium } from '@expo-google-fonts/dm-mono';
import { ToastProvider } from '../context/ToastContext';

export default function Root() {
  const [loaded] = useFonts({ Montserrat_400Regular, Montserrat_500Medium, Montserrat_600SemiBold, Montserrat_700Bold, Montserrat_800ExtraBold, DMMono_400Regular, DMMono_500Medium });
  if (!loaded) return null;
  return <ThemeProvider><ToastProvider><Preview /></ToastProvider></ThemeProvider>;
}
