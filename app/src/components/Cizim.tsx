import { createElement, memo, useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import * as WebBrowser from 'expo-web-browser';
import { cizimSvg, gerekli, type Renk } from '../cizim';
import { fonts, useTheme } from '../theme';

const KAYNAK = Platform.OS === 'web' ? '/cizim/' : 'https://mihenkai.com.tr/cizim/';
const bellek: Record<string, string> = {};
/** Hazır çizimi indirir; bulunamazsa boş döner */
async function indir(ad: string) {
  if (bellek[ad] != null) return;
  const r = await fetch(`${KAYNAK}${ad}.svg`);
  const m = r.ok ? /^\s*<svg[^>]*>([\s\S]*)<\/svg>\s*$/.exec(await r.text()) : null;
  bellek[ad] = m ? m[1] : '';
}
function kaydet(svg: string, ad: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  a.download = `${ad || 'cizim'}.svg`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/** Modelin ```cizim bloğundaki problem bilgisini ölçülü şekle çevirir. */
export const Cizim = memo(function Cizim({ json, bitti }: { json: string; bitti: boolean }) {
  const t = useTheme();
  const [w, setW] = useState(0);
  const koyu = parseInt(t.surface.slice(1, 3), 16) < 128;
  const lazim = useMemo(() => (bitti ? gerekli(json) : []), [json, bitti]);
  const [geldi, setGeldi] = useState(false);
  useEffect(() => {
    let canli = true;
    if (lazim.length) Promise.allSettled(lazim.map(indir)).then(() => canli && setGeldi(true));
    return () => { canli = false; };
  }, [lazim]);
  const hazir = !lazim.length || geldi;
  const c = useMemo(() => {
    if (!bitti || !w || !hazir) return null;
    const r: Renk = { yazi: t.text, soluk: t.muted, cizgi: t.border, zemin: t.surface, ...(koyu ? { ana: '#F0353F', iki: '#4C8DF0', uc: '#1F9E7C', dort: '#B98324' } : { ana: '#E30613', iki: '#2A6FDB', uc: '#0E8F6E', dort: '#B7791F' }) };
    try {
      return cizimSvg(json, r, w, bellek);
    } catch {
      return 'hata' as const;
    }
  }, [json, bitti, w, koyu, t, hazir]);
  const not = !bitti || !hazir ? 'Şekil çiziliyor…' : c === 'hata' ? 'Bu soru için şekil çizilemedi.' : '';
  return (
    <View style={[st.kutu, { backgroundColor: t.surface, borderColor: t.border }]}>
      <View onLayout={(e) => setW(Math.round(e.nativeEvent.layout.width))} style={{ alignItems: 'center' }}>
        {not ? <Text style={[st.not, { color: t.muted }]}>{not}</Text> : null}
        {c && c !== 'hata' ? (
          <>
            {c.baslik ? <Text style={[st.baslik, { color: t.text }]}>{c.baslik}</Text> : null}
            <View accessible accessibilityRole="image" accessibilityLabel={c.baslik || 'Sorunun şekli'}>
              {/* Resim olarak konur: içindeki hiçbir şey sayfada kod gibi çalışamaz */}
              {Platform.OS === 'web'
                ? createElement('img', { src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(c.svg)}`, alt: c.baslik || 'Sorunun şekli', width: c.w, height: c.h, style: { display: 'block', maxWidth: '100%', height: 'auto' } })
                : <SvgXml xml={c.svg.replace(/Barlow_500Medium, Barlow, Arial, sans-serif/g, fonts.sansMedium)} width={c.w} height={c.h} />}
            </View>
            {Platform.OS === 'web' || lazim.length ? (
              <View style={st.alt}>
                {Platform.OS === 'web' ? <Pressable onPress={() => kaydet(c.svg, c.baslik)} hitSlop={8}><Text style={[st.kucuk, { color: t.muted }]}>SVG indir</Text></Pressable> : null}
                {lazim.length ? <Pressable onPress={() => WebBrowser.openBrowserAsync('https://github.com/jdecked/twemoji').catch(() => {})} hitSlop={8}><Text style={[st.kucuk, { color: t.muted }]}>Çizim: Twemoji, CC BY 4.0</Text></Pressable> : null}
              </View>
            ) : null}
          </>
        ) : null}
      </View>
    </View>
  );
});

const st = StyleSheet.create({
  kutu: { borderWidth: 1, borderRadius: 18, paddingVertical: 14, paddingHorizontal: 10, marginVertical: 10 },
  baslik: { fontSize: 16, fontFamily: fonts.sansSemi, textAlign: 'center' },
  alt: { flexDirection: 'row', gap: 16, marginTop: 6 },
  kucuk: { fontSize: 12.5, fontFamily: fonts.sans },
  not: { fontSize: 14, fontFamily: fonts.sans, padding: 4 },
});
