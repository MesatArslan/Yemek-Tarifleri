# Yemek Tarifleri

Kişi/adet sayısına göre ölçeklenen, adım adım detaylı tarif sitesi.

## Fikir
- Her tarif bir **taban miktar** için yazılır (ör. Roll ekmek → 1 tepsi = 20 adet).
- Kullanıcı istediği miktarı girer (10, 100, 1000 adet…); malzemeler, tepsi/fırın sayısı, süreler ve yapılış adımları buna göre yeniden hesaplanır.
- Büyük miktarlarda birim dönüşümü (gr → kg, ml → lt), tepsi/parti sayısı ve pratik uyarılar (ör. maya oranı, hamur yoğurma partileri) otomatik gösterilir.

## Yapı 
- `tarifler/` — her tarif ayrı veri dosyası (malzemeler, taban miktar, adımlar, notlar)
- `app.js`, `style.css`, `index.html` — site arayüzü

## Aylık sağlıklı ev menüsü (`#/plan`)
- `plan/aylik.json` — 30 günün menüsü (kahvaltı, çorbalı akşam yemeği, gece çayı), kişi türleri ve porsiyon katsayıları, aile meyvesi, kaç günde bir alışveriş yapılacağı
- `plan/yemekler.json` — her yemeğin 1 porsiyonluk (yetişkin erkek) malzemesi ve kısa yapılışı
- `plan/fiyatlar.json` — malzeme fiyatları (A101, BİM, ŞOK, Migros… ayrı ayrı), besin değerleri, mutfak ölçüleri (tane, dilim, su bardağı…), satış paketleri, saklama (taze / buzluk)
- Sayfada: evdeki kişi sayısı, gün gün porsiyon/miktar/maliyet, 4 günlük alışveriş listesi, harcama defteri, fiyat kaynağı seçimi ve elle fiyat düzenleme (tarayıcıda saklanır, JSON olarak indirilip yüklenebilir)
- Market fiyatlarını yenilemek: `python3 araclar/fiyat_guncelle.py` (kaynak: [Market Fiyatı — TÜBİTAK](https://marketfiyati.org.tr); başka şehir için `python3 araclar/fiyat_guncelle.py <enlem> <boylam>`)

## Site
https://mesatarslan.github.io/Yemek-Tarifleri/

Derleme yok: `index.html` + `app.js` + `style.css`, tarifler `tarifler/*.json`. Yerelde denemek için: `python3 -m http.server` → http://localhost:8000
