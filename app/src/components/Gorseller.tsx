import { memo, useEffect, useState } from 'react';
import { Image, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { API_BASE } from '../config';
import { fonts, useTheme } from '../theme';

type Gorsel = { src: string; w: number; h: number; baslik: string; sayfa: string; eser: string; lisans: string };
const bellek = new Map<string, Promise<Gorsel[]>>();
function getir(konu: string) {
  let j = bellek.get(konu);
  if (!j) {
    const [q, en = ''] = konu.split('|').map((x) => x.trim());
    j = fetch(`${API_BASE}/api/gorsel?q=${encodeURIComponent(q)}&en=${encodeURIComponent(en)}`)
      .then((r) => (r.ok ? r.json() : { gorseller: [] }))
      .then((d: { gorseller?: Gorsel[] }) => d.gorseller ?? []);
    j.then((l) => !l.length && bellek.delete(konu)).catch(() => bellek.delete(konu));
    if (bellek.size > 60) bellek.delete(bellek.keys().next().value as string);
    bellek.set(konu, j);
  }
  return j;
}

/** <gorsel>konu | arama</gorsel> etiketini metinden ayırır; yarım kalmış etiketi de gizler. */
export function gorselAyir(s: string): { metin: string; konu: string | null } {
  const m = /<gorsel>([^<\n]{2,120})<\/gorsel>/i.exec(s);
  return { metin: s.replace(/<gorsel>[^<\n]*(?:<\/gorsel>|<?\/?[a-z]*$)/gi, '').replace(/<\/?g?o?r?s?e?l?$/i, '').trimEnd(), konu: m ? m[1].trim() : null };
}

/** Yanıtın altında 2-3 fotoğraf; dokununca büyür, kaynağı ve lisansı yazar. */
export const Gorseller = memo(function Gorseller({ konu }: { konu: string }) {
  const t = useTheme();
  const { width, height } = useWindowDimensions();
  const [l, setL] = useState<Gorsel[] | null>(null);
  const [bozuk, setBozuk] = useState<string[]>([]);
  const [ac, setAc] = useState<number | null>(null);
  useEffect(() => {
    let canli = true;
    getir(konu).then((x) => canli && setL(x)).catch(() => canli && setL([]));
    return () => {
      canli = false;
    };
  }, [konu]);
  const g = l?.filter((x) => !bozuk.includes(x.src));
  if (g && !g.length) return null;
  const B = ac != null ? g?.[ac] : null;
  const k = B ? Math.min((width - 40) / B.w, (height - 170) / B.h, 1.7) : 1;
  return (
    <View style={{ marginTop: 6, marginBottom: 10 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {(g ?? [null, null, null]).map((x, i) =>
          x ? (
            <Pressable key={x.src} onPress={() => setAc(i)} accessibilityRole="imagebutton" accessibilityLabel={`${x.baslik}, büyüt`}>
              <Image
                source={{ uri: API_BASE + x.src }}
                onError={() => setBozuk((b) => [...b, x.src])}
                style={[st.kucuk, { width: Math.max(120, Math.min(270, (170 * x.w) / x.h)), backgroundColor: t.surface2 }]}
                resizeMode="cover"
              />
            </Pressable>
          ) : (
            <View key={i} style={[st.kucuk, { width: 210, backgroundColor: t.surface2 }]} />
          ),
        )}
      </ScrollView>
      <Modal visible={!!B} transparent animationType="fade" onRequestClose={() => setAc(null)} statusBarTranslucent>
        {B ? (
          <View style={st.perde}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setAc(null)} accessibilityLabel="Kapat" />
            <Image source={{ uri: API_BASE + B.src }} style={{ width: B.w * k, height: B.h * k, borderRadius: 10 }} resizeMode="contain" />
            <View style={{ maxWidth: 620, marginTop: 14, alignItems: 'center', gap: 4 }}>
              <Text style={{ color: '#fff', fontSize: 15, fontFamily: fonts.sansSemi, textAlign: 'center' }}>{B.baslik}</Text>
              <Pressable onPress={() => Linking.openURL(B.sayfa).catch(() => {})} accessibilityRole="link" hitSlop={8}>
                <Text style={{ color: '#c9c7c2', fontSize: 13, fontFamily: fonts.sans, textAlign: 'center', textDecorationLine: 'underline' }}>
                  {[B.eser, B.lisans].filter(Boolean).join(' · ')}
                </Text>
              </Pressable>
              {!B.lisans ? <Text style={{ color: '#8f8d88', fontSize: 12, fontFamily: fonts.sans }}>Görsel telifli olabilir · Brave Search ile bulundu</Text> : null}
            </View>
            {g!.length > 1 ? (
              <View style={{ flexDirection: 'row', gap: 12, marginTop: 14 }}>
                {([['chevron-back', -1, 'Önceki'], ['chevron-forward', 1, 'Sonraki']] as const).map(([ic, y, ad]) => (
                  <Pressable key={ad} onPress={() => setAc((ac! + y + g!.length) % g!.length)} style={st.yuvar} accessibilityLabel={ad}>
                    <Ionicons name={ic} size={20} color="#fff" />
                  </Pressable>
                ))}
              </View>
            ) : null}
            <Pressable onPress={() => setAc(null)} style={[st.yuvar, { position: 'absolute', right: 18, top: 24 }]} accessibilityLabel="Görseli kapat">
              <Ionicons name="close" size={22} color="#fff" />
            </Pressable>
          </View>
        ) : null}
      </Modal>
    </View>
  );
});

const st = StyleSheet.create({
  kucuk: { height: 170, borderRadius: 14 },
  perde: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,.88)', padding: 20 },
  yuvar: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,.14)' },
});
