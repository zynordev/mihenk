import { useMemo, useState } from 'react';
import { FlatList, Platform, Linking, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import Animated, { LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather, Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as WebBrowser from 'expo-web-browser';
import Constants from 'expo-constants';
import { Sheet } from './Sheet';
import { BrandMark } from './BrandMark';
import { getModel, MODELS, type ModelId } from '../models';
import { SELF_UPDATE } from '../update';
import { getDeviceId } from '../db';
import { onayla } from '../sor';
import * as Clipboard from 'expo-clipboard';
import type { Conversation } from '../db';
import { easeOut, fonts, useTheme, type ThemePref } from '../theme';
import { LINKS } from '../config';
import { PressableScale } from './Motion';

const tap = () => Haptics.selectionAsync().catch(() => {});
const ROW_LAYOUT = LinearTransition.duration(200).easing(easeOut);

export function ModelSheet(props: {
  visible: boolean;
  inline?: boolean;
  current: ModelId;
  webSearch: boolean;
  thinking: boolean;
  onPick: (id: ModelId) => void;
  onToggleWeb: () => void;
  onToggleThinking: () => void;
  onClose: () => void;
}) {
  const t = useTheme();
  const model = getModel(props.current);
  return (
    <Sheet visible={props.visible} title="Model" onClose={props.onClose} inline={props.inline}>
      <View style={{ paddingHorizontal: 14 }}>
      <View style={[styles.group, { backgroundColor: t.surface, borderColor: t.border }]}>
        {MODELS.map((m, i) => {
          const active = m.id === props.current;
          return (
            <Pressable
              key={m.id}
              disabled={!m.available}
              onPress={() => {
                tap();
                props.onPick(m.id);
              }}
              style={({ pressed }) => [
                styles.modelRow,
                i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: t.border },
                active && { backgroundColor: t.accentSoft },
                pressed && { backgroundColor: t.hover },
              ]}
            >
              <View style={{ flex: 1, opacity: m.available ? 1 : 0.5 }}>
                <View style={styles.inline}>
                  <Text style={[styles.modelName, { color: active ? t.accent : t.text }]}>{m.name}</Text>
                  {!m.available ? (
                    <View style={[styles.badge, { backgroundColor: t.surface2 }]}>
                      <Text style={[styles.badgeText, { color: t.muted }]}>Yakında</Text>
                    </View>
                  ) : null}
                </View>
                <Text style={[styles.modelDesc, { color: active ? t.accent : t.muted }]}>{m.description}</Text>
              </View>
              {active ? <Ionicons name="checkmark" size={22} color={t.accent} /> : null}
            </Pressable>
          );
        })}
      </View>
      <Text style={[styles.note, { color: t.muted }]}>
        Modeller {MODELS.map((m) => m.maker).join(' ve ')} tarafından geliştirilmiştir; bu uygulama bağımsızdır.
      </Text>

      {model.supportsWebSearch || model.supportsThinking ? (
        <View style={[styles.group, { backgroundColor: t.surface, borderColor: t.border, marginTop: 10 }]}>
          {model.supportsWebSearch ? (
            <ToggleRow
              icon="globe-outline"
              label="Web araması"
              hint="Güncel bilgi için internette arar"
              value={props.webSearch}
              onChange={props.onToggleWeb}
            />
          ) : null}
          {model.supportsThinking ? (
            <ToggleRow
              icon="bulb-outline"
              label="Düşünme kipi"
              hint="Yanıtlamadan önce adım adım düşünür"
              value={props.thinking}
              onChange={props.onToggleThinking}
              border={model.supportsWebSearch}
            />
          ) : null}
        </View>
      ) : null}
      </View>
    </Sheet>
  );
}

function ToggleRow(p: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  hint: string;
  value: boolean;
  onChange: () => void;
  border?: boolean;
}) {
  const t = useTheme();
  return (
    <Pressable
      onPress={() => {
        tap();
        p.onChange();
      }}
      style={[styles.toggleRow, p.border && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: t.border }]}
    >
      <Ionicons name={p.icon} size={20} color={t.text} />
      <View style={{ flex: 1 }}>
        <Text style={[styles.rowLabel, { color: t.text }]}>{p.label}</Text>
        <Text style={[styles.rowHint, { color: t.muted }]}>{p.hint}</Text>
      </View>
      <Switch
        value={p.value}
        onValueChange={() => {
          tap();
          p.onChange();
        }}
        trackColor={{ true: t.accent, false: t.surface2 }}
        thumbColor="#FFFFFF"
      />
    </Pressable>
  );
}

function dayGroup(ts: number) {
  const d = new Date(ts);
  const now = new Date();
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = (startOf(now) - startOf(d)) / 86_400_000;
  if (diff <= 0) return 'Bugün';
  if (diff <= 1) return 'Dün';
  if (diff <= 7) return 'Son 7 gün';
  return d.toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });
}

export function DrawerContent(props: {
  items: Conversation[];
  currentId: string | null;
  onOpen: (c: Conversation) => void;
  onNew: () => void;
  onDelete: (c: Conversation) => void;
  onSettings: () => void;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [q, setQ] = useState('');

  const rows = useMemo(() => {
    const filtered = q.trim()
      ? props.items.filter((c) => c.title.toLocaleLowerCase('tr').includes(q.trim().toLocaleLowerCase('tr')))
      : props.items;
    const out: ({ type: 'h'; key: string; label: string } | { type: 'c'; key: string; c: Conversation })[] = [];
    let last = '';
    for (const c of filtered) {
      const g = dayGroup(c.updatedAt);
      if (g !== last) {
        out.push({ type: 'h', key: `h-${g}`, label: g });
        last = g;
      }
      out.push({ type: 'c', key: c.id, c });
    }
    return out;
  }, [props.items, q]);

  const confirmDelete = (c: Conversation) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    onayla('Sohbeti sil', `"${c.title}" silinsin mi?`, () => props.onDelete(c));
  };

  return (
    <View style={{ flex: 1, paddingTop: insets.top + 10, paddingBottom: insets.bottom + 10 }}>
      <View style={styles.drawerHead}>
        <BrandMark size={30} />
        <Text style={[styles.drawerTitle, { color: t.text }]}>Mihenk</Text>
      </View>

      <FlatList
        style={{ flex: 1 }}
        data={rows}
        keyExtractor={(r) => r.key}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 10, paddingBottom: 12 }}
        ListEmptyComponent={
          <Text style={[styles.empty, { color: t.muted }]}>{q ? 'Eşleşen sohbet yok.' : 'Henüz sohbet yok. İlk sorunuzu sorun!'}</Text>
        }
        renderItem={({ item }) =>
          item.type === 'h' ? (
            <Text style={[styles.groupLabel, { color: t.faint }]}>{item.label}</Text>
          ) : (
            <Animated.View layout={ROW_LAYOUT}>
              <Pressable
                onPress={() => props.onOpen(item.c)}
                onLongPress={() => confirmDelete(item.c)}
                style={({ pressed }) => [
                  styles.histRow,
                  item.c.id === props.currentId && { backgroundColor: t.surface2 },
                  pressed && { backgroundColor: t.hover },
                ]}
              >
                <Text numberOfLines={1} style={[styles.histText, { color: t.text }]}>
                  {item.c.title}
                </Text>
              </Pressable>
            </Animated.View>
          )
        }
      />

      <View style={styles.drawerFoot}>
        <PressableScale onPress={props.onSettings} hitSlop={4} activeScale={0.95} style={[styles.avatar, { backgroundColor: t.surface2 }]} accessibilityLabel="Ayarlar">
          <Ionicons name="settings-outline" size={20} color={t.text} />
        </PressableScale>
        <View style={[styles.search, { backgroundColor: t.surface2 }]}>
          <Ionicons name="search" size={16} color={t.faint} />
          <TextInput
            value={q}
            onChangeText={setQ}
            placeholder="Sohbetlerde ara"
            placeholderTextColor={t.faint}
            cursorColor={t.accent}
            style={[styles.searchInput, { color: t.text }]}
          />
        </View>
        <PressableScale
          onPress={() => {
            tap();
            props.onNew();
          }}
          hitSlop={4}
          activeScale={0.95}
          style={({ pressed }) => [styles.avatar, { backgroundColor: pressed ? t.accentPressed : t.accent }]}
          accessibilityLabel="Yeni sohbet"
        >
          <Feather name="edit" size={18} color={t.accentText} />
        </PressableScale>
      </View>
    </View>
  );
}

export function SettingsSheet(props: {
  visible: boolean;
  themePref: ThemePref;
  onTheme: (p: ThemePref) => void;
  onDeleteAll: () => void;
  /** Magibu'da bugün kalan pay, 0–1 */
  quota: number | null;
  /** Bekleyen yeni sürüm (yoksa null) */
  updateAvailable: string | null;
  onCheckUpdate: () => void;
  onShowIntro: () => void;
  onClose: () => void;
}) {
  const t = useTheme();
  const version = Constants.expoConfig?.version ?? '';
  const [copied, setCopied] = useState(false);
  /** Cihazın rastgele kimliği: destek isteyen kullanıcı bize gönderir */
  const copySupportCode = async () => {
    await Clipboard.setStringAsync(await getDeviceId());
    tap();
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };
  const Row = ({
    icon,
    label,
    onPress,
    danger,
    last,
  }: {
    icon: any;
    label: string;
    onPress: () => void;
    danger?: boolean;
    last?: boolean;
  }) => (
    <Pressable
      onPress={onPress}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
        styles.setRow,
        !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: t.border },
        (pressed || (Platform.OS === 'web' && hovered)) && { backgroundColor: t.hover },
      ]}
    >
      <Ionicons name={icon} size={20} color={danger ? t.danger : t.text} />
      <Text style={[styles.rowLabel, { color: danger ? t.danger : t.text, flex: 1 }]}>{label}</Text>
      {!danger ? <Ionicons name="chevron-forward" size={18} color={t.faint} /> : null}
    </Pressable>
  );
  return (
    <Sheet visible={props.visible} title="Ayarlar" onClose={props.onClose}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: 8 }}>
        <Text style={[styles.section, { color: t.faint }]}>Görünüm</Text>
        <View style={[styles.segment, { backgroundColor: t.surface2 }]}>
          {(['system', 'light', 'dark'] as ThemePref[]).map((p) => {
            const on = props.themePref === p;
            return (
              <Pressable
                key={p}
                onPress={() => {
                  tap();
                  props.onTheme(p);
                }}
                style={[styles.segItem, on && { backgroundColor: t.surface }]}
              >
                <Text style={{ color: t.text, fontFamily: on ? fonts.sansSemi : fonts.sans, fontSize: 15 }}>
                  {p === 'system' ? 'Sistem' : p === 'light' ? 'Açık' : 'Koyu'}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {props.quota != null ? (
          <>
            <Text style={[styles.section, { color: t.faint }]}>Bugünkü kullanım</Text>
            <View style={[styles.group, { backgroundColor: t.surface, borderColor: t.border, padding: 14 }]}>
              <Text style={[styles.rowLabel, { color: t.text, fontVariant: ['tabular-nums'] }]}>
                Magibu Melez · kalan hak %{props.quota > 0 ? Math.max(1, Math.round(props.quota * 100)) : 0}
              </Text>
              <View style={[styles.bar, { backgroundColor: t.surface2 }]}>
                <View
                  style={[
                    styles.barFill,
                    { backgroundColor: t.accent, width: `${props.quota * 100}%` },
                  ]}
                />
              </View>
              <Text style={[styles.rowHint, { color: t.muted, marginTop: 8 }]}>Kısa mesaj az, uzun yanıt çok harcar. Gece yarısı yenilenir.</Text>
            </View>
          </>
        ) : null}

        <Text style={[styles.section, { color: t.faint }]}>Hakkında</Text>
        <View style={[styles.group, { backgroundColor: t.surface, borderColor: t.border }]}>
          {SELF_UPDATE ? <Row
            icon="download-outline"
            label={props.updateAvailable ? `Yeni sürüm: ${props.updateAvailable}` : 'Güncellemeleri denetle'}
            onPress={props.onCheckUpdate}
          /> : null}
          {Platform.OS !== 'web' ? <Row icon="sparkles-outline" label="Neler yapabilirim?" onPress={props.onShowIntro} /> : null}
          <Row icon="shield-checkmark-outline" label="Gizlilik ve KVKK" onPress={() => WebBrowser.openBrowserAsync(LINKS.privacy)} />
          <Row icon="document-text-outline" label="Kullanım koşulları" onPress={() => WebBrowser.openBrowserAsync(LINKS.terms)} />
          <Row icon="globe-outline" label="HK Yazılım" onPress={() => Linking.openURL(LINKS.site)} />
          {Platform.OS === 'web' ? <Row icon="people-outline" label="BilgiCoderTeam" onPress={() => Linking.openURL('https://bilgicoderteam.tr')} /> : null}
          <Row icon={copied ? 'checkmark-circle-outline' : 'key-outline'} label={copied ? 'Destek kodu kopyalandı' : 'Destek kodunu kopyala'} onPress={copySupportCode} last />
        </View>
        <Text style={[styles.section, { color: t.faint }]}>Modeller ve lisanslar</Text>
        <View style={[styles.group, { backgroundColor: t.surface, borderColor: t.border }]}>
          {MODELS.map((m, i) => (
            <Pressable
              key={m.id}
              onPress={() => WebBrowser.openBrowserAsync(m.url)}
              style={({ pressed }) => [
                styles.licRow,
                i < MODELS.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: t.border },
                pressed && { backgroundColor: t.hover },
              ]}
              accessibilityLabel={`${m.name} model sayfası`}
            >
              <View style={{ flex: 1 }}>
                <Text style={[styles.rowLabel, { color: t.text }]} numberOfLines={1}>
                  {m.name}
                </Text>
                <Text style={[styles.rowHint, { color: t.muted }]} numberOfLines={2}>
                  {m.maker} · {m.size} · {m.license}
                  {m.backend === 'cpu' && m.available ? ' · işlemcide, yavaş olabilir' : ''}
                </Text>
              </View>
              <Ionicons name="open-outline" size={16} color={t.faint} />
            </Pressable>
          ))}
        </View>
        <Pressable onPress={() => WebBrowser.openBrowserAsync('https://bilge.gov.tr/license')}>
          <Text style={[styles.note, { color: t.muted }]}>
            Kıvılcım, Tigin ve Ersa modelleri Bilge ile geliştirilmiştir (Built with Bilge).{' '}
            <Text style={{ color: t.accent }}>bilge.gov.tr/license</Text>
          </Text>
        </Pressable>
        <Text style={[styles.note, { color: t.muted }]}>
          Model adları ve hakları yapımcılarına aittir. Listede yer almaları, yapımcıların bu uygulamayı onayladığı anlamına gelmez.
        </Text>

        <View style={[styles.group, { backgroundColor: t.surface, borderColor: t.border, marginTop: 10 }]}>
          <Row
            icon="trash-outline"
            label="Tüm sohbetleri sil"
            danger
            last
            onPress={() => onayla('Tüm sohbetleri sil', 'Bu cihazdaki bütün sohbetler kalıcı olarak silinecek.', props.onDeleteAll)}
          />
        </View>
        <Text style={[styles.note, { color: t.muted, marginTop: 14 }]}>
          Bu uygulama HK Yazılım tarafından geliştirilen bağımsız bir uygulamadır; Magibu AI'nin, TÜBİTAK BİLGEM'in ya da listedeki model yapımcılarının resmî uygulaması değildir.
          Yapay zekâ yanıtları hatalı olabilir; önemli bilgileri doğrulayın.
        </Text>
        <Text style={[styles.note, { color: t.faint, fontFamily: fonts.mono }]}>Sürüm {version}</Text>
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  group: { borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  modelRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 14 },
  modelName: { fontSize: 17, fontFamily: fonts.sansSemi },
  modelDesc: { fontSize: 14, fontFamily: fonts.sans, marginTop: 2, lineHeight: 19 },
  badge: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  badgeText: { fontSize: 11, fontFamily: fonts.sansMedium },
  note: { fontSize: 13, fontFamily: fonts.sans, lineHeight: 18, marginTop: 10, marginHorizontal: 4 },
  licRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 11 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  rowLabel: { fontSize: Platform.OS === 'web' ? 15 : 16, fontFamily: fonts.sansMedium },
  rowHint: { fontSize: 13, fontFamily: fonts.sans, marginTop: 1 },
  drawerHead: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 18, paddingBottom: 14 },
  drawerTitle: { fontSize: 20, fontFamily: fonts.serifMedium },
  groupLabel: { fontSize: 13, fontFamily: fonts.sansMedium, paddingHorizontal: 10, paddingTop: 16, paddingBottom: 6 },
  histRow: { paddingVertical: 11, paddingHorizontal: 10, borderRadius: 12 },
  histText: { fontSize: 16, fontFamily: fonts.sans },
  empty: { fontFamily: fonts.sans, fontSize: 15, padding: 12 },
  drawerFoot: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingTop: 8 },
  avatar: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  search: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 21, paddingHorizontal: 14, height: 42 },
  searchInput: { flex: 1, fontSize: 15, fontFamily: fonts.sans, paddingVertical: 0 },
  section: { fontSize: 13, fontFamily: fonts.sansMedium, marginTop: 18, marginBottom: 8, marginHorizontal: 4 },
  segment: { flexDirection: 'row', borderRadius: 14, padding: 3 },
  segItem: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: 11 },
  setRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: Platform.OS === 'web' ? 11 : 14, paddingHorizontal: 16 },
  bar: { height: 6, borderRadius: 3, marginTop: 10, overflow: 'hidden' },
  barFill: { height: 6, borderRadius: 3 },
});
