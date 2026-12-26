import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { renderLatexSvg } from '../latex';
import { formulYaz } from '../metin';
import { fonts, useTheme } from '../theme';

type Props = {
  tex: string;
  display: boolean;
};

/**
 * Gercek vektor LaTeX bileseni (MathJax SVG -> react-native-svg SvgXml).
 * Uzun basildiginda ham LaTeX kaynagini panoya kopyalar; hata durumunda okunur Unicode metne duser.
 */
export function MathSvg({ tex, display }: Props) {
  const t = useTheme();
  const [copied, setCopied] = useState(false);

  const svg = useMemo(() => renderLatexSvg(tex, display, t.body, display ? 18 : 17), [tex, display, t.body]);

  const copyTex = async () => {
    await Clipboard.setStringAsync(display ? `$$\n${tex}\n$$` : `$${tex}$`);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  if (!svg) {
    return (
      <Text selectable selectionColor={t.selection} style={[styles.fallback, display && styles.fallbackBlock, { color: t.body }]}>
        {formulYaz(tex)}
      </Text>
    );
  }

  const content = (
    <Pressable
      onLongPress={copyTex}
      accessibilityRole="text"
      accessibilityLabel={display ? 'Matematik formülü. Kopyalamak için basılı tutun.' : 'Formül. Kopyalamak için basılı tutun.'}
      style={({ pressed }) => [display ? styles.blockInner : styles.inlineInner, pressed && { opacity: 0.72 }]}
    >
      <SvgXml xml={svg.xml} width={svg.width} height={svg.height} />
      {copied ? (
        <View style={[styles.copiedBadge, { backgroundColor: t.surface2, borderColor: t.border }]}>
          <Ionicons name="checkmark" size={12} color={t.ok} />
          <Text style={[styles.copiedText, { color: t.ok }]}>LaTeX</Text>
        </View>
      ) : null}
    </Pressable>
  );

  if (display) {
    return (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.blockScroll}
        contentContainerStyle={styles.blockContent}
      >
        {content}
      </ScrollView>
    );
  }

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.inlineScroll}
      contentContainerStyle={styles.inlineContent}
    >
      {content}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  blockScroll: { marginVertical: 10 },
  blockContent: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 4 },
  blockInner: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6, paddingVertical: 2 },
  inlineScroll: { marginVertical: 4 },
  inlineContent: { alignItems: 'center', paddingHorizontal: 2 },
  inlineInner: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  fallback: { fontFamily: fonts.sans, fontSize: 17, lineHeight: 27 },
  fallbackBlock: { marginVertical: 8, textAlign: 'center' },
  copiedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    marginTop: 4,
  },
  copiedText: { fontSize: 11, fontFamily: fonts.sansMedium },
});
