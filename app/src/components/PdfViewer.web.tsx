import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { ApiError } from '../api';
import { createPdf, openPdf, pdfTitle, sharePdf, type Pdf, type PdfSource } from '../pdf';
import { fonts, useTheme } from '../theme';

/** Web: belge sağda yan panelde açılır, sohbet yanında kalır; dar ekranda tam sayfa. */
export function PdfViewer({ visible, source, onClose }: { visible: boolean; source: PdfSource; onClose: () => void }) {
  const t = useTheme();
  const [pdf, setPdf] = useState<Pdf | null>(null);
  const [hata, setHata] = useState<string | null>(null);
  const [kod, setKod] = useState(false);
  const [kopya, setKopya] = useState(false);

  useEffect(() => {
    if (!visible) return;
    let canli = true;
    setPdf(null);
    setHata(null);
    createPdf(source)
      .then((p) => canli && setPdf(p))
      .catch((e) => canli && setHata(e instanceof ApiError ? e.message : 'PDF hazırlanamadı.'));
    // Aynı anda tek panel açık kalsın
    dispatchEvent(new CustomEvent('mh-panel', { detail: source.content }));
    const baska = (e: Event) => (e as CustomEvent).detail !== source.content && onClose();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('mh-panel', baska);
    addEventListener('keydown', esc);
    document.documentElement.classList.add('mh-panel-acik');
    return () => {
      canli = false;
      removeEventListener('mh-panel', baska);
      removeEventListener('keydown', esc);
      document.documentElement.classList.remove('mh-panel-acik');
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, source.content]);

  if (!visible) return null;
  const Dugme = ({ icon, label, on, onPress, disabled }: { icon: keyof typeof Ionicons.glyphMap; label: string; on?: boolean; onPress: () => void; disabled?: boolean }) => (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityLabel={label}
      style={(s) => ({ width: 34, height: 34, borderRadius: 9, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.35 : 1, backgroundColor: on ? t.surface2 : (s as { hovered?: boolean }).hovered ? t.hover : 'transparent' })}
    >
      <Ionicons name={icon} size={18} color={on ? t.text : t.muted} />
    </Pressable>
  );
  return createPortal(
    <aside className="mh-panel" aria-label="Belge" style={{ background: t.side, borderLeft: `1px solid ${t.border}` }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2, height: 52, paddingLeft: 18, paddingRight: 10, borderBottomWidth: 1, borderColor: t.border, backgroundColor: t.bg }}>
        <Text numberOfLines={1} style={{ flex: 1, color: t.text, fontSize: 15, fontFamily: fonts.sansSemi }}>
          {pdfTitle(source)}
          <Text style={{ color: t.faint, fontFamily: fonts.sans }}>  PDF</Text>
        </Text>
        <Dugme icon="eye-outline" label="Önizleme" on={!kod} onPress={() => setKod(false)} />
        <Dugme icon="code-slash-outline" label="Kaynak metin" on={kod} onPress={() => setKod(true)} />
        <Dugme icon="open-outline" label="Yeni sekmede aç" disabled={!pdf} onPress={() => pdf && openPdf(pdf.file)} />
        <Dugme icon="download-outline" label="İndir" disabled={!pdf} onPress={() => pdf && sharePdf(pdf.file)} />
        <Dugme icon="close" label="Önizlemeyi kapat" onPress={onClose} />
      </View>
      {kod ? (
        <div className="mh-kaynak" style={{ color: t.text }}>
          <button
            type="button"
            style={{ color: t.muted, borderColor: t.border, background: t.surface }}
            onClick={async () => {
              await Clipboard.setStringAsync(source.content);
              setKopya(true);
              setTimeout(() => setKopya(false), 1500);
            }}
          >
            {kopya ? 'Kopyalandı' : 'Kopyala'}
          </button>
          <pre>{source.content}</pre>
        </div>
      ) : hata || (pdf && !pdf.pages.length) ? (
        <div className="mh-orta" style={{ color: t.muted }}>{hata ?? 'Önizleme gösterilemiyor; belgeyi indirebilirsiniz.'}</div>
      ) : !pdf ? (
        <div className="mh-orta" style={{ color: t.muted }}>
          <ActivityIndicator size={26} color={t.accent} />
          Belge hazırlanıyor…
        </div>
      ) : (
        <div className="mh-sayfalar">
          {pdf.pages.map((s, i) => (
            <img key={i} src={s.src} width={s.w} height={s.h} alt={`Sayfa ${i + 1}`} aria-label={`Sayfa ${i + 1}`} style={{ animationDelay: `${Math.min(i, 5) * 60}ms` }} />
          ))}
        </div>
      )}
    </aside>,
    document.body,
  );
}
