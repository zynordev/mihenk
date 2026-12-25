import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let tmpDir;
let mockUpstream;
let gateway;
let baseUrl;
let mockPort;
let mockMode = 'normal';
let receivedBodies = [];

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

function startMockUpstream() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      if (req.url === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ status: 'ok' }));
      }
      if (req.url === '/v1/chat/completions' && req.method === 'POST') {
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', async () => {
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          receivedBodies.push(body);
          res.writeHead(200, { 'Content-Type': 'text/event-stream' });
          if (mockMode === 'slow') {
            res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'ilk ' } }] })}\n\n`);
            await delay(250);
            res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'son' } }], usage: { completion_tokens: 7 } })}\n\n`);
            res.end('data: [DONE]\n\n');
            return;
          }
          if (mockMode === 'no-trailing-newline') {
            res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Merhaba' } }] })}\n\n`);
            // Son satır \n olmadan bitsin ve timings.predicted_n kullansın
            res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: ' dünya' } }], timings: { predicted_n: 11 } })}`);
            return;
          }
          res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'tamam' } }], usage: { completion_tokens: 3 } })}\n\n`);
          res.end('data: [DONE]\n\n');
        });
        return;
      }
      res.writeHead(404);
      res.end();
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

function parseSse(raw) {
  const events = [];
  for (const block of raw.split('\n\n')) {
    if (!block.trim()) continue;
    let event = 'message';
    let data = '';
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data += line.slice(5).trimStart();
    }
    if (data) events.push({ event, data: JSON.parse(data) });
  }
  return events;
}

before(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mihenk-llm-test-'));
  mockUpstream = await startMockUpstream();
  mockPort = mockUpstream.address().port;

  // models.json icindeki kumru-2b portunu test icin dogrudan gecici olarak okutmamak adina env degil
  // dinamik model portunu eslestirmek uzere server.mjs calisacagi dizini kopyalamiyoruz;
  // bunun yerine ayni portu kullanamiyorsak models.json yedekleyip testte geri yuklemeyiz.
  // Bu yuzden gercek mock portu kumru-2b (18195) olarak deneyip, mesgulse skip yerine rastgele port kullanmayalim.
  await new Promise((resolve) => mockUpstream.close(resolve));
  mockUpstream = await new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      if (req.url === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ status: 'ok' }));
      }
      if (req.url === '/v1/chat/completions' && req.method === 'POST') {
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', async () => {
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          receivedBodies.push(body);
          res.writeHead(200, { 'Content-Type': 'text/event-stream' });
          if (mockMode === 'slow') {
            res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'ilk ' } }] })}\n\n`);
            await delay(250);
            res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'son' } }], usage: { completion_tokens: 7 } })}\n\n`);
            res.end('data: [DONE]\n\n');
            return;
          }
          if (mockMode === 'no-trailing-newline') {
            res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Merhaba' } }] })}\n\n`);
            res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: ' dünya' } }], timings: { predicted_n: 11 } })}`);
            return;
          }
          res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'tamam' } }], usage: { completion_tokens: 3 } })}\n\n`);
          res.end('data: [DONE]\n\n');
        });
        return;
      }
      res.writeHead(404);
      res.end();
    });
    srv.on('error', reject);
    srv.listen(18195, '127.0.0.1', () => resolve(srv));
  });
  mockPort = 18195;

  process.env.STATS_DIR = path.join(tmpDir, 'stats');
  process.env.USAGE_FILE = path.join(tmpDir, 'usage.json');
  process.env.STATS_SALT = 'test-salt-123456';
  process.env.DAILY_LIMIT = '2';
  process.env.MAX_CONCURRENT_PER_IP = '2';
  process.env.PANEL_USER = 'admin';
  process.env.PANEL_PASS = 'secret';
  process.env.DL_TOKEN = '';

  const mod = await import('./server.mjs');
  gateway = await mod.startServer(0);
  baseUrl = `http://127.0.0.1:${gateway.port}`;
});

after(async () => {
  await gateway?.stop();
  if (mockUpstream) await new Promise((resolve) => mockUpstream.close(resolve));
  if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('GET /dl returns 503 when DL_TOKEN is empty', async () => {
  const res = await fetch(`${baseUrl}/dl?k=kisa`);
  assert.equal(res.status, 503);
});

test('GET /ozet returns async summary object', async () => {
  const res = await fetch(`${baseUrl}/ozet`);
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.equal(Array.isArray(json.last7), true);
  assert.equal(json.last7.length, 7);
});

test('UTF-8 multi-byte Turkish payload survives split TCP chunks', async () => {
  receivedBodies = [];
  mockMode = 'normal';
  const payload = JSON.stringify({ model: 'kumru-2b', text: 'İstanbul çağrı şifresi: ğüşiöç' });
  const buf = Buffer.from(payload, 'utf8');
  const splitAt = buf.indexOf(Buffer.from('ş', 'utf8')) + 1; // tam cok baytli karakterin ortasinda bol

  const raw = await new Promise((resolve, reject) => {
    const req = http.request(
      `${baseUrl}/api/run`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': buf.length,
          'X-Forwarded-For': '10.0.0.1',
        },
      },
      (res) => {
        const parts = [];
        res.on('data', (c) => parts.push(c));
        res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(parts).toString('utf8') }));
      },
    );
    req.on('error', reject);
    req.write(buf.subarray(0, splitAt));
    setTimeout(() => req.end(buf.subarray(splitAt)), 20);
  });

  assert.equal(raw.status, 200);
  assert.equal(receivedBodies[0].messages.at(-1).content, 'İstanbul çağrı şifresi: ğüşiöç');
  assert.equal(receivedBodies[0].stream_options?.include_usage, true);
});

test('Processes trailing SSE line without newline and reads timings.predicted_n', async () => {
  mockMode = 'no-trailing-newline';
  const res = await fetch(`${baseUrl}/api/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.0.0.2' },
    body: JSON.stringify({ model: 'kumru-2b', text: 'test' }),
  });
  assert.equal(res.status, 200);
  const events = parseSse(await res.text());
  const tokens = events.filter((e) => e.event === 'token').map((e) => e.data.text).join('');
  const done = events.find((e) => e.event === 'done');
  assert.equal(tokens, 'Merhaba dünya');
  assert.equal(done?.data.tokens, 11);
});

test('Enforces MAX_CONCURRENT_PER_IP and DAILY_LIMIT reservation with refund on queued cancel', async () => {
  mockMode = 'slow';
  const ip = '10.0.0.3';
  const ac2 = new AbortController();

  const p1 = fetch(`${baseUrl}/api/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip },
    body: JSON.stringify({ model: 'kumru-2b', text: 'bir' }),
  });
  await delay(30);
  const p2 = fetch(`${baseUrl}/api/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip },
    body: JSON.stringify({ model: 'kumru-2b', text: 'iki' }),
    signal: ac2.signal,
  });
  await delay(30);
  // 3. eszamanli istek reddedilmeli (hem concurrent=2 hem daily=2 dolu)
  const r3 = await fetch(`${baseUrl}/api/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip },
    body: JSON.stringify({ model: 'kumru-2b', text: 'uc' }),
  });
  assert.equal(r3.status, 429);

  // Kuyruktaki 2. istegi iptal et -> hak iade edilmeli
  ac2.abort();
  await p2.catch(() => {});
  const r1 = await p1;
  assert.equal(r1.status, 200);
  await r1.text();

  // 1 hak kullanildi, 2. hak hala kullanilabilir olmali
  mockMode = 'normal';
  const r4 = await fetch(`${baseUrl}/api/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip },
    body: JSON.stringify({ model: 'kumru-2b', text: 'yeni-iki' }),
  });
  assert.equal(r4.status, 200);
  await r4.text();

  // Simdi gunluk limit (2) dolmus olmali
  const r5 = await fetch(`${baseUrl}/api/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip },
    body: JSON.stringify({ model: 'kumru-2b', text: 'fazla' }),
  });
  assert.equal(r5.status, 429);
});

test('Same fid from different devices do not overwrite in panel and rate limit triggers', async () => {
  const sendFb = (device, rating, ip = '10.0.0.4') =>
    fetch(`${baseUrl}/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Id': device, 'X-Forwarded-For': ip },
      body: JSON.stringify({ fid: 'same-id', model: 'kumru-2b', rating }),
    });

  assert.equal((await sendFb('dev-A', 1)).status, 200);
  assert.equal((await sendFb('dev-B', -1)).status, 200);
  await delay(60);

  const auth = 'Basic ' + Buffer.from('admin:secret').toString('base64');
  const panelRes = await fetch(`${baseUrl}/panel?gun=1`, { headers: { Authorization: auth } });
  assert.equal(panelRes.status, 200);
  const html = await panelRes.text();
  assert.match(html, /<b class="up">1<\/b><span>👍 beğendi<\/span>/);
  assert.match(html, /<b class="down">1<\/b><span>👎 beğenmedi<\/span>/);

  // Hiz siniri: 60/saat (yukarida 2 tane gonderildi)
  let got429 = false;
  for (let i = 0; i < 60; i++) {
    const r = await sendFb('dev-A', 1);
    if (r.status === 429) {
      got429 = true;
      break;
    }
  }
  assert.equal(got429, true);
});
