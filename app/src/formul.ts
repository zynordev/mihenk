/** Matematik ifadesini (ör. "2^x", "sin(x)/x", "3x² - 1") işleve çevirir. eval yok: yalnız bilinen işlemler. */
const ISLEV: Record<string, (x: number) => number> = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
  exp: Math.exp, ln: Math.log, log: Math.log10, log2: Math.log2, sqrt: Math.sqrt, kok: Math.sqrt, abs: Math.abs, floor: Math.floor, ceil: Math.ceil,
};
const UST: Record<string, string> = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁻': '-', 'ˣ': 'x' };

export function formul(ham: string): (x: number) => number {
  const s = ham
    .slice(0, 200)
    .replace(/^\s*(y|f\(x\))\s*=/i, '')
    .replace(/[⁰¹²³⁴-⁹⁻ˣ]+/g, (m) => `^(${[...m].map((c) => UST[c]).join('')})`)
    .replace(/\*\*/g, '^').replace(/[·×]/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/√/g, 'sqrt').replace(/π/g, 'pi').replace(/kök/gi, 'kok')
    .replace(/(\d),(\d)/g, '$1.$2').replace(/Math\.|np\./g, '').toLowerCase();
  const p = s.match(/\d+(?:\.\d+)?|\.\d+|[a-z]+\d*|[-+*/^()]|\S/g) ?? [];
  let i = 0;
  let derinlik = 0;
  type F = (x: number) => number;
  const hata = (): never => {
    throw new Error('ifade okunamadı');
  };
  const topla = (): F => {
    let a = carp();
    while (p[i] === '+' || p[i] === '-') {
      const o = p[i++], l = a, r = carp();
      a = o === '+' ? (x) => l(x) + r(x) : (x) => l(x) - r(x);
    }
    return a;
  };
  const carp = (): F => {
    let a = isaret();
    for (;;) {
      const o = p[i];
      if (o === '*' || o === '/') {
        i++;
        const l = a, r = isaret();
        a = o === '*' ? (x) => l(x) * r(x) : (x) => l(x) / r(x);
      } else if (o !== undefined && /^[\d.a-z(]/.test(o)) {
        const l = a, r = us(); // 3x, 2sin(x)
        a = (x) => l(x) * r(x);
      } else return a;
    }
  };
  const isaret = (): F => {
    if (++derinlik > 60) hata();
    let r: F;
    if (p[i] === '-') { i++; const a = isaret(); r = (x) => -a(x); }
    else if (p[i] === '+') { i++; r = isaret(); }
    else r = us();
    derinlik--;
    return r;
  };
  const us = (): F => {
    const a = tek();
    if (p[i] !== '^') return a;
    i++;
    const b = isaret();
    return (x) => Math.pow(a(x), b(x));
  };
  const tek = (): F => {
    const o = p[i++];
    if (o === undefined) return hata();
    if (/^[\d.]/.test(o)) { const n = Number(o); return () => n; }
    if (o === '(') { const a = topla(); if (p[i++] !== ')') hata(); return a; }
    if (o === 'x' || o === 't') return (x) => x;
    if (o === 'pi') return () => Math.PI;
    if (o === 'e') return () => Math.E;
    const f = Object.hasOwn(ISLEV, o) ? ISLEV[o] : undefined;
    if (!f) return hata();
    const a = tek();
    return (x) => f(a(x));
  };
  const f = topla();
  if (i !== p.length) hata();
  return f;
}
