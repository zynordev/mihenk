// Mihenk · CPU modelleri ağ geçidi
// Uygulamanın /api/run SSE biçimini (start/queue/token/done/error) konuşur; arkada her model için
// ayrı bir llama-server (127.0.0.1, OpenAI uyumlu) çalışır. CPU paylaşıldığı için aynı anda tek yanıt üretilir,
// diğer istekler sıraya girer.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { record, recordFeedback, recordDownload, recordVisit, panelHtml, publicSummary } from './stats.mjs';

const PORT = Number(process.env.PORT || 8093);
const DAILY_LIMIT = Number(process.env.DAILY_LIMIT || 30);
const MAX_QUEUE = Number(process.env.MAX_QUEUE || 20);
const MAX_CONCURRENT_PER_IP = Number(process.env.MAX_CONCURRENT_PER_IP || 2);
const MAX_INPUT_CHARS = 2000;
const MAX_PROMPT_CHARS = 8000;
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

if (!DL_TOKEN) console.warn('mihenk-llm uyarı: DL_TOKEN boş; /dl yönlendirmesi devre dışı (503).');

try {
  fs.mkdirSync(path.dirname(USAGE_FILE), { recursive: true });
} catch {}

/** Uygulamadaki model kimliği -> yerel llama-server portu ve isteğe eklenecek ayarlar */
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

let usageSaving = false;
let usageDirty = false;
async function flushUsage() {
  if (usageSaving) {
    usageDirty = true;
    return;
  }
  usageSaving = true;
  do {
    usageDirty = false;
    const data = JSON.stringify(usage);
    const tmp = `${USAGE_FILE}.tmp.${process.pid}`;
    try {
      await fs.promises.writeFile(tmp, data, { mode: 0o600 });
      await fs.promises.rename(tmp, USAGE_FILE);
    } catch {}
  } while (usageDirty);
  usageSaving = false;
}
function saveUsage() {
  flushUsage();
}

const clientIp = (req) =>
  String(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || req.socket.remoteAddress || '')
    .split(',')[0]
    .trim();

// --- Yardımcı uçlar için IP başına saatlik hız sınırı ---
const rateBuckets = new Map();
function allowAuxRate(bucket, ip, limitPerHour) {
  const now = Date.now();
  const windowStart = now - 3600_000;
  const key = `${bucket}:${ip}`;
  let list = rateBuckets.get(key);
  if (!list) {
    list = [];
    rateBuckets.set(key, list);
  }
  while (list.length && list[0] <= windowStart) list.shift();
  if (list.length >= limitPerHour) return false;
  list.push(now);
  return true;
}

function cleanupRateBuckets() {
  const windowStart = Date.now() - 3600_000;
  for (const [k, list] of rateBuckets) {
    while (list.length && list[0] <= windowStart) list.shift();
    if (!list.length) rateBuckets.delete(k);
  }
}

// --- Sıra ve IP başına eşzamanlı istek sınırı ---
const queue = [];
const inFlightByIp = new Map();
let busy = false;

function reserveSlot(job) {
  if (job.unlimited) return;
  inFlightByIp.set(job.ip, (inFlightByIp.get(job.ip) || 0) + 1);
}

function releaseSlot(job) {
  if (job.released || job.unlimited) return;
  job.released = true;
  const cur = (inFlightByIp.get(job.ip) || 0) - 1;
  if (cur <= 0) inFlightByIp.delete(job.ip);
  else inFlightByIp.set(job.ip, cur);
}

function refundQuota(job) {
  if (!job.quotaReserved || job.refunded) return;
  job.refunded = true;
  ensureDate();
  if (usage.date === job.reservedDate && usage.counts[job.ip] > 0) {
    usage.counts[job.ip] -= 1;
    saveUsage();
  }
}

function currentRemaining(job) {
  if (job.unlimited) return DAILY_LIMIT;
  ensureDate();
  return Math.max(0, DAILY_LIMIT - (usage.counts[job.ip] || 0));
}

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

function buildMessages(modelCfg, history, text) {
  const sysLen = modelCfg.system ? modelCfg.system.length : 0;
  let kept = history.slice();
  const totalLen = (list) => sysLen + text.length + list.reduce((a, h) => a + h.prompt.length + h.response.length, 0);
  while (kept.length > 0 && totalLen(kept) > MAX_PROMPT_CHARS) {
    kept.shift();
  }
  const messages = [];
  if (modelCfg.system) messages.push({ role: 'system', content: modelCfg.system });
  for (const h of kept) {
    messages.push({ role: 'user', content: h.prompt });
    messages.push({ role: 'assistant', content: h.response });
  }
  messages.push({ role: 'user', content: text });
  return messages;
}

async function run(job) {
  const m = MODELS[job.model];
  const remaining = currentRemaining(job);
  job.send('start', { model: job.model, remaining, dailyLimit: DAILY_LIMIT });

  const messages = buildMessages(m, job.history, job.text);

  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), TIMEOUT_MS);
  job.onAbort = () => ac.abort();
  const started = Date.now();
  let tokens = 0;
  let any = false;

  const processLine = (line) => {
    const t = line.trim();
    if (!t.startsWith('data:') || t === 'data: [DONE]') return;
    let c;
    try {
      c = JSON.parse(t.slice(5));
    } catch {
      return;
    }
    const d = c.choices?.[0]?.delta || {};
    const thought = d.reasoning_content || d.reasoning;
    if (thought) job.send('thinking', { text: thought });
    if (d.content) {
      any = true;
      job.send('token', { text: d.content });
    }
    const completionTokens = c.usage?.completion_tokens ?? c.timings?.predicted_n;
    if (Number.isFinite(completionTokens)) tokens = completionTokens;
  };

  try {
    const r = await fetch(`http://127.0.0.1:${m.port}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages,
        stream: true,
        stream_options: { include_usage: true },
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
      for (const line of lines) processLine(line);
    }
    buf += dec.decode();
    if (buf.trim()) {
      for (const line of buf.split('\n')) processLine(line);
    }
    if (!any && job.aborted) {
      refundQuota(job);
      record({ src: job.deviceId ? 'app' : 'web', model: job.model, ok: false, aborted: true, device: job.deviceId });
      return;
    }
    const sec = (Date.now() - started) / 1000;
    record({ src: job.deviceId ? 'app' : 'web', model: job.model, ok: true, tokens, sec: +sec.toFixed(1), wait: +((started - job.queuedAt) / 1000).toFixed(1), device: job.deviceId });
    job.send('done', { tokens, tokPerSec: sec ? +(tokens / sec).toFixed(1) : 0, elapsedSec: +sec.toFixed(1), remaining, dailyLimit: DAILY_LIMIT });
  } catch (e) {
    if (!any) refundQuota(job); // hiç yanıt üretilmediyse hakkı geri ver
    record({ src: job.deviceId ? 'app' : 'web', model: job.model, ok: false, aborted: job.aborted, device: job.deviceId });
    if (!job.aborted) job.send('error', { message: e.name === 'AbortError' ? 'İstek zaman aşımına uğradı.' : e.message || 'Beklenmeyen hata' });
  } finally {
    clearTimeout(timer);
    releaseSlot(job);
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

function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

function readBody(req, max = 200000) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let failed = false;
    req.on('data', (c) => {
      if (failed) return;
      total += c.length;
      if (total > max) {
        failed = true;
        const err = new Error('too large');
        err.code = 'TOO_LARGE';
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!failed) resolve(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', (err) => {
      if (!failed) reject(err);
    });
  });
}

async function handleRequest(req, res) {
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
    } catch (e) {
      if (e?.code === 'TOO_LARGE') return json(res, 413, { error: 'İstek gövdesi çok büyük.' });
    }
    return json(res, 200, { ok: true });
  }
  // APK indirme sayacı: sayar ve dosyaya yönlendirir
  if (req.method === 'GET' && url.pathname === '/dl') {
    if (!DL_TOKEN) return json(res, 503, { error: 'İndirme bağlantısı yapılandırılmamış.' });
    if (!allowAuxRate('dl', clientIp(req), 60)) return json(res, 429, { error: 'Çok fazla istek.' });
    recordDownload(url.searchParams.get('k'));
    res.writeHead(302, { Location: `https://bilge.bilgicoderteam.tr/indir/${DL_TOKEN}/Mihenk.apk`, 'Cache-Control': 'no-store' });
    return res.end();
  }
  // İndirme sayfası ziyaret sayacı (sayfa + geldiği sitenin adı; IP/çerez yok)
  if (req.method === 'POST' && url.pathname === '/pv') {
    if (!allowAuxRate('pv', clientIp(req), 120)) return json(res, 429, { error: 'Çok fazla istek.' });
    try {
      const b = JSON.parse(await readBody(req, 1000));
      recordVisit(String(b.p || ''), String(b.r || ''));
    } catch (e) {
      if (e?.code === 'TOO_LARGE') return json(res, 413, { error: 'İstek gövdesi çok büyük.' });
    }
    res.writeHead(204, { 'Cache-Control': 'no-store' });
    return res.end();
  }
  // Herkese açık toplamlar (telefon widget'ı için)
  if (req.method === 'GET' && url.pathname === '/ozet') {
    const summary = await publicSummary();
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=60', 'Access-Control-Allow-Origin': '*' });
    return res.end(JSON.stringify(summary));
  }
  // Uygulamadaki "Bu cevabı beğendiniz mi?" değerlendirmesi
  if (req.method === 'POST' && url.pathname === '/feedback') {
    if (!allowAuxRate('fb', clientIp(req), 60)) return json(res, 429, { error: 'Çok fazla değerlendirme gönderildi.' });
    let b;
    try {
      b = JSON.parse(await readBody(req, 40000));
    } catch (e) {
      if (e?.code === 'TOO_LARGE') return json(res, 413, { error: 'İstek gövdesi çok büyük.' });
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
    const html = await panelHtml(Number(url.searchParams.get('gun')) || 14);
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
    return res.end(html);
  }
  if (req.method !== 'POST' || url.pathname !== '/api/run') return json(res, 404, { error: 'Bulunamadı' });

  let body;
  try {
    body = JSON.parse(await readBody(req));
  } catch (e) {
    if (e?.code === 'TOO_LARGE') return json(res, 413, { error: 'İstek gövdesi çok büyük.' });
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
  if (!unlimited && (inFlightByIp.get(ip) || 0) >= MAX_CONCURRENT_PER_IP) {
    return json(res, 429, { error: 'Aynı anda çok fazla isteğiniz var. Mevcut yanıtın bitmesini bekleyin.' });
  }
  if (queue.length >= MAX_QUEUE) return json(res, 503, { error: 'Sıra dolu. Lütfen biraz sonra tekrar deneyin.' });
  ensureDate();
  if (!unlimited && (usage.counts[ip] || 0) >= DAILY_LIMIT) {
    return json(res, 429, { error: `Bu modeller için günlük ${DAILY_LIMIT} mesaj sınırına ulaştınız. Yarın tekrar deneyebilirsiniz.` });
  }

  // CPU'da uzun geçmiş yavaş okunur: son 4 tur, kısaltılmış
  const history = (Array.isArray(body.history) ? body.history.slice(-4) : [])
    .map((h) => ({ prompt: String(h?.prompt || '').slice(0, 800).trim(), response: String(h?.response || '').slice(0, 800).trim() }))
    .filter((h) => h.prompt && h.response);

  // Kotayı kuyruğa alırken ayır; iptal veya boş yanıtta iade edilir
  const reservedDate = usage.date;
  if (!unlimited) {
    usage.counts[ip] = (usage.counts[ip] || 0) + 1;
    saveUsage();
  }

  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  const job = {
    ip,
    unlimited,
    quotaReserved: !unlimited,
    reservedDate,
    refunded: false,
    released: false,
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
  reserveSlot(job);
  res.on('close', () => {
    if (res.writableEnded) return;
    job.aborted = true;
    const i = queue.indexOf(job);
    if (i !== -1) {
      queue.splice(i, 1);
      refundQuota(job);
      releaseSlot(job);
      broadcast();
    }
    job.onAbort?.();
  });
  queue.push(job);
  if (busy) job.send('queue', { position: queue.length, total: queue.length });
  next();
}

export function createServer() {
  const server = http.createServer((req, res) => {
    handleRequest(req, res).catch((err) => {
      console.error('mihenk-llm istek hatası:', err);
      if (!res.headersSent) json(res, 500, { error: 'Beklenmeyen sunucu hatası.' });
      else if (!res.writableEnded) res.end();
    });
  });
  server.headersTimeout = 15_000;
  server.requestTimeout = 0;
  return server;
}

export async function startServer(port = PORT) {
  await checkHealth();
  const healthTimer = setInterval(checkHealth, 15_000);
  healthTimer.unref();
  const rateTimer = setInterval(cleanupRateBuckets, 600_000);
  rateTimer.unref();
  const server = createServer();
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  const stop = () =>
    new Promise((resolve) => {
      clearInterval(healthTimer);
      clearInterval(rateTimer);
      server.close(() => resolve());
    });
  return { server, stop, checkHealth, port: server.address().port };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startServer(PORT).then(({ port, stop }) => {
    console.log(`mihenk-llm ${port}`);
    let closing = false;
    const shutdown = () => {
      if (closing) return;
      closing = true;
      stop().then(() => process.exit(0));
    };
    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);
  });
}
