#!/usr/bin/env python3
"""plan/fiyatlar.json içindeki malzeme fiyatlarını marketfiyati.org.tr (TÜBİTAK "Market Fiyatı")
üzerinden günceller. A101, BİM, ŞOK, Migros, CarrefourSA, Hakmar, Tarım Kredi fiyatlarını ayrı ayrı yazar.

Kullanım:  python3 araclar/fiyat_guncelle.py            (Ankara merkez)
           python3 araclar/fiyat_guncelle.py 41.01 28.98 (istediğin konumun enlem/boylamı)

Her malzeme için her marketteki EN UCUZ uygun ürünün birim fiyatı alınır (organik, aromalı, hazır vb. elenir).
Varsayılan fiyat = A101, BİM ve ŞOK fiyatlarının ortancası (yoksa bütün marketlerin ortancası).
Bulunamayan malzemenin fiyatı değiştirilmez.
"""
import json, os, statistics, sys, time, urllib.request
from datetime import date

KOK = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DOSYA = os.path.join(KOK, 'plan', 'fiyatlar.json')
LAT, LON = (float(sys.argv[1]), float(sys.argv[2])) if len(sys.argv) > 2 else (39.9334, 32.8597)
UCUZ_ZINCIR = ('a101', 'bim', 'sok')

def ara(kw, size=60):
    req = urllib.request.Request('https://api.marketfiyati.org.tr/api/v2/search',
        data=json.dumps({'keywords': kw, 'pages': 0, 'size': size, 'latitude': LAT, 'longitude': LON, 'distance': 10}).encode(),
        headers={'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0 (Yemek-Tarifleri fiyat guncelleme)'})
    return json.load(urllib.request.urlopen(req, timeout=30))

TR = str.maketrans('İIÇĞÖŞÜ', 'iıçğöşü')
kucuk = lambda s: s.translate(TR).lower()
GENEL_HARIC = ['organik', 'cips', 'çikolata', 'aromalı', 'bebek', 'baby', 'hipp', 'bebelac', 'sos', 'püre', 'içecek', 'maske',
               'şampuan', 'krem ', 'draje', 'bar ', 'gofret', 'bisküvi', 'kek', 'kraker', 'şekerleme', 'dondurma', 'mama',
               'ice tea', 'suyu', 'nektar', 'smoothie', 'vegan', 'glutensiz', 'proteinli', 'laktozsuz', 'light', 'çubuk']

# id: (aramalar, sitedeki birim, zorunlu kelimeler, hariç kelimeler, ürün adında en fazla kelime, adet→kg çevirme)
#   adet→kg: market "adet" satıyor ama biz kg ile hesaplıyoruz (ör. 1 marul ≈ 0,6 kg)
S = {
 'kiyma': (['dana kıyma'], 'Kg', ['kıyma'], ['kuzu', 'yağsız', 'köfte'], 9, None),
 'tavuk_gogus': (['tavuk göğüs', 'piliç göğüs'], 'Kg', ['göğüs'], ['şiş', 'şnitzel', 'pane', 'füme', 'dilim', 'jambon', 'sosis', 'marine', 'kanat', 'but '], 8, None),
 'tavuk_but': (['tavuk but', 'piliç but'], 'Kg', ['but'], ['pirzola', 'şiş', 'marine', 'pane', 'kemiksiz', 'fileto', 'döner'], 7, None),
 'tavuk_kanat': (['tavuk kanat', 'piliç kanat'], 'Kg', ['kanat'], ['marine', 'soslu', 'pane', 'acılı'], 7, None),
 'balik': (['hamsi', 'istavrit'], 'Kg', [], ['zeytinli', 'sarma', 'konserve', 'marine', 'füme', 'kızarmış'], 6, None),
 'yumurta': (['yumurta 30', 'l yumurta', 'yumurta'], 'Adet', ['yumurta'], ['köy', 'gezen', 'omega', 'bıldırcın', 'sürpriz', 'bio'], 7, None),
 'sut': (['süt 1 lt', 'tam yağlı süt'], 'Lt', ['süt'], ['yağsız', '%0.5', 'az yağlı', 'yarım yağlı', 'kakaolu', 'çilekli', 'muzlu', 'keçi', 'badem', 'yulaf', 'hindistan', 'protein', 'barista', 'çocuk', 'ayran', 'pirinç'], 7, None),
 'yogurt': (['yoğurt', 'tam yağlı yoğurt'], 'Kg', ['yoğurt'], ['meyveli', 'süzme', 'yağsız', 'az yağlı', 'yarım yağlı', 'çırpılmış', 'probiyotik', 'keçi', 'koyun', 'ayran', 'içme', 'protein', 'çilekli', 'vanilyalı', 'kaymaklı'], 7, None),
 'beyaz_peynir': (['beyaz peynir'], 'Kg', ['beyaz peynir'], ['keçi', 'koyun', 'yarım yağlı', 'az yağlı', 'ezine', 'labne', 'krem', 'dilim', 'sürülebilir', 'lor'], 8, None),
 'kasar': (['kaşar peyniri'], 'Kg', ['kaşar'], ['eski', 'dilim', 'rende', 'tost', 'keçi', 'koyun', 'kars', 'trakya'], 8, None),
 'tereyagi': (['tereyağı'], 'Kg', ['tereyağ'], ['tuzlu', 'sürülebilir', 'margarin', 'sade yağ'], 7, None),
 'krema': (['krema'], 'Lt', ['krema'], ['ekşi', 'smetana', 'şekerli', 'şanti', 'bitkisel', 'pasta'], 7, None),
 'ekmek': (['tam buğday ekmeği'], 'Kg', ['ekmek'], ['galeta', 'kızarmış', 'tost ekmeği', 'sandviç', 'hamburger', 'lavaş', 'tortilla', 'bazlama', 'çavdar'], 8, None),
 'simit': (['simit 1 adet', 'simit'], 'Adet', ['simit'], ['kandil', 'donuk', 'dondurulmuş', 'mini'], 6, None),
 'yufka': (['yufka'], 'Kg', ['yufka'], ['baklava', 'kadayıf', 'börek', 'donuk', 'dondurulmuş'], 6, None),
 'bulgur': (['pilavlık bulgur', 'köftelik bulgur'], 'Kg', ['bulgur'], ['esmer', 'karabuğday', 'hazır'], 7, None),
 'pirinc': (['baldo pirinç', 'osmancık pirinç'], 'Kg', ['pirinç'], ['basmati', 'yasemin', 'jasmine', 'esmer', 'siyah', 'hazır', 'sütlü', 'unu', 'patlak'], 7, None),
 'makarna': (['spagetti makarna', 'burgu makarna'], 'Kg', ['makarna'], ['tam buğday', 'sebzeli', 'yumurtalı', 'mantı', 'hazır', 'çorba', 'çocuk'], 6, None),
 'yulaf': (['yulaf ezmesi'], 'Kg', ['yulaf'], ['granola', 'müsli', 'meyveli', 'kakaolu', 'sütü', 'kepeği', 'lapa'], 6, None),
 'un': (['buğday unu'], 'Kg', ['un'], ['mısır', 'pirinç', 'tam buğday', 'esmer', 'gözleme', 'börek', 'pizza', 'ekmek', 'nohut', 'badem', 'hindistan', 'yulaf', 'çavdar', 'kepek'], 6, None),
 'irmik': (['irmik'], 'Kg', ['irmik'], ['tatlısı', 'helva', 'şekerli', 'hazır', 'kakaolu', 'pirinç'], 5, None),
 'nisasta': (['buğday nişastası'], 'Kg', ['nişasta'], ['mısır', 'patates', 'pirinç'], 6, None),
 'tarhana': (['tarhana'], 'Kg', ['tarhana'], ['hazır', 'bardak', 'acılı', 'şehriyeli', 'cup'], 6, None),
 'maya': (['instant kuru maya'], 'Kg', ['maya'], ['kabartma', 'ekşi', 'sirke', 'yaş'], 8, None),
 'kuru_fasulye': (['kuru fasulye'], 'Kg', ['fasulye'], ['konserve', 'haşlanmış', 'barbunya', 'börülce', 'yeşil', 'taze', 'kırmızı', 'pilaki'], 6, None),
 'nohut': (['nohut'], 'Kg', ['nohut'], ['konserve', 'haşlanmış', 'leblebi', 'unu', 'humus', 'kavrulmuş'], 5, None),
 'k_mercimek': (['kırmızı mercimek'], 'Kg', ['kırmızı mercimek'], ['makarna', 'çorba', 'konserve'], 7, None),
 'y_mercimek': (['yeşil mercimek'], 'Kg', ['yeşil mercimek'], ['konserve', 'haşlanmış', 'makarna'], 7, None),
 'bezelye': (['dondurulmuş bezelye'], 'Kg', ['bezelye'], ['konserve', 'garnitür', 'karışık', 'havuçlu', 'patatesli', 'mısırlı'], 6, None),
 'domates': (['domates 1 kg', 'salkım domates'], 'Kg', ['domates'], ['salça', 'rende', 'kurutulmuş', 'konserve', 'soyulmuş', 'turşu', 'ketçap', 'çeri', 'cherry', 'kokteyl', 'atıştırmalık', 'biber', 'kurusu'], 5, None),
 'salatalik': (['salatalık'], 'Kg', ['salatalık'], ['turşu', 'kornişon', 'konserve'], 5, None),
 'biber': (['sivri biber', 'çarliston biber'], 'Kg', ['biber'], ['salça', 'turşu', 'pul', 'toz', 'karabiber', 'közlenmiş', 'konserve', 'ezme', 'dolması', 'kurusu'], 4, None),
 'sogan': (['kuru soğan 1 kg', 'soğan file'], 'Kg', ['soğan'], ['taze', 'toz', 'halka', 'granül', 'kurutulmuş', 'arpacık', 'gümüş'], 5, None),
 'sarimsak': (['sarımsak'], 'Kg', ['sarımsak'], ['toz', 'granül', 'ezme', 'turşu', 'siyah', 'sarımsaklı'], 4, None),
 'patates': (['patates 1 kg', 'patates file'], 'Kg', ['patates'], ['donuk', 'dondurulmuş', 'parmak', 'tatlı', 'baharat', 'elma dilim', 'unu', 'salata', 'superfresh', 'feast'], 5, None),
 'havuc': (['havuç'], 'Kg', ['havuç'], ['rende', 'konserve', 'turşu', 'garnitür', 'bezelye'], 4, None),
 'ispanak': (['ıspanak'], 'Kg', ['ıspanak'], ['dondurulmuş', 'donuk', 'konserve', 'kökü'], 4, None),
 'pirasa': (['pırasa'], 'Kg', ['pırasa'], ['dondurulmuş', 'donuk'], 4, None),
 'brokoli': (['brokoli'], 'Kg', ['brokoli'], ['dondurulmuş', 'donuk', 'çorba', 'karnabahar'], 4, None),
 'lahana': (['beyaz lahana'], 'Kg', ['lahana'], ['turşu', 'brüksel', 'kara', 'salata', 'yaprağı', 'sarma'], 4, None),
 'pancar': (['pancar'], 'Kg', ['pancar'], ['turşu', 'turşusu', 'haşlanmış', 'kraker', 'şalgam'], 4, None),
 'kabak': (['sakız kabak'], 'Kg', ['kabak'], ['bal', 'çekirdek', 'tatlı', 'dondurulmuş', 'çiçeği'], 4, None),
 'bal_kabagi': (['bal kabağı'], 'Kg', ['kabağı'], ['tatlı', 'çekirdek', 'dondurulmuş', 'çorba'], 5, None),
 'marul': (['kıvırcık', 'göbek marul', 'marul'], 'Adet', [], ['hazır', 'karışık'], 4, 0.6),
 'maydanoz': (['maydanoz', 'dereotu'], 'Adet', [], ['kuru', 'toz', 'dondurulmuş'], 4, 0.15),
 'limon': (['limon'], 'Kg', ['limon'], ['sos', 'kolonya', 'tuzu', 'çay', 'kabuğu', 'limonata', 'sabun', 'deterjan', 'limonlu'], 4, None),
 'armut': (['armut'], 'Kg', ['armut'], [], 4, None),
 'portakal': (['portakal'], 'Kg', ['portakal'], ['kabuğu', 'reçel', 'marmelat'], 4, None),
 'elma': (['elma'], 'Kg', ['elma'], ['sirke', 'kurusu', 'reçel', 'sirkesi'], 4, None),
 'ceviz': (['ceviz içi'], 'Kg', ['ceviz'], ['kabuklu', 'reçel', 'sucuk', 'köme'], 6, None),
 'findik': (['fındık içi'], 'Kg', ['fındık'], ['ezme', 'kreması', 'tozu', 'kabuklu', 'sucuk', 'krokan', 'kaplı'], 7, None),
 'badem': (['çiğ badem'], 'Kg', ['badem'], ['sütü', 'unu', 'ezme', 'kaplı', 'şeker', 'kabuklu', 'kavrulmuş', 'tuzlu', 'dilimlenmiş'], 6, None),
 'leblebi': (['sarı leblebi'], 'Kg', ['leblebi'], ['şekeri', 'tozu', 'beyaz', 'kaplı', 'acılı', 'tuzlu'], 6, None),
 'kuru_uzum': (['kuru üzüm'], 'Kg', ['üzüm'], ['pekmez', 'sirke', 'reçel'], 6, None),
 'kuru_kayisi': (['kuru kayısı'], 'Kg', ['kayısı'], ['reçel', 'marmelat', 'pestil'], 6, None),
 'zeytin': (['siyah zeytin'], 'Kg', ['siyah zeytin'], ['dilimlenmiş', 'ezme', 'pasta', 'yağı', 'kekik', 'biberli', 'hazır'], 7, None),
 'pekmez': (['üzüm pekmezi'], 'Kg', ['pekmez'], ['tahinli', 'harnup', 'dut', 'keçiboynuzu', 'çocuk', 'kakaolu'], 6, None),
 'tahin': (['tahin'], 'Kg', ['tahin'], ['pekmez', 'helva', 'çörek', 'kakaolu', 'kepekli'], 5, None),
 'nar_eksisi': (['nar ekşisi'], 'Lt', ['nar ekşi'], ['salata sosu'], 6, None),
 'zeytinyagi': (['sızma zeytinyağı'], 'Lt', ['zeytinyağ'], ['riviera', 'pirina', 'sabun', 'spreyli'], 8, None),
 'aycicek': (['ayçiçek yağı'], 'Lt', ['ayçiçek'], ['çekirdeği', 'çekirdek', 'margarin'], 6, None),
 'salca': (['domates salçası'], 'Kg', ['salça'], ['biber', 'acı', 'köy'], 7, None),
 'seker': (['toz şeker'], 'Kg', ['şeker'], ['pudra', 'esmer', 'küp', 'kesme', 'vanilin', 'stevia', 'leblebi', 'hindistan'], 5, None),
 'cay': (['siyah çay'], 'Kg', ['çay'], ['bitki', 'yeşil', 'meyve', 'poşet', 'bardak', 'ıhlamur', 'soğuk', 'aromalı', 'demlik', 'kupa'], 6, None),
}

def main():
    veri = json.load(open(DOSYA, encoding='utf-8'))
    M = veri['malzemeler']
    bulunamayan = []
    for mid, (aramalar, br, zor, har, maxk, adet_kg) in S.items():
        if mid not in M: continue
        pazar = {}
        for kw in aramalar:
            try: r = ara(kw)
            except Exception as h: print('  ! arama hatası', mid, kw, h); continue
            for p in r.get('content', []):
                t = kucuk(p['title'])
                if any(h in t for h in har + GENEL_HARIC): continue
                if zor and not all(z in t for z in zor): continue
                if len(t.split()) > maxk: continue
                for d in p['productDepotInfoList']:
                    if not d['unitPrice'].endswith('/' + br): continue
                    u = d['unitPriceValue'] / adet_kg if adet_kg else d['unitPriceValue']
                    m = d['marketAdi']
                    if m not in pazar or u < pazar[m]['fiyat']:
                        pazar[m] = {'fiyat': round(u, 2), 'urun': p['title'], 'raf': d['price']}
            time.sleep(0.4)
        if not pazar:
            bulunamayan.append(mid); print(f'{mid:13s} bulunamadı, eski fiyat kaldı: {M[mid]["fiyat"]}'); continue
        ucuz = [pazar[m]['fiyat'] for m in UCUZ_ZINCIR if m in pazar]
        yeni = round(statistics.median(ucuz or [v['fiyat'] for v in pazar.values()]), 2)
        print(f'{mid:13s} {M[mid]["fiyat"]:>8} → {yeni:>8}   ' + ' | '.join(f'{m}:{v["fiyat"]:.0f}' for m, v in sorted(pazar.items())))
        M[mid]['fiyat'] = yeni
        M[mid]['marketler'] = dict(sorted(pazar.items()))
    # Tercih edilen paketler (ör. A101 Torku süt 1 lt / 4×1 lt): raf fiyatı
    for mid, m in M.items():
        for pk in m.get('paketler', []):
            if not pk.get('arama'): continue
            try: r = ara(pk['arama'])
            except Exception as h: print('  ! arama hatası', mid, h); continue
            bulunan = None
            for urun in r.get('content', []):
                t = kucuk(urun['title'])
                if not all(k in t for k in pk.get('kelimeler', [])) or any(h in t for h in pk.get('haric', [])): continue
                for d in urun['productDepotInfoList']:
                    if d['marketAdi'] == pk.get('market') and (bulunan is None or d['price'] < bulunan[0]):
                        bulunan = (d['price'], urun['title'])
            if bulunan:
                print(f'{mid:13s} paket {pk["ad"]:12s} {pk.get("fiyat")} → {bulunan[0]}  ({bulunan[1]})')
                pk['fiyat'], pk['urun'] = bulunan
            else:
                print(f'{mid:13s} paket {pk["ad"]:12s} bulunamadı, eski fiyat kaldı: {pk.get("fiyat")}')
            time.sleep(0.4)
    veri['guncelleme'] = date.today().isoformat()
    veri['kaynak'] = {'ad': 'Market Fiyatı (TÜBİTAK)', 'url': 'https://marketfiyati.org.tr', 'konum': [LAT, LON],
                      'not': 'Her markette en ucuz uygun ürünün birim fiyatı. Varsayılan = A101, BİM, ŞOK ortancası.'}
    json.dump(veri, open(DOSYA, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(f'\n{DOSYA} güncellendi.' + (f' Bulunamayan: {", ".join(bulunamayan)}' if bulunamayan else ''))

if __name__ == '__main__':
    main()
