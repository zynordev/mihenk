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
  muted: '#6B6B6B', // --ikincil
  faint: '#8A8882', // --soluk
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
  muted: '#A19F99',
  faint: '#75736E',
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

// Sitedeki --egri: cubic-bezier(.2, .7, .2, 1)
export const ease = Easing.bezier(0.2, 0.7, 0.2, 1);
export const spring = { damping: 22, stiffness: 240, mass: 0.9 };

export function resolveTheme(pref: ThemePref, system: string | null | undefined): Theme {
  const mode = pref === 'system' ? (system === 'dark' ? 'dark' : 'light') : pref;
  return mode === 'dark' ? dark : light;
}

export const ThemeContext = createContext<Theme>(light);
export const useTheme = () => useContext(ThemeContext);
export { useColorScheme };
