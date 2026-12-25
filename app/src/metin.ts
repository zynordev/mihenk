/** Modelin JSON'unda sık görülen küçük bozuklukları (fazla ya da eksik parantez, sondaki virgül) onarır. */
export function jsonOnar(ham: string): string {
  const s = ham.slice(Math.max(0, ham.indexOf('{')));
  const yigin: string[] = [];
  let o = '', yazi = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (yazi) {
      o += c;
      if (c === '\\') o += s[++i] ?? '';
      else if (c === '"') yazi = false;
      continue;
    }
    if (c === '"') yazi = true;
    if (c === '{' || c === '[') yigin.push(c === '{' ? '}' : ']');
    if (c === '}' || c === ']') {
      if (!yigin.includes(c)) continue;
      while (yigin[yigin.length - 1] !== c) o += yigin.pop();
      yigin.pop();
      o += c;
      if (!yigin.length) break;
      continue;
    }
    o += c;
  }
  if (!yazi) while (yigin.length) o += yigin.pop();
  return o.replace(/,\s*([}\]])/g, '$1');
}

const UST: Record<string, string> = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '+': '⁺', '-': '⁻', '(': '⁽', ')': '⁾', n: 'ⁿ', x: 'ˣ', i: 'ⁱ', a: 'ᵃ', b: 'ᵇ', k: 'ᵏ', m: 'ᵐ', t: 'ᵗ', y: 'ʸ' };
const ALT: Record<string, string> = { '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉', '+': '₊', '-': '₋', n: 'ₙ', i: 'ᵢ', x: 'ₓ', a: 'ₐ', k: 'ₖ', m: 'ₘ' };
const AD: Record<string, string> = {
  cdot: '·', times: '×', div: '÷', pm: '±', mp: '∓', le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠', approx: '≈', equiv: '≡', infty: '∞', to: '→', rightarrow: '→', Rightarrow: '⇒', implies: '⇒', in: '∈', notin: '∉', cup: '∪', cap: '∩', subset: '⊂', forall: '∀', exists: '∃', int: '∫', sum: '∑', prod: '∏', partial: '∂', nabla: '∇', degree: '°', circ: '°', ldots: '…', dots: '…', cdots: '⋯', angle: '∠',
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', theta: 'θ', lambda: 'λ', mu: 'μ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', phi: 'φ', varphi: 'φ', omega: 'ω', Delta: 'Δ', Sigma: 'Σ', Omega: 'Ω', Phi: 'Φ', quad: '  ', left: '', right: '',
};
const cevir = (s: string, h: Record<string, string>) => ([...s].every((c) => h[c]) ? [...s].map((c) => h[c]).join('') : null);

function formulYaz(s: string): string {
  let f = s.replace(/\\(?:text|mathrm|mathbf|operatorname)\{([^{}]*)\}/g, '$1').replace(/\\[,;:! ]/g, ' ');
  const sar = (x: string) => (/^[\p{L}\d.,√²³]+$/u.test(x.trim()) ? x.trim() : `(${x.trim()})`);
  for (let k = 0; k < 6; k++) {
    const e = f;
    f = f
      .replace(/\\[dt]?frac\{([^{}]*)\}\{([^{}]*)\}/g, (_, a, b) => `${sar(a)}/${sar(b)}`)
      .replace(/\\sqrt\[([^\]]*)\]\{([^{}]*)\}/g, (_, n, a) => `${cevir(n, UST) ?? n}√${sar(a)}`)
      .replace(/\\sqrt\{([^{}]*)\}/g, (_, a) => `√${sar(a)}`)
      .replace(/\^\{([^{}\\]*)\}|\^([\w+-])/g, (_, a, b) => cevir(a ?? b, UST) ?? `^(${a ?? b})`)
      .replace(/_\{([^{}\\]*)\}|_(\w)/g, (_, a, b) => cevir(a ?? b, ALT) ?? `_${a ?? b}`)
      .replace(/\\([A-Za-z]+)/g, (_, a) => AD[a] ?? a);
    if (f === e) break;
  }
  return f.replace(/[{}]/g, '').replace(/([*_~`|])/g, '\\$1').replace(/ {3,}/g, '  ').trim();
}

/** $…$, $$…$$, \(…\) ve \[…\] içindeki LaTeX'i okunur yazıya çevirir. Kod parçalarına ve "$5" gibi fiyatlara dokunmaz. */
export function matematik(s: string): string {
  if (!/\$|\\[([]/.test(s)) return s;
  return s
    .split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/g)
    .map((p, i) =>
      i % 2
        ? p
        : p
            .replace(/\$\$([\s\S]{1,600}?)\$\$|\\\[([\s\S]{1,600}?)\\\]/g, (_, a, b) => `\n\n${formulYaz(a ?? b)}\n\n`)
            .replace(/\\\(([^\n]{1,300}?)\\\)/g, (_, a) => formulYaz(a))
            .replace(/\$([^\s$](?:[^$\n]{0,200}?[^\s$])?)\$(?!\d)/g, (m, a) => (/[\\^_=+*/<>]|^[a-zA-Z](?:\([a-z]\))?$/.test(a) ? formulYaz(a) : m)),
    )
    .join('');
}
