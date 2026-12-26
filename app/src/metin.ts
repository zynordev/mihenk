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

const UST: Record<string, string> = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '+': '⁺', '-': '⁻', '=': '⁼', '(': '⁽', ')': '⁾', n: 'ⁿ', x: 'ˣ', i: 'ⁱ', a: 'ᵃ', b: 'ᵇ', c: 'ᶜ', d: 'ᵈ', e: 'ᵉ', f: 'ᶠ', g: 'ᵍ', h: 'ʰ', j: 'ʲ', k: 'ᵏ', l: 'ˡ', m: 'ᵐ', o: 'ᵒ', p: 'ᵖ', r: 'ʳ', s: 'ˢ', t: 'ᵗ', u: 'ᵘ', v: 'ᵛ', w: 'ʷ', y: 'ʸ', z: 'ᶻ' };
const ALT: Record<string, string> = { '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉', '+': '₊', '-': '₋', '=': '₌', '(': '₍', ')': '₎', a: 'ₐ', e: 'ₑ', h: 'ₕ', i: 'ᵢ', j: 'ⱼ', k: 'ₖ', l: 'ₗ', m: 'ₘ', n: 'ₙ', o: 'ₒ', p: 'ₚ', r: 'ᵣ', s: 'ₛ', t: 'ₜ', u: 'ᵤ', v: 'ᵥ', x: 'ₓ' };
const AD: Record<string, string> = {
  cdot: '·', times: '×', div: '÷', pm: '±', mp: '∓', le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠', approx: '≈', equiv: '≡', sim: '∼', simeq: '≃', prop: '∝', infty: '∞',
  to: '→', rightarrow: '→', leftarrow: '←', leftrightarrow: '↔', Rightarrow: '⇒', Leftarrow: '⇐', Leftrightarrow: '⇔', iff: '⇔', implies: '⇒', mapsto: '↦',
  in: '∈', notin: '∉', cup: '∪', cap: '∩', setminus: '∖', empty: '∅', emptyset: '∅', varnothing: '∅', subset: '⊂', subseteq: '⊆', supset: '⊃', supseteq: '⊇',
  forall: '∀', exists: '∃', nexists: '∄', neg: '¬', land: '∧', lor: '∨', therefore: '∴', because: '∵',
  int: '∫', iint: '∬', oint: '∮', sum: '∑', prod: '∏', partial: '∂', nabla: '∇', degree: '°', circ: '°', prime: '′', perp: '⊥', parallel: '∥', triangle: '△', angle: '∠',
  ldots: '…', dots: '…', cdots: '⋯', vdots: '⋮',
  langle: '⟨', rangle: '⟩', lfloor: '⌊', rfloor: '⌋', lceil: '⌈', rceil: '⌉',
  sin: 'sin', cos: 'cos', tan: 'tan', cot: 'cot', sec: 'sec', csc: 'csc', arcsin: 'arcsin', arccos: 'arccos', arctan: 'arctan', sinh: 'sinh', cosh: 'cosh', tanh: 'tanh',
  log: 'log', ln: 'ln', exp: 'exp', lim: 'lim', max: 'max', min: 'min', sup: 'sup', inf: 'inf', mod: 'mod', gcd: 'ebob', det: 'det',
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'θ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', varpi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', upsilon: 'υ', phi: 'φ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
  quad: '  ', qquad: '    ', left: '', right: '', big: '', Big: '', bigg: '', Bigg: '',
};
const cevir = (s: string, h: Record<string, string>) => ([...s].every((c) => h[c]) ? [...s].map((c) => h[c]).join('') : null);
const COMPLEX_TEX = /\\(?:[dt]?frac|cfrac|sqrt|sum|int|iint|iiint|oint|prod|coprod|binom|dbinom|tbinom|begin|overset|underset|substack|xrightarrow|xleftarrow|boxed)(?![A-Za-z])|\\lim_/;
const INLINE_MATH_RE = /\$([^\s$](?:[^$\n]{0,200}?[^\s$])?)\$(?!\d)/g;
const PRICE_RANGE_TAIL = /^\d+(?:[.,]\d+)?\s*[-–]\s*$/;

export type MathSegment = { kind: 'text'; text: string } | { kind: 'math'; tex: string; display: boolean };

/** LaTeX ifadesini sade ve okunur Unicode metne çevirir (fallback ve basit satır içi ifadeler için). */
export function formulYaz(s: string): string {
  let f = s
    .replace(/\\(?:text|mathrm|mathbf|mathit|mathsf|mathtt|operatorname|mathbb)\{([^{}]*)\}/g, '$1')
    .replace(/\\vec\{([^{}]*)\}/g, (_, a) => `${a.trim()}\u20d7`)
    .replace(/\\hat\{([^{}]*)\}/g, (_, a) => `${a.trim()}\u0302`)
    .replace(/\\(?:overline|bar)\{([^{}]*)\}/g, (_, a) => `${a.trim()}\u0304`)
    .replace(/\\[,;:! ]/g, ' ');
  const sar = (x: string) => (/^[\p{L}\d.,√²³]+$/u.test(x.trim()) ? x.trim() : `(${x.trim()})`);
  for (let k = 0; k < 6; k++) {
    const e = f;
    f = f
      .replace(/\\[dt]?frac\{([^{}]*)\}\{([^{}]*)\}/g, (_, a, b) => `${sar(a)}/${sar(b)}`)
      .replace(/\\sqrt\[([^\]]*)\]\{([^{}]*)\}/g, (_, n, a) => `${cevir(n, UST) ?? n}√${sar(a)}`)
      .replace(/\\sqrt\{([^{}]*)\}/g, (_, a) => `√${sar(a)}`)
      .replace(/\^\{([^{}\\]*)\}|\^([\w+-])/g, (_, a, b) => cevir(a ?? b, UST) ?? `^(${a ?? b})`)
      .replace(/_\{([^{}\\]*)\}|_(\w)/g, (_, a, b) => cevir(a ?? b, ALT) ?? `_${a ?? b}`);
    if (f === e) break;
  }
  f = f.replace(/\\([A-Za-z]+)/g, (_, a) => AD[a] ?? a);
  return f.replace(/[{}]/g, '').replace(/ {3,}/g, '  ').trim();
}

function isSimpleMath(expr: string): boolean {
  if (PRICE_RANGE_TAIL.test(expr)) return false;
  return /[\\^_=+*/<>]|^[a-zA-Z](?:\([^)]*\))?$/.test(expr);
}

/** $…$, $$…$$, \(…\) ve \[…\] içindeki LaTeX'i okunur yazıya çevirir. Kod parçalarına ve "$5" gibi fiyatlara dokunmaz. */
export function matematik(s: string): string {
  if (!s || !/\$|\\[([]/.test(s)) return s;
  return s
    .split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/g)
    .map((p, i) =>
      i % 2
        ? p
        : p
            .replace(/\$\$([\s\S]{1,1000}?)\$\$|\\\[([\s\S]{1,1000}?)\\\]/g, (_, a, b) => `\n\n${formulYaz(a ?? b)}\n\n`)
            .replace(/\\\(([^\n]{1,300}?)\\\)/g, (_, a) => formulYaz(a))
            .replace(INLINE_MATH_RE, (m, a) => (isSimpleMath(a) ? formulYaz(a) : m))
            .replace(/\n{3,}/g, '\n\n'),
    )
    .join('');
}

/**
 * Metni kod bloklarını ve fiyatları bozmadan Markdown (`text`) ve vektör çizilecek
 * LaTeX (`math`: blok veya karmaşık satır içi) parçalarına ayırır.
 * Kapanmamış `$$` / `\[` blokları akış bitene kadar düz metin bırakılır.
 */
export function parcalaMatematik(s: string): MathSegment[] {
  if (!s) return [];
  if (!/\$|\\[([]/.test(s)) return [{ kind: 'text', text: s }];

  const out: MathSegment[] = [];
  const pushText = (txt: string) => {
    if (!txt) return;
    const prev = out[out.length - 1];
    if (prev && prev.kind === 'text') prev.text += txt;
    else out.push({ kind: 'text', text: txt });
  };

  const parts = s.split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/g);
  const tokenRe = /\$\$([\s\S]{1,1000}?)\$\$|\\\[([\s\S]{1,1000}?)\\\]|\\\(([^\n]{1,300}?)\\\)|\$([^\s$](?:[^$\n]{0,200}?[^\s$])?)\$(?!\d)/g;

  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (!p) continue;
    if (i % 2 === 1) {
      pushText(p);
      continue;
    }
    let last = 0;
    tokenRe.lastIndex = 0;
    for (let m; (m = tokenRe.exec(p)); ) {
      if (m.index > last) pushText(p.slice(last, m.index));
      const disp = m[1] ?? m[2];
      const paren = m[3];
      const dollar = m[4];
      if (disp !== undefined) {
        out.push({ kind: 'math', tex: disp.trim(), display: true });
      } else if (paren !== undefined) {
        const tex = paren.trim();
        if (COMPLEX_TEX.test(tex)) out.push({ kind: 'math', tex, display: false });
        else pushText(formulYaz(tex));
      } else if (dollar !== undefined) {
        const tex = dollar.trim();
        if (isSimpleMath(tex)) {
          if (COMPLEX_TEX.test(tex)) out.push({ kind: 'math', tex, display: false });
          else pushText(formulYaz(tex));
        } else {
          pushText(m[0]);
        }
      }
      last = m.index + m[0].length;
    }
    if (last < p.length) pushText(p.slice(last));
  }

  return out;
}
