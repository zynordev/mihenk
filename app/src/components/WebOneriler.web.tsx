import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LINKS } from '../config';
import { fonts, useTheme } from '../theme';

const L: { icon: keyof typeof Ionicons.glyphMap; ad: string; metin: string }[] = [
  { icon: 'document-text-outline', ad: 'PDF hazırla', metin: 'Şu konuda PDF hazırla: ' },
  { icon: 'shapes-outline', ad: 'Soruyu çizerek çöz', metin: 'Şu soruyu şekil çizerek çöz: ' },
  { icon: 'stats-chart-outline', ad: 'Grafiğini çiz', metin: 'Şunun grafiğini çiz: ' },
  { icon: 'create-outline', ad: 'Metin yaz', metin: 'Şunun için bir metin yaz: ' },
  { icon: 'school-outline', ad: 'Ders çalış', metin: 'Bana şu konuyu anlat, sonra 5 soru sor: ' },
  { icon: 'language-outline', ad: 'Düzelt', metin: 'Şu metnin yazım ve anlatımını düzelt:\n' },
];

/** Boş sohbette yazma kutusunun altındaki kısayollar ve veri bildirimi */
export function WebOneriler({ onaylandi, disabled, onPick }: { onaylandi: boolean; disabled: boolean; onPick: (metin: string, gonder: boolean) => void }) {
  const t = useTheme();
  return (
    <View style={{ flex: 1.25, alignItems: 'center', paddingHorizontal: 16 }}>
      <View style={st.sira}>
        {L.map((o) => (
          <Pressable
            key={o.ad}
            disabled={disabled}
            onPress={() => onPick(o.metin, false)}
            style={(s) => [st.cip, { borderColor: t.border, backgroundColor: (s as { hovered?: boolean }).hovered ? t.surface2 : 'transparent' }]}
          >
            <Ionicons name={o.icon} size={15} color={t.muted} />
            <Text style={{ color: t.text, fontSize: 14, fontFamily: fonts.sans }}>{o.ad}</Text>
          </Pressable>
        ))}
      </View>
      <View style={{ flex: 1 }} />
      <nav className="mh-rehber" style={{ color: t.faint }} aria-label="Rehber">
        <a href="/yapay-zeka-ile-pdf-hazirlama">PDF hazırlama</a>
        <a href="/belge-ozetleme">Belge özetleme</a>
        <a href="/sesli-yapay-zeka">Sesli sohbet</a>
        <a href="/yapay-zeka-modelleri-karsilastirma">Modeller</a>
        <a href="/sss">Sık sorulanlar</a>
      </nav>
      <Text style={[st.not, { color: t.faint }]}>
        {onaylandi
          ? 'Yapay zekâ hata yapabilir. Önemli bilgileri doğrulayın.'
          : 'Mesaj göndererek yazdıklarınızın ve eklediklerinizin yanıt üretmek için Magibu AI’a, diğer modellerde HK Yazılım sunucusuna iletilmesini kabul edersiniz. Sohbetler yalnız bu tarayıcıda durur. '}
        {onaylandi ? null : (
          <>
            <a className="mh-ic" href={LINKS.privacy} target="_blank" rel="noopener">Gizlilik</a>
            {' · '}
            <a className="mh-ic" href={LINKS.terms} target="_blank" rel="noopener">Koşullar</a>
          </>
        )}
      </Text>
    </View>
  );
}

const st = StyleSheet.create({
  sira: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 8 },
  cip: { flexDirection: 'row', alignItems: 'center', gap: 7, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, height: 34 },
  not: { fontSize: 12, lineHeight: 17, fontFamily: fonts.sans, textAlign: 'center', maxWidth: 600, paddingBottom: 12 },
});
