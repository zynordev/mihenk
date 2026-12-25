import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { fonts, useTheme } from '../theme';

type Props = { visible: boolean; title: string; onClose: () => void; children: ReactNode; inline?: boolean };

/** Web: ortada açılan pencere. Esc ya da dışına tıklayınca kapanır. */
export function Sheet({ visible, title, onClose, children }: Props) {
  const t = useTheme();
  useEffect(() => {
    if (!visible) return;
    const f = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', f);
    return () => removeEventListener('keydown', f);
  }, [visible, onClose]);
  if (!visible) return null;
  return createPortal(
    <div className="mh-perde" style={{ background: t.backdrop }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="mh-pencere" role="dialog" aria-modal="true" aria-label={title} style={{ background: t.bg, border: `1px solid ${t.border}` }}>
        <View style={styles.bas}>
          <Text style={{ flex: 1, color: t.text, fontSize: 20, fontFamily: fonts.serifMedium }}>{title}</Text>
          <Pressable onPress={onClose} accessibilityLabel="Kapat" style={(s) => [styles.kapat, (s as { hovered?: boolean }).hovered && { backgroundColor: t.hover }]}>
            <Ionicons name="close" size={19} color={t.muted} />
          </Pressable>
        </View>
        <View style={{ flexShrink: 1, minHeight: 0, paddingHorizontal: 22, paddingBottom: 22 }}>{children}</View>
      </div>
    </div>,
    document.body,
  );
}

const styles = StyleSheet.create({
  bas: { flexDirection: 'row', alignItems: 'center', paddingLeft: 24, paddingRight: 14, paddingTop: 16, paddingBottom: 6 },
  kapat: { width: 34, height: 34, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
});
