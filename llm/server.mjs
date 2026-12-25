// Mihenk · CPU modelleri ağ geçidi
// Uygulamanın /api/run SSE biçimini (start/queue/token/done/error) konuşur; arkada her model için
// ayrı bir llama-server (127.0.0.1, OpenAI uyumlu) çalışır. CPU paylaşıldığı için aynı anda tek yanıt üretilir,
// diğer istekler sıraya girer.
import http from 'node:http';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { record, recordFeedback, recordDownload, recordVisit, panelHtml, publicSummary } from './stats.mjs';

const PORT = Number(process.env.PORT || 8093);
const DAILY_LIMIT = Number(process.env.DAILY_LIMIT || 30);
const MAX_QUEUE = Number(process.env.MAX_QUEUE || 20);
const MAX_INPUT_CHARS = 2000;
const MAX_TOKENS = 768;
const TIMEOUT_MS = 180000;
const UNLIMITED = new Set(
  String(process.env.UNLIMITED_DEVICE_IDS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
);
const PANEL_USER = process.env.PANEL_USER || 'admin';
const PANEL_PASS = process.env.PANEL_PASS || '';
const DL_TOKEN = process.env.DL_TOKEN || '';
const USAGE_FILE = process.env.USAGE_FILE || '/var/lib/mihenk-llm/usage.json';

/** Uygulamadaki model kimliği → yerel llama-server portu ve isteğe eklenecek ayarlar */
const MODELS = JSON.parse(fs.readFileSync(new URL('./models.json', import.meta.url), 'utf8'));

const CATALOG = new URL('./katalog.json', import.meta.url);
let catalogCache = { mtime: 0, text: '{"models":[]}' };
function catalog() {
  try {
    const mtime = fs.statSync(CATALOG).mtimeMs;
    if (mtime !== catalogCache.mtime) {
      const j = JSON.parse(fs.readFileSync(CATALOG, 'utf8'));
      if (!j.models?.some((m) => m.available)) throw new Error('kullanılabilir model yok');
      catalogCache = { mtime, text: JSON.stringify(j) };
    }
  } catch (e) {
    console.error('katalog.json:', e.message);
  }
  return catalogCache.text;
}

// --- Günlük sayaç (IP başına) ---
let usage = { date: '', counts: {} };
try {
  usage = JSON.parse(fs.readFileSync(USAGE_FILE, 'utf8'));
} catch {}
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' });
function ensureDate() {
  if (usage.date !== today()) usage = { date: today(), counts: {} };
}
function saveUsage() {
  fs.writeFile(USAGE_FILE, JSON.stringify(usage), () => {});
}

const clientIp = (req) =>
  String(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || req.socket.remoteAddress || '')
    .split(',')[0]
    .trim();

// --- Sıra: CPU tek, aynı anda bir yanıt ---
const queue = [];
let busy = false;

function broadcast() {
  queue.forEach((j, i) => j.send('queue', { position: i + 1, total: queue.length }));
}

function next() {
  if (busy) return;
  const job = queue.shift();
  if (!job) return;
  broadcast();
  busy = true;
  run(job).finally(() => {
    busy = false;
    next();
  });
}

async function run(job) {
  const m = MODELS[job.model];
  ensureDate();
  if (!job.unlimited) {
    usage.counts[job.ip] = (usage.counts[job.ip] || 0) + 1;
    saveUsage();
  }
  const remaining = job.unlimited ? DAILY_LIMIT : Math.max(0, DAILY_LIMIT - usage.counts[job.ip]);
  job.send('start', { model: job.model, remaining, dailyLimit: DAILY_LIMIT });

  const messages = [];
  if (m.system) messages.push({ role: 'system', content: m.system });
  for (const h of job.history) {
    messages.push({ role: 'user', content: h.prompt });
    messages.push({ role: 'assistant', content: h.response });
  }
  messages.push({ role: 'user', content: job.text });

  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), TIMEOUT_MS);
  job.onAbort = () => ac.abort();
  const started = Date.now();
  let tokens = 0;
  let any = false;
  try {
    const r = await fetch(`http://127.0.0.1:${m.port}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages,
        stream: true,
        max_tokens: Math.min(job.maxTokens, MAX_TOKENS),
        temperature: m.temperature ?? 0.6,
        top_p: 0.9,
        cache_prompt: true,
        ...(m.params || {}),
      }),
      signal: ac.signal,
    });
    if (!r.ok || !r.body) throw new Error(r.status === 503 ? 'Model yükleniyor, birazdan tekrar deneyin.' : `Model sunucusu hatası (${r.status})`);
    const reader = r.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() || '';
      for (const line of lines) {
        const t = line.trim();
        if (!t.startsWith('data:') || t === 'data: [DONE]') continue;
        let c;
        try {
          c = JSON.parse(t.slice(5));
        } catch {
          continue;
        }
        const d = c.choices?.[0]?.delta || {};
        const thought = d.reasoning_content || d.reasoning;
        if (thought) job.send('thinking', { text: thought });
        if (d.content) {
          any = true;
          job.send('token', { text: d.content });
        }
        if (c.usage?.completion_tokens) tokens = c.usage.completion_tokens;
      }
    }
    const sec = (Date.now() - started) / 1000;
    record({ src: job.deviceId ? 'app' : 'web', model: job.model, ok: true, tokens, sec: +((Date.now() - started) / 1000).toFixed(1), wait: +((started - job.queuedAt) / 1000).toFixed(1), device: job.deviceId });
    job.send('done', { tokens, tokPerSec: sec ? +(tokens / sec).toFixed(1) : 0, elapsedSec: +sec.toFixed(1), remaining, dailyLimit: DAILY_LIMIT });
  } catch (e) {
    if (!any && !job.unlimited && usage.counts[job.ip] > 0) {
      usage.counts[job.ip] -= 1; // hiç yanıt üretilmediyse hakkı geri ver
      saveUsage();
    }
    record({ src: job.deviceId ? 'app' : 'web', model: job.model, ok: false, aborted: job.aborted, device: job.deviceId });
    if (!job.aborted) job.send('error', { message: e.name === 'AbortError' ? 'İstek zaman aşımına uğradı.' : e.message || 'Beklenmeyen hata' });
  } finally {
    clearTimeout(timer);
    job.end();
  }
}

// --- Sağlık: hangi model ayakta ---
const health = {};
async function checkHealth() {
  await Promise.all(
    Object.entries(MODELS).map(async ([id, m]) => {
      try {
        const r = await fetch(`http://127.0.0.1:${m.port}/health`, { signal: AbortSignal.timeout(2000) });
        health[id] = r.ok;
      } catch {
        health[id] = false;
      }
    }),
  );
}
checkHealth();
setInterval(checkHealth, 15000);

function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

function readBody(req, max = 200000) {
  return new Promise((resolve, reject) => {
    let s = '';
    req.on('data', (c) => {
      s += c;
      if (s.length > max) {
        reject(new Error('too large'));
        req.destroy();
      }
    });
    req.on('end', () => resolve(s));
    req.on('error', reject);
  });
}

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (req.method === 'GET' && url.pathname === '/health') return json(res, 200, { ok: true });
    // Uygulamadaki model listesi. katalog.json değişince yeniden başlatmadan yayılır; bozuksa son sağlam hâli verilir.
    if (req.method === 'GET' && url.pathname === '/katalog') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
      return res.end(catalog());
    }
    if (req.method === 'GET' && url.pathname === '/models') {
      return json(res, 200, { models: Object.keys(MODELS).map((id) => ({ id, ready: !!health[id] })), queued: queue.length + (busy ? 1 : 0) });
    }
    // Site sunucusundan (Magibu) gelen içeriksiz olaylar: yalnız makinenin içinden, Caddy üzerinden değil
    if (req.method === 'POST' && url.pathname === '/internal/event') {
      if (req.headers['x-forwarded-for'] || req.headers['cf-connecting-ip']) return json(res, 403, { error: 'Yasak' });
      try {
        record(JSON.parse(await readBody(req, 4000)));
      } catch {}
      return json(res, 200, { ok: true });
    }
    // APK indirme sayacı: sayar ve dosyaya yönlendirir
    if (req.method === 'GET' && url.pathname === '/dl') {
      recordDownload(url.searchParams.get('k'));
      res.writeHead(302, { Location: `https://bilge.bilgicoderteam.tr/indir/${DL_TOKEN}/Mihenk.apk`, 'Cache-Control': 'no-store' });
      return res.end();
    }
    // İndirme sayfası ziyaret sayacı (sayfa + geldiği sitenin adı; IP/çerez yok)
    if (req.method === 'POST' && url.pathname === '/pv') {
      try {
        const b = JSON.parse(await readBody(req, 1000));
        recordVisit(String(b.p || ''), String(b.r || ''));
      } catch {}
      res.writeHead(204, { 'Cache-Control': 'no-store' });
      return res.end();
    }
    // Herkese açık toplamlar (telefon widget'ı için)
    if (req.method === 'GET' && url.pathname === '/ozet') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=60', 'Access-Control-Allow-Origin': '*' });
      return res.end(JSON.stringify(publicSummary()));
    }
    // Uygulamadaki "Bu cevabı beğendiniz mi?" değerlendirmesi
    if (req.method === 'POST' && url.pathname === '/feedback') {
      let b;
      try {
        b = JSON.parse(await readBody(req, 40000));
      } catch {
        return json(res, 400, { error: 'Geçersiz istek.' });
      }
      const rating = b.rating === 1 || b.rating === -1 ? b.rating : 0;
      if (!rating) return json(res, 400, { error: 'Geçersiz değerlendirme.' });
      const share = b.share === true; // soru ve cevap yalnız kullanıcı onay verdiyse saklanır
      recordFeedback({
        fid: String(b.fid || '').slice(0, 80) || undefined,
        model: String(b.model || '').slice(0, 60),
        rating,
        comment: String(b.comment || '').slice(0, 1000).trim() || undefined,
        prompt: share ? String(b.prompt || '').slice(0, 4000) : undefined,
        response: share ? String(b.response || '').slice(0, 8000) : undefined,
        device: String(req.headers['x-device-id'] || ''),
      });
      return json(res, 200, { ok: true });
    }
    // Panel: kullanıcı adı/şifre ile
    if (req.method === 'GET' && url.pathname === '/panel') {
      const auth = String(req.headers.authorization || '');
      const want = 'Basic ' + Buffer.from(`${PANEL_USER}:${PANEL_PASS}`).toString('base64');
      const okAuth = PANEL_PASS && auth.length === want.length && crypto.timingSafeEqual(Buffer.from(auth), Buffer.from(want));
      if (!okAuth) {
        res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Mihenk panel", charset="UTF-8"', 'Cache-Control': 'no-store' });
        return res.end('Giriş gerekli');
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
      return res.end(panelHtml(Number(url.searchParams.get('gun')) || 14));
    }
    if (req.method !== 'POST' || url.pathname !== '/api/run') return json(res, 404, { error: 'Bulunamadı' });

    let body;
    try {
      body = JSON.parse(await readBody(req));
    } catch {
      return json(res, 400, { error: 'Geçersiz istek.' });
    }
    const model = String(body.model || '');
    if (!MODELS[model]) return json(res, 400, { error: 'Bilinmeyen model.' });
    if (!health[model]) return json(res, 503, { error: 'Bu model şu an çalışmıyor. Birazdan tekrar deneyin.' });
    const text = String(body.text || '').trim();
    if (!text) return json(res, 400, { error: 'Metin boş olamaz.' });
    if (text.length > MAX_INPUT_CHARS) return json(res, 400, { error: `Metin en fazla ${MAX_INPUT_CHARS} karakter olabilir.` });

    const ip = clientIp(req);
    const unlimited = UNLIMITED.has(String(req.headers['x-device-id'] || ''));
    ensureDate();
    if (!unlimited && (usage.counts[ip] || 0) >= DAILY_LIMIT) {
      return json(res, 429, { error: `Bu modeller için günlük ${DAILY_LIMIT} mesaj sınırına ulaştınız. Yarın tekrar deneyebilirsiniz.` });
    }
    if (queue.length >= MAX_QUEUE) return json(res, 503, { error: 'Sıra dolu. Lütfen biraz sonra tekrar deneyin.' });

    // CPU'da uzun geçmiş yavaş okunur: son 4 tur, kısaltılmış
    const history = (Array.isArray(body.history) ? body.history.slice(-4) : [])
      .map((h) => ({ prompt: String(h?.prompt || '').slice(0, 800).trim(), response: String(h?.response || '').slice(0, 800).trim() }))
      .filter((h) => h.prompt && h.response);

    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    const job = {
      ip,
      unlimited,
      model,
      text,
      history,
      deviceId: String(req.headers['x-device-id'] || '').slice(0, 64),
      queuedAt: Date.now(),
      maxTokens: Math.max(64, Math.round(Number(body.maxTokens) || 512)),
      aborted: false,
      onAbort: null,
      send(ev, d) {
        if (!this.aborted && !res.writableEnded) res.write(`event: ${ev}\ndata: ${JSON.stringify(d)}\n\n`);
      },
      end() {
        if (!res.writableEnded) res.end();
      },
    };
    res.on('close', () => {
      if (res.writableEnded) return;
      job.aborted = true;
      const i = queue.indexOf(job);
      if (i !== -1) {
        queue.splice(i, 1);
        broadcast();
      }
      job.onAbort?.();
    });
    queue.push(job);
    if (busy) job.send('queue', { position: queue.length, total: queue.length });
    next();
  })
  .listen(PORT, '127.0.0.1', () => console.log(`mihenk-llm ${PORT}`));
