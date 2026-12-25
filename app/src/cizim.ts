import { jsonOnar } from './metin';

/**
 * Modelin ```cizim bloğundaki problem bilgisinden ölçülü SVG üretir. Koordinatları model değil burası hesaplar:
 * açı ve uzunluklar gerçek orantıdadır; tutarsız bilgi (kapanmayan üçgen gibi) çizilmez, hata verir.
 */
export type Renk = { yazi: string; soluk: string; cizgi: string; zemin: string; ana: string; iki: string; uc: string; dort: string };
type N = [number, number];
type J = Record<string, any>;
/** Tuval genişliği: kutunun gerçek genişliği, böylece yazılar telefonda da küçülmez */
let W = 640;
/** "resim" türünün hazır çizimleri: dosya adı → 36x36 SVG içeriği */
let HAZIR: Record<string, string> = {};

const rad = (d: number) => (d * Math.PI) / 180;
const der = (r: number) => (r * 180) / Math.PI;
const sayi = (v: unknown) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace(',', '.').match(/-?\d+(?:\.\d+)?/)?.[0]) : NaN;
  return Number.isFinite(n) ? n : NaN;
};
const poz = (v: unknown) => { const n = sayi(v); return n > 0 && n < 1e7 ? n : NaN; };
const yz = (n: number) => n.toLocaleString('tr-TR', { maximumFractionDigits: 2 });
const kac = (s: unknown) => String(s ?? '').slice(0, 60).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const olmaz = (m: string): never => { throw new Error(m); };

class Tuval {
  p: string[] = [];
  H: number;
  r: Renk;
  constructor(r: Renk, h = 320) { this.r = r; this.H = h; }
  yol(d: string, o: { c?: string; w?: number; f?: string; fo?: number; dash?: boolean } = {}) {
    this.p.push(`<path d="${d}" fill="${o.f ?? 'none'}"${o.f ? ` fill-opacity="${o.fo ?? 0.12}"` : ''} stroke="${o.c ?? this.r.yazi}" stroke-width="${o.w ?? 2.2}" stroke-linejoin="round" stroke-linecap="round"${o.dash ? ' stroke-dasharray="6 6"' : ''}/>`);
  }
  cizgi(a: N, b: N, o = {}) { this.yol(`M${f(a)}L${f(b)}`, o); }
  cokgen(n: N[], o = {}) { this.yol(`M${n.map(f).join('L')}Z`, { f: this.r.ana, ...o }); }
  daire(m: N, y: number, o: { c?: string; w?: number; f?: string; fo?: number } = {}) { this.p.push(`<circle cx="${m[0].toFixed(1)}" cy="${m[1].toFixed(1)}" r="${y.toFixed(1)}" fill="${o.f ?? 'none'}" fill-opacity="${o.fo ?? 0.12}" stroke="${o.c ?? this.r.yazi}" stroke-width="${o.w ?? 2.2}"/>`); }
  nokta(m: N, c?: string) { this.p.push(`<circle cx="${m[0].toFixed(1)}" cy="${m[1].toFixed(1)}" r="4" fill="${c ?? this.r.yazi}"/>`); }
  yazi(m: N, s: unknown, o: { c?: string; b?: number; k?: boolean; h?: 'start' | 'middle' | 'end'; zemin?: boolean } = {}) {
    const b = o.b ?? 16, t = kac(s);
    if (!t) return;
    if (o.zemin) { const w = String(s).length * b * 0.52 + 10; this.p.push(`<rect x="${(m[0] - w / 2).toFixed(1)}" y="${(m[1] - b * 0.72).toFixed(1)}" width="${w.toFixed(1)}" height="${b * 1.4}" rx="5" fill="${this.r.zemin}"/>`); }
    this.p.push(`<text x="${m[0].toFixed(1)}" y="${(m[1] + b * 0.35).toFixed(1)}" fill="${o.c ?? this.r.yazi}" font-size="${b}" font-family="Barlow_500Medium, Barlow, Arial, sans-serif"${o.k ? ' font-weight="700"' : ''} text-anchor="${o.h ?? 'middle'}">${t}</text>`);
  }
  ok(a: N, b: N, c?: string, w = 2.6) {
    const u = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, x = (b[0] - a[0]) / u, y = (b[1] - a[1]) / u, k: N = [b[0] - x * 11, b[1] - y * 11];
    this.cizgi(a, k, { c, w });
    this.p.push(`<path d="M${f(b)}L${f([k[0] - y * 6, k[1] + x * 6])}L${f([k[0] + y * 6, k[1] - x * 6])}Z" fill="${c ?? this.r.yazi}"/>`);
  }
  svg() { return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${Math.round(this.H)}" width="${W}" height="${Math.round(this.H)}">${this.p.join('')}</svg>`; }
}
const f = (n: N) => `${n[0].toFixed(1)} ${n[1].toFixed(1)}`;
const orta = (a: N, b: N): N => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const birim = (a: N, b: N): N => { const u = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / u, (b[1] - a[1]) / u]; };
/** Matematik düzlemindeki noktaları (y yukarı) tuvale orantılı sığdırır */
function sigdir(n: N[], h: number, py = 46, px = Math.min(80, W * 0.17)) {
  const xs = n.map((q) => q[0]), ys = n.map((q) => q[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const k = Math.min((W - 2 * px) / Math.max(1e-9, x1 - x0), (h - 2 * py) / Math.max(1e-9, y1 - y0));
  return { k, g: (q: N): N => [W / 2 + (q[0] - (x0 + x1) / 2) * k, h / 2 - (q[1] - (y0 + y1) / 2) * k] };
}
/** Kenarın dışına (merkezin ters yönüne) yazı */
function kenarYazi(t: Tuval, a: N, b: N, m: N, s: unknown, o = {}) {
  const c = orta(a, b), [x, y] = birim(a, b);
  let n: N = [-y, x];
  if ((c[0] + n[0] - m[0]) ** 2 + (c[1] + n[1] - m[1]) ** 2 < (c[0] - m[0]) ** 2 + (c[1] - m[1]) ** 2) n = [y, -x];
  const u = 15 + Math.abs(n[0]) * String(s).length * 4;
  t.yazi([c[0] + n[0] * u, c[1] + n[1] * u], s, o);
}
function aciYay(t: Tuval, k: N, a: N, b: N, s: unknown, o: { dik?: boolean; c?: string; y?: number } = {}) {
  const [ax, ay] = birim(k, a), [bx, by] = birim(k, b);
  if (o.dik) { t.yol(`M${f([k[0] + ax * 15, k[1] + ay * 15])}L${f([k[0] + (ax + bx) * 15, k[1] + (ay + by) * 15])}L${f([k[0] + bx * 15, k[1] + by * 15])}`, { w: 1.6 }); if (!s) return; }
  const aci = Math.acos(Math.max(-1, Math.min(1, ax * bx + ay * by))), y = o.y ?? (aci < 0.5 ? 40 : 26);
  if (!o.dik) t.yol(`M${f([k[0] + ax * y, k[1] + ay * y])}A${y} ${y} 0 0 ${ax * by - ay * bx > 0 ? 1 : 0} ${f([k[0] + bx * y, k[1] + by * y])}`, { c: o.c ?? t.r.iki, w: 2 });
  if (s) { const u = Math.hypot(ax + bx, ay + by) || 1, d = y + 14 + (aci < 0.7 ? 8 : 0); t.yazi([k[0] + ((ax + bx) / u) * d, k[1] + ((ay + by) / u) * d], s, { b: 14, c: o.c ?? t.r.iki }); }
}

/** "-2 < x <= 3", "x > 1" gibi eşitsizlikler. Açık/kapalı uç doğrudan işaretten okunur. */
function aralikOku(s: string) {
  const q = s.replace(/−/g, '-').replace(/≤/g, '<=').replace(/≥/g, '>=').replace(/\s/g, '').replace(/(\d),(\d)/g, '$1.$2');
  const n = '(-?\\d+(?:\\.\\d+)?)', cift = new RegExp(`^${n}(<=?|>=?)[a-z](<=?|>=?)${n}$`, 'i').exec(q), tek = new RegExp(`^[a-z](<=?|>=?)${n}$`, 'i').exec(q);
  if (cift && cift[2][0] === cift[3][0]) {
    const [u, v] = [{ v: +cift[1], d: cift[2].length > 1 }, { v: +cift[4], d: cift[3].length > 1 }], [k, b] = cift[2][0] === '<' ? [u, v] : [v, u];
    return k.v < b.v ? { sol: k.v, solD: k.d, sag: b.v, sagD: b.d } : null;
  }
  if (!tek) return null;
  const d = tek[1].length > 1, v = +tek[2];
  return tek[1][0] === '<' ? { sol: null, solD: false, sag: v, sagD: d } : { sol: v, solD: d, sag: null, sagD: false };
}

const CIZ: Record<string, (t: Tuval, j: J) => void> = {
  ucgen(t, j) {
    const [A, B, C] = (Array.isArray(j.koseler) && j.koseler.length === 3 ? j.koseler : ['A', 'B', 'C']).map(String);
    const kn = j.kenarlar ?? {}, an = j.acilar ?? {}, al = (o: J, x: string, y: string) => o[x + y] ?? o[y + x];
    const [hc, ha, hb] = [al(kn, A, B), al(kn, B, C), al(kn, C, A)];
    let c = poz(hc), a = poz(ha), b = poz(hb), α = poz(an[A]), β = poz(an[B]), γ = poz(an[C]);
    for (let i = 0; i < 6; i++) {
      if (isNaN(γ) && α + β < 180) γ = 180 - α - β;
      if (isNaN(β) && α + γ < 180) β = 180 - α - γ;
      if (isNaN(α) && β + γ < 180) α = 180 - β - γ;
      const kos = (x: number, y: number, d: number) => Math.sqrt(x * x + y * y - 2 * x * y * Math.cos(rad(d)));
      if (isNaN(a)) a = kos(b, c, α);
      if (isNaN(b)) b = kos(a, c, β);
      if (isNaN(c)) c = kos(a, b, γ);
      const ac = (o: number, x: number, y: number) => der(Math.acos((x * x + y * y - o * o) / (2 * x * y)));
      if (isNaN(α)) α = ac(a, b, c);
      if (isNaN(β)) β = ac(b, a, c);
      if (isNaN(γ)) γ = ac(c, a, b);
      // Bir kenar ve açılar: sinüs teoremi
      const k = [[a, α], [b, β], [c, γ]].map(([x, d]) => x / Math.sin(rad(d))).find((x) => x > 0);
      if (k) { if (isNaN(a)) a = k * Math.sin(rad(α)); if (isNaN(b)) b = k * Math.sin(rad(β)); if (isNaN(c)) c = k * Math.sin(rad(γ)); }
      if (isNaN(a + b + c) && !isNaN(α + β + γ) && isNaN(a) && isNaN(b) && isNaN(c)) { a = Math.sin(rad(α)); b = Math.sin(rad(β)); c = Math.sin(rad(γ)); }
      // İki kenar + karşı açı (dik üçgende hipotenüs + dik kenar)
      const kk = (x: number, dx: number, y: number) => der(Math.asin((y * Math.sin(rad(dx))) / x));
      if (isNaN(β) && !isNaN(a + α + b)) β = kk(a, α, b); else if (isNaN(γ) && !isNaN(a + α + c)) γ = kk(a, α, c);
      if (isNaN(α) && !isNaN(b + β + a)) α = kk(b, β, a); else if (isNaN(γ) && !isNaN(b + β + c)) γ = kk(b, β, c);
      if (isNaN(α) && !isNaN(c + γ + a)) α = kk(c, γ, a); else if (isNaN(β) && !isNaN(c + γ + b)) β = kk(c, γ, b);
    }
    if (!(a > 0 && b > 0 && c > 0) || isNaN(α + β + γ)) olmaz('üçgen için bilgi eksik');
    if (Math.abs(α + β + γ - 180) > 1.5 || a + b <= c || a + c <= b || b + c <= a) olmaz('bu ölçülerle üçgen olmaz');
    for (const [v, o, x, y] of [[α, a, b, c], [β, b, a, c], [γ, c, a, b]]) if (Math.abs(der(Math.acos((x * x + y * y - o * o) / (2 * x * y))) - v) > 2.5) olmaz('ölçüler tutarsız');
    // Taban: dik açı varsa dik kenarlar yatay ve düşey; yoksa ilk iki köşe tabanda
    const dik = [α, β, γ].findIndex((x) => Math.abs(x - 90) < 0.6);
    const kn3 = (taban: number, acı: number, sol: number): N[] => [[0, 0], [taban, 0], [sol * Math.cos(rad(acı)), sol * Math.sin(rad(acı))]];
    let n: N[];
    if (dik === 0) { const q = kn3(b, 90, c); n = [q[0], q[2], q[1]]; } else if (dik === 1) { const q = kn3(a, 90, c); n = [q[2], q[0], q[1]]; } else if (dik === 2) { const q = kn3(b, 90, a); n = [q[1], q[2], q[0]]; } else { const q = kn3(a, β, c); n = [q[2], q[0], q[1]]; }
    const g = sigdir(n, t.H), p = n.map(g.g) as [N, N, N], m: N = [(p[0][0] + p[1][0] + p[2][0]) / 3, (p[0][1] + p[1][1] + p[2][1]) / 3];
    t.cokgen(p);
    const ad = [A, B, C], aci = [α, β, γ];
    const yuk = String(j.yukseklik ?? ''), yi = !yuk ? -1 : ad.includes(yuk) ? ad.indexOf(yuk) : dik >= 0 ? dik : n[0][1] > 1e-6 ? 0 : 2;
    if (yi >= 0) {
      const [q, s] = [p[(yi + 1) % 3], p[(yi + 2) % 3]], [x, y] = birim(q, s), d = (p[yi][0] - q[0]) * x + (p[yi][1] - q[1]) * y, H: N = [q[0] + x * d, q[1] + y * d];
      t.cizgi(p[yi], H, { c: t.r.iki, dash: true });
      aciYay(t, H, p[yi], d > 20 ? q : s, '', { dik: true });
      t.yazi([orta(p[yi], H)[0] + 16, orta(p[yi], H)[1]], j.yukseklikYazi ?? (ad.includes(yuk) ? 'h' : yuk), { c: t.r.iki });
    }
    p.forEach((q, i) => {
      const u = birim(m, q);
      t.yazi([q[0] + u[0] * 20, q[1] + u[1] * 18], ad[i], { k: true, b: 18 });
      const v = an[ad[i]];
      if (Math.abs(aci[i] - 90) < 0.6) aciYay(t, q, p[(i + 1) % 3], p[(i + 2) % 3], '', { dik: true });
      else if (v != null && v !== '') aciYay(t, q, p[(i + 1) % 3], p[(i + 2) % 3], /^[\d.,]+$/.test(String(v)) ? `${yz(sayi(v))}°` : v);
    });
    const br = j.birim ? ` ${j.birim}` : '', yaz = (v: unknown) => (v == null || v === '' ? '' : typeof v === 'number' || /^[\d.,]+$/.test(String(v)) ? yz(sayi(v)) + br : v);
    for (const [x, y, v] of [[0, 1, hc], [1, 2, ha], [2, 0, hb]] as const) if (yaz(v)) kenarYazi(t, p[x], p[y], m, yaz(v), /^\D*$/.test(String(v)) ? { c: t.r.ana, k: true, b: 18 } : {});
  },

  dortgen(t, j) {
    const s = String(j.sekil ?? 'dikdortgen').toLocaleLowerCase('tr').replace(/ö/g, 'o').replace(/ş/g, 's');
    const e = poz(j.en ?? j.kenar ?? j.taban), kare = /kare/.test(s), yam = /yamuk/.test(s);
    if (isNaN(e)) olmaz('kenar yok');
    const b = kare ? e : poz(j.boy ?? j.yukseklik ?? (/eskenar/.test(s) ? e : NaN));
    if (isNaN(b)) olmaz('ikinci kenar yok');
    t.H = Math.min(t.H, Math.max(210, W * Math.min(1, b / e) * 0.75 + 70));
    let n: N[];
    if (yam) { const u = poz(j.ust); if (isNaN(u)) olmaz('üst taban yok'); const d = j.dik ? 0 : (e - u) / 2; n = [[0, 0], [e, 0], [d + u, b], [d, b]]; }
    else if (/paralel|eskenar/.test(s)) { const a = poz(j.aci) < 180 ? poz(j.aci) : 65, y = b; n = [[0, 0], [e, 0], [e + y * Math.cos(rad(a)), y * Math.sin(rad(a))], [y * Math.cos(rad(a)), y * Math.sin(rad(a))]]; }
    else n = [[0, 0], [e, 0], [e, b], [0, b]];
    const p = n.map(sigdir(n, t.H, 52).g), m: N = orta(orta(p[0], p[1]), orta(p[2], p[3]));
    t.cokgen(p);
    const ad = (Array.isArray(j.koseler) && j.koseler.length === 4 ? j.koseler : ['A', 'B', 'C', 'D']).map(String), br = j.birim ? ` ${j.birim}` : '';
    if (j.kosegen) { t.cizgi(p[0], p[2], { c: t.r.iki, dash: true }); t.yazi(m, typeof j.kosegen === 'string' || typeof j.kosegen === 'number' ? (typeof j.kosegen === 'number' ? yz(j.kosegen) + br : j.kosegen) : 'd', { c: t.r.iki, k: true, zemin: true, b: 18 }); }
    p.forEach((q, i) => { const u = birim(m, q); t.yazi([q[0] + u[0] * 18, q[1] + u[1] * 18], ad[i], { k: true, b: 18 }); if (!yam && !/paralel|eskenar/.test(s)) aciYay(t, q, p[(i + 1) % 4], p[(i + 3) % 4], '', { dik: true }); });
    const yaz = (v: unknown, k: number) => (typeof v === 'string' && !/^[\d.,]+$/.test(v) ? v : yz(k) + br);
    kenarYazi(t, p[0], p[1], m, yaz(j.enYazi ?? j.en ?? j.kenar ?? j.taban, e));
    if (yam) {
      kenarYazi(t, p[3], p[2], m, yaz(j.ust, poz(j.ust)));
      const x = Math.max(p[3][0], Math.min(p[2][0], p[3][0] + 0.001));
      if (!j.dik) { t.cizgi([x, p[3][1]], [x, p[0][1]], { c: t.r.iki, dash: true }); t.yazi([x + 22, m[1]], `h=${yaz(j.boy ?? j.yukseklik, b)}`, { c: t.r.iki, h: 'start', b: 15 }); } else kenarYazi(t, p[0], p[3], m, yaz(j.boy ?? j.yukseklik, b));
    } else kenarYazi(t, p[1], p[2], m, yaz(j.boyYazi ?? j.boy ?? j.yukseklik ?? e, b));
  },

  cember(t, j) {
    const r = poz(j.yaricap) || poz(j.cap) / 2;
    if (!(r > 0)) olmaz('yarıçap yok');
    const R = t.H / 2 - 34, m: N = [W / 2, t.H / 2], k = R / r, br = j.birim ? ` ${j.birim}` : '', O = j.merkez ?? 'O';
    t.daire(m, R, { f: t.r.ana });
    const at = (d: number, y = R): N => [m[0] + y * Math.cos(rad(d)), m[1] - y * Math.sin(rad(d))];
    const d = j.kiris ? (poz(j.kiris.uzaklik) || Math.sqrt(r * r - (poz(j.kiris.uzunluk) / 2) ** 2)) : NaN;
    if (j.kiris) {
      if (!(d >= 0 && d < r)) olmaz('kiriş çembere sığmıyor');
      const y = Math.sqrt(r * r - d * d), A: N = [m[0] - y * k, m[1] + d * k], B: N = [m[0] + y * k, m[1] + d * k], H: N = [m[0], m[1] + d * k];
      t.cizgi(A, B, { c: t.r.ana, w: 3 });
      if (d > 0) { t.cizgi(m, H, { c: t.r.iki, dash: true }); aciYay(t, H, m, B, '', { dik: true }); t.yazi([m[0] - 14, orta(m, H)[1]], j.kiris.uzaklik != null ? yz(d) + br : 'd', { c: t.r.iki, h: 'end' }); }
      t.cizgi(m, B); t.yazi([orta(m, B)[0] + 12, orta(m, B)[1] - 14], yz(r) + br, { h: 'start' });
      t.yazi([A[0] - 14, A[1] + 6], 'A', { k: true, b: 18 }); t.yazi([B[0] + 14, B[1] + 6], 'B', { k: true, b: 18 });
      t.yazi([m[0], H[1] + 20], j.kiris.uzunluk != null ? (sayi(j.kiris.uzunluk) > 0 ? yz(sayi(j.kiris.uzunluk)) + br : j.kiris.uzunluk) : '|AB| = ?', { c: t.r.ana, k: true });
    } else if (poz(j.merkezAci) < 360) {
      const a = poz(j.merkezAci), A = at(0), B = at(a);
      t.yol(`M${f(m)}L${f(A)}A${R} ${R} 0 ${a > 180 ? 1 : 0} 0 ${f(B)}Z`, { f: t.r.iki, fo: 0.22, c: t.r.iki });
      const q = at(a / 2, a < 40 ? 74 : 46); t.yazi(q, `${yz(a)}°`, { c: t.r.iki, k: true });
      t.yazi([orta(m, A)[0], m[1] + 16], yz(r) + br); t.yazi([A[0] + 16, A[1]], 'A', { k: true, b: 18 }); t.yazi(at(a, R + 18), 'B', { k: true, b: 18 });
    } else if (j.cap != null && j.yaricap == null) { t.cizgi(at(180), at(0), { c: t.r.iki }); t.yazi([m[0], m[1] - 16], `çap = ${yz(2 * r)}${br}`, { c: t.r.iki }); }
    else { t.cizgi(m, at(0), { c: t.r.iki }); t.yazi([m[0] + R / 2, m[1] - 15], `r = ${yz(r)}${br}`, { c: t.r.iki }); }
    t.nokta(m); t.yazi([m[0] - 13, m[1] - 13], O, { k: true, b: 17 });
  },

  kesir(t, j) {
    const l: J[] = (Array.isArray(j.kesirler) ? j.kesirler : [j]).filter((q: any) => sayi(q?.payda) > 0).slice(0, 3), C = [t.r.ana, t.r.iki, t.r.uc];
    const daire = !/cubuk|çubuk|dikd/.test(String(j.sekil ?? 'daire'));
    if (!l.length) olmaz('kesir yok');
    t.H = daire ? 270 : 44 + l.length * 92;
    l.forEach((q, i) => {
      const b = sayi(q.payda), belli = Number.isFinite(sayi(q.pay)), a = belli ? sayi(q.pay) : 0, pay = belli ? a : '?';
      if (!(Number.isInteger(a) && Number.isInteger(b) && a >= 0 && b > 0 && b <= 40 && a <= b)) olmaz('kesir çizilemez');
      if (daire) {
        const m: N = [(W * (i + 0.5)) / l.length, 122], R = Math.min(96, W / l.length / 2 - 16);
        const at = (n: number): N => [m[0] + R * Math.sin((n / b) * 2 * Math.PI), m[1] - R * Math.cos((n / b) * 2 * Math.PI)];
        for (let n = 0; n < b; n++) b === 1 ? t.daire(m, R, { f: C[i], fo: a ? 0.75 : 0.06 }) : t.yol(`M${f(m)}L${f(at(n))}A${R} ${R} 0 0 1 ${f(at(n + 1))}Z`, { f: n < a ? C[i] : t.r.soluk, fo: n < a ? 0.78 : 0.08, w: 1.8 });
        t.yazi([m[0], 246], `${q.ad ? q.ad + ': ' : ''}${pay}/${b}`, { k: true, b: 19 });
      } else {
        const y = 26 + i * 92, w = W - 170, x = 40;
        for (let n = 0; n < b; n++) t.p.push(`<rect x="${(x + (n * w) / b).toFixed(1)}" y="${y}" width="${(w / b).toFixed(1)}" height="56" fill="${n < a ? C[i] : t.r.soluk}" fill-opacity="${n < a ? 0.78 : 0.08}" stroke="${t.r.yazi}" stroke-width="1.6"/>`);
        t.yazi([W - 118, y + 28], `${pay}/${b}`, { k: true, b: 21, h: 'start' }); if (q.ad) t.yazi([x, y - 12], q.ad, { h: 'start', b: 14 });
      }
    });
  },

  sayi_dogrusu(t, j) {
    t.H = 150;
    const a = sayi(j.bas), b = sayi(j.son);
    if (!(b > a)) olmaz('aralık yok');
    const ad = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 5000, 10000].find((x) => (b - a) / x <= W / 42) ?? (b - a) / 10, X = (v: number) => 40 + ((v - a) / (b - a)) * (W - 90), y = 86;
    const es = j.esitsizlik ? aralikOku(String(j.esitsizlik)) : null;
    if (j.esitsizlik && !es) olmaz('eşitsizlik okunamadı');
    if (es) {
      const [p, q] = [es.sol ?? a, es.sag ?? b];
      t.yol(`M${X(Math.max(a, p))} ${y}L${X(Math.min(b, q))} ${y}`, { c: t.r.ana, w: 8 });
      const uc = (v: number, d: boolean) => t.daire([X(v), y], 7, { f: d ? t.r.ana : t.r.zemin, fo: 1, c: t.r.ana, w: 2.6 });
      if (es.sol != null) uc(p, es.solD); if (es.sag != null) uc(q, es.sagD);
    }
    t.p.unshift(...(() => { const g = new Tuval(t.r); g.ok([18, y], [W - 14, y]); for (let v = Math.ceil(a / ad) * ad; v <= b + 1e-9; v += ad) { g.cizgi([X(v), y - 7], [X(v), y + 7], { w: 1.6 }); g.yazi([X(v), y + 25], yz(v), { b: 14, c: t.r.soluk }); } return g.p; })());
    (Array.isArray(j.noktalar) ? j.noktalar : []).slice(0, 8).forEach((n: any) => { const v = sayi(n?.x ?? n); if (v >= a && v <= b) { t.p.push(`<circle cx="${X(v)}" cy="${y}" r="7" fill="${t.r.iki}"/>`); t.yazi([X(v), y - 27], n?.ad ?? yz(v), { k: true, c: t.r.iki }); } });
  },

  hareket(t, j) {
    t.H = 210;
    const l: J[] = (Array.isArray(j.araclar) ? j.araclar : []).slice(0, 2), D = poz(j.uzaklik);
    if (!l.length) olmaz('araç yok');
    const y = 128, C = [t.r.ana, t.r.iki], zit = !/ayni|aynı/.test(String(j.yon ?? 'karsilikli'));
    t.cizgi([40, y], [W - 40, y], { w: 3 }); t.cizgi([40, y + 7], [W - 40, y + 7], { c: t.r.soluk, w: 1.4, dash: true });
    l.forEach((q, i) => {
      const sag = i === 1 && (zit || !isNaN(D)), x = i === 0 ? 74 : zit ? W - 74 : 260, s = i === 1 && zit ? -1 : 1;
      t.p.push(`<g transform="translate(${x} ${y - 3}) scale(${s} 1)"><path d="M-32 0v-13q0-5 6-6l8-2 9-11q2-3 6-3h12q4 0 6 3l7 11 6 2q5 1 5 6v13z" fill="${C[i]}"/><circle cx="-18" cy="0" r="7" fill="${t.r.yazi}" stroke="${t.r.zemin}" stroke-width="2.5"/><circle cx="18" cy="0" r="7" fill="${t.r.yazi}" stroke="${t.r.zemin}" stroke-width="2.5"/></g>`);
      t.yazi([x, 34], q.ad ?? `${i + 1}. araç`, { k: true, h: sag && zit ? 'end' : 'start' }); t.yazi([x, 56], q.hiz != null ? (sayi(q.hiz) > 0 ? `${yz(sayi(q.hiz))} ${j.hizBirim ?? 'km/sa'}` : q.hiz) : '', { c: C[i], h: sag && zit ? 'end' : 'start' });
      t.ok([x + 44 * s, y - 18], [x + 100 * s, y - 18], C[i]);
    });
    if (l.length === 2 || !isNaN(D)) { const [a, b] = [74, l.length === 2 && !zit ? 260 : W - 74]; t.ok([(a + b) / 2 - 10, 168], [a, 168], t.r.soluk, 1.6); t.ok([(a + b) / 2 + 10, 168], [b, 168], t.r.soluk, 1.6); t.yazi([(a + b) / 2, 190], isNaN(D) ? j.uzaklik ?? '?' : `${yz(D)} ${j.birim ?? 'km'}`, { k: true }); }
  },

  egik_duzlem(t, j) {
    const a = poz(j.aci);
    if (!(a >= 5 && a <= 70)) olmaz('açı uygun değil');
    const n: N[] = [[0, 0], [Math.cos(rad(a)), 0], [Math.cos(rad(a)), Math.sin(rad(a))]];
    t.H = 340;
    const p = n.map(sigdir(n, 340, 84, W * 0.2).g), u = birim(p[0], p[2]), v: N = [u[1], -u[0]], m = orta(p[0], p[2]), s = 23;
    t.cokgen(p, { f: t.r.soluk }); aciYay(t, p[0], p[1], p[2], `${yz(a)}°`, { y: 44 });
    const k = (x: number, y: number): N => [m[0] + u[0] * x + v[0] * y, m[1] + u[1] * x + v[1] * y], c = k(0, s);
    t.cokgen([k(-s * 1.3, 0), k(s * 1.3, 0), k(s * 1.3, 2 * s), k(-s * 1.3, 2 * s)], { f: t.r.iki, fo: 0.3 });
    const L = 92;
    t.ok(c, [c[0], c[1] + L], t.r.ana); t.yazi([c[0] + 12, c[1] + L - 2], j.agirlik ?? 'G = mg', { c: t.r.ana, k: true, h: 'start' });
    t.ok(c, [c[0] + v[0] * L * Math.cos(rad(a)), c[1] + v[1] * L * Math.cos(rad(a))], t.r.uc); t.yazi([c[0] + v[0] * (L * Math.cos(rad(a)) + 16), c[1] + v[1] * (L * Math.cos(rad(a)) + 16)], j.tepki ?? 'N', { c: t.r.uc, k: true });
    const g = L * Math.sin(rad(a));
    t.ok(c, [c[0] - u[0] * Math.max(46, g), c[1] - u[1] * Math.max(46, g)], t.r.dort); t.yazi([c[0] - u[0] * (Math.max(46, g) + 12) - v[0] * -16, c[1] - u[1] * (Math.max(46, g) + 12) + v[1] * 16], 'G·sinθ', { c: t.r.dort, h: 'end' });
    if (j.surtunme) { t.ok(c, [c[0] + u[0] * 62, c[1] + u[1] * 62], t.r.iki); t.yazi([c[0] + u[0] * 82, c[1] + u[1] * 82 - 6], typeof j.surtunme === 'string' ? j.surtunme : 'Fs', { c: t.r.iki, k: true }); }
    if (j.kutle) t.yazi(c[0] > 0 ? [k(0, 2 * s + 12)[0] - 60, k(0, 2 * s)[1] - 22] : c, typeof j.kutle === 'number' ? `m = ${yz(j.kutle)} kg` : j.kutle, { b: 15, h: 'end' });
  },

  kuvvet(t, j) {
    const l: J[] = (Array.isArray(j.kuvvetler) ? j.kuvvetler : []).slice(0, 6), Y: Record<string, number> = { sag: 0, sağ: 0, yukari: 90, yukarı: 90, sol: 180, asagi: 270, aşağı: 270 };
    if (!l.length) olmaz('kuvvet yok');
    const m: N = [W / 2, t.H / 2], s = 30, C = [t.r.ana, t.r.iki, t.r.uc, t.r.dort], b = Math.max(...l.map((q) => poz(q.buyukluk) || 0));
    t.cokgen([[m[0] - s, m[1] - s], [m[0] + s, m[1] - s], [m[0] + s, m[1] + s], [m[0] - s, m[1] + s]], { f: t.r.soluk, fo: 0.25 }); if (j.cisim) t.yazi(m, j.cisim, { b: 14 });
    l.forEach((q, i) => {
      const d = rad(Y[String(q.yon ?? '').toLocaleLowerCase('tr')] ?? sayi(q.aci ?? 0)), x = Math.cos(d), y = -Math.sin(d), k = s / Math.max(Math.abs(x), Math.abs(y)), u = b > 0 && poz(q.buyukluk) ? 34 + (56 * poz(q.buyukluk)) / b : 76, c = C[i % 4];
      t.ok([m[0] + x * k, m[1] + y * k], [m[0] + x * (k + u), m[1] + y * (k + u)], c);
      t.yazi([m[0] + x * (k + u + 12), m[1] + y * (k + u + 16)], [q.ad, poz(q.buyukluk) ? `${yz(poz(q.buyukluk))} ${j.birim ?? 'N'}` : ''].filter(Boolean).join(' = '), { c, k: true, h: x > 0.3 ? 'start' : x < -0.3 ? 'end' : 'middle' });
    });
  },

  cisim(t, j) {
    const s = String(j.sekil ?? '').toLocaleLowerCase('tr'), br = j.birim ? ` ${j.birim}` : '', o = (v: unknown, h: string) => (v == null ? h : sayi(v) > 0 ? yz(sayi(v)) + br : v), m: N = [W / 2, t.H / 2];
    if (/silindir|koni|kure|küre/.test(s)) {
      const r = poz(j.yaricap), h = poz(j.yukseklik);
      if (/kure|küre/.test(s)) { const R = 118; t.daire(m, R, { f: t.r.ana }); t.yol(`M${m[0] - R} ${m[1]}A${R} 34 0 0 0 ${m[0] + R} ${m[1]}`, { w: 1.6 }); t.yol(`M${m[0] - R} ${m[1]}A${R} 34 0 0 1 ${m[0] + R} ${m[1]}`, { w: 1.6, dash: true }); t.cizgi(m, [m[0] + R, m[1]], { c: t.r.iki }); t.nokta(m); t.yazi([m[0] + R / 2, m[1] - 15], `r = ${o(j.yaricap, 'r')}`, { c: t.r.iki }); return; }
      const oran = r > 0 && h > 0 ? Math.max(0.35, Math.min(3, h / r)) : 1.8, R = Math.min(110, 220 / oran), H = R * oran, e = R * 0.28, y0 = m[1] - H / 2, y1 = m[1] + H / 2;
      const koni = /koni/.test(s);
      t.yol(koni ? `M${m[0]} ${y0}L${m[0] + R} ${y1}A${R} ${e} 0 0 1 ${m[0] - R} ${y1}Z` : `M${m[0] - R} ${y0}V${y1}A${R} ${e} 0 0 0 ${m[0] + R} ${y1}V${y0}`, { f: t.r.ana });
      t.yol(`M${m[0] - R} ${y1}A${R} ${e} 0 0 1 ${m[0] + R} ${y1}`, { w: 1.6, dash: true });
      if (!koni) t.p.push(`<ellipse cx="${m[0]}" cy="${y0}" rx="${R}" ry="${e}" fill="${t.r.ana}" fill-opacity=".2" stroke="${t.r.yazi}" stroke-width="2.2"/>`);
      const ry = koni ? y1 : y0; t.cizgi([m[0], ry], [m[0] + R, ry], { c: t.r.iki }); t.yazi([m[0] + R + 12, ry], `r = ${o(j.yaricap, 'r')}`, { c: t.r.iki, b: 15, h: 'start' });
      t.cizgi([m[0], y0], [m[0], y1], { c: t.r.uc, dash: true }); t.yazi([m[0] - R * (koni ? 0.5 : 1) - 12, m[1]], `h = ${o(j.yukseklik, 'h')}`, { c: t.r.uc, h: 'end', b: 15 });
      return;
    }
    const kup = /k[uü]p/.test(s), [a, b, c] = kup ? Array(3).fill(poz(j.kenar)) : [poz(j.en), poz(j.derinlik ?? j.boy), poz(j.yukseklik)];
    if (isNaN(a + b + c)) olmaz('ölçü eksik');
    const kx = 0.45, n: N[] = [[0, 0], [a, 0], [a, c], [0, c], [b * kx, b * kx], [a + b * kx, b * kx], [a + b * kx, c + b * kx], [b * kx, c + b * kx]], p = n.map(sigdir(n, t.H, 44, W * 0.19).g);
    t.cokgen([p[0], p[1], p[2], p[3]]); t.cokgen([p[1], p[5], p[6], p[2]], { fo: 0.2 }); t.cokgen([p[3], p[2], p[6], p[7]], { fo: 0.06 });
    for (const q of [0, 5, 7]) t.cizgi(p[4], p[q], { w: 1.5, dash: true });
    t.yazi([orta(p[0], p[1])[0], p[0][1] + 20], o(kup ? j.kenar : j.en, 'a')); t.yazi([p[0][0] - 14, orta(p[0], p[3])[1]], o(kup ? j.kenar : j.yukseklik, 'c'), { h: 'end' }); t.yazi([orta(p[1], p[5])[0] + 14, orta(p[1], p[5])[1] + 12], o(kup ? j.kenar : j.derinlik ?? j.boy, 'b'), { h: 'start' });
  },

  kume(t, j) {
    const a: J = j.A ?? {}, b: J = j.B ?? {}, y = t.H / 2 + 16, R = Math.min(100, W * 0.25), dx = R * 0.62;
    t.p.push(`<rect x="${W * 0.04}" y="14" width="${W * 0.92}" height="${t.H - 28}" rx="14" fill="none" stroke="${t.r.soluk}" stroke-width="1.6"/>`); t.yazi([W * 0.04 + 20, 34], j.evren ?? 'E', { k: true });
    t.daire([W / 2 - dx, y], R, { f: t.r.ana, fo: 0.16, c: t.r.ana }); t.daire([W / 2 + dx, y], R, { f: t.r.iki, fo: 0.16, c: t.r.iki });
    t.yazi([W / 2 - dx * 1.35, y - R - 14], a.ad ?? 'A', { k: true, c: t.r.ana }); t.yazi([W / 2 + dx * 1.35, y - R - 14], b.ad ?? 'B', { k: true, c: t.r.iki });
    const v = (x: unknown) => (x == null ? '?' : x), ys = (q: J) => (sayi(q.toplam) >= sayi(j.kesisim) ? sayi(q.toplam) - sayi(j.kesisim) : q.yalniz); t.yazi([W / 2 - R * 1.05, y], v(ys(a)), { b: 24, k: true }); t.yazi([W / 2 + R * 1.05, y], v(ys(b)), { b: 24, k: true }); t.yazi([W / 2, y], v(j.kesisim), { b: 24, k: true }); if (j.disarida != null) t.yazi([W * 0.96 - 26, t.H - 32], j.disarida, { b: 20 });
  },

  resim(t, j) {
    const h = resimler(j).flatMap((q) => Array.from({ length: q.adet }, () => q)).filter((q) => HAZIR[q.dosya]).slice(0, 60);
    if (!h.length) olmaz('hazır çizim yok');
    const su = h.length <= 5 ? h.length : Math.min(10, Math.ceil(Math.sqrt(h.length * 2))), sa = Math.ceil(h.length / su), k = Math.min(230, (W - 30) / su, 320 / sa), b = k * 0.84;
    t.H = sa * k + 24;
    h.forEach((q, i) => {
      const n = Math.min(su, h.length - Math.floor(i / su) * su), x = W / 2 + ((i % su) - (n - 1) / 2) * k - b / 2, y = 12 + Math.floor(i / su) * k + (k - b) / 2;
      t.p.push(`<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${(b / 36).toFixed(4)})">${HAZIR[q.dosya]}</g>`);
    });
  },

  sekiller(t, j) {
    const l: J[] = (Array.isArray(j.liste) ? j.liste : [j]).slice(0, 6), C: Record<string, string> = { kirmizi: t.r.ana, kırmızı: t.r.ana, mavi: t.r.iki, yesil: t.r.uc, yeşil: t.r.uc, sari: '#E9B213', sarı: '#E9B213', turuncu: '#EE7B22', mor: '#8B4FC6', pembe: '#E2569B', siyah: t.r.yazi, gri: t.r.soluk };
    const S = [t.r.iki, t.r.uc, t.r.dort, t.r.ana], h = l.flatMap((q, k) => Array.from({ length: Math.min(60, Math.max(1, Math.round(sayi(q.adet) || 1))) }, () => ({ s: String(q.sekil ?? 'kare').toLocaleLowerCase('tr'), c: C[String(q.renk ?? '').toLocaleLowerCase('tr')] ?? S[k % 4] }))).slice(0, 80);
    const su = Math.min(h.length, poz(j.sutun) || (h.length <= 6 ? h.length : Math.ceil(Math.sqrt(h.length * 2)))), sa = Math.ceil(h.length / su), k = Math.min(120, (W - 60) / su, 300 / sa), r = k * 0.4;
    t.H = sa * k + 30;
    h.forEach((q, i) => {
      const x = W / 2 + ((i % su) - (su - 1) / 2) * k, y = 15 + (Math.floor(i / su) + 0.5) * k, o = { f: q.c, fo: 0.9, c: q.c, w: 1 };
      const cok = (n: number, a0 = -90, ic = 0) => t.cokgen(Array.from({ length: ic ? 2 * n : n }, (_, z): N => { const d = rad(a0 + (z * 360) / (ic ? 2 * n : n)), rr = ic && z % 2 ? r * ic : r * 1.08; return [x + rr * Math.cos(d), y + rr * Math.sin(d)]; }), o);
      if (/daire|cember|çember|top/.test(q.s)) t.daire([x, y], r, o); else if (/ucgen|üçgen/.test(q.s)) cok(3); else if (/yildiz|yıldız/.test(q.s)) cok(5, -90, 0.42); else if (/besgen|beşgen/.test(q.s)) cok(5); else if (/altigen|altıgen/.test(q.s)) cok(6, 0); else if (/dikd/.test(q.s)) t.cokgen([[x - r, y - r * 0.6], [x + r, y - r * 0.6], [x + r, y + r * 0.6], [x - r, y + r * 0.6]], o); else t.cokgen([[x - r, y - r], [x + r, y - r], [x + r, y + r], [x - r, y + r]], o);
    });
  },
};
// Model bazen şeklin adını doğrudan tür olarak yazar
for (const k of ['kare', 'dikdortgen', 'yamuk', 'paralelkenar', 'eskenar_dortgen']) CIZ[k] = (t, j) => CIZ.dortgen(t, { ...j, sekil: k });
for (const k of ['silindir', 'koni', 'kure', 'kup', 'prizma']) CIZ[k] = (t, j) => CIZ.cisim(t, { ...j, sekil: k });
CIZ.dik_ucgen = CIZ.ucgen; CIZ.daire = CIZ.cember; CIZ.venn = CIZ.kume; CIZ['üçgen'] = CIZ.ucgen; CIZ['dörtgen'] = CIZ.dortgen; CIZ['çember'] = CIZ.cember;

function resimler(j: J) {
  return (Array.isArray(j.liste) ? j.liste : [j]).slice(0, 8).map((q: any) => {
    const e = String(q?.emoji ?? '').trim(), n = e.includes('\u200d') ? e : e.replace(/\ufe0f/g, '');
    return { dosya: Array.from(n).slice(0, 10).map((c) => c.codePointAt(0)!.toString(16)).join('-'), adet: Math.min(60, Math.max(1, Math.round(sayi(q?.adet) || 1))) };
  });
}
/** Çizimden önce indirilmesi gereken hazır çizim dosyaları */
export function gerekli(ham: string): string[] {
  try {
    const j = JSON.parse(jsonOnar(ham)) as J;
    return j.tur === 'resim' ? [...new Set(resimler(j).map((q) => q.dosya).filter(Boolean))] : [];
  } catch {
    return [];
  }
}

/** Model çizimi yanlışlıkla ```grafik bloğuna yazdıysa da tanınsın */
export const cizimMi = (ham: string) => Object.hasOwn(CIZ, /"tur"\s*:\s*"([^"]+)"/.exec(ham)?.[1] ?? '');

export function cizimSvg(ham: string, r: Renk, gen = 640, hazir: Record<string, string> = {}): { svg: string; w: number; h: number; baslik: string } {
  const j = JSON.parse(jsonOnar(ham)) as J, k = String(j.tur ?? '');
  if (!Object.hasOwn(CIZ, k)) olmaz('bilinmeyen çizim');
  W = Math.round(Math.max(320, Math.min(640, gen)));
  HAZIR = hazir;
  const t = new Tuval(r);
  CIZ[k](t, j);
  const svg = t.svg();
  if (/NaN|undefined|Infinity/.test(svg)) olmaz('ölçü hesaplanamadı');
  return { svg, w: W, h: Math.round(t.H), baslik: String(j.baslik ?? '').slice(0, 120) };
}
