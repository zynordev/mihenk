import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme';

/** Web kenar çubuğu: geniş ekranda daraltılıp açılır (Ctrl+B), dar ekranda soldan kayar. */
export const GENIS = 900;
const KAYIT = 'mihenk-kenar';

export function Drawer({ open, onOpenChange, drawer, children }: { open: boolean; onOpenChange: (o: boolean) => void; drawer: ReactNode; children: ReactNode }) {
  const t = useTheme();
  const genis = useWindowDimensions().width >= GENIS;
  const [sabit, setSabit] = useState(() => {
    try {
      return localStorage.getItem(KAYIT) !== '0';
    } catch {
      return true;
    }
  });
  const acik = genis ? sabit : open;
  const degis = () => {
    if (!genis) return onOpenChange(!open);
    setSabit(!sabit);
    try {
      localStorage.setItem(KAYIT, sabit ? '0' : '1');
    } catch {}
  };
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        degis();
      } else if (e.key === 'Escape' && !genis && open) onOpenChange(false);
    };
    addEventListener('keydown', f);
    return () => removeEventListener('keydown', f);
  });
  return (
    <div className={`mh-kok ${acik ? 'acik' : ''} ${genis ? 'genis' : 'dar'}`} style={{ background: t.bg, colorScheme: t.dark ? 'dark' : 'light', ['--mh-cubuk' as string]: t.border, ['--mh-vurgu' as string]: t.accentSoft, ['--mh-soluk' as string]: t.faint }}>
      <aside className="mh-kenar" aria-label="Sohbetler" inert={!acik} style={{ background: t.side, borderRight: `1px solid ${t.border}` }}>
        <div className="mh-kenar-ic">{drawer}</div>
      </aside>
      <div className="mh-dugme">
        <Pressable
          onPress={degis}
          accessibilityLabel={acik ? 'Kenar çubuğunu gizle' : 'Kenar çubuğunu göster'}
          style={(s) => ({ width: 34, height: 34, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: (s as { hovered?: boolean }).hovered ? t.hover : 'transparent' })}
        >
          <View style={{ width: 17, height: 14, borderRadius: 3.5, borderWidth: 1.5, borderColor: t.muted }}>
            <View style={{ position: 'absolute', left: 3.6, top: 0, bottom: 0, width: 1.5, backgroundColor: t.muted }} />
          </View>
        </Pressable>
      </div>
      <main className="mh-ana">{children}</main>
      {!genis ? <div className="mh-karart" style={{ background: t.backdrop }} onClick={() => onOpenChange(false)} /> : null}
    </div>
  );
}
