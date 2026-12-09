# Tarif ekleme biçimi

Her tarif `tarifler/<id>.json` dosyasıdır ve `tarifler/index.json` listesine `id` olarak eklenir.

| Alan | Açıklama |
|---|---|
| `taban.adet` | Tarifin yazıldığı miktar (ör. 16) — bütün malzemeler bu miktara göre yazılır |
| `taban.tepsi_adet` | 1 tepsiye kaç adet sığar |
| `parti.adet` | Tek seferde yoğrulabilecek/pişirilebilecek en fazla adet (aşılırsa partiye bölünür) |
| `firin.tepsi` | Varsayılan: fırına aynı anda giren tepsi |
| `malzemeler[]` | `id`, `ad`, `miktar`, `birim` (`gr` / `ml` / `adet`), isteğe bağlı `grup`, `not`, `olcu` (ör. `{"ad":"yemek kaşığı","miktar":15}`), `partiye_bol:false` |
| `adimlar[]` | `baslik`, `metin` (satırlar `\n`), `puf`, `sure_dk`, `tekrar`: `parti` / `tepsi` / `tur` |
| `profiller[]` | Ekipman seçenekleri: `id` (`ev`/`firin`), `ad`, `tepsi_adet`, `parti_adet`, `firin_tepsi`, `aciklama`. 300+ adette `firin`, altında `ev` otomatik seçilir |
| `adimlar[].sure_dk` | Sayı ya da profile göre `{"ev":6,"firin":2}` |
| `hamur_parca_gr`, `pismis_gr` | Bir parçanın hamur ve pişmiş ağırlığı — besin değeri hesabı için |
| `malzemeler[].besin` | `tarifler/_besin.json` anahtarı (100 gr başına değerler); `yogunluk` ml→gr için |
| `sorunlar[]` | `sorun` / `cozum` |
| `kaynak` | `baslik`, `kim`, `url` |
| `buyuk_miktar[]` | `esik` adetten sonra görünen uyarı `metin` |
| `notlar[]` | Genel püf noktaları |

Metin içi yer tutucular: `{un}` (toplam), `{un/parti}` (parti başına), `{adet}`, `{tepsi}`, `{tepsi_adet}`, `{parti}`, `{parti_adet}`, `{tur}`.
