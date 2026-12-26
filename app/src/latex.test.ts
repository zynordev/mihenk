import test from 'node:test';
import assert from 'node:assert/strict';
import { renderLatexSvg } from './latex.ts';

test('renders display fraction as standalone SVG without <use> refs', () => {
  const res = renderLatexSvg('\\frac{a+b}{c}', true, '#111214', 18);
  assert.ok(res !== null);
  assert.ok(res.xml.includes('<svg'));
  assert.ok(res.xml.includes('<path'));
  assert.ok(!res.xml.includes('<use'));
  assert.ok(res.xml.includes('#111214'));
  assert.ok(!res.xml.includes('currentColor'));
  assert.ok(res.width > 0 && res.height > 0);
});

test('renders matrix, integral, sum, and sqrt cleanly', () => {
  const samples = [
    '\\begin{pmatrix}1 & 2\\\\3 & 4\\end{pmatrix}',
    '\\int_0^1 x^2\\,dx',
    '\\sum_{i=1}^{n} i^2 = \\frac{n(n+1)(2n+1)}{6}',
    '\\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}',
  ];
  for (const s of samples) {
    const res = renderLatexSvg(s, true, '#E5E3DD', 18);
    assert.ok(res !== null, `failed for: ${s}`);
    assert.ok(res.xml.includes('<path'), `no path for: ${s}`);
    assert.ok(res.xml.includes('#E5E3DD'), `color missing for: ${s}`);
    assert.ok(!res.xml.includes('<use'), `<use> found for: ${s}`);
  }
});

test('returns null or safe output on broken LaTeX without throwing', () => {
  let res: ReturnType<typeof renderLatexSvg>;
  assert.doesNotThrow(() => {
    res = renderLatexSvg('\\frac{', true, '#111214');
  });
  // MathJax emits mjx-merror text or we return null if merror is detected
  assert.equal(res!, null);
});

test('returns null for oversized formulas (>1000 chars) or empty input', () => {
  assert.equal(renderLatexSvg('', true, '#111214'), null);
  assert.equal(renderLatexSvg('   ', true, '#111214'), null);
  assert.equal(renderLatexSvg('x'.repeat(1001), true, '#111214'), null);
});

test('caches repeated calls and returns identical output with new theme color', () => {
  const light = renderLatexSvg('\\sqrt{2}', false, '#111214', 17);
  const dark = renderLatexSvg('\\sqrt{2}', false, '#E5E3DD', 17);
  assert.ok(light && dark);
  assert.equal(light.width, dark.width);
  assert.equal(light.height, dark.height);
  assert.ok(light.xml.includes('#111214'));
  assert.ok(dark.xml.includes('#E5E3DD'));
});
