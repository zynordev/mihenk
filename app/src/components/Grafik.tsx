import { memo, useMemo, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, ClipPath, Defs, G, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import { formul } from '../formul';
import { jsonOnar } from '../metin';
import { fonts, useTheme } from '../theme';

/** Modelin ```grafik bloğundaki JSON tanımından tema renkleriyle çizer. */
type Tanim = {
  tur?: string;
  baslik?: string;
  x?: number[];
  xAd?: string;
  yAd?: string;
  birim?: string;
  egriler?: { ad?: string; ifade: string }[];
  etiketler?: (string | number)[];
  seriler?: { ad?: string; degerler: number[] }[];
};
// Sırası sabit; açık ve koyu zeminde renk körlüğü ve kontrast için ölçüldü
const ACIK = ['#E30613', '#2A6FDB', '#0E8F6E', '#B7791F', '#8B4FC6'];
const KOYU = ['#F0353F', '#4C8DF0', '#1F9E7C', '#B98324', '#A06BD8'];
const N = 240;

export const sayi = (v: number) => {
  const a = Math.abs(v);
  if (a >= 1e6 || (a > 0 && a < 0.001)) return v.toLocaleString('tr-TR', { notation: 'compact', maximumSignificantDigits: 3 });
  return v.toLocaleString('tr-TR', { maximumFractionDigits: a >= 100 ? 0 : a >= 10 ? 1 : 2 });
};
function cizgiler(a: number, b: number, n: number) {
  const ham = (b - a) / n, us = 10 ** Math.floor(Math.log10(ham)), k = ham / us;
  const adim = (k < 1.5 ? 1 : k < 3.5 ? 2 : k < 7.5 ? 5 : 10) * us;
  const o: number[] = [];
  for (let v = Math.ceil(a / adim - 1e-9) * adim; v <= b + adim * 1e-9; v += adim) o.push(Math.abs(v) < adim * 1e-9 ? 0 : v);
  return { o, adim };
}

function coz(json: string) {
  const t = JSON.parse(jsonOnar(json)) as Tanim;
  if (Array.isArray(t.egriler) && t.egriler.length) {
    const [a, b] = [Number(t.x?.[0] ?? -10), Number(t.x?.[1] ?? 10)];
    if (!(b > a) || !Number.isFinite(b - a)) throw new Error('aralık');
    const seriler = t.egriler.slice(0, 5).map((e) => {
      const f = formul(String(e.ifade));
      return { ad: String(e.ad || `y = ${e.ifade}`), d: Array.from({ length: N + 1 }, (_, i) => f(a + ((b - a) * i) / N)) };
    });
    if (!seriler.some((s) => s.d.filter(Number.isFinite).length > 4)) throw new Error('değer yok');
    return { tur: 'fonksiyon' as const, t, a, b, seriler, etiket: null };
  }
  // Model bazen her dilimi ayrı seri yazar: [{ad:"Kira",degerler:[22000]}, …]
  if (!t.etiketler?.length && t.seriler?.length && t.seriler.every((x) => x.degerler?.length === 1)) {
    t.etiketler = t.seriler.map((x) => x.ad ?? '');
    t.seriler = [{ ad: t.baslik, degerler: t.seriler.map((x) => x.degerler[0]) }];
  }
  const etiket = (t.etiketler ?? []).slice(0, 40).map(String);
  const seriler = (t.seriler ?? []).slice(0, 5).map((s, i) => ({ ad: String(s.ad || `Seri ${i + 1}`), d: etiket.map((_, j) => Number(s.degerler?.[j] ?? NaN)) }));
  if (!etiket.length || !seriler.length || !seriler.some((s) => s.d.some(Number.isFinite))) throw new Error('veri');
  const tur = /pasta|halka/.test(t.tur ?? '') && seriler.length === 1 && etiket.length <= 6 && seriler[0].d.every((v) => v >= 0) && seriler[0].d.some((v) => v > 0) ? ('pasta' as const) : /cizgi|çizgi|line/.test(t.tur ?? '') && etiket.length > 1 ? ('cizgi' as const) : ('cubuk' as const);
  return { tur, t, a: 0, b: etiket.length - 1, seriler, etiket };
}

export const Grafik = memo(function Grafik({ json, bitti }: { json: string; bitti: boolean }) {
  const t = useTheme();
  const [w, setW] = useState(0);
  const [sec, setSec] = useState<number | null>(null);
  const [tablo, setTablo] = useState(false);
  const c = useMemo(() => {
    try {
      return coz(json);
    } catch {
      return null;
    }
  }, [json]);
  const kutu = [st.kutu, { backgroundColor: t.surface, borderColor: t.border }];
  if (!c) {
    return (
      <View style={kutu}>
        <Text style={{ color: t.muted, fontSize: 14, fontFamily: fonts.sans, padding: 14 }}>{bitti ? 'Grafik çizilemedi. "Grafiği yeniden çiz" yazıp deneyebilirsiniz.' : 'Grafik çiziliyor…'}</Text>
      </View>
    );
  }
  const R = t.dark ? KOYU : ACIK;
  const birim = c.t.birim ? ` ${c.t.birim}` : '';
  const H = w < 420 ? 230 : 300;
  const mono = { fontFamily: fonts.sans, fontSize: 11.5 };

  // --- y ekseni: tan(x) gibi sonsuza gidenler ekranı ezmesin
  const hep = c.seriler.flatMap((s) => s.d).filter(Number.isFinite).sort((x, y) => x - y);
  const q = (p: number) => hep[Math.min(hep.length - 1, Math.max(0, Math.round(p * (hep.length - 1))))];
  let y0 = hep[0], y1 = hep[hep.length - 1];
  if (c.tur === 'fonksiyon' && y1 - y0 > 40 * (q(0.9) - q(0.1)) && q(0.9) > q(0.1)) {
    const f = q(0.9) - q(0.1);
    y0 = q(0.1) - f * 0.6;
    y1 = q(0.9) + f * 0.6;
  }
  if (c.tur !== 'fonksiyon') y0 = Math.min(0, y0);
  if (c.tur === 'cubuk') y1 = Math.max(0, y1);
  if (y1 === y0) { y0 -= 1; y1 += 1; }
  const ys = cizgiler(y0, y1, 5);
  y0 = Math.min(y0, Math.floor(y0 / ys.adim + 1e-9) * ys.adim);
  y1 = Math.max(y1, Math.ceil(y1 / ys.adim - 1e-9) * ys.adim);
  const yc = cizgiler(y0, y1, 5).o;
  const L = 14 + Math.max(...yc.map((v) => sayi(v).length)) * 6.6, sag = c.tur === 'fonksiyon' ? 26 : 16, ust = c.tur === 'fonksiyon' ? 26 : 12, alt = 28;
  const gW = Math.max(10, w - L - sag), gH = H - ust - alt;
  const Y = (v: number) => ust + gH * (1 - (v - y0) / (y1 - y0));
  const n = c.etiket?.length ?? 0;
  const ic = c.tur === 'cizgi' ? Math.min(26, gW / 12) : 0; // uçtaki etiketler kenara taşmasın
  const X = (v: number) => (c.tur === 'cubuk' ? L + (gW * (v + 0.5)) / n : c.tur === 'cizgi' ? L + ic + ((gW - 2 * ic) * v) / Math.max(1, c.b) : L + (gW * (v - c.a)) / Math.max(1e-12, c.b - c.a));
  const eY = Y(Math.min(y1, Math.max(y0, 0))), eX = c.tur === 'fonksiyon' ? X(Math.min(c.b, Math.max(c.a, 0))) : L;
  const xAt = (i: number) => (c.tur === 'fonksiyon' ? c.a + ((c.b - c.a) * i) / N : i);
  const yol = (d: number[]) => {
    let s = '', acik = false, once = NaN;
    d.forEach((v, i) => {
      const disi = !Number.isFinite(v) || v < y0 - (y1 - y0) * 3 || v > y1 + (y1 - y0) * 3 || (Number.isFinite(once) && Math.abs(v - once) > (y1 - y0) * 2);
      if (disi) { acik = false; once = v; return; }
      s += `${acik ? 'L' : 'M'}${X(xAt(i)).toFixed(1)} ${Y(v).toFixed(1)}`;
      acik = true;
      once = v;
    });
    return s;
  };
  const dokun = (px: number) => {
    const o = c.tur === 'cubuk' ? Math.floor(((px - L) / gW) * n) : Math.round(((px - L - ic) / (gW - 2 * ic)) * (c.tur === 'fonksiyon' ? N : Math.max(1, n - 1)));
    setSec(Math.max(0, Math.min((c.tur === 'fonksiyon' ? N + 1 : n) - 1, o)));
  };
  const web = Platform.OS === 'web' ? ({ onPointerMove: (e: { nativeEvent: { offsetX?: number } }) => dokun(e.nativeEvent.offsetX ?? 0), onPointerLeave: () => setSec(null) } as object) : null;
  const xc = c.tur === 'fonksiyon' ? cizgiler(c.a, c.b, w < 420 ? 5 : 8).o : null;
  const atla = c.etiket ? Math.max(1, Math.ceil((n * (Math.max(...c.etiket.map((e) => Math.min(e.length, 12))) * 6.4 + 10)) / gW)) : 1;
  const toplam = c.tur === 'pasta' ? c.seriler[0].d.reduce((x, y) => x + y, 0) : 0;
  const anlat = `${c.t.baslik ?? 'Grafik'}. ${c.seriler.map((s) => s.ad).join(', ')}`;

  let aci = -Math.PI / 2;
  const dilim = (v: number, i: number) => {
    const g = (v / toplam) * Math.PI * 2, r = 88, ic = 56, m = 100;
    const [a, b] = [aci, aci + Math.min(g, Math.PI * 2 - 1e-4)];
    aci += g;
    const P = (rr: number, q2: number) => `${(m + rr * Math.cos(q2)).toFixed(2)} ${(m + rr * Math.sin(q2)).toFixed(2)}`;
    return <Path key={i} d={`M${P(r, a)}A${r} ${r} 0 ${g > Math.PI ? 1 : 0} 1 ${P(r, b)}L${P(ic, b)}A${ic} ${ic} 0 ${g > Math.PI ? 1 : 0} 0 ${P(ic, a)}Z`} fill={i < 5 ? R[i] : t.faint} stroke={t.surface} strokeWidth={2} opacity={sec == null || sec === i ? 1 : 0.35} />;
  };
  const Gosterge = ({ renk, ad, deger }: { renk: string; ad: string; deger?: string }) => (
    <View style={st.gosterge}>
      <View style={{ width: 14, height: c.tur === 'cubuk' || c.tur === 'pasta' ? 10 : 3, borderRadius: 2, backgroundColor: renk }} />
      <Text style={{ color: t.muted, fontSize: 13.5, fontFamily: fonts.sans }}>
        {ad}
        {deger != null ? <Text style={{ color: t.text, fontFamily: fonts.sansSemi }}>  {deger}</Text> : null}
      </Text>
    </View>
  );
  const satir = c.tur === 'fonksiyon' ? Array.from({ length: 11 }, (_, i) => (i * N) / 10) : (c.etiket ?? []).map((_, i) => i);
  const xYazi = (i: number) => (c.etiket ? c.etiket[i] : sayi(xAt(i)));

  return (
    <View style={kutu} accessibilityLabel={anlat}>
      <View style={st.bas}>
        <Text style={{ flex: 1, color: t.text, fontSize: 15.5, fontFamily: fonts.sansSemi }}>{c.t.baslik || 'Grafik'}</Text>
        <Pressable onPress={() => setTablo(!tablo)} hitSlop={8} accessibilityLabel={tablo ? 'Grafiği göster' : 'Tabloyu göster'}>
          <Text style={{ color: t.muted, fontSize: 13, fontFamily: fonts.sansMedium }}>{tablo ? 'Grafik' : 'Tablo'}</Text>
        </Pressable>
      </View>
      {tablo ? (
        <View style={{ paddingHorizontal: 16, paddingBottom: 14 }}>
          {[-1, ...satir].map((i) => (
            <View key={i} style={{ flexDirection: 'row', gap: 10, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: t.border }}>
              <Text style={[st.hucre, { color: t.muted }]}>{i < 0 ? c.t.xAd || (c.etiket ? '' : 'x') : xYazi(i)}</Text>
              {c.seriler.map((s) => (
                <Text key={s.ad} style={[st.hucre, { color: i < 0 ? t.muted : t.text, textAlign: 'right' }]}>
                  {i < 0 ? s.ad : Number.isFinite(s.d[i]) ? sayi(s.d[i]) + birim : '–'}
                </Text>
              ))}
            </View>
          ))}
        </View>
      ) : (
        <>
          {c.tur !== 'pasta' ? (
            <View style={st.gostergeler}>
              {sec != null ? <Text style={{ color: t.text, fontSize: 13.5, fontFamily: fonts.sansSemi }}>{c.etiket ? c.etiket[sec] : `${c.t.xAd || 'x'} = ${sayi(xAt(sec))}`}</Text> : null}
              {c.seriler.length > 1 || sec != null || c.tur === 'fonksiyon' ? c.seriler.map((s, i) => <Gosterge key={i} renk={R[i]} ad={s.ad} deger={sec == null ? undefined : Number.isFinite(s.d[sec]) ? sayi(s.d[sec]) + birim : 'tanımsız'} />) : <Text style={{ color: t.muted, fontSize: 13.5, fontFamily: fonts.sans }}>{c.t.yAd || (c.t.birim ?? ' ')}</Text>}
            </View>
          ) : null}
          <View onLayout={(e) => setW(Math.round(e.nativeEvent.layout.width))}>
            {c.tur === 'pasta' ? (
              <View style={st.pasta}>
                <Svg width={200} height={200} viewBox="0 0 200 200">
                  {c.seriler[0].d.map(dilim)}
                  <SvgText x={100} y={98} textAnchor="middle" fill={t.text} fontSize={20} fontFamily={fonts.sansSemi}>{sec == null ? sayi(toplam) : `%${Math.round((c.seriler[0].d[sec] / toplam) * 100)}`}</SvgText>
                  <SvgText x={100} y={116} textAnchor="middle" fill={t.muted} {...mono}>{sec == null ? c.t.birim || 'Toplam' : c.etiket![sec].slice(0, 16)}</SvgText>
                </Svg>
                <View style={{ gap: 8, flexShrink: 1 }}>
                  {c.seriler[0].d.map((v, i) => (
                    <Pressable key={i} onPress={() => setSec(sec === i ? null : i)} {...(Platform.OS === 'web' ? { onHoverIn: () => setSec(i), onHoverOut: () => setSec(null) } : null)}>
                      <Gosterge renk={i < 5 ? R[i] : t.faint} ad={c.etiket![i]} deger={`${sayi(v)}${birim} · %${Math.round((v / toplam) * 100)}`} />
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : w > 0 ? (
              <View {...web} style={{ height: H }} onStartShouldSetResponder={() => Platform.OS !== 'web'} onResponderGrant={(e) => dokun(e.nativeEvent.locationX)} onResponderMove={(e) => dokun(e.nativeEvent.locationX)}>
                <Svg width={w} height={H} pointerEvents="none">
                  <Defs>
                    <ClipPath id="alan">
                      <Rect x={L - 1} y={ust - 2} width={gW + 2} height={gH + 4} />
                    </ClipPath>
                  </Defs>
                  {yc.map((v) => (
                    <G key={v}>
                      <Line x1={L} x2={w - sag} y1={Y(v)} y2={Y(v)} stroke={t.border} strokeWidth={1} opacity={0.75} />
                      <SvgText x={L - 8} y={Y(v) + 4} textAnchor="end" fill={t.muted} {...mono}>{sayi(v)}</SvgText>
                    </G>
                  ))}
                  {xc ? xc.map((v) => <SvgText key={v} x={X(v)} y={H - 9} textAnchor="middle" fill={t.muted} {...mono}>{sayi(v)}</SvgText>) : c.etiket!.map((e, i) => (i % atla ? null : <SvgText key={i} x={X(i)} y={H - 9} textAnchor="middle" fill={t.muted} {...mono}>{e.length > 13 ? e.slice(0, 12) + '…' : e}</SvgText>))}
                  {xc ? xc.map((v) => <Line key={`d${v}`} x1={X(v)} x2={X(v)} y1={ust} y2={ust + gH} stroke={t.border} strokeWidth={1} opacity={0.55} />) : null}
                  {/* Eksenler: sıfır görünüyorsa oradan, görünmüyorsa kenardan geçer. Fonksiyonda uçları oklu. */}
                  <Line x1={L} x2={w - sag + (xc ? 8 : 0)} y1={eY} y2={eY} stroke={t.muted} strokeWidth={1.5} />
                  <Line x1={eX} x2={eX} y1={ust - (xc ? 10 : 0)} y2={ust + gH} stroke={t.muted} strokeWidth={1.5} />
                  {xc ? (
                    <>
                      <Path d={`M${w - sag + 12} ${eY}l-8 -4v8z`} fill={t.muted} />
                      <Path d={`M${eX} ${ust - 14}l-4 8h8z`} fill={t.muted} />
                      <SvgText x={w - sag + 9} y={eY - 9} textAnchor="middle" fill={t.text} fontSize={14} fontFamily={fonts.serifMedium}>{(c.t.xAd || 'x').slice(0, 10)}</SvgText>
                      <SvgText x={eX + 10} y={ust - 7} textAnchor="start" fill={t.text} fontSize={14} fontFamily={fonts.serifMedium}>{(c.t.yAd || 'y').slice(0, 10)}</SvgText>
                    </>
                  ) : null}
                  {c.tur === 'cubuk'
                    ? c.seriler.map((s, k) => {
                        const bant = gW / n, g = Math.min(46, (bant * 0.68) / c.seriler.length);
                        return s.d.map((v, i) => {
                          if (!Number.isFinite(v)) return null;
                          const x = X(i) + (k - (c.seriler.length - 1) / 2) * g - g / 2 + 1, gg = Math.max(2, g - 2), h = Math.abs(Y(v) - Y(0)), r = Math.min(4, gg / 2, h), yy = Y(v), yk = Y(0), d = v >= 0 ? 1 : -1;
                          return <Path key={`${k}-${i}`} d={`M${x} ${yk}V${yy + r * d}Q${x} ${yy} ${x + r} ${yy}H${x + gg - r}Q${x + gg} ${yy} ${x + gg} ${yy + r * d}V${yk}Z`} fill={R[k]} opacity={sec == null || sec === i ? 1 : 0.4} />;
                        });
                      })
                    : c.seriler.map((s, k) => <Path key={k} d={yol(s.d)} fill="none" stroke={R[k]} strokeWidth={2.4} strokeLinejoin="round" strokeLinecap="round" clipPath="url(#alan)" />)}
                  {c.tur === 'cizgi' && n <= 16 ? c.seriler.map((s, k) => s.d.map((v, i) => (Number.isFinite(v) ? <Circle key={`${k}-${i}`} cx={X(i)} cy={Y(v)} r={4} fill={R[k]} stroke={t.surface} strokeWidth={2} /> : null))) : null}
                  {sec != null && c.tur !== 'cubuk' ? (
                    <>
                      <Line x1={X(xAt(sec))} x2={X(xAt(sec))} y1={ust} y2={ust + gH} stroke={t.muted} strokeWidth={1} />
                      {c.seriler.map((s, k) => (s.d[sec] >= y0 && s.d[sec] <= y1 ? <Circle key={k} cx={X(xAt(sec))} cy={Y(s.d[sec])} r={5} fill={R[k]} stroke={t.surface} strokeWidth={2} /> : null))}
                    </>
                  ) : null}
                </Svg>
              </View>
            ) : (
              <View style={{ height: 300 }} />
            )}
          </View>
        </>
      )}
    </View>
  );
});

const st = StyleSheet.create({
  kutu: { borderWidth: 1, borderRadius: 16, overflow: 'hidden', marginVertical: 8 },
  bas: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 6 },
  gostergeler: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 16, rowGap: 4, paddingHorizontal: 16, paddingBottom: 6, minHeight: 26 },
  gosterge: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  pasta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 26, padding: 18, paddingTop: 8 },
  hucre: { flex: 1, fontSize: 13.5, fontFamily: fonts.sans },
});
