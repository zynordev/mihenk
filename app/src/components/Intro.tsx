import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as WebBrowser from 'expo-web-browser';
import { LINKS } from '../config';
import { BrandMark } from './BrandMark';
import { fonts, useTheme } from '../theme';

const ALL: { icon?: keyof typeof Ionicons.glyphMap; title: string; text: string; example?: string; points?: [string, string][] }[] = [
  {
    title: 'Mihenk’e hoş geldiniz',
    text: 'Türkçe odaklı yapay zekâ modelleri tek uygulamada. Sorunuzu yazın; isterseniz aynı soruyu başka bir modele de sorup cevapları karşılaştırın.',
  },
  {
    icon: 'document-text-outline',
    title: 'PDF isteyin, PDF alın',
    text: 'Magibu Melez belgeyi yazar ve PDF olarak verir. + düğmesinden PDF, Word, Excel ya da sunum ekleyip onun hakkında da soru sorabilirsiniz.',
    example: '“Kısa bir kira sözleşmesi PDF hazırla”',
  },
  {
    icon: 'mic-outline',
    title: 'Konuşarak sorun',
    text: 'Yazma kutusundaki kırmızı düğmeyle sesli sohbet başlar: siz konuşursunuz, Mihenk sesli cevap verir.',
    example: '“Yarın sınavım var, bana 5 soru sor”',
  },
  {
    icon: 'shield-checkmark-outline',
    title: 'Verileriniz nereye gider?',
    text: 'Yanıt üretmek için yazdıklarınız ve eklediğiniz görsel ya da dosyalar internetten gönderilir:',
    points: [
      ['Magibu Melez', 'Magibu AI’ın sunucusuna (üçüncü taraf yapay zekâ hizmeti).'],
      ['Diğer modeller ve ses', 'HK Yazılım’ın kendi sunucusuna.'],
      ['Sohbet geçmişi', `Yalnız bu ${Platform.OS === 'web' ? 'tarayıcıda' : 'telefonda'} durur; sunucumuzda saklanmaz.`],
    ],
  },
];

/**
 * İlk açılış tanıtımı. Son sayfa, verinin yapay zekâ hizmetlerine gönderilmesi için açık onaydır:
 * onay verilmeden uygulama kullanılamaz. consentOnly: tanıtımı görmüş ama onay vermemiş olanlara yalnız o sayfa.
 */
export function Intro({ visible, consented, consentOnly, onDone }: { visible: boolean; consented: boolean; consentOnly: boolean; onDone: () => void }) {
  const PAGES = consentOnly ? ALL.slice(-1) : ALL;
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [page, setPage] = useState(0);
  const ref = useRef<ComponentRef<typeof ScrollView>>(null);
  const last = page === PAGES.length - 1;

  useEffect(() => {
    if (visible) setPage(0);
  }, [visible]);

  const go = (i: number) => {
    Haptics.selectionAsync().catch(() => {});
    ref.current?.scrollTo({ x: i * width, animated: true });
    setPage(i);
  };

  return (
    <Modal visible={visible} animationType="fade" onRequestClose={() => {
        if (page > 0) go(page - 1);
        else if (consented) onDone();
      }} statusBarTranslucent navigationBarTranslucent>
      <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: insets.top, paddingBottom: insets.bottom + 16 }}>
        <View style={styles.top}>
          {!last ? (
            <Pressable onPress={() => go(PAGES.length - 1)} hitSlop={12} style={styles.skip} accessibilityLabel="Tanıtımı atla">
              <Text style={{ color: t.muted, fontSize: 15.5, fontFamily: fonts.sansMedium }}>Atla</Text>
            </Pressable>
          ) : null}
        </View>
        <ScrollView
          ref={ref}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / width))}
          style={{ flex: 1 }}
        >
          {PAGES.map((p) => (
            <ScrollView key={p.title} style={{ width }} contentContainerStyle={styles.page} showsVerticalScrollIndicator={false}>
              <View style={[styles.art, p.icon && { backgroundColor: t.accentSoft }]}>
                {p.icon ? <Ionicons name={p.icon} size={54} color={t.accent} /> : <BrandMark size={104} />}
              </View>
              <Text style={[styles.title, { color: t.text }]}>{p.title}</Text>
              <Text style={[styles.text, { color: t.muted }]}>{p.text}</Text>
              {p.points ? (
                <View style={styles.points}>
                  {p.points.map(([a, b]) => (
                    <Text key={a} style={{ color: t.muted, fontSize: 15.5, lineHeight: 22, fontFamily: fonts.sans }}>
                      <Text style={{ color: t.text, fontFamily: fonts.sansSemi }}>{a}: </Text>
                      {b}
                    </Text>
                  ))}
                  <Text style={{ color: t.muted, fontSize: 14, lineHeight: 20, fontFamily: fonts.sans }}>
                    TC kimlik, sağlık ya da banka bilgisi yazmayın. Yapay zekâ hata yapabilir.{' '}
                    <Text style={{ color: t.accent }} onPress={() => WebBrowser.openBrowserAsync(LINKS.privacy)}>
                      Gizlilik
                    </Text>
                    {' · '}
                    <Text style={{ color: t.accent }} onPress={() => WebBrowser.openBrowserAsync(LINKS.terms)}>
                      Koşullar
                    </Text>
                  </Text>
                </View>
              ) : null}
              {p.example ? (
                <View style={[styles.example, { backgroundColor: t.userBubble }]}>
                  <Text style={{ color: t.userText, fontSize: 15.5, lineHeight: 22, fontFamily: fonts.sans, textAlign: 'center' }}>{p.example}</Text>
                </View>
              ) : null}
            </ScrollView>
          ))}
        </ScrollView>
        <View style={[styles.dots, PAGES.length < 2 && { opacity: 0 }]} accessibilityLabel={`Sayfa ${page + 1} / ${PAGES.length}`}>
          {PAGES.map((p, i) => (
            <View key={p.title} style={[styles.dot, { backgroundColor: i === page ? t.accent : t.border, width: i === page ? 22 : 8 }]} />
          ))}
        </View>
        <Pressable
          onPress={() => (last ? onDone() : go(page + 1))}
          style={({ pressed }) => [styles.btn, { backgroundColor: pressed ? t.accentPressed : t.accent }]}
        >
          <Text style={{ color: t.accentText, fontSize: 16.5, fontFamily: fonts.sansSemi }}>{!last ? 'Devam' : consented ? 'Tamam' : 'Kabul ediyorum'}</Text>
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  top: { height: 48, justifyContent: 'center', alignItems: 'flex-end', paddingHorizontal: 22 },
  skip: { padding: 6 },
  page: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, paddingVertical: 12 },
  art: { width: 124, height: 124, borderRadius: 40, alignItems: 'center', justifyContent: 'center', marginBottom: 30 },
  title: { fontSize: 30, lineHeight: 37, fontFamily: fonts.serif, textAlign: 'center', marginBottom: 14 },
  text: { fontSize: 16.5, lineHeight: 25, fontFamily: fonts.sans, textAlign: 'center' },
  example: { borderRadius: 20, paddingHorizontal: 18, paddingVertical: 12, marginTop: 24 },
  points: { alignSelf: 'stretch', gap: 12, marginTop: 18 },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6, marginVertical: 20 },
  dot: { height: 8, borderRadius: 4 },
  btn: { height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', marginHorizontal: 24 },
});
