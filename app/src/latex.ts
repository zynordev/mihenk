import { mathjax } from 'mathjax-full/js/mathjax.js';
import { TeX } from 'mathjax-full/js/input/tex.js';
import { SVG } from 'mathjax-full/js/output/svg.js';
import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js';
import { AllPackages } from 'mathjax-full/js/input/tex/AllPackages.js';

export type LatexSvg = { xml: string; width: number; height: number };

type CachedSvg = { raw: string; widthEx: number; heightEx: number };

const MAX_TEX_LEN = 1000;
const MAX_CACHE = 200;
const cache = new Map<string, CachedSvg | null>();

let doc: ReturnType<typeof mathjax.document> | null = null;
let adaptor: ReturnType<typeof liteAdaptor> | null = null;

function ensureMathJax() {
  if (doc && adaptor) return { doc, adaptor };
  adaptor = liteAdaptor();
  RegisterHTMLHandler(adaptor);
  const tex = new TeX({ packages: AllPackages });
  const svg = new SVG({ fontCache: 'none' });
  doc = mathjax.document('', { InputJax: tex, OutputJax: svg });
  return { doc, adaptor };
}

function parseEx(attr: string | undefined, fallback: number): number {
  if (!attr) return fallback;
  const m = /^([0-9.]+)ex$/.exec(attr.trim());
  return m ? Math.max(0.4, Number(m[1])) : fallback;
}

/**
 * LaTeX ifadesini bagimsiz SVG (`fontCache: 'none'`, `<use>` icermez) olarak uretir.
 * Hatali/asiri uzun ifadelerde cokmek yerine `null` dondurur.
 * Onbellek tema renginden bagimsizdir (LRU 200); renk cikti asamasinda uygulanir.
 */
export function renderLatexSvg(tex: string, display: boolean, color: string, fontSize = display ? 18 : 17): LatexSvg | null {
  const clean = tex.trim();
  if (!clean || clean.length > MAX_TEX_LEN) return null;

  const key = `${display ? 1 : 0}|${clean}`;
  let hit = cache.get(key);
  if (hit === undefined) {
    try {
      const mj = ensureMathJax();
      const node = mj.doc.convert(clean, { display });
      const html = mj.adaptor.innerHTML(node);
      if (!html.includes('<svg') || html.includes('data-mml-node="merror"') || html.includes('mjx-merror')) {
        hit = null;
      } else {
        const wMatch = /width="([^"]+)"/.exec(html);
        const hMatch = /height="([^"]+)"/.exec(html);
        const widthEx = parseEx(wMatch?.[1], 4);
        const heightEx = parseEx(hMatch?.[1], 1.6);
        // style="vertical-align: ..." RN SvgXml tarafindan desteklenmiyor; temizle
        const raw = html
          .replace(/\s+style="[^"]*"/g, '')
          .replace(/\s+focusable="[^"]*"/g, '')
          .replace(/\s+role="[^"]*"/g, '');
        hit = { raw, widthEx, heightEx };
      }
    } catch {
      hit = null;
    }
    if (cache.size >= MAX_CACHE) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(key, hit);
  } else {
    // LRU: erisilen ogeyi sona tasi
    cache.delete(key);
    cache.set(key, hit);
  }

  if (!hit) return null;
  const exPx = fontSize * 0.52;
  const width = Math.max(8, Math.ceil(hit.widthEx * exPx));
  const height = Math.max(12, Math.ceil(hit.heightEx * exPx));
  const xml = hit.raw
    .replace(/width="[^"]+"/, `width="${width}"`)
    .replace(/height="[^"]+"/, `height="${height}"`)
    .replace(/currentColor/g, color);

  return { xml, width, height };
}
