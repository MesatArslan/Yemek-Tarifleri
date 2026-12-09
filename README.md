# Yemek Tarifleri

Kişi/adet sayısına göre ölçeklenen, adım adım detaylı tarif sitesi.

## Fikir
- Her tarif bir **taban miktar** için yazılır (ör. Roll ekmek → 1 tepsi = 20 adet).
- Kullanıcı istediği miktarı girer (10, 100, 1000 adet…); malzemeler, tepsi/fırın sayısı, süreler ve yapılış adımları buna göre yeniden hesaplanır.
- Büyük miktarlarda birim dönüşümü (gr → kg, ml → lt), tepsi/parti sayısı ve pratik uyarılar (ör. maya oranı, hamur yoğurma partileri) otomatik gösterilir.

## Yapı (planlanan)
- `tarifler/` — her tarif ayrı veri dosyası (malzemeler, taban miktar, adımlar, notlar)
- `src/` — site arayüzü
