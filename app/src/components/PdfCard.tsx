import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { pdfTitle, type PdfSource } from '../pdf';
import { PdfViewer } from './PdfViewer';
import { fonts, useTheme } from '../theme';

/** Önizlemeyi açan durum + pencere; kart ve "PDF" düğmesi ortak kullanır. */
export function usePdfViewer(source: PdfSource | null) {
  const [open, setOpen] = useState(false);
  return {
    show: () => {
      Haptics.selectionAsync().catch(() => {});
      setOpen(true);
    },
    viewer: source && open ? <PdfViewer visible source={source} onClose={() => setOpen(false)} /> : null,
  };
}

export function PdfCard({ source, onPress }: { source: PdfSource; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.card, { borderColor: t.border, backgroundColor: pressed ? t.hover : t.surface }]}
      accessibilityLabel="PDF’i görüntüle"
    >
      <Ionicons name="document-text-outline" size={26} color={t.accent} />
      <View style={{ flex: 1 }}>
        <Text numberOfLines={2} style={{ color: t.text, fontSize: 15.5, fontFamily: fonts.sansMedium }}>
          {pdfTitle(source)}
        </Text>
        <Text style={{ color: t.muted, fontSize: 13, fontFamily: fonts.sans }}>PDF · görüntülemek için dokunun</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={t.muted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 16, padding: 14, marginTop: 8, marginBottom: 10 },
});
