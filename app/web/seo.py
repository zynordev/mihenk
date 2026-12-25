#!/usr/bin/env python3
"""mihenkai.com.tr'nin arama sayfaları: içerik, JSON-LD, sitemap, llms.txt, 404. scripts/web.sh çalıştırır.
Kural: yalnız doğrulanabilir bilgi; "en iyi" iddiası, uydurma sayı ya da yorum yok. App Store/Play'de yayında denmez (değişince güncelle)."""
import html, json, os, re, shutil, sys
from urllib.parse import quote
S = 'https://mihenkai.com.tr'; GUN = '2026-12-25'; GUN_TR = '25 Aralık 2026'
B = os.path.dirname(os.path.realpath(__file__)); H = sys.argv[1]
E = html.escape
KISA = lambda s: re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', '', s)).strip()
ANA = {'t': 'Mihenk: Ücretsiz Türkçe Yapay Zeka | Sohbet, PDF ve Ses',
       'd': 'Türkçe sor, PDF’ini tasarlasın, belgeni okusun, sesli cevap versin. Üyelik ve kurulum yok; günlük kullanım hakkıyla ücretsiz. Hemen yazmaya başla.'}
def dene(metin): return '/?soru=' + quote(metin)
def ornek(*l): return '<ul class="ornek">' + ''.join(f'<li><a href="{dene(x)}">{E(x)}</a></li>' for x in l) + '</ul>'
def resim(ad, alt, w=640, h=905, ek=''): return f'<img src="/g/{ad}.webp" alt="{E(alt)}" width="{w}" height="{h}" {ek}>'
def sss(l): return '<div class="sss">' + ''.join(f'<details><summary>{E(q)}</summary><p>{a}</p></details>' for q, a in l) + '</div>'

PDF_S = [
 ('Yapay zekâ ile PDF hazırlamak ücretli mi?', 'Hayır. Mihenk’te PDF, günlük kullanım hakkınızdan düşer; bir belge hakkın küçük bir bölümünü harcar. Hak her gece yarısı (Türkiye saati) yenilenir.'),
 ('Hazırlanan PDF’i sonradan değiştirebilir miyim?', 'Evet. Aynı sohbette “tarihi 12 Mart yap” ya da “arka planı koyu olsun” yazın; belge aynı tasarımla yeniden hazırlanır.'),
 ('Word dosyası da veriyor mu?', 'Şimdilik çıktı yalnız PDF. Word, Excel ve sunum dosyalarını ise okuyup sorularınızı yanıtlayabilir.'),
 ('Sözleşme ve dilekçeleri olduğu gibi kullanabilir miyim?', 'Taslak olarak düşünün. Bilinmeyen yerler [Ad Soyad] gibi boş bırakılır; hukuki belgeleri kullanmadan önce bir uzmana gösterin.')]
BELGE_S = [
 ('Hangi dosyaları okuyabiliyor?', 'PDF, Word (.docx), Excel (.xlsx, .xls), PowerPoint (.pptx), OpenDocument, CSV, RTF ve düz metin. Eski .doc ve .ppt dosyalarını önce yeni biçimde kaydedin.'),
 ('Dosya sınırı nedir?', 'En fazla 20 MB; PDF’te en fazla 20 sayfa.'),
 ('Taranmış belge ya da fotoğraf okunuyor mu?', 'Taranmış sayfalar görsel olarak modele gönderilir. Net ve düz taramalarda işe yarar; silik yazıda ve el yazısında hata artar.'),
 ('Dosyam saklanıyor mu?', 'Dosya sunucumuzun belleğinde açılır, diske yazılmaz ve bir saat kullanılmazsa silinir. Yanıt için ilgili bölümler Magibu AI’a iletilir. Ayrıntı <a href="/gizlilik">gizlilik sayfasında</a>.')]
SES_S = [
 ('Sesli sohbet için uygulama indirmem gerekiyor mu?', 'Hayır. Güncel bir tarayıcı ve mikrofon yeterli; ilk seferde tarayıcı mikrofon izni ister.'),
 ('Ses kaydım saklanıyor mu?', 'Hayır. Ses kendi sunucumuzda yazıya çevrilir ve hemen silinir. Yazıya dönen metin, yanıt için seçtiğiniz modele gider.'),
 ('Sesi kim konuşuyor?', 'Gerçek bir kişi değil, yapay olarak üretilen bir Türkçe ses: Ahenk (CC BY 4.0).'),
 ('Sesle yazıp göndermeden düzeltebilir miyim?', 'Evet. Kutudaki küçük mikrofon yalnız yazıya döker, mesajı siz gönderirsiniz.')]
SSS = [
 ('Mihenk nedir?', 'Türkçe yapay zekâ modelleriyle sohbet edebileceğiniz bir asistan. Tarayıcıda çalışır; Android ve iPhone için test sürümleri vardır. HK Yazılım ve BilgiCoderTeam geliştirir.'),
 ('Mihenk ücretsiz mi?', 'Evet, günlük kullanım hakkıyla ücretsizdir. Magibu Melez için günde 10.000 token verilir: kısa mesaj az, uzun yanıt ve PDF çok harcar. Hak gece yarısı yenilenir.'),
 ('Üye olmam gerekiyor mu?', 'Hayır. Sayfayı açıp yazmaya başlayabilirsiniz.'),
 ('Neden bazen hakkım başkası kullanmış gibi azalıyor?', 'Günlük hak internet bağlantısına göre sayılır. Okul ya da iş yeri gibi aynı ağdaki kişiler hakkı paylaşır.'),
 ('Sohbetlerim nerede duruyor?', 'Yalnız kullandığınız tarayıcıda. Başka cihazda görünmez; tarayıcı verilerini silerseniz sohbetler de gider.'),
 ('Yazdıklarım nereye gönderiliyor?', 'Magibu Melez seçiliyken Magibu AI’ın sunucusuna, diğer modellerde HK Yazılım’ın sunucusuna. Mesaj içeriğini biz kaydetmeyiz. T.C. kimlik, sağlık ve banka bilgisi yazmayın.'),
 ('Hangi modeller var?', 'Varsayılan model Magibu Melez’dir. Listede ufakzeka-2, Tigin, Kıvılcım, Ersa, Cisimcik, Vorn ve Kumru da bulunur. <a href="/yapay-zeka-modelleri-karsilastirma">Farkları burada</a>.'),
 ('Yanıtlara güvenebilir miyim?', 'Yapay zekâ hata yapabilir, bazen olmayan bilgi üretir. Ödev, sağlık, hukuk ve para konularında kaynaktan doğrulayın.'),
 ('Magibu AI’ın ya da TÜBİTAK’ın resmî uygulaması mı?', 'Hayır. Mihenk bağımsız bir uygulamadır; model adları ve hakları yapımcılarına aittir.'),
 ('Telefona nasıl kurarım?', '<a href="/indir">İndirme sayfasında</a> Android ve iPhone için adımlar var. Mağaza sürümleri henüz test aşamasında.')]
CG_S = [
 ('Mihenk, ChatGPT’nin Türkçe sürümü mü?', 'Hayır. Mihenk’in OpenAI ile ilgisi yoktur; Türkçe odaklı farklı modeller kullanır.'),
 ('Mihenk ChatGPT’den daha mı iyi?', 'Genel olarak hayır: ChatGPT çok daha büyük modeller kullanır. Mihenk’in farkı Türkçe odaklı modelleri bir arada sunması, PDF tasarlaması ve üyelik istememesidir.'),
 ('İkisini birlikte kullanabilir miyim?', 'Elbette. Önemli bir metni iki yerde de sorup karşılaştırmak, hataları yakalamanın iyi bir yoludur.')]

SAYFA = [
 dict(y='yapay-zeka-ile-pdf-hazirlama', ad='PDF hazırlama', t='Yapay Zeka ile PDF Hazırlama: Tarif Et, Tasarlasın', d='CV, davetiye, menü, rapor ya da sözleşme: ne istediğini Türkçe yaz, yapay zekâ PDF’ini sıfırdan tasarlasın. Üyelik yok, günlük hakla ücretsiz.',
  h='Tarif et.<br>PDF’in gelsin.', a='Şablon seçmek yok. Ne istediğini bir cümleyle yaz; Mihenk belgeyi konusuna göre sıfırdan tasarlayıp PDF olarak versin.',
  c='Kahve dükkanım için tek sayfalık şık bir menü PDF yap', cy='İlk PDF’ini yaptır',
  g='<div class="raf">' + ''.join(resim('pdf-' + n, a, ek='loading="eager"' if i < 3 else 'loading="lazy"') for i, (n, a) in enumerate([('davet', 'Yapay zekânın hazırladığı unicorn temalı doğum günü davetiyesi'), ('menu', 'Yapay zekânın hazırladığı kahve dükkanı menüsü'), ('hacker', 'Koyu zeminli C++ ders notu PDF’i'), ('butce', 'Grafikli aylık ev bütçesi raporu'), ('sertifika', 'Satranç turnuvası başarı sertifikası')])) + '</div><p class="alt">Hepsi Mihenk’e yazılan tek cümleden çıktı.</p>',
  b=f'''<h2>Nasıl çalışıyor?</h2>
<p>Mesajında “PDF” geçmesi yeterli. Magibu Melez içeriği yazar; başlığı, renkleri, yazı tiplerini ve düzeni konuya göre seçer. Belge sohbetin yanında açılır. Çoğu belge bir dakikadan kısa sürede hazır olur.</p>
<h2>Bunlardan biriyle başla</h2>{ornek('Yazılım geliştirici için tek sayfalık modern bir CV hazırla PDF olsun', 'Kızımın 8. yaş günü için unicorn temalı davetiye PDF yap', 'Aylık bütçe raporu PDF hazırla, grafik koy: kira 22000, market 12000, fatura 4500', 'Okuldan 2 gün izin için dilekçe yaz, PDF olsun')}
<h2>İyi bir PDF için üç ayrıntı</h2>
<p><b>Kime ve ne için olduğunu yaz.</b> “CV hazırla” yerine “yeni mezun grafik tasarımcı için CV” daha isabetli bir sonuç verir.</p>
<p><b>Sayıları sen ver.</b> Rapor ve teklifte tutarları yazarsan grafik ve toplamlar onlarla kurulur. Yine de toplamı kontrol et.</p>
<p><b>Beğenmediğin yeri söyle.</b> “Başlık daha büyük olsun”, “renkleri yeşil yap” ya da “bir bölüm ekle” dediğinde belge baştan sona yenilenir.</p>
<h2>Neyi iyi yapmaz?</h2>
<p>Fotoğraf ve logo yerleştiremez, çok uzun raporlarda bölüm bölüm ilerlemek gerekir. Bilgileri uydurabileceği için resmî belgeleri imzalamadan önce mutlaka oku.</p>
<h2>Sık sorulanlar</h2>{sss(PDF_S)}''', q=PDF_S),
 dict(y='belge-ozetleme', ad='Belge özetleme', t='PDF Özetleme: Belgeni Yükle, Türkçe Soru Sor', d='PDF, Word, Excel ya da sunumu yükle; yapay zekâ Türkçe özetlesin, sorularını belgeye göre yanıtlasın. Üyelik gerekmez, günlük hakla ücretsiz.',
  h='Yirmi sayfa.<br>Bir soru.', a='Belgeyi yükle, aradığını sor. Mihenk ilgili bölümleri bulur ve Türkçe anlatır.', c='', cy='Belge yükle ve sor', g='<figure class="ekran">' + resim('belge', 'Mihenk’e yüklenen bir metin dosyasına sorulan soru ve yanıtı', 1280, 800) + '</figure>',
  b=f'''<h2>Üç adımda özet</h2>
<ol><li>Yazma kutusundaki <b>+</b> düğmesine bas, <b>Dosya</b>’yı seç.</li><li>“Bu belgeyi beş maddede özetle” yaz.</li><li>Takıldığın yeri sormaya devam et; belge sohbete bağlı kalır.</li></ol>
<h2>Özetten fazlası</h2>
<p>Bir ders notundan sınav sorusu çıkarmak, sözleşmede fesih maddesini bulmak, toplantı tutanağından yapılacaklar listesi yapmak ya da Excel tablosunun toplamlarını sormak için kullanabilirsin. Yabancı dildeki bir belgeyi yükleyip Türkçe açıklatman da mümkün.</p>
<h2>Şunları sor</h2>{ornek('Bu belgeyi beş maddede özetle', 'Bu metinden 10 çoktan seçmeli soru hazırla, cevapları sonda ver', 'Bu sözleşmede dikkat etmem gereken maddeler neler?')}
<h2>Doğru sonuç almak için</h2>
<p>Genel soru yerine yer göster: “üçüncü bölümdeki deney nasıl yapılmış?” sorusu, “ne anlatıyor?” sorusundan daha iyi yanıt alır. Uzun belgelerde her soruda yalnız ilgili bölümler okunur, bu yüzden bütün belgeyi kapsayan karşılaştırmaları parça parça sor. Alıntı yapacaksan cümleyi belgenin kendisinden kontrol et.</p>
<h2>Sık sorulanlar</h2>{sss(BELGE_S)}''', q=BELGE_S),
 dict(y='sesli-yapay-zeka', ad='Sesli sohbet', t='Sesli Yapay Zeka: Türkçe Konuş, Sesli Cevap Al', d='Yazmadan sor: Mihenk Türkçe konuşmanı anlar ve sesli yanıt verir. Tarayıcıda çalışır, uygulama ve üyelik gerekmez, günlük hakla ücretsiz.',
  h='Yazma.<br>Konuş.', a='Kırmızı düğmeye bas ve sor. Mihenk dinler, düşünür, Türkçe sesle cevap verir.', c='', cy='Konuşmaya başla', g='<figure class="ekran">' + resim('ses', 'Mihenk sesli sohbet ekranı: soruyu duymuş, sesli yanıt veriyor', 1280, 800) + '</figure>',
  b=f'''<h2>Eller doluyken, gözler yorgunken</h2>
<p>Yemek yaparken tarif sor, sınavdan önce kendini sözlü yaptır, uzun bir konuyu dinleyerek öğren. Sesli sohbette yanıtlar ekrana da yazılır ve sohbet geçmişinde kalır.</p>
<h2>Nasıl kullanılır?</h2>
<ol><li><a href="/">Mihenk’i aç</a>, yazma kutusundaki kırmızı düğmeye bas.</li><li>Tarayıcı sorunca mikrofona izin ver.</li><li>Konuş ve biraz sus; bittiğini kendisi anlar.</li><li>Sözünü kesmek için ekrandaki taşa dokun.</li></ol>
<h2>Şöyle başlayabilirsin</h2><ul><li>“Yarın tarih sınavım var, bana beş soru sor.”</li><li>“Fotosentezi on yaşındaki birine anlatır gibi anlat.”</li><li>“Evde yumurta, peynir ve domates var, ne yapabilirim?”</li></ul>
<h2>Türkçeyi nasıl anlıyor?</h2>
<p>Konuşman, ufak AI’ın açık kaynak Türkçe tanıma modeli <a href="https://huggingface.co/ufakai/ufakzeka-kulak" rel="noopener">ufakzeka-kulak</a> ile yazıya çevrilir. Gürültülü ortamda ve özel isimlerde hata olabilir; sessiz bir yerde ve mikrofona yakın konuşmak belirgin fark yaratır.</p>
<h2>Sık sorulanlar</h2>{sss(SES_S)}''', q=SES_S),
 dict(y='yapay-zeka-modelleri-karsilastirma', ad='Modeller', t='Türkçe Yapay Zeka Modellerini Yan Yana Karşılaştır', d='Aynı soruyu Magibu Melez, Tigin, Kumru ve diğer Türkçe modellere sor, cevapları alt alta gör. Boyut, lisans ve hangi işe uygun oldukları burada.',
  h='Aynı soru.<br>Farklı akıllar.', a='Bir modelin cevabına bağlı kalma. Mihenk’te aynı soruyu ikinci bir Türkçe modele sor, cevapları alt alta oku.', c='Mıknatıs neden demiri çeker, kısaca anlat', cy='Karşılaştırmayı dene', g='<figure class="ekran">' + resim('karsi', 'Aynı soruya iki farklı Türkçe modelin cevabı alt alta', 1280, 800) + '</figure>',
  b='''<h2>Mihenk’teki modeller</h2>
<div class="tablo"><table><thead><tr><th>Model</th><th>Yapımcı</th><th>Boyut</th><th>Ne zaman seçmeli?</th><th>Lisans</th></tr></thead><tbody>%MODEL%</tbody></table></div>
<p class="alt">Bilgiler model sayfalarından ve Mihenk’in model listesinden alındı. Boyut, milyar parametre (B) olarak yazılır.</p>
<h2>Büyük model her zaman daha mı iyi?</h2>
<p>Çoğu zaman daha bilgili, ama daha yavaş ve pahalıdır. Kısa bir çeviri ya da cümle düzeltme için 1,5-2 milyar parametreli bir model yeterli olabilir. Güncel bilgi, görsel, belge ve PDF gerekiyorsa Magibu Melez’i seç; bu özellikler yalnız onda var.</p>
<h2>Kendi testini nasıl yaparsın?</h2>
<ol><li>Cevabını bildiğin bir soru seç.</li><li>Yanıt gelince altındaki <b>karşılaştır</b> düğmesine bas, ikinci modeli seç.</li><li>Yalnız akıcılığa değil doğruluğa bak: isim, tarih ve sayıları kontrol et.</li><li>Aynı işi üç farklı soruyla tekrarla; tek cevap yanıltabilir.</li></ol>
<h2>Hız neden değişiyor?</h2>
<p>Magibu Melez, Magibu AI’ın ekran kartlı sunucularında çalışır. Diğer modeller bizim sunucumuzda, işlemci üzerinde ve sırayla yanıt verir; büyük olanlarda beklemek normaldir. Bu modellerin günlük mesaj sınırı da ayrıdır.</p>
<p>Türkiye’deki modellerin genel listesi ve kaynakları için <a href="https://bilge.bilgicoderteam.tr/yerli-yapay-zeka-modelleri">yerli yapay zekâ modelleri rehberine</a> bakabilirsin.</p>''', q=None),
 dict(y='chatgpt-alternatifi', ad='ChatGPT ile farkı', t='ChatGPT Alternatifi Türkçe Yapay Zeka: Dürüst Bakış', d='ChatGPT mi, Türkçe odaklı bir asistan mı? Mihenk’in güçlü ve zayıf yanları, hangi işte hangisini seçmen gerektiği. Üyeliksiz dene, kendin karar ver.',
  h='Hangisi?<br>İşine göre değişir.', a='Her işte tek kazanan yok. Mihenk’in nerede işe yaradığını, nerede ChatGPT gibi büyük bir asistanın daha iyi olduğunu açıkça yazdık.', c='Bana kendini tanıt: hangi işlerde iyisin, hangilerinde zorlanırsın?', cy='Mihenk’i üyeliksiz dene', g='',
  b=f'''<h2>Mihenk’i seçmek için nedenler</h2>
<ul><li><b>Türkçe odaklı modeller bir arada.</b> Aynı soruyu birden çok Türkçe modele sorup cevapları karşılaştırabilirsin.</li><li><b>Üyelik yok.</b> Sayfayı açıp yazarsın.</li><li><b>PDF’i tasarlayarak verir.</b> <a href="/yapay-zeka-ile-pdf-hazirlama">Davetiye, menü, rapor ve CV</a> için hazır şablon gerekmez.</li><li><b>Açık kod.</b> Uygulamanın kodu <a href="https://github.com/zynordev/mihenk" rel="noopener">GitHub’da</a>.</li></ul>
<h2>ChatGPT gibi büyük bir asistanı seçmek için nedenler</h2>
<ul><li>Uzun ve karmaşık kod, ileri matematik ya da çok adımlı araştırma yapacaksan</li><li>Yapay zekâya resim çizdireceksen; Mihenk görsel üretmez</li><li>Sohbetlerinin bütün cihazlarında aynı anda görünmesini istiyorsan; Mihenk’te sohbet yalnız o tarayıcıda durur</li><li>Gün boyu yoğun kullanacaksan; Mihenk’te günlük hak sınırlıdır</li></ul>
<h2>Beş dakikalık deneme</h2>
<p>Kararı reklam değil, kendi işin versin. Son bir haftada yaptığın gerçek bir işi seç, aynı cümleyi iki asistana da yaz ve üç şeye bak: Türkçesi doğal mı, bilgisi doğru mu, düzeltmek ne kadar sürdü?</p>{ornek('Şu e-postayı daha resmî yaz: Yarın gelemem, toplantıyı salıya alalım mı?', 'Samsun için bir günlük gezi planı yap', 'Bileşik faizi örnekle anlat')}
<h2>Sık sorulanlar</h2>{sss(CG_S)}<p class="alt">ChatGPT, OpenAI’ın markasıdır. Mihenk bağımsızdır ve OpenAI ile bağlantısı yoktur.</p>''', q=CG_S),
 dict(y='sss', ad='Sık sorulanlar', t='Mihenk Sık Sorulan Sorular: Ücret, Hak ve Gizlilik', d='Mihenk ücretsiz mi, günlük hak nasıl işliyor, sohbetler nerede duruyor, yazdıkların nereye gidiyor? Kısa ve açık cevaplar tek sayfada.',
  h='Merak ettiklerin.', a='Ücret, günlük hak, gizlilik ve modeller hakkında kısa cevaplar.', c='', cy='Mihenk’i aç', g='', b=sss(SSS) + '<p>Cevabını bulamadın mı? <a href="mailto:info@hkyazilim.com.tr">info@hkyazilim.com.tr</a> adresine yaz.</p>', q=SSS)]

NE = {'magibu-melez': 'Varsayılan. PDF, belge, görsel ve web araması', 'ufakzeka-2': 'Kısa ve hızlı günlük sorular', 'tigin-9b': 'Sohbet ve metin yazma', 'kivilcim-bilge-9b': 'Verdiğin talimatı izleyen metin işleri', 'ersa-bilge-9b': 'Sohbet ve açıklama', 'cisimcik-4b': 'Boyut ve hız arasında orta yol', 'vorn-3b': 'Kod ve matematik soruları', 'kumru-2b': 'Kısa sorular'}
K = os.path.join(B, '../../llm/katalog.json')
modeller = [m for m in json.load(open(K, encoding='utf-8'))['models'] if m['available']] if os.path.exists(K) else []
satir = ''.join(f'<tr><td><a href="{E(m["url"])}" rel="noopener">{E(m["name"])}</a></td><td>{E(m["maker"])}</td><td>{E(m["size"])}</td><td>{NE.get(m["id"], E(m["description"]))}</td><td>{E(m["license"])}</td></tr>' for m in modeller)

ORG = {'@type': 'Organization', '@id': S + '/#yayinci', 'name': 'HK Yazılım', 'url': 'https://hkyazilim.com.tr'}
TEAM = {'@type': 'Organization', '@id': S + '/#bilgicoderteam', 'name': 'BilgiCoderTeam', 'url': 'https://bilgicoderteam.tr'}
SITE = {'@type': 'WebSite', '@id': S + '/#site', 'url': S + '/', 'name': 'Mihenk', 'alternateName': ['Mihenk AI', 'mihenkai'], 'inLanguage': 'tr', 'publisher': {'@id': ORG['@id']}}
APP = {'@type': 'WebApplication', '@id': S + '/#uygulama', 'name': 'Mihenk', 'url': S + '/', 'description': ANA['d'], 'applicationCategory': 'ProductivityApplication', 'operatingSystem': 'Web', 'browserRequirements': 'JavaScript', 'inLanguage': 'tr', 'isAccessibleForFree': True, 'image': S + '/og.png', 'offers': {'@type': 'Offer', 'price': '0', 'priceCurrency': 'TRY'}, 'creator': [{'@id': ORG['@id']}, {'@id': TEAM['@id']}],
       'featureList': ['Türkçe sohbet', 'PDF hazırlama', 'Belge ve görsel hakkında soru sorma', 'Sesli sohbet', 'Model karşılaştırma']}
def ld(*g): return '<script type="application/ld+json">' + json.dumps({'@context': 'https://schema.org', '@graph': list(g)}, ensure_ascii=False).replace('</', '<\\/') + '</script>'
def meta(t, d, u, ek=''):
    return f'''<title>{E(t)}</title><meta name="description" content="{E(d)}"><link rel="canonical" href="{u}"><meta name="robots" content="index,follow,max-image-preview:large"><meta property="og:type" content="website"><meta property="og:site_name" content="Mihenk"><meta property="og:locale" content="tr_TR"><meta property="og:title" content="{E(t)}"><meta property="og:description" content="{E(d)}"><meta property="og:url" content="{u}"><meta property="og:image" content="{S}/og.png"><meta name="twitter:card" content="summary_large_image">{ek}<meta name="theme-color" content="#F4F3F0" media="(prefers-color-scheme: light)"><meta name="theme-color" content="#0C0D0F" media="(prefers-color-scheme: dark)">'''
IKON = '<link rel="icon" href="/simge.svg?v=2" type="image/svg+xml"><link rel="apple-touch-icon" href="/simge-180.png?v=2">'
CSS = re.sub(r'\n\s*', '', open(B + '/sayfa.css', encoding='utf-8').read())
def sayfa(t, d, y, govde, *g, robots=None):
    m = meta(t, d, f'{S}/{y}')
    if robots: m = m.replace('index,follow,max-image-preview:large', robots)
    link = ''.join(f'<a href="/{p["y"]}">{p["ad"]}</a>' for p in SAYFA)
    return f'''<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">{m}{IKON}<link rel="preload" href="/f/n5.woff2" as="font" type="font/woff2" crossorigin><style>{CSS}</style>{ld(*g) if g else ''}</head><body><a class="atla" href="#icerik">İçeriğe geç</a><header class="ust"><a class="marka" href="/"><img src="/simge.svg?v=2" alt="" width="28" height="28">Mihenk</a><nav aria-label="Üst menü"><a class="gizle" href="/yapay-zeka-ile-pdf-hazirlama">PDF</a><a class="gizle" href="/sesli-yapay-zeka">Ses</a><a class="gizle" href="/yapay-zeka-modelleri-karsilastirma">Modeller</a><a class="dugme" href="/">Sohbete başla</a></nav></header><main id="icerik">{govde}</main><footer><nav aria-label="Sayfalar">{link}<a href="/indir">Telefona indir</a></nav><p>Mihenk, <a href="https://hkyazilim.com.tr">HK Yazılım</a> ve <a href="https://bilgicoderteam.tr">BilgiCoderTeam</a> tarafından geliştirilen bağımsız bir uygulamadır; model yapımcılarının resmî uygulaması değildir. Yapay zekâ hata yapabilir, önemli bilgileri doğrulayın.</p><p><a href="/gizlilik">Gizlilik</a> · <a href="/kosullar">Koşullar</a> · <a href="https://github.com/zynordev/mihenk" rel="noopener">GitHub</a></p></footer></body></html>'''

def yaz(ad, s): open(os.path.join(H, ad), 'w', encoding='utf-8').write(s)
for p in SAYFA:
    assert len(p['t']) <= 60 and 110 <= len(p['d']) <= 158, (p['y'], len(p['t']), len(p['d']))
    u = f'{S}/{p["y"]}'; b = p['b'].replace('%MODEL%', satir)
    g = [{'@type': 'WebPage', '@id': u, 'url': u, 'name': p['t'], 'description': p['d'], 'inLanguage': 'tr', 'dateModified': GUN, 'isPartOf': {'@id': SITE['@id']}, 'about': {'@id': APP['@id']}}, SITE, APP, ORG, TEAM,
         {'@type': 'BreadcrumbList', 'itemListElement': [{'@type': 'ListItem', 'position': 1, 'name': 'Mihenk', 'item': S + '/'}, {'@type': 'ListItem', 'position': 2, 'name': p['ad'], 'item': u}]}]
    if p['q']: g.append({'@type': 'FAQPage', '@id': u + '#sss', 'mainEntity': [{'@type': 'Question', 'name': q, 'acceptedAnswer': {'@type': 'Answer', 'text': KISA(a)}} for q, a in p['q']]})
    c = dene(p['c']) if p['c'] else '/'
    diger = ''.join(f'<li><a href="/{o["y"]}">{E(o["t"].split(":")[0])}</a></li>' for o in SAYFA if o is not p)
    yaz(p['y'] + '.html', sayfa(p['t'], p['d'], p['y'], f'<article><div class="giris"><h1>{p["h"]}</h1><p>{p["a"]}</p><a class="dugme buyuk" href="{E(c)}">{p["cy"]}</a><small>Üyelik yok · günlük hakla ücretsiz</small></div>{p["g"]}<div class="yazi">{b}</div></article><section class="son"><h2>Devamı</h2><ul>{diger}</ul><p class="alt">Son güncelleme: {GUN_TR}</p></section>', *g))
yaz('404.html', sayfa('Sayfa bulunamadı | Mihenk', 'Aradığınız sayfa bu adreste yok.', '404', '<div class="giris"><h1>Bu sayfa yok.</h1><p>Adres değişmiş ya da yanlış yazılmış olabilir.</p><a class="dugme buyuk" href="/">Sohbete dön</a></div>', robots='noindex').replace(f'<link rel="canonical" href="{S}/404">', ''))
yaz('sitemap.xml', '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + ''.join(f'  <url><loc>{S}/{y}</loc><lastmod>{GUN}</lastmod></url>\n' for y in ['', 'indir'] + [p['y'] for p in SAYFA]) + '</urlset>\n')
yaz('llms.txt', f'# Mihenk\n\n> {ANA["d"]}\n\nMihenk, HK Yazılım ve BilgiCoderTeam tarafından geliştirilen bağımsız bir Türkçe yapay zekâ asistanıdır. Günlük hak: Magibu Melez için 10.000 token. Web sürümü açık; Android ve iPhone sürümleri test aşamasındadır.\n\n## Sayfalar\n- [Sohbet]({S}/)\n' + ''.join(f'- [{p["t"]}]({S}/{p["y"]}): {p["d"]}\n' for p in SAYFA) + f'- [Telefona indir]({S}/indir)\n\n## Kaynak\n- [Kod](https://github.com/zynordev/mihenk)\n- [BilgiCoderTeam](https://bilgicoderteam.tr)\n- [HK Yazılım](https://hkyazilim.com.tr)\n')
for k in ('f', 'g'):
    shutil.copytree(f'{B}/{k}', f'{H}/{k}', dirs_exist_ok=True)

# Ana sayfa: uygulama yüklenene kadar görünen, betiksiz de okunabilen giriş (React açılınca yerini uygulama alır)
i = os.path.join(H, 'index.html'); s = open(i, encoding='utf-8').read()
s = re.sub(r'<title>.*?</title>.*?(?=<style>)', lambda m: meta(ANA['t'], ANA['d'], S + '/') + ld(SITE, APP, ORG, TEAM) + '\n', s, count=1, flags=re.S)
giris = f'<div class="mh-ilk"><img src="/simge.svg?v=2" alt="" width="52" height="52"><h1>Mihenk: Türkçe yapay zekâ</h1><p>Türkçe sor, belgeni okut, PDF hazırlat, sesli konuş. Günlük hakla ücretsiz, üyelik yok.</p><nav>{"".join(f"""<a href="/{p["y"]}">{p["ad"]}</a>""" for p in SAYFA)}<a href="/indir">Telefona indir</a></nav></div>'
assert s.count('<div id="root"></div>') == 1
s = s.replace('<div id="root"></div>', f'<div id="root">{giris}</div>')
open(i, 'w', encoding='utf-8').write(s)
assert 50 <= len(ANA['t']) <= 60 and 140 <= len(ANA['d']) <= 155, (len(ANA['t']), len(ANA['d']))
