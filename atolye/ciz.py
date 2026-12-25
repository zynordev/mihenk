"""Kapalı ortamda çalışır: /is/belge.html (modelin tasarımı) -> /is/cikti.pdf (A4). Ağ ve sunucu dosyaları yoktur."""
import base64, glob, html as H, io, json, math, random, re
from weasyprint import HTML, CSS
from weasyprint.text.fonts import FontConfiguration
from weasyprint.urls import URLFetcher

KIMLIK = json.load(open('/is/bilgi.json', encoding='utf-8'))
RENK = re.compile(r'#[0-9a-fA-F]{6}\b')
AILE = {'Barlow': 'Barlow', 'Newsreader': 'Newsreader', 'Playfair Display': 'PlayfairDisplay', 'Montserrat': 'Montserrat',
        'Poppins': 'Poppins', 'Dancing Script': 'DancingScript', 'Baloo 2': 'Baloo2', 'Oswald': 'Oswald'}


class Yerel(URLFetcher):
    def fetch(self, url, headers=None):
        if url.startswith('data:') or re.fullmatch(r'file:///fontlar/[\w.-]+\.ttf', url):
            return super().fetch(url, headers)
        raise ValueError('dış adres kapalı')


def ozn(s, a):
    m = re.search(r'\b' + a + r'\s*=\s*(["\'])(.*?)\1', s, re.S)
    return H.unescape(m[2]).strip() if m else ''


def yaz(x):
    s = f'{x:,.0f}' if abs(x - round(x)) < 1e-9 else f'{x:,.1f}'
    return s.replace(',', '_').replace('.', ',').replace('_', '.')


def sayi(s):
    s = re.sub(r'[^\d.,-]', '', s)
    if re.fullmatch(r'-?\d{1,3}(\.\d{3})+(,\d+)?', s):
        s = s.replace('.', '')
    return float(s.replace(',', '.'))


def veri_uri(svg):
    return 'data:image/svg+xml;base64,' + base64.b64encode(svg.encode()).decode()


def grafik(m):
    a, v = m[1], []
    for p in re.split(r'[;\n]', ozn(a, 'veri')):
        if ':' in p:
            k, x = p.rsplit(':', 1)
            try:
                v.append((k.strip()[:28], sayi(x)))
            except ValueError:
                pass
    v = v[:16]
    if not v:
        return ''
    import matplotlib
    matplotlib.use('svg')
    import matplotlib.pyplot as plt
    from matplotlib import font_manager as fm
    for f in glob.glob('/fontlar/Barlow*.ttf'):
        fm.fontManager.addfont(f)
    plt.rcParams.update({'font.family': 'Barlow', 'svg.fonttype': 'path', 'axes.spines.top': False, 'axes.spines.right': False,
                         'axes.edgecolor': '#c8c8c8', 'font.size': 11, 'text.color': '#2b2b2b', 'xtick.color': '#444444', 'ytick.color': '#444444'})
    yedek = ['#2f5d8a', '#e07a3f', '#5a9367', '#c9a227', '#7b5ea7', '#3b8ea5', '#b5515b', '#8a8a8a']
    r = [c for c in RENK.findall(ozn(a, 'renkler')) if sum(int(c[i:i + 2], 16) for i in (1, 3, 5)) < 690] or yedek[:]
    r = (r + [c for c in yedek if c not in r] * 2)[:max(len(v), 1)]
    ad, de = zip(*v)
    tur = ozn(a, 'tur').lower()
    if tur.startswith('pasta') and min(de) >= 0 and sum(de) > 0:
        f, x = plt.subplots(figsize=(6.6, 2.7))
        w, _ = x.pie(de, colors=r, startangle=90, counterclock=False, wedgeprops={'width': .4, 'edgecolor': 'white', 'linewidth': 2})
        x.legend(w, [f'{k}   {yaz(d)}  (%{d / sum(de) * 100:.0f})' for k, d in v], loc='center left', bbox_to_anchor=(1.05, .5), frameon=False)
    elif tur.startswith('ciz') or tur.startswith('çiz'):
        f, x = plt.subplots(figsize=(6.6, 2.7))
        x.plot(range(len(v)), de, color=r[0], lw=2.4, marker='o', ms=5)
        x.set_xticks(range(len(v)), ad)
        x.margins(y=.22)
        for i, d in enumerate(de):
            x.annotate(yaz(d), (i, d), xytext=(0, 8), textcoords='offset points', ha='center', fontsize=10)
        x.set_yticks([]); x.spines['left'].set_visible(False)
    else:  # yatay çubuk: uzun Türkçe adlar üst üste binmez
        f, x = plt.subplots(figsize=(6.6, max(1.5, .44 * len(v) + .3)))
        x.barh(range(len(v)), de, color=r[0], height=.6)
        x.set_yticks(range(len(v)), ad); x.invert_yaxis(); x.margins(x=.14)
        for i, d in enumerate(de):
            x.annotate(yaz(d), (d, i), xytext=(6, 0), textcoords='offset points', va='center', fontsize=10)
        x.set_xticks([]); x.spines['bottom'].set_visible(False)
    x.tick_params(length=0)
    b = io.StringIO()
    f.savefig(b, format='svg', bbox_inches='tight', transparent=True)
    plt.close(f)
    s = b.getvalue()
    c = ozn(a, 'baslik')
    return ('<div class="mh-grafik">' + (f'<div class="mh-gb">{H.escape(c)}</div>' if c else '') + f'<img src="{veri_uri(s[s.index("<svg"):])}"></div>')


def yildiz(x, y, r, k=5, ic=.42):
    p = [(x + (r if i % 2 == 0 else r * ic) * math.sin(i * math.pi / k), y - (r if i % 2 == 0 else r * ic) * math.cos(i * math.pi / k)) for i in range(2 * k)]
    return 'M' + 'L'.join(f'{a:.1f} {b:.1f}' for a, b in p) + 'Z'


def sus(tur, renk, rnd):
    """A4 (210x297) tam sayfa süs. Ortadaki metin alanına girmez: parçalar yalnız kenarlarda."""
    R = lambda: rnd.choice(renk)
    s = []

    def kenar(n, en_yakin=9, bant=24):
        """Kenar bandında, birbirine değmeyen noktalar"""
        o = []
        for _ in range(n * 60):
            if len(o) >= n:
                break
            x, y = rnd.uniform(4, 206), rnd.uniform(4, 293)
            if bant < x < 210 - bant and bant * 1.3 < y < 297 - bant * 1.3:
                continue
            if all((x - a) ** 2 + (y - b) ** 2 > en_yakin ** 2 for a, b in o):
                o.append((x, y))
        return o

    if tur == 'konfeti':
        for x, y in kenar(95, 10):
            c, d = R(), rnd.uniform(0, 180)
            k = rnd.random()
            if k < .4:
                s.append(f'<rect x="{x - 2.2:.1f}" y="{y - .9:.1f}" width="4.4" height="1.8" rx=".5" fill="{c}" transform="rotate({d:.0f} {x:.1f} {y:.1f})"/>')
            elif k < .75:
                s.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{rnd.uniform(.9, 1.9):.1f}" fill="{c}"/>')
            else:
                s.append(f'<path d="M{x - 3:.1f} {y:.1f}q1.5 -3 3 0t3 0" fill="none" stroke="{c}" stroke-width="1" stroke-linecap="round" transform="rotate({d:.0f} {x:.1f} {y:.1f})"/>')
    elif tur in ('yildiz', 'yıldız'):
        for x, y in kenar(48, 13):
            r = rnd.choice([1, 1.5, 2.2, 3.4, 5])
            s.append(f'<path d="{yildiz(x, y, r, *((4, .28) if r < 3 else (5, .45)))}" fill="{R()}"/>')
    elif tur in ('cicek', 'çiçek'):
        def cicek(x, y, r, c, m):
            return ''.join(f'<ellipse cx="{x:.1f}" cy="{y - r * .62:.1f}" rx="{r * .36:.1f}" ry="{r * .6:.1f}" fill="{c}" transform="rotate({i * 60} {x:.1f} {y:.1f})"/>' for i in range(6)) + f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r * .3:.1f}" fill="{m}"/>'

        def yaprak(x, y, r, d, c):
            return f'<path d="M0 0C{r * .5:.1f} {-r * .5:.1f} {r * .5:.1f} {-r * 1.2:.1f} 0 {-r * 1.7:.1f}C{-r * .5:.1f} {-r * 1.2:.1f} {-r * .5:.1f} {-r * .5:.1f} 0 0Z" fill="{c}" transform="translate({x:.1f} {y:.1f}) rotate({d:.0f})"/>'
        orta = renk[-1]
        for kx, ky, ix, iy in ((0, 0, 1, 1), (210, 297, -1, -1), (210, 0, -1, 1), (0, 297, 1, -1)):
            buyuk = kx + ky in (0, 507)
            yer = [(12, 12, 13), (35, 8, 8), (8, 37, 9), (54, 6, 5), (5, 58, 6), (27, 27, 6)] if buyuk else [(9, 9, 8), (26, 6, 5), (6, 25, 5)]
            for dx, dy, r in yer:
                for _ in range(3):
                    s.append(yaprak(kx + ix * dx, ky + iy * dy, r * .95, rnd.uniform(0, 360), renk[1 % len(renk)]))
            for j, (dx, dy, r) in enumerate(yer):
                s.append(cicek(kx + ix * dx, ky + iy * dy, r, renk[0] if j % 2 == 0 else renk[2 % len(renk)], orta))
    elif tur == 'dalga':
        for j, c in enumerate(renk[:3]):
            h = 40 - j * 12
            s.append(f'<path d="M0 0H210V{h * .55:.0f}C160 {h * 1.25:.0f} 110 {h * .1:.0f} 60 {h * .75:.0f}S10 {h * 1.1:.0f} 0 {h * .7:.0f}Z" fill="{c}" opacity="{.55 + j * .2}"/>')
            s.append(f'<path d="M210 297H0V{297 - h * .55:.0f}C50 {297 - h * 1.25:.0f} 100 {297 - h * .1:.0f} 150 {297 - h * .75:.0f}S200 {297 - h * 1.1:.0f} 210 {297 - h * .7:.0f}Z" fill="{c}" opacity="{.55 + j * .2}"/>')
    elif tur == 'balon':
        for x, y, r in ((17, 34, 11), (36, 21, 9), (9, 62, 8), (193, 30, 12), (173, 18, 8), (202, 62, 8), (14, 262, 8), (197, 258, 9)):
            c = R()
            s.append(f'<path d="M{x} {y + r * 1.25:.1f}q{rnd.uniform(-5, 5):.1f} {r:.1f} 0 {r * 2.2:.1f}" fill="none" stroke="{c}" stroke-width=".5" opacity=".7"/><ellipse cx="{x}" cy="{y}" rx="{r}" ry="{r * 1.2:.1f}" fill="{c}"/><path d="M{x} {y + r * 1.15:.1f}l-1.6 2.6h3.2z" fill="{c}"/><ellipse cx="{x - r * .35:.1f}" cy="{y - r * .5:.1f}" rx="{r * .16:.1f}" ry="{r * .32:.1f}" fill="#fff" opacity=".5" transform="rotate(25 {x - r * .35:.1f} {y - r * .5:.1f})"/>')
    elif tur in ('isin', 'ışın'):
        for i in range(0, 36, 2):
            a, b = math.radians(i * 10 - 5), math.radians(i * 10 + 5)
            s.append(f'<path d="M105 120L{105 + 330 * math.cos(a):.1f} {120 + 330 * math.sin(a):.1f}L{105 + 330 * math.cos(b):.1f} {120 + 330 * math.sin(b):.1f}Z" fill="{renk[0]}" opacity=".16"/>')
    elif tur in ('cerceve', 'çerçeve'):
        c, d = renk[0], renk[1 % len(renk)]
        s.append(f'<rect x="9" y="9" width="192" height="279" fill="none" stroke="{c}" stroke-width="1.3"/><rect x="12.5" y="12.5" width="185" height="272" fill="none" stroke="{d}" stroke-width=".45"/>')
        for x, y, i, j in ((9, 9, 1, 1), (201, 9, -1, 1), (9, 288, 1, -1), (201, 288, -1, -1)):
            s.append(f'<path d="M{x} {y + 22 * j}Q{x + 4 * i} {y + 4 * j} {x + 22 * i} {y}M{x} {y + 15 * j}Q{x + 13 * i} {y + 13 * j} {x + 15 * i} {y}" fill="none" stroke="{c}" stroke-width=".9"/><path d="{yildiz(x + 8 * i, y + 8 * j, 2.4, 4, .35)}" fill="{d}"/>')
    elif tur in ('nokta', 'geometrik'):
        for x, y, r, o in ((205, 8, 46, 1), (176, 40, 13, .85), (4, 292, 40, 1), (38, 262, 10, .85), (196, 250, 7, .7), (14, 46, 6, .7)):
            s.append(f'<circle cx="{x}" cy="{y}" r="{r}" fill="{R()}" opacity="{o}"/>')
        for i in range(5):
            for j in range(5):
                s.append(f'<circle cx="{12 + i * 5}" cy="{14 + j * 5}" r=".8" fill="{renk[0]}"/><circle cx="{178 + i * 5}" cy="{268 + j * 5}" r=".8" fill="{renk[0]}"/>')
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 210 297" preserveAspectRatio="none">{"".join(s)}</svg>'


def sus_yaz(m):
    a = m[1]
    r = RENK.findall(ozn(a, 'renkler')) or ['#e07a3f', '#2f5d8a', '#c9a227', '#5a9367']
    s = sus(ozn(a, 'tur').lower(), r, random.Random(KIMLIK['baslik']))
    return f'<img class="mh-sus" src="{veri_uri(s)}">'


def yuzler():
    o = []
    for ad, on in AILE.items():
        for f in sorted(glob.glob(f'/fontlar/{on}_*.ttf')):
            k = re.search(r'_(\d+)', f)[1]
            o.append(f'@font-face{{font-family:"{ad}";font-weight:{k};font-style:{"italic" if "Italic" in f else "normal"};src:url(file://{f})}}')
    return ''.join(o)


t = open('/is/belge.html', encoding='utf-8').read()
# Kod içindeki <iostream>, vector<int> gibi parçalar etiket sanılıp kaybolmasın
def kod_koru(m):
    ic = re.sub(r'<(?!/?(?:span|b|i|em|strong|br|code|mark|u|small|sub|sup)\b[^<>\n]*>)', '&lt;', m[3], flags=re.I)
    return f'<{m[1]}{m[2]}>{ic}</{m[1]}>'


t = re.sub(r'(#include\s*)<([\w./+-]+)>', r'\1&lt;\2&gt;', t)
t = re.sub(r'<(pre|code)\b([^>]*)>([\s\S]*?)</\1>', kod_koru, t, flags=re.I)
# Modelin sık yaptığı küçük hatalar: kapanmayan <style>, yazı tipinde olmayan emoji
t = re.sub(r'(<style[^>]*>(?:(?!</style>)[\s\S])*?)(?=</head>|<body|<style)', lambda m: m[1] + '</style>', t, flags=re.I)
t = re.sub('[\U0001F000-\U0001FAFF\u2300-\u23FF\u2600-\u27BF\uFE0F\u200D\u2B00-\u2BFF]', '', t)
if not re.search(r'<body', t, re.I):
    m = re.search(r'</head>|</style>(?![\s\S]*</style>)', t, re.I)
    i = m.end() if m else 0
    t = t[:i] + '<body>' + re.sub(r'</?(html|head)[^>]*>', '', t[i:], flags=re.I) + '</body>'
tam = bool(re.search(r'<body[^>]*\bclass\s*=\s*["\'][^"\']*\btam\b', t, re.I))
AFIS = r'\b(afiş|davetiye|sertifika|başarı belgesi|katılım belgesi|teşekkür belgesi|takdir belgesi|tebrik|menü|poster|şenli)'
if not tam and (re.search(r'<sus\b', t, re.I) or re.search(AFIS, KIMLIK['baslik'].replace('İ', 'i').replace('I', 'ı').lower())):
    tam = True
    t = re.sub(r'(<body[^>]*>)([\s\S]*?)(</body>|$)', lambda m: m[1] + ('' if re.search(r'class\s*=\s*["\'][^"\']*\bsayfa\b', m[2]) else '<div class="sayfa mh-oto">') + m[2] + ('' if re.search(r'class\s*=\s*["\'][^"\']*\bsayfa\b', m[2]) else '</div>') + m[3], t, count=1, flags=re.I)
if not tam:
    t = re.sub(r'(min-)?height\s*:\s*(29[0-9]mm|100vh|1123px)', r'height:auto', t, flags=re.I)
t = re.sub(r'<(script|iframe|object|embed|link|base|meta)\b[^>]*>(?:[\s\S]*?</\1>)?', '', t, flags=re.I)
t = re.sub(r'@page[^{]*\{(?:[^{}]|\{[^{}]*\})*\}|@import[^;]*;', '', t)
t = re.sub(r'<grafik\b([^>]*?)/?>(\s*</grafik>)?', grafik, t, flags=re.I)
sus_var = re.search(r'<sus\b([^>]*?)/?>', t, re.I)
t = re.sub(r'<sus\b[^>]*?/?>|</sus>', '', t, flags=re.I)
if sus_var and tam:
    t = re.sub(r'(<body[^>]*>)', lambda m: m[1] + sus_yaz(sus_var), t, count=1, flags=re.I)

# Belgede body'ye (ya da .sayfa'ya) verilen zemin bütün sayfayı kaplasın: kenar boşluğu beyaz kalmaz
ZEMIN, KOYU = '', False
if not tam:
    for m in re.finditer(r'(?:^|[}\s,>])(?:html|body|\.sayfa)\s*(?:,[^{]*)?\{([^}]*)\}|<body[^>]*style\s*=\s*"([^"]*)"', t, re.I):
        z = re.search(r'background(?:-color|-image)?\s*:\s*((?:#[0-9a-f]{3,8}|rgba?\([\d.,\s%]+\)|(?:linear|radial)-gradient\((?:[^()]|\([^()]*\))*\)|black|navy))', m[1] or m[2] or '', re.I)
        if z:
            ZEMIN = z[1]
    k = [c if len(c) == 6 else ''.join(x * 2 for x in c[:3]) for c in re.findall(r'#([0-9a-f]{6}|[0-9a-f]{3})\b', ZEMIN, re.I)]
    KOYU = ZEMIN.lower() in ('black', 'navy') or bool(k) and sum(int(c[0:2], 16) * .3 + int(c[2:4], 16) * .59 + int(c[4:6], 16) * .11 for c in k) / len(k) < 110

alt = H.escape(KIMLIK['model'] + ' ile oluşturuldu, bilgileri doğrulayın · ' + KIMLIK['tarih']).replace('"', '').replace('\\', '')


def stil(k):
    if tam:
        sayfa = f'''@page{{size:{210 * k}mm {297 * k}mm;margin:0}}
html,body{{margin:0!important;padding:0!important;max-width:none!important}}
body{{position:relative;width:{210 * k}mm!important;height:{297 * k - .1:.1f}mm!important;overflow:hidden}}
body>.sayfa{{position:relative;box-sizing:border-box!important;width:{210 * k}mm!important;height:{297 * k - .1:.1f}mm!important;min-height:0!important;margin:0!important;border-radius:0!important;box-shadow:none!important}}
.mh-sus{{position:absolute;left:0;top:0;width:{210 * k}mm;height:{297 * k - .1:.1f}mm;max-width:none!important;z-index:1}}
body>.sayfa>*{{z-index:2;flex-shrink:0!important}}'''
    else:
        sayfa = f'''@page{{size:{210 * k}mm {297 * k}mm;margin:18mm 18mm 20mm;{'background:' + ZEMIN + ';' if ZEMIN else ''}
@bottom-left{{content:"{alt}";font:400 7.5pt Barlow;color:{'#b5b5b5' if KOYU else '#8a8a8a'}}}@bottom-right{{content:counter(page) " / " counter(pages);font:400 7.5pt Barlow;color:{'#b5b5b5' if KOYU else '#8a8a8a'}}}}}
html,body{{background:none!important}}
body,body>.sayfa{{width:auto!important;height:auto!important;min-height:0!important;max-width:none!important;margin:0!important;padding:0!important;box-shadow:none!important;border:0!important}}
body>.sayfa{{background:none!important}}'''
    return yuzler() + sayfa + '''
*{box-sizing:border-box}
img,svg,table{max-width:100%}
p,li,td,th,h1,h2,h3,div{overflow-wrap:break-word}
h1,h2,h3{break-after:avoid}tr,.kutu,.imza{break-inside:avoid}
.mh-grafik{break-inside:avoid;margin:5mm 0}.mh-gb{font-weight:600;margin-bottom:2mm}.mh-grafik img{display:block;width:100%;max-width:152mm;margin:0 auto}'''


TABAN = 'body{font-family:Barlow;font-size:11pt;line-height:1.5;color:#222}table{border-collapse:collapse;width:100%}'
if tam:
    TABAN += '.sayfa{display:flex;flex-direction:column;justify-content:center;padding:34mm 28mm}.mh-oto{text-align:center;font-size:15pt}'


def metin_kutulari(kutu):
    if type(kutu).__name__ == 'MarginBox':  # alt bilgi ve sayfa numarası içerik sayılmaz
        return
    if type(kutu).__name__ == 'TextBox' and kutu.text.strip():
        yield kutu
    for c in getattr(kutu, 'children', ()) or ():
        yield from metin_kutulari(getattr(c, '_box', c))


def rgb(c):
    try:
        if isinstance(c, str):
            return None
        x = c.to('srgb') if hasattr(c, 'to') else c
        a = getattr(x, 'alpha', None)
        return (*[min(1, max(0, float(v or 0))) for v in tuple(x)[:3]], float(1 if a is None else a))
    except Exception:
        return None


def isik(c):
    f = lambda v: v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4
    return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2])


def okunur(kutu, zemin):
    """Zeminiyle aynı renkte kalan yazıyı (mavi üstüne mavi) beyaz ya da koyu yapar."""
    kutu = getattr(kutu, '_box', kutu)
    st = getattr(kutu, 'style', None)
    if st is None:
        return
    if type(kutu).__name__ != 'TextBox':
        c = rgb(st['background_color'])
        if c and c[3] > .02:
            zemin = tuple(c[i] * c[3] + zemin[i] * (1 - c[3]) for i in range(3))
        for ad, v in st['background_image'] or ():
            if 'gradient' in str(ad) and getattr(v, 'colors', None):
                k = [x for x in map(rgb, v.colors) if x and x[3] > .5]
                if k:
                    zemin = tuple(sum(x[i] for x in k) / len(k) for i in range(3))
    elif kutu.text.strip():
        c = rgb(st['color'])
        if c:
            a, b = sorted((isik(c), isik(zemin)))
            if (b + .05) / (a + .05) < 1.7:
                yeni = st.copy()
                yeni['color'] = BEYAZ if isik(zemin) < .35 else SIYAH
                kutu.style = yeni
        return
    for c in getattr(kutu, 'children', ()) or ():
        okunur(c, zemin)


from tinycss2.color5 import parse_color
BEYAZ, SIYAH = parse_color('#ffffff'), parse_color('#1d1d1f')


def diz(k):
    fc = FontConfiguration()
    d = HTML(string=t, url_fetcher=Yerel()).render(font_config=fc, stylesheets=[CSS(string=stil(k), font_config=fc, url_fetcher=Yerel())])
    tasma, son = 0, 0
    for p in d.pages:
        b = p._page_box
        son = 0
        for x in metin_kutulari(b):
            sag, dip = x.position_x + x.width - p.width, x.position_y + x.height
            tasma = max(tasma, sag, -x.position_x, (dip - p.height + 48) if tam else 0, (48 - x.position_y) if tam else 0)
            if x.position_y < p.height - 70:
                son = max(son, dip / p.height)
    return d, tasma, son


t = re.sub(r'<head[^>]*>', lambda m: m[0] + f'<style>{TABAN}</style>', t, count=1, flags=re.I) if re.search(r'<head', t, re.I) else f'<style>{TABAN}</style>' + t
# Sığmıyorsa sayfa büyütülüp basarken A4'e küçültülür: metin kesilmez, oran bozulmaz
for k in (1, 1.12, 1.28, 1.5):
    d, tasma, son = diz(k)
    if tasma <= 3 and (len(d.pages) == 1 if tam else not (len(d.pages) == 2 and son < .45 and k < 1.12)):
        break
if not tam and k > 1 and tasma <= 3 and len(d.pages) > 1 and k == 1.12:
    d1, t1, _ = diz(1)
    if t1 <= 3 and len(d1.pages) == len(d.pages):
        d, k = d1, 1
if not any(True for p in d.pages for _ in metin_kutulari(p._page_box)):
    raise SystemExit('bos')
if len(d.pages) > 30:
    raise SystemExit('cok uzun')
ilk_zemin = rgb(parse_color((RENK.findall(ZEMIN) or ['#ffffff'])[0])) if ZEMIN else (1, 1, 1)
for p in d.pages:
    try:
        okunur(p._page_box, ilk_zemin[:3])
    except Exception as e:  # renk düzeltmesi belgeyi engellemesin
        print('renk', type(e).__name__)
d.metadata.title = KIMLIK['baslik']
d.metadata.generator = 'Mihenk'
d.write_pdf('/is/cikti.pdf', zoom=1 / k)
print(json.dumps({'sayfa': len(d.pages), 'olcek': k, 'tasma': round(tasma), 'tam': tam}))
