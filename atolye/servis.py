#!/usr/bin/env python3
"""Mihenk atölye: POST / {html, baslik, model, tarih} -> application/pdf. Yalnız 127.0.0.1; hiçbir şey saklanmaz."""
import json, os, shutil, subprocess, sys, tempfile, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

A = os.path.dirname(os.path.realpath(__file__))
YER = threading.BoundedSemaphore(int(os.environ.get('ATOLYE_ES', '2')))
AZAMI = 200_000


class S(BaseHTTPRequestHandler):
    timeout = 30

    def yanit(self, kod, govde, tur='application/json'):
        self.send_response(kod)
        self.send_header('Content-Type', tur)
        self.send_header('Content-Length', str(len(govde)))
        self.end_headers()
        self.wfile.write(govde)

    def do_GET(self):
        self.yanit(200, b'{"ok":true}')

    def do_POST(self):
        n = int(self.headers.get('Content-Length') or 0)
        if not 0 < n <= AZAMI * 2:
            return self.yanit(413, b'{"error":"boyut"}')
        try:
            j = json.loads(self.rfile.read(n))
            html = j['html']
            assert isinstance(html, str) and len(html) <= AZAMI
        except Exception:
            return self.yanit(400, b'{"error":"istek"}')
        if not YER.acquire(timeout=20):
            return self.yanit(503, b'{"error":"mesgul"}')
        d, t = tempfile.mkdtemp(prefix='atolye-'), time.time()
        try:
            if os.getuid() == 0:
                os.chmod(d, 0o777)
            open(d + '/belge.html', 'w', encoding='utf-8').write(html)
            json.dump({k: str(j.get(k) or '')[:160] for k in ('baslik', 'model', 'tarih')}, open(d + '/bilgi.json', 'w', encoding='utf-8'))
            r = subprocess.run([A + '/calistir.sh', d], capture_output=True, timeout=40)
            p = d + '/cikti.pdf'
            # Çıktıyı kapalı ortam yazdı: bağlantı (symlink) olmasın
            if r.returncode == 0 and os.path.isfile(p) and not os.path.islink(p):
                b = open(p, 'rb').read()
                if b.startswith(b'%PDF-'):
                    print('pdf', len(html), len(b), f'{time.time() - t:.1f}sn', r.stdout[-120:].decode(errors='replace').strip(), flush=True)
                    return self.yanit(200, b, 'application/pdf')
            son = r.stderr.decode(errors='replace').strip().splitlines()[-1:]
            print('hata', r.returncode, son and son[0].split(':')[0][:80], flush=True)  # içerik günlüğe yazılmaz
            self.yanit(422, b'{"error":"cizilemedi"}')
        except Exception as e:
            print('hata', type(e).__name__, flush=True)
            self.yanit(500, b'{"error":"sunucu"}')
        finally:
            shutil.rmtree(d, ignore_errors=True)
            YER.release()

    def log_message(self, *a):
        pass


ThreadingHTTPServer(('127.0.0.1', int(os.environ.get('PORT', '8098'))), S).serve_forever()
