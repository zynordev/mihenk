import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, FlatList, Image, Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { ApiError } from '../api';
import { createPdf, openPdf, pdfTitle, sharePdf, type Pdf, type PdfSource } from '../pdf';
import { fonts, useTheme } from '../theme';

const GAP = 12;

/** PDF önizleme: sayfalar tam ekranda alt alta; dokununca büyür. Üstte metin görünümü, paylaşma ve dışarıda açma. */
export function PdfViewer({ source, visible, onClose }: { source: PdfSource; visible: boolean; onClose: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width: winW } = useWindowDimensions();
  const [pdf, setPdf] = useState<Pdf | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'view' | 'text'>('view');
  const [zoom, setZoom] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!visible) return;
    let live = true;
    setTab('view');
    setZoom(false);
    setError(null);
    setPdf(null);
    createPdf(source)
      .then((p) => live && setPdf(p))
      .catch((e) => live && setError(e instanceof ApiError ? e.message : 'PDF hazırlanamadı.'));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, source.content]);

  const act = async (fn: (p: Pdf) => Promise<void>) => {
    if (!pdf) return;
    try {
      await fn(pdf);
    } catch {
      setError('PDF açılamadı.');
    }
  };
  const copy = async () => {
    await Clipboard.setStringAsync(source.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const web = Platform.OS === 'web';
  const pageW = web ? Math.min(winW - GAP * 2, zoom ? 1300 : 860) : (winW - GAP * 2) * (zoom ? 2.2 : 1);
  const Btn = ({ icon, label, on, onPress, disabled }: { icon: keyof typeof Ionicons.glyphMap; label: string; on?: boolean; onPress: () => void; disabled?: boolean }) => (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.btn, { backgroundColor: on ? t.surface2 : pressed ? t.hover : 'transparent', opacity: disabled ? 0.4 : 1 }]}
      accessibilityLabel={label}
      accessibilityState={{ selected: !!on }}
    >
      <Ionicons name={icon} size={21} color={t.text} />
    </Pressable>
  );

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <View style={{ flex: 1, backgroundColor: t.surface2, paddingTop: insets.top }}>
        <View style={[styles.head, { backgroundColor: t.bg, borderColor: t.border }]}>
          <Btn icon="close" label="Önizlemeyi kapat" onPress={onClose} />
          <Text numberOfLines={1} style={[styles.title, { color: t.text }]}>
            {pdfTitle(source)}
          </Text>
          <Btn icon="eye-outline" label="Önizleme" on={tab === 'view'} onPress={() => setTab('view')} />
          <Btn icon="code-slash-outline" label="Metin" on={tab === 'text'} onPress={() => setTab('text')} />
          <Btn icon="open-outline" label="PDF okuyucuda aç" disabled={!pdf} onPress={() => act((p) => openPdf(p.file))} />
          <Btn icon="share-social-outline" label="Paylaş veya kaydet" disabled={!pdf} onPress={() => act((p) => sharePdf(p.file))} />
        </View>

        {tab === 'text' ? (
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 24 }}>
            <Pressable onPress={copy} hitSlop={8} style={styles.copy} accessibilityLabel="Metni kopyala">
              <Ionicons name={copied ? 'checkmark' : 'copy-outline'} size={16} color={t.muted} />
              <Text style={{ color: t.muted, fontSize: 13.5, fontFamily: fonts.sans }}>{copied ? 'Kopyalandı' : 'Kopyala'}</Text>
            </Pressable>
            <Text selectable style={{ color: t.text, fontSize: 13.5, lineHeight: 21, fontFamily: fonts.mono }}>
              {source.content}
            </Text>
          </ScrollView>
        ) : error || (pdf && !pdf.pages.length) ? (
          <View style={styles.center}>
            <Text style={{ color: t.muted, textAlign: 'center', fontFamily: fonts.sans, fontSize: 15 }}>
              {error ?? 'Önizleme gösterilemiyor; belgeyi üstteki düğmelerle açabilirsiniz.'}
            </Text>
          </View>
        ) : !pdf ? (
          <View style={styles.center}>
            <ActivityIndicator size={30} color={t.accent} />
            <Text style={{ color: t.muted, fontFamily: fonts.sans, fontSize: 14 }}>Hazırlanıyor…</Text>
          </View>
        ) : (
          <ScrollView horizontal scrollEnabled={zoom} contentContainerStyle={web ? { flexGrow: 1, justifyContent: 'center' } : { width: pageW + GAP * 2 }}>
            <FlatList
              data={pdf.pages}
              keyExtractor={(_, i) => String(i)}
              windowSize={5}
              initialNumToRender={2}
              contentContainerStyle={{ padding: GAP, gap: GAP, paddingBottom: insets.bottom + GAP }}
              renderItem={({ item, index }) => (
                <Pressable onPress={() => setZoom((z) => !z)} accessibilityLabel={`Sayfa ${index + 1}`} accessibilityHint="Büyütmek için dokunun">
                  <Image source={{ uri: item.src }} style={{ width: pageW, height: (pageW * item.h) / item.w, backgroundColor: '#fff', borderRadius: 2 }} />
                </Pressable>
              )}
            />
          </ScrollView>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 6, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth },
  title: { flex: 1, fontSize: 15.5, fontFamily: fonts.sansMedium, paddingHorizontal: 4 },
  btn: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 32 },
  copy: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-end', marginBottom: 10 },
});
