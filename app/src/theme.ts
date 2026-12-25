import { createContext, useContext } from 'react';
import { useColorScheme } from 'react-native';
import { Easing } from 'react-native-reanimated';

export type ThemePref = 'system' | 'light' | 'dark';

// Renkler bilge.bilgicoderteam.tr'deki CSS değişkenlerinden alınmıştır (:root ve [data-tema="koyu"]).
const light = {
  dark: false,
  bg: '#F4F3F0', // --zemin
  side: '#ECEAE4', // --zemin-yan
  surface: '#FFFFFF', // --yuzey
  surface2: '#ECEAE4', // --yuzey-2
  hover: 'rgba(17, 18, 20, 0.05)',
  border: '#E5E3DD', // --cizgi
  strong: '#111214', // --cizgi-guclu
  text: '#111214', // --yazi
  body: '#111214', // --metin
  muted: '#5B5A55', // --ikincil (WCAG AA >= 4.5:1 bg/surface/surface2)
  faint: '#686660', // --soluk (WCAG AA >= 4.5:1 bg/surface/surface2)
  accent: '#E30613', // --kirmizi
  accentPressed: '#C20510',
  accentSoft: 'rgba(227, 6, 19, 0.08)',
  selection: 'rgba(227, 6, 19, 0.20)',
  accentText: '#FFFFFF',
  userBubble: '#ECEAE4',
  userText: '#111214',
  ok: '#15803D',
  busy: '#B45309',
  danger: '#E30613',
  codeBg: '#ECEAE4',
  backdrop: 'rgba(17, 18, 20, 0.32)',
  shadow: '#111214',
};

const dark: typeof light = {
  dark: true,
  bg: '#0C0D0F',
  side: '#131417',
  surface: '#17181B',
  surface2: '#1F2024',
  hover: 'rgba(244, 243, 240, 0.06)',
  border: '#2B2C30',
  strong: '#F4F3F0',
  text: '#F4F3F0',
  body: '#E5E3DD',
  muted: '#A6A39D',
  faint: '#8E8B84',
  accent: '#E30613',
  accentPressed: '#C20510',
  accentSoft: 'rgba(227, 6, 19, 0.14)',
  selection: 'rgba(227, 6, 19, 0.32)',
  accentText: '#FFFFFF',
  userBubble: '#1F2024',
  userText: '#F4F3F0',
  ok: '#22C55E',
  busy: '#F59E0B',
  danger: '#FF4D57',
  codeBg: '#1F2024',
  backdrop: 'rgba(0, 0, 0, 0.55)',
  shadow: '#000000',
};

export type Theme = typeof light;

export const fonts = {
  sans: 'Barlow_400Regular',
  sansMedium: 'Barlow_500Medium',
  sansSemi: 'Barlow_600SemiBold',
  serif: 'Newsreader_400Regular',
  serifMedium: 'Newsreader_500Medium',
  mono: 'IBMPlexMono_400Regular',
};

// Hareket sabitleri: emilkowalski/skills (animate-expo, STANDARDS.md) ve Material 3 token rehberinden alinmistir.
// Guclu ease-out giris/cikislarda aninda yanit hissi verir; cikislar girislerden ~%20 daha hizlidir.
export const easeOut = Easing.bezier(0.23, 1, 0.32, 1);
export const easeInOut = Easing.bezier(0.77, 0, 0.175, 1);
export const easeSheet = Easing.bezier(0.32, 0.72, 0, 1);
export const ease = easeOut;

export const duration = {
  press: 120,
  micro: 160,
  enter: 220,
  exit: 175,
  sheetEnter: 280,
  sheetExit: 220,
} as const;

// Reanimated 4 / Apple iki parametreli yaylar (dampingRatio = 1 asmasiz, 0.8 hafif canli)
export const springs = {
  settle: { duration: 400, dampingRatio: 1 },
  snap: { duration: 400, dampingRatio: 0.8 },
  sheet: { duration: 300, dampingRatio: 0.8, overshootClamping: true },
  dismiss: { duration: 300, dampingRatio: 1, overshootClamping: true },
} as const;

export const spring = springs.sheet;

export function resolveTheme(pref: ThemePref, system: string | null | undefined): Theme {
  const mode = pref === 'system' ? (system === 'dark' ? 'dark' : 'light') : pref;
  return mode === 'dark' ? dark : light;
}

export const ThemeContext = createContext<Theme>(light);
export const useTheme = () => useContext(ThemeContext);
export { useColorScheme };
