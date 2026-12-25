import { useRef } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { fonts, useTheme } from '../theme';
import { usePresence } from './Motion';

export type PlusItem = {
  key: string;
  icon?: keyof typeof Ionicons.glyphMap;
  label: string;
  sub?: string;
  badge?: string;
  checked?: boolean;
  /** true: seçili model gibi işaretli ama açma-kapama değil */
  selected?: boolean;
  disabled?: boolean;
  divider?: boolean;
  /** Seçilemeyen küçük grup başlığı */
  header?: boolean;
};

type Props = {
  visible: boolean;
  /** Katmana göre konum: menü "+" düğmesinin üstünden büyüyerek açılır (x: soldan, y: alttan) */
  anchor: { x: number; y: number; maxH?: number } | null;
  items: PlusItem[];
  onPick: (key: string) => void;
  onClose: () => void;
  /** Kapanış animasyonu tamamen bitince çağrılır (overlay temizliği için). */
  onExited?: () => void;
};

export function PlusMenu({ visible, anchor, items, onPick, onClose, onExited }: Props) {
  const t = useTheme();
  const { height } = useWindowDimensions();
  const lastAnchorRef = useRef(anchor);
  const lastItemsRef = useRef(items);
  if (anchor) lastAnchorRef.current = anchor;
  if (items.length) lastItemsRef.current = items;

  const active = visible && !!anchor;
  const { mounted, progress } = usePresence(active, { enterDuration: 190, exitDuration: 145, onExited });
  const menuStyle = useAnimatedStyle(() => ({
    opacity: progress.get(),
    transform: [{ translateY: (1 - progress.get()) * 6 }, { scale: 0.95 + progress.get() * 0.05 }],
  }));

  const currentAnchor = anchor ?? lastAnchorRef.current;
  const currentItems = active ? items : lastItemsRef.current;
  if (!mounted || !currentAnchor) return null;
  // Uzun listeler kaydırılır; menü ekranın üst kenarına taşmasın
  const maxHeight = Math.min(520, currentAnchor.maxH ?? height - currentAnchor.y - 120);
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents={active ? 'box-none' : 'none'}>
      <Pressable style={[StyleSheet.absoluteFill, Platform.OS === 'web' && ({ cursor: 'default' } as object)]} onPress={onClose} accessibilityLabel="Menüyü kapat" />
      <Animated.View
        style={[
          styles.menu,
          {
            position: 'absolute',
            left: Math.max(10, currentAnchor.x - 8),
            bottom: currentAnchor.y,
            backgroundColor: t.surface,
            borderColor: t.border,
            shadowColor: t.shadow,
            transformOrigin: 'bottom left',
          },
          menuStyle,
        ]}
      >
        <ScrollView style={{ maxHeight }} keyboardShouldPersistTaps="always" showsVerticalScrollIndicator={false} bounces={false}>
        {currentItems.map((it) => (
          <View key={it.key}>
            {it.header ? (
              <Text style={[styles.header, { color: t.faint }, it.divider && { marginTop: 4 }]}>{it.label}</Text>
            ) : null}
            {it.divider && !it.header ? <View style={[styles.divider, { backgroundColor: t.border }]} /> : null}
            {it.header ? null : (
            <Pressable
              onPress={() => onPick(it.key)}
              disabled={it.disabled}
              pressRetentionOffset={12}
              style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [styles.item, (pressed || hovered) && { backgroundColor: t.hover }, it.disabled && { opacity: 0.45 }]}
              accessibilityRole={it.checked !== undefined ? 'switch' : 'button'}
              accessibilityState={it.checked !== undefined ? { checked: it.checked } : { selected: !!it.selected, disabled: it.disabled }}
            >
              {it.icon ? <Ionicons name={it.icon} size={19} color={it.checked || it.selected ? t.accent : t.text} /> : null}
              <View style={{ flex: 1 }}>
                <View style={styles.row}>
                  <Text style={[styles.label, { color: it.selected ? t.accent : t.text }]} numberOfLines={1}>
                    {it.label}
                  </Text>
                  {it.badge ? <Text style={[styles.badge, { color: t.muted, backgroundColor: t.surface2 }]}>{it.badge}</Text> : null}
                </View>
                {it.sub ? (
                  <Text style={[styles.sub, { color: t.muted }]} numberOfLines={1}>
                    {it.sub}
                  </Text>
                ) : null}
              </View>
              {it.checked || it.selected ? <Ionicons name="checkmark" size={18} color={t.accent} /> : null}
            </Pressable>
            )}
          </View>
        ))}
        </ScrollView>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  menu: {
    minWidth: 210,
    maxWidth: 300,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 6,
    shadowOpacity: 0.18,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 10 },
    elevation: 12,
  },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: Platform.OS === 'web' ? 7 : 10 },
  label: { fontSize: Platform.OS === 'web' ? 14.5 : 16, fontFamily: fonts.sans, flexShrink: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sub: { fontSize: 12.5, fontFamily: fonts.sans, marginTop: 1 },
  badge: { fontSize: 11, fontFamily: fonts.sansMedium, borderRadius: 999, paddingHorizontal: 7, paddingVertical: 1, overflow: 'hidden' },
  header: { fontSize: 11.5, fontFamily: fonts.sansMedium, letterSpacing: 0.4, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 2 },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: 4, marginHorizontal: 12 },
});
