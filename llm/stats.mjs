// İçeriksiz kullanım istatistikleri + kullanıcı değerlendirmeleri
// - Mesaj metni TUTULMAZ. Olaylarda yalnız: zaman, kaynak (uygulama/site), model, başarı, süre, token sayısı.
// - Kişi sayımı için cihaz kimliği / IP, gizli bir anahtarla tek yönlü özetlenir (hash); kendisi saklanmaz.
// - Değerlendirmede soru ve cevap yalnız kullanıcı "paylaş" derse saklanır.
// - İndirme sayfası ziyaretinde yalnız: zaman, hangi sayfa, geldiği sitenin adı (ör. x). IP/çerez yok.
// - Dosyalar 90 gün sonra silinir.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const DIR = process.env.STATS_DIR || '/var/lib/mihenk-stats';
const SALT = process.env.STATS_SALT || '';
const KEEP_DAYS = 90;
const SUMMARY_TTL_MS = 30_000;
fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
if (!SALT) console.warn('mihenk-llm uyarı: STATS_SALT boş; cihaz ve IP özetleri tahmin edilebilir.');

const day = (d = new Date()) => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' });
const hash = (v) => (v ? crypto.createHmac('sha256', SALT).update(String(v)).digest('hex').slice(0, 16) : undefined);

function append(file, obj) {
  fs.appendFile(path.join(DIR, file), JSON.stringify(obj) + '\n', { mode: 0o600 }, () => {});
}

const MODEL_RE = /^[a-z0-9.-]{1,60}$/;

/** e: { src: 'app'|'web', model, ok, tokens?, sec?, wait?, aborted?, device?, ip? } */
export function record(e) {
  const src = e.src === 'app' ? 'app' : 'web';
  const model = MODEL_RE.test(String(e.model || '')) ? e.model : 'bilinmiyor';
  append(`olay-${day()}.jsonl`, {
    t: Date.now(),
    src,
    model,
    ok: !!e.ok,
    ...(e.aborted ? { aborted: true } : {}),
    ...(Number.isFinite(e.tokens) ? { tokens: e.tokens } : {}),
    ...(Number.isFinite(e.sec) ? { sec: e.sec } : {}),
    ...(Number.isFinite(e.wait) ? { wait: e.wait } : {}),
    // Kişi: uygulamada cihaz, sitede IP (günlük değişen özetle; günler arası eşleştirilemez)
    u: e.device ? hash('d:' + e.device) : e.ip ? hash(`ip:${day()}:` + e.ip) : undefined,
  });
}

// İndirme sayfaları: bilgeai = bilgeai.info.tr · kisa = bilge.bilgicoderteam.tr/indir · link = ilk paylaşılan uzun link
export const PAGES = { bilgeai: 'bilgeai.info.tr', kisa: 'bilge…/indir', link: 'uzun link' };
const pageOf = (p) => (Object.hasOwn(PAGES, p) ? p : 'diger');

export function recordDownload(page) {
  // Uygulama içinden güncelleme yeni indirme sayılmaz
  if (page === 'guncelleme') return append(`guncelleme-${day()}.jsonl`, { t: Date.now() });
  append(`indirme-${day()}.jsonl`, { t: Date.now(), p: pageOf(page) });
}

// Geldiği site: yalnız alan adı, sadeleştirilmiş (x, google, instagram...)
function refOf(r) {
  let h = String(r || '').toLowerCase().trim().replace(/^www\./, '');
  if (!h) return 'dogrudan';
  if (h === 'ic') return 'ic';
  if (!/^[a-z0-9.-]{1,80}$/.test(h)) return 'diger';
  if (/(^|\.)(t\.co|x\.com|twitter\.com)$/.test(h)) return 'x';
  const m = /(?:^|\.)(google|bing|yandex|duckduckgo|instagram|facebook|linkedin|whatsapp|telegram|reddit|youtube|eksisozluk|github)\./.exec(h + '.');
  if (m) return m[1];
  return h.split('.').slice(-3).join('.');
}

export function recordVisit(page, ref) {
  append(`ziyaret-${day()}.jsonl`, { t: Date.now(), p: pageOf(page), r: refOf(ref) });
}

let fbQueue = Promise.resolve();
function enqueueFeedback(fn) {
  const next = fbQueue.then(fn, fn);
  fbQueue = next.catch(() => {});
  return next;
}

export function recordFeedback(f) {
  const line = JSON.stringify({
    t: Date.now(),
    ...(f.fid ? { fid: f.fid } : {}),
    model: f.model,
    rating: f.rating,
    ...(f.comment ? { comment: f.comment } : {}),
    ...(f.prompt ? { prompt: f.prompt, response: f.response } : {}),
    u: hash('d:' + (f.device || '')),
  }) + '\n';
  enqueueFeedback(() => fs.promises.appendFile(path.join(DIR, 'degerlendirme.jsonl'), line, { mode: 0o600 }).catch(() => {}));
}

function parseLines(raw) {
  return raw
    .split('\n')
    .filter(Boolean)
    .map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

async function readLinesAsync(file) {
  try {
    return parseLines(await fs.promises.readFile(path.join(DIR, file), 'utf8'));
  } catch {
    return [];
  }
}

function feedbackKey(x, idx) {
  return x.fid ? `${x.u || ''}:${x.fid}` : `${x.t}-${idx}`;
}

// Eski dosyaları temizle (günde bir)
async function cleanup() {
  const limit = Date.now() - KEEP_DAYS * 864e5;
  try {
    const files = await fs.promises.readdir(DIR);
    for (const f of files) {
      const m = /^(olay|indirme|ziyaret)-(\d{4}-\d{2}-\d{2})\.jsonl$/.exec(f);
      if (m && Date.parse(m[2]) < limit) await fs.promises.rm(path.join(DIR, f), { force: true }).catch(() => {});
    }
  } catch {}
  await enqueueFeedback(async () => {
    const fb = await readLinesAsync('degerlendirme.jsonl');
    const kept = fb.filter((x) => x.t >= limit);
    if (kept.length === fb.length) return;
    const dst = path.join(DIR, 'degerlendirme.jsonl');
    const tmp = `${dst}.tmp.${process.pid}`;
    await fs.promises.writeFile(tmp, kept.map((x) => JSON.stringify(x)).join('\n') + (kept.length ? '\n' : ''), { mode: 0o600 });
    await fs.promises.rename(tmp, dst);
  }).catch(() => {});
}
setTimeout(() => { cleanup(); }, 5000).unref();
setInterval(() => { cleanup(); }, 864e5).unref();

// Herkese açık özet (widget için): yalnız toplam sayılar; kimlik, özet (hash), metin yok
let summaryCache = { at: 0, value: null };
let summaryPending = null;

async function computeSummary() {
  const one = async (d) => {
    const [evRaw, vs, dl] = await Promise.all([
      readLinesAsync(`olay-${d}.jsonl`),
      readLinesAsync(`ziyaret-${d}.jsonl`),
      readLinesAsync(`indirme-${d}.jsonl`),
    ]);
    const ev = evRaw.filter((e) => !e.aborted);
    return {
      date: d,
      messages: ev.length,
      appMessages: ev.filter((e) => e.src === 'app').length,
      appDevices: new Set(ev.filter((e) => e.src === 'app' && e.u).map((e) => e.u)).size,
      visits: vs.length,
      downloads: dl.length,
    };
  };
  const dates = Array.from({ length: 7 }, (_, i) => day(new Date(Date.now() - i * 864e5))).reverse();
  const [days, fbLines] = await Promise.all([Promise.all(dates.map(one)), readLinesAsync('degerlendirme.jsonl')]);
  const since = Date.now() - 7 * 864e5;
  const fb = new Map();
  fbLines.forEach((x, idx) => {
    if (x.t >= since) fb.set(feedbackKey(x, idx), x.rating);
  });
  const r = [...fb.values()];
  return { updated: new Date().toISOString(), today: days[6], last7: days, likes7: r.filter((v) => v > 0).length, dislikes7: r.filter((v) => v < 0).length };
}

export async function publicSummary() {
  const now = Date.now();
  if (summaryCache.value && now - summaryCache.at < SUMMARY_TTL_MS) return summaryCache.value;
  if (!summaryPending) {
    summaryPending = computeSummary()
      .then((value) => {
        summaryCache = { at: Date.now(), value };
        return value;
      })
      .finally(() => {
        summaryPending = null;
      });
  }
  return summaryPending;
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export async function panelHtml(days = 14) {
  days = Math.min(90, Math.max(1, days));
  const rows = [];
  const allUsers = { app: new Set(), web: new Set() };
  const byModel = {};
  let totDl = 0;
  let totVs = 0;
  const pages = {};
  const refs = {};
  for (let i = 0; i < days; i++) {
    const d = day(new Date(Date.now() - i * 864e5));
    const [ev, dlL, vsL] = await Promise.all([
      readLinesAsync(`olay-${d}.jsonl`),
      readLinesAsync(`indirme-${d}.jsonl`),
      readLinesAsync(`ziyaret-${d}.jsonl`),
    ]);
    const dl = dlL.length;
    totDl += dl;
    totVs += vsL.length;
    for (const x of dlL) (pages[x.p || 'eski'] ||= { v: 0, d: 0 }).d += 1;
    for (const x of vsL) {
      (pages[x.p || 'diger'] ||= { v: 0, d: 0 }).v += 1;
      refs[x.r || 'dogrudan'] = (refs[x.r || 'dogrudan'] || 0) + 1;
    }
    const r = { d, app: 0, web: 0, appU: new Set(), webU: new Set(), err: 0, dl, vs: vsL.length };
    for (const e of ev) {
      if (e.aborted) continue;
      r[e.src] += 1;
      if (e.u) (e.src === 'app' ? r.appU : r.webU).add(e.u), allUsers[e.src].add(e.u);
      if (!e.ok) r.err += 1;
      const m = (byModel[e.model] ||= { n: 0, ok: 0, tokens: 0, sec: 0, wait: 0, up: 0, down: 0 });
      m.n += 1;
      if (e.ok) {
        m.ok += 1;
        m.tokens += e.tokens || 0;
        m.sec += e.sec || 0;
        m.wait += e.wait || 0;
      }
    }
    rows.push(r);
  }
  const fb = await readLinesAsync('degerlendirme.jsonl');
  const since = Date.now() - days * 864e5;
  // Aynı değerlendirmenin (cihaz + fid) önce puanı, sonra ayrıntıları gelir: birleştir
  const merged = new Map();
  fb.forEach((x, idx) => {
    if (x.t < since) return;
    const k = feedbackKey(x, idx);
    merged.set(k, { ...(merged.get(k) || {}), ...x });
  });
  const fbRecent = [...merged.values()].sort((a, b) => a.t - b.t);
  for (const f of fbRecent) {
    const m = (byModel[f.model] ||= { n: 0, ok: 0, tokens: 0, sec: 0, wait: 0, up: 0, down: 0 });
    if (f.rating > 0) m.up += 1;
    else m.down += 1;
  }
  const up = fbRecent.filter((x) => x.rating > 0).length;
  const down = fbRecent.length - up;
  const tot = rows.reduce((a, r) => a + r.app + r.web, 0);
  const fmtT = (t) => new Date(t).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short' });

  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Mihenk panel</title><meta name="robots" content="noindex">
<style>
:root{--bg:#F4F3F0;--y:#fff;--t:#141414;--i:#5d5b57;--c:#e3e1dc;--v:#E30613;color-scheme:light dark}
@media(prefers-color-scheme:dark){:root{--bg:#0C0D0F;--y:#16171a;--t:#F4F3F0;--i:#a3a19c;--c:#2a2b2f}}
body{margin:0;font:15px/1.5 system-ui,sans-serif;background:var(--bg);color:var(--t)}main{max-width:980px;margin:0 auto;padding:24px 16px 60px}
h1{font-size:26px;margin:0 0 4px}h2{font-size:16px;margin:28px 0 10px}.i{color:var(--i)}
.k{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}.k div{background:var(--y);border:1px solid var(--c);border-radius:14px;padding:12px 14px}
.k b{display:block;font-size:26px;font-variant-numeric:tabular-nums}.k span{font-size:13px;color:var(--i)}
.tb{overflow-x:auto;background:var(--y);border:1px solid var(--c);border-radius:14px}table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}
th,td{padding:8px 12px;border-bottom:1px solid var(--c);text-align:right;white-space:nowrap}th:first-child,td:first-child{text-align:left}th{font-size:12.5px;color:var(--i);font-weight:600}
.fb{background:var(--y);border:1px solid var(--c);border-radius:14px;padding:12px 14px;margin-bottom:8px}.fb pre{white-space:pre-wrap;font:13px/1.45 ui-monospace,monospace;margin:6px 0 0;color:var(--i);max-height:220px;overflow:auto}
a{color:var(--v)}.up{color:#1f9d55}.down{color:var(--v)}
</style></head><body><main>
<h1>Mihenk panel</h1>
<p class="i">Son ${days} gün · <a href="?gun=1">1</a> · <a href="?gun=7">7</a> · <a href="?gun=14">14</a> · <a href="?gun=30">30</a> · <a href="?gun=90">90</a> gün. Mesaj içerikleri tutulmaz; kişiler cihaz/IP özetiyle yaklaşık sayılır. Sınırsız cihazlar da sayılır.</p>
<div class="k">
<div><b>${allUsers.app.size}</b><span>uygulama cihazı</span></div>
<div><b>${tot}</b><span>mesaj (uygulama + site)</span></div>
<div><b>${rows.reduce((a, r) => a + r.app, 0)}</b><span>uygulamadan mesaj</span></div>
<div><b>${totVs}</b><span>indirme sayfası ziyareti</span></div>
<div><b>${totDl}</b><span>APK indirme</span></div>
<div><b class="up">${up}</b><span>👍 beğendi</span></div>
<div><b class="down">${down}</b><span>👎 beğenmedi</span></div>
</div>
<h2>Gün gün</h2><div class="tb"><table><tr><th>Gün</th><th>Uygulama mesaj</th><th>Uygulama cihaz</th><th>Site mesaj</th><th>Site kişi*</th><th>Hata</th><th>Sayfa ziyareti</th><th>İndirme</th></tr>
${rows.map((r) => `<tr><td>${r.d}</td><td>${r.app}</td><td>${r.appU.size}</td><td>${r.web}</td><td>${r.webU.size}</td><td>${r.err}</td><td>${r.vs}</td><td>${r.dl}</td></tr>`).join('')}
</table></div><p class="i" style="font-size:13px">* Site kişisi o günün farklı IP sayısıdır.</p>
<h2>İndirme sayfaları</h2><div class="tb"><table><tr><th>Sayfa</th><th>Ziyaret</th><th>İndirme</th><th>Oran</th></tr>
${Object.entries(pages)
  .sort((a, b) => b[1].v + b[1].d - (a[1].v + a[1].d))
  .map(([k, x]) => `<tr><td>${esc(PAGES[k] || (k === 'eski' ? 'kaynak bilinmiyor (eski kayıt)' : k))}</td><td>${x.v}</td><td>${x.d}</td><td>${x.v ? Math.round((100 * x.d) / x.v) + '%' : '–'}</td></tr>`)
  .join('') || '<tr><td colspan="4" class="i">Henüz kayıt yok.</td></tr>'}
</table></div>
<h2>Ziyaretçiler nereden geldi</h2><div class="tb"><table><tr><th>Kaynak</th><th>Ziyaret</th></tr>
${Object.entries(refs)
  .sort((a, b) => b[1] - a[1])
  .slice(0, 25)
  .map(([k, n]) => `<tr><td>${esc({ dogrudan: 'doğrudan / uygulama içi (X uygulaması dahil olabilir)', ic: 'sitenin kendi sayfaları', x: 'X (Twitter)' }[k] || k)}</td><td>${n}</td></tr>`)
  .join('') || '<tr><td colspan="2" class="i">Henüz kayıt yok.</td></tr>'}
</table></div><p class="i" style="font-size:13px">Ziyaret, sayfanın tarayıcıda açılmasıdır (sayfayı yenilemek de sayılır; çoğu bot sayılmaz). IP ve çerez tutulmaz.</p>
<h2>Modeller</h2><div class="tb"><table><tr><th>Model</th><th>Mesaj</th><th>Başarılı</th><th>Ort. süre</th><th>Ort. bekleme</th><th>Ort. hız (tok/sn)</th><th>👍</th><th>👎</th></tr>
${Object.entries(byModel)
  .sort((a, b) => b[1].n - a[1].n)
  .map(([k, m]) => `<tr><td>${esc(k)}</td><td>${m.n}</td><td>${m.ok}</td><td>${m.ok ? (m.sec / m.ok).toFixed(1) + ' sn' : '–'}</td><td>${m.ok ? (m.wait / m.ok).toFixed(1) + ' sn' : '–'}</td><td>${m.sec ? (m.tokens / m.sec).toFixed(1) : '–'}</td><td class="up">${m.up}</td><td class="down">${m.down}</td></tr>`)
  .join('')}
</table></div>
<h2>Son değerlendirmeler</h2>
${
  fbRecent.length
    ? fbRecent
        .slice(-50)
        .reverse()
        .map(
          (f) => `<div class="fb"><b class="${f.rating > 0 ? 'up' : 'down'}">${f.rating > 0 ? '👍' : '👎'}</b> ${esc(f.model)} <span class="i">· ${fmtT(f.t)}</span>
${f.comment ? `<div>“${esc(f.comment)}”</div>` : ''}${f.prompt ? `<pre><b>Soru:</b> ${esc(f.prompt)}\n\n<b>Cevap:</b> ${esc(f.response)}</pre>` : ''}</div>`,
        )
        .join('')
    : '<p class="i">Henüz değerlendirme yok.</p>'
}
</main></body></html>`;
}
