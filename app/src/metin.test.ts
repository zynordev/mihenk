import test from 'node:test';
import assert from 'node:assert/strict';
import { formulYaz, matematik, parcalaMatematik } from './metin.ts';

test('display $$...$$ and \\[...\\] split into display math segments', () => {
  const segs = parcalaMatematik('Önce\n\n$$\\frac{a+b}{c}$$\n\nArada\n\n\\[\\int_0^1 x^2\\,dx\\]\n\nSonra');
  assert.equal(segs.filter((s) => s.kind === 'math' && s.display).length, 2);
  assert.deepEqual(segs[1], { kind: 'math', tex: '\\frac{a+b}{c}', display: true });
  assert.deepEqual(segs[3], { kind: 'math', tex: '\\int_0^1 x^2\\,dx', display: true });
});

test('complex inline expressions split into inline math segments', () => {
  const segs = parcalaMatematik('Değer $\\frac{1}{2}$, kök $\\sqrt{x+1}$, toplam $\\sum_{i=1}^n i$, binom $\\binom{n}{k}$, matris $\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}$.');
  const maths = segs.filter((s) => s.kind === 'math');
  assert.equal(maths.length, 5);
  assert.ok(maths.every((m) => m.kind === 'math' && !m.display));
});

test('simple inline expressions convert cleanly to Unicode text without broken escapes', () => {
  const out = matematik('Hız $O(n \\log n)$, ok $\\rightarrow$, üs $x^2$, trig $\\sin(x) + \\cos(x)$, limit $\\lim_{x \\to 0}$, fark $\\neq$, küme $\\subseteq$, denk $\\iff$, vektör $\\vec{v}$, şapka $\\hat{y}$, çizgi $\\overline{x}$.');
  assert.ok(out.includes('O(n log n)'), `got: ${out}`);
  assert.ok(out.includes('→'), `got: ${out}`);
  assert.ok(out.includes('x²'), `got: ${out}`);
  assert.ok(out.includes('sin(x) + cos(x)'), `got: ${out}`);
  assert.ok(out.includes('lim'), `got: ${out}`);
  assert.ok(out.includes('≠'), `got: ${out}`);
  assert.ok(out.includes('⊆'), `got: ${out}`);
  assert.ok(out.includes('⇔'), `got: ${out}`);
  assert.ok(!out.includes('\\rightarrow'), `got: ${out}`);
  assert.ok(!out.includes('\\sin'), `got: ${out}`);
  assert.ok(!out.includes('\\lim'), `got: ${out}`);
  assert.ok(!out.includes('\\_'), `got: ${out}`);
});

test('prices with dollar signs stay untouched', () => {
  const input = 'Fiyat $5 ve $12.99, toplam $100-$200 arası.';
  assert.equal(matematik(input), input);
  assert.deepEqual(parcalaMatematik(input), [{ kind: 'text', text: input }]);
});

test('fenced and inline code stay untouched', () => {
  const input = '```bash\necho $HOME\n$$\n\\frac{1}{2}\n$$\n```\n\nSatır içi `$a+b$` ve $\\rightarrow$ dışarıda.';
  const segs = parcalaMatematik(input);
  assert.equal(segs.length, 1);
  assert.ok(segs[0].kind === 'text');
  assert.ok(segs[0].text.includes('echo $HOME'));
  assert.ok(segs[0].text.includes('\\frac{1}{2}'));
  assert.ok(segs[0].text.includes('`$a+b$`'));
  assert.ok(segs[0].text.includes('→'));
});

test('unclosed streaming display math stays safe text without crashing', () => {
  const input = 'Sonuç:\n\n$$\\frac{a}{b}';
  const segs = parcalaMatematik(input);
  assert.ok(segs.every((s) => s.kind === 'text'));
  assert.ok(segs[0].text.includes('$$\\frac{a}{b}'));
});

test('formulYaz handles nested fractions and Turkish characters cleanly', () => {
  const out = formulYaz('\\frac{a + b}{c} + \\sqrt{x^2 + 1} + \\text{toplam}');
  assert.ok(out.includes('toplam'));
  assert.ok(out.includes('√'));
  assert.ok(!out.includes('\\frac'));
  assert.ok(!out.includes('\\sqrt'));

  const quad = formulYaz('x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}');
  assert.ok(!quad.includes('frac'), `leaked frac in: ${quad}`);
  assert.ok(quad.includes('/'), `missing slash in: ${quad}`);
  assert.ok(quad.includes('±'), `missing pm in: ${quad}`);
  assert.ok(quad.includes('√'), `missing sqrt in: ${quad}`);
});

test('matematik collapses excessive blank lines around display math', () => {
  const out = matematik('Baş\n\n$$x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$$\n\nSon');
  assert.ok(!out.includes('\n\n\n'), `excessive newlines in: ${JSON.stringify(out)}`);
  assert.ok(!out.includes('frac'), `leaked frac in: ${out}`);
});

test('empty string returns empty text or empty array cleanly', () => {
  assert.equal(matematik(''), '');
  assert.deepEqual(parcalaMatematik(''), []);
});

test('escaped underscore/star do not leak broken markdown backslashes on multi-char subscripts', () => {
  const out = matematik('$x_{i+1} + y_{max}$');
  assert.ok(!out.includes('\\_'), `got: ${out}`);
  assert.ok(!out.includes('\\*'), `got: ${out}`);
});
