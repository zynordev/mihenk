import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { Conversation } from '../db';
import { onayla } from '../sor';
import { fonts, useTheme } from '../theme';

type Hov = { hovered?: boolean; pressed: boolean };
function grup(ts: number) {
  const g = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const f = (g(new Date()) - g(new Date(ts))) / 86_400_000;
  return f <= 0 ? 'Bugün' : f <= 1 ? 'Dün' : f <= 7 ? 'Son 7 gün' : new Date(ts).toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });
}

export function DrawerContent(p: {
  items: Conversation[];
  currentId: string | null;
  onOpen: (c: Conversation) => void;
  onNew: () => void;
  onDelete: (c: Conversation) => void;
  onSettings: () => void;
  quota?: number | null;
}) {
  const t = useTheme();
  const [ara, setAra] = useState<string | null>(null);
  const gruplar = useMemo(() => {
    const q = (ara ?? '').trim().toLocaleLowerCase('tr');
    const m = new Map<string, Conversation[]>();
    for (const c of p.items) {
      if (q && !c.title.toLocaleLowerCase('tr').includes(q)) continue;
      const g = grup(c.updatedAt);
      m.set(g, [...(m.get(g) ?? []), c]);
    }
    return [...m];
  }, [p.items, ara]);

  const Satir = ({ icon, label, onPress, kirmizi }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; kirmizi?: boolean }) => (
    <Pressable onPress={onPress} accessibilityLabel={label} style={(s) => [st.satir, (s as Hov).hovered && { backgroundColor: t.hover }]}>
      <View style={[st.simge, kirmizi && { backgroundColor: t.accent }]}>
        <Ionicons name={icon} size={kirmizi ? 16 : 17} color={kirmizi ? t.accentText : t.muted} />
      </View>
      <Text style={[st.yazi, { color: t.text }]}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ flex: 1 }}>
      <Text style={[st.ad, { color: t.text }]}>Mihenk</Text>
      <View style={{ paddingHorizontal: 8, gap: 1 }}>
        <Satir icon="add" label="Yeni sohbet" onPress={p.onNew} kirmizi />
        {ara == null ? (
          <Satir icon="search" label="Sohbetlerde ara" onPress={() => setAra('')} />
        ) : (
          <View style={[st.satir, { backgroundColor: t.surface2 }]}>
            <View style={st.simge}>
              <Ionicons name="search" size={16} color={t.muted} />
            </View>
            <TextInput
              autoFocus
              value={ara}
              onChangeText={setAra}
              onBlur={() => !ara && setAra(null)}
              onKeyPress={(e) => e.nativeEvent.key === 'Escape' && setAra(null)}
              placeholder="Sohbetlerde ara"
              placeholderTextColor={t.faint}
              style={[st.yazi, { color: t.text, flex: 1, minWidth: 0, outlineStyle: 'none' } as object]}
            />
          </View>
        )}
      </View>
      <ScrollView style={{ flex: 1, marginTop: 10 }} contentContainerStyle={{ paddingHorizontal: 8, paddingBottom: 12 }}>
        {!gruplar.length ? <Text style={[st.bos, { color: t.faint }]}>{ara ? 'Eşleşen sohbet yok.' : 'Sohbetleriniz burada görünür.'}</Text> : null}
        {gruplar.map(([g, l]) => (
          <View key={g}>
            <Text style={[st.grup, { color: t.faint }]}>{g}</Text>
            {l.map((c) => (
              <div key={c.id} className="mh-sohbet">
                <Pressable onPress={() => p.onOpen(c)} style={(s) => [st.sohbet, c.id === p.currentId ? { backgroundColor: t.surface2 } : (s as Hov).hovered && { backgroundColor: t.hover }]}>
                  <Text numberOfLines={1} style={[st.yazi, { color: c.id === p.currentId ? t.text : t.body }]}>
                    {c.title}
                  </Text>
                </Pressable>
                <div className="mh-sil">
                  <Pressable onPress={() => onayla('Sohbeti sil', `"${c.title}" silinsin mi?`, () => p.onDelete(c))} accessibilityLabel={`${c.title} sohbetini sil`} style={(s) => [st.sil, { backgroundColor: (s as Hov).hovered ? t.border : t.surface2 }]}>
                    <Ionicons name="trash-outline" size={14} color={t.muted} />
                  </Pressable>
                </div>
              </div>
            ))}
          </View>
        ))}
      </ScrollView>
      <View style={[st.alt, { borderColor: t.border }]}>
        {p.quota != null ? (
          <View style={{ paddingHorizontal: 10, paddingBottom: 8 }} accessibilityLabel={`Bugünkü hak yüzde ${Math.round(p.quota * 100)}`}>
            <Text style={{ color: t.faint, fontSize: 12, fontFamily: fonts.sans }}>Bugünkü hakkınız %{p.quota > 0 ? Math.max(1, Math.round(p.quota * 100)) : 0}</Text>
            <View style={{ height: 3, borderRadius: 2, backgroundColor: t.surface2, marginTop: 6, overflow: 'hidden' }}>
              <View style={{ height: 3, borderRadius: 2, width: `${p.quota * 100}%`, backgroundColor: p.quota < 0.2 ? t.accent : t.muted }} />
            </View>
          </View>
        ) : null}
        <a className="mh-link" href="/indir">
          <View style={st.satir}>
            <View style={st.simge}>
              <Ionicons name="phone-portrait-outline" size={16} color={t.muted} />
            </View>
            <Text style={[st.yazi, { color: t.text }]}>Telefona indir</Text>
          </View>
        </a>
        <Satir icon="settings-outline" label="Ayarlar" onPress={p.onSettings} />
        <Text style={{ color: t.faint, fontSize: 12, fontFamily: fonts.sans, paddingHorizontal: 10, paddingTop: 8 }}>
          <a className="mh-ic" href="https://hkyazilim.com.tr" target="_blank" rel="noopener">HK Yazılım</a>
          {' ve '}
          <a className="mh-ic" href="https://bilgicoderteam.tr" target="_blank" rel="noopener">BilgiCoderTeam</a>
        </Text>
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  ad: { fontSize: 21, lineHeight: 34, fontFamily: fonts.serifMedium, letterSpacing: -0.3, marginLeft: 54, marginTop: 9, marginBottom: 12 },
  satir: { flexDirection: 'row', alignItems: 'center', gap: 9, minHeight: 36, borderRadius: 9, paddingHorizontal: 7 },
  simge: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  yazi: { fontSize: 14.5, fontFamily: fonts.sans },
  grup: { fontSize: 12, fontFamily: fonts.sansMedium, paddingHorizontal: 10, paddingTop: 14, paddingBottom: 5 },
  sohbet: { height: 34, justifyContent: 'center', borderRadius: 8, paddingLeft: 10, paddingRight: 10 },
  sil: { width: 26, height: 26, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
  bos: { fontSize: 13.5, fontFamily: fonts.sans, paddingHorizontal: 10, paddingTop: 10 },
  alt: { borderTopWidth: 1, paddingHorizontal: 8, paddingTop: 10, paddingBottom: 10 },
});
