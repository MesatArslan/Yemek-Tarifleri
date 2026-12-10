// Yemek Tarifleri — miktara göre ölçeklenen tarif sitesi (derleme gerektirmez).
// Tarif biçimi için TARIF_FORMATI.md dosyasına bakın.

const app = document.getElementById('app');
const onbellek = {};
let tarifListesi = null;

// ---------- Yardımcılar ----------
const sayi = (n, ondalik = 0) =>
  n.toLocaleString('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: ondalik });

function kacir(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Ölçeklenmiş miktarı okunur hâle getirir: gr→kg, ml→lt, adet yuvarlama, kaşık karşılığı.
function miktarYaz(m, oran) {
  const deger = m.miktar * oran;
  let ana;
  if (m.birim === 'gr' || m.birim === 'ml') {
    const buyuk = m.birim === 'gr' ? 'kg' : 'lt';
    if (deger >= 1000) ana = `${sayi(deger / 1000, deger >= 100000 ? 1 : 2)} ${buyuk}`;
    else if (deger >= 10) ana = `${sayi(Math.round(deger))} ${m.birim}`;
    else ana = `${sayi(deger, 1)} ${m.birim}`;
  } else if (m.birim === 'adet') {
    if (deger < 1) ana = deger <= 0.5 ? '½ adet' : '1 adet';
    else {
      const yuv = Math.round(deger);
      ana = `${Math.abs(yuv - deger) > 0.05 ? '≈ ' : ''}${sayi(yuv)} adet`;
    }
  } else {
    ana = `${sayi(deger, 1)} ${m.birim || ''}`.trim();
  }
  let ek = '';
  if (m.olcu && m.olcu.miktar) {
    const kac = deger / m.olcu.miktar;
    if (kac <= 8) {
      const ceyrek = Math.round(kac * 4) / 4;
      const tam = Math.floor(ceyrek), kesir = ['', '¼', '½', '¾'][Math.round((ceyrek - tam) * 4)];
      const metin = ceyrek === 0 ? 'bir tutam' : `${tam || ''}${kesir} ${m.olcu.ad}`;
      ek = `≈ ${metin}`;
    }
  }
  return { ana, ek };
}

function sureYaz(dk) {
  dk = Math.round(dk);
  if (dk < 60) return `${dk} dk`;
  const sa = Math.floor(dk / 60), kalan = dk % 60;
  return kalan ? `${sa} sa ${kalan} dk` : `${sa} sa`;
}

async function getir(yol) {
  if (onbellek[yol]) return onbellek[yol];
  const yanit = await fetch(yol, { cache: 'no-cache' });
  if (!yanit.ok) throw new Error(`${yol} yüklenemedi (${yanit.status})`);
  return (onbellek[yol] = await yanit.json());
}

async function tumTarifler() {
  if (tarifListesi) return tarifListesi;
  const ids = await getir('tarifler/index.json');
  tarifListesi = await Promise.all(ids.map(id => getir(`tarifler/${id}.json`)));
  return tarifListesi;
}

// ---------- Hesap ----------
function hesapla(t, adet, firinTepsi, profil) {
  const oran = adet / t.taban.adet;
  const tepsiAdet = profil?.tepsi_adet || t.taban.tepsi_adet || t.taban.adet;
  const tepsi = Math.ceil(adet / tepsiAdet);
  const partiAdet = profil?.parti_adet || t.parti?.adet || Infinity;
  const parti = Math.max(1, Math.ceil(adet / partiAdet));
  const tur = Math.max(1, Math.ceil(tepsi / Math.max(1, firinTepsi)));
  let toplamDk = 0;
  const adimSureleri = (t.adimlar || []).map(a => {
    const kat = { parti, tur, tepsi }[a.tekrar] || 1;
    const birDk = typeof a.sure_dk === 'object' && a.sure_dk ? (a.sure_dk[profil?.id] ?? Object.values(a.sure_dk)[0]) : (a.sure_dk || 0);
    const dk = birDk * kat;
    toplamDk += dk;
    return { dk, kat, birDk };
  });
  // Toplam hamur ağırlığı (gr): ml * yoğunluk (yoksa 1)
  const hamurGr = t.malzemeler.reduce((s, m) => s + (m.birim === 'adet' ? (m.adet_gr || 0) : m.miktar * (m.yogunluk || 1)), 0) * oran;
  return { oran, tepsi, tepsiAdet, parti, partiAdet: Math.ceil(adet / parti), tur, toplamDk, adimSureleri, hamurGr };
}

// Besin değerleri: tarifin bütün hamuru üzerinden gram başına, sonra bir parça hamur ağırlığına.
const BESIN_ALAN = [
  ['kcal', 'Enerji', 'kcal', 2000],
  ['yag', 'Yağ', 'g', 70],
  ['doymus', '— doymuş yağ', 'g', 20],
  ['karbonhidrat', 'Karbonhidrat', 'g', 260],
  ['seker', '— şekerler', 'g', 90],
  ['lif', 'Lif', 'g', null],
  ['protein', 'Protein', 'g', 50],
  ['tuz', 'Tuz', 'g', 6],
];
function besinHesapla(t, tablo) {
  if (!tablo || !t.hamur_parca_gr) return null;
  const top = Object.fromEntries(BESIN_ALAN.map(([k]) => [k, 0]));
  let kutle = 0, eksik = [];
  for (const m of t.malzemeler) {
    const gr = m.birim === 'adet' ? (m.adet_gr || 0) : m.miktar * (m.yogunluk || 1);
    kutle += gr;
    const b = tablo[m.besin];
    if (!b) { eksik.push(m.ad); continue; }
    for (const [k] of BESIN_ALAN) {
      top[k] += (k === 'tuz' ? (b.sodyum_mg || 0) * 2.5 / 1000 : (b[k] || 0)) * gr / 100;
    }
  }
  top.karbonhidrat -= top.lif; // AB/TR etiket usulü: karbonhidrat lifsiz
  const parca = Object.fromEntries(Object.entries(top).map(([k, v]) => [k, v / kutle * t.hamur_parca_gr]));
  return { parca, eksik };
}

function yerTut(metin, t, h, adet) {
  return kacir(metin).replace(/\{([a-z0-9_]+)\}/gi, (tam, ad) => {
    switch (ad) {
      case 'adet': return `<b>${sayi(adet)}</b>`;
      case 'tepsi': return `<b>${sayi(h.tepsi)}</b>`;
      case 'tepsi_adet': return `<b>${sayi(h.tepsiAdet)}</b>`;
      case 'parti': return `<b>${sayi(h.parti)}</b>`;
      case 'parti_adet': return `<b>${sayi(h.partiAdet)}</b>`;
      case 'tur': return `<b>${sayi(h.tur)}</b>`;
    }
    const m = t.malzemeler.find(x => x.id === ad);
    if (!m) return tam;
    // Parti başına miktar: {un/parti}
    return `<b>${miktarYaz(m, h.oran).ana}</b>`;
  }).replace(/\{([a-z0-9_]+)\/parti\}/gi, (tam, ad) => {
    const m = t.malzemeler.find(x => x.id === ad);
    return m ? `<b>${miktarYaz(m, h.oran / h.parti).ana}</b>` : tam;
  });
}

// ---------- Sayfalar ----------
async function anaSayfa() {
  const liste = await tumTarifler();
  app.innerHTML = `
    <input class="ara" id="ara" type="search" placeholder="Tarif ara… (ör. ekmek)">
    <a class="kart plan-kart" href="#/plan"><div class="emoji">🗓️</div><div><h3>Aylık sağlıklı ev menüsü</h3>
      <p>30 gün: kahvaltı, öğle, ara öğün, akşam. Gün gün porsiyon, miktar ve maliyet, haftalık ve aylık alışveriş listesi.</p></div></a>
    <div class="liste" id="liste"></div>`;
  const ciz = q => {
    q = q.toLocaleLowerCase('tr-TR');
    const sonuc = liste.filter(t => (t.ad + ' ' + (t.kategori || '') + ' ' + (t.ozet || '')).toLocaleLowerCase('tr-TR').includes(q));
    document.getElementById('liste').innerHTML = sonuc.length ? sonuc.map(t => `
      <a class="kart" href="#/tarif/${t.id}">
        <div class="emoji">${t.emoji || '🍽️'}</div>
        <h3>${kacir(t.ad)}</h3>
        <p>${kacir(t.ozet || '')}</p>
        ${t.kategori ? `<span class="etiket">${kacir(t.kategori)}</span>` : ''}
        <span class="etiket">Taban: ${sayi(t.taban.adet)} ${kacir(t.taban.birim || 'adet')}</span>
      </a>`).join('') : '<p class="yukleniyor">Bu aramaya uyan tarif yok.</p>';
  };
  document.getElementById('ara').addEventListener('input', e => ciz(e.target.value));
  ciz('');
}

async function tarifSayfasi(id, params) {
  const ids = await getir('tarifler/index.json');
  if (!ids.includes(id)) { app.innerHTML = '<p>Tarif bulunamadı. <a href="#/">Ana sayfa</a></p>'; return; }
  const t = await getir(`tarifler/${id}.json`);
  const besinTablo = await getir('tarifler/_besin.json').catch(() => null);
  const besin = besinHesapla(t, besinTablo);
  document.title = `${t.ad} — Yemek Tarifleri`;

  const profiller = t.profiller || [];
  let adet = Math.max(1, parseInt(params.get('adet')) || (profiller.length ? 10 : t.taban.adet));
  let profilId = params.get('profil') || null; // null = miktara göre otomatik
  const profilSec = () => profiller.find(p => p.id === profilId)
    || (profiller.length ? (adet >= 300 ? profiller.find(p => p.id === 'firin') : profiller.find(p => p.id === 'ev')) || profiller[0] : null);
  let firinElle = parseInt(params.get('firin')) || null;
  const firinDegeri = () => Math.max(1, firinElle || profilSec()?.firin_tepsi || t.firin?.tepsi || 1);
  const tamamlanan = new Set();
  const hizlilar = [...new Set([10, 16, 50, 100, 250, 500, 1000, t.taban.adet])].sort((a, b) => a - b);
  const birim = kacir(t.taban.birim || 'adet');

  app.innerHTML = `
    <a class="geri" href="#/">← Tüm tarifler</a>
    <h1>${t.emoji || ''} ${kacir(t.ad)}</h1>
    <p class="ozet">${kacir(t.ozet || '')}</p>
    ${t.kaynak ? `<p class="kaynak-ust">📺 Kaynak: <a href="${kacir(t.kaynak.url)}" target="_blank" rel="noopener">${kacir(t.kaynak.baslik)}</a> — ${kacir(t.kaynak.kim)}</p>` : ''}
    <section class="panel">
      <div class="miktar-satir">
        <label for="adet">Kaç ${birim} yapacaksın?</label>
        <input id="adet" type="number" min="1" step="1" value="${adet}">
        <span>${birim}</span>
      </div>
      <div class="hizli" id="hizli"></div>
      ${profiller.length ? `<div class="profiller" id="profiller"></div><p class="profil-aciklama" id="profilAciklama"></p>` : ''}
      <div class="ayar">
        <label>Fırına aynı anda giren tepsi: <input id="firin" type="number" min="1" value="${firinDegeri()}"></label>
        <span id="tepsiBilgi"></span>
        <button class="btn yazdir" onclick="window.print()">🖨️ Yazdır</button>
      </div>
      <div class="ozet-kutular" id="kutular"></div>
    </section>
    <div id="uyari"></div>
    <section class="panel"><h2>Malzemeler</h2><div id="malzemeler"></div></section>
    <section class="panel"><h2>Yapılışı</h2><ol class="adimlar" id="adimlar"></ol></section>
    ${t.sorunlar?.length ? `<section class="panel"><h2>Üretimde çıkabilecek sorunlar</h2><dl class="sorunlar">${t.sorunlar.map(s => `<dt>❗ ${kacir(s.sorun)}</dt><dd>✅ ${kacir(s.cozum)}</dd>`).join('')}</dl></section>` : ''}
    ${t.notlar?.length ? `<section class="panel notlar"><h2>Notlar</h2><ul>${t.notlar.map(n => `<li>${kacir(n)}</li>`).join('')}</ul></section>` : ''}
    ${besin ? `<section class="panel"><h2>Besin değerleri</h2><div id="besin"></div></section>` : ''}
  `;

  const ciz = () => {
    const profil = profilSec();
    const firin = firinDegeri();
    document.getElementById('firin').value = firin;
    const h = hesapla(t, adet, firin, profil);
    const q = new URLSearchParams({ adet });
    if (profilId) q.set('profil', profilId);
    if (firinElle) q.set('firin', firinElle);
    history.replaceState(null, '', `#/tarif/${id}?${q}`);

    document.getElementById('hizli').innerHTML = hizlilar.map(n =>
      `<button data-n="${n}" class="${n === adet ? 'secili' : ''}">${sayi(n)}${n === t.taban.adet && t.taban.etiket ? ` (${kacir(t.taban.etiket)})` : ''}</button>`).join('');
    if (profiller.length) {
      document.getElementById('profiller').innerHTML = profiller.map(p =>
        `<button data-p="${p.id}" class="${p.id === profil.id ? 'secili' : ''}">${kacir(p.ad)}</button>`).join('')
        + (profilId ? '' : '<span class="oto">miktara göre otomatik seçildi</span>');
      document.getElementById('profilAciklama').textContent = profil.aciklama || '';
    }
    document.getElementById('tepsiBilgi').textContent = `1 tepsi = ${sayi(h.tepsiAdet)} ${t.taban.birim || 'adet'}`;

    const hamurKg = h.hamurGr / 1000;
    const kutular = [
      [sayi(h.tepsi), 'tepsi'],
      [sayi(h.tur), 'fırın turu'],
      [sayi(h.parti), h.parti > 1 ? `hamur partisi (her biri ~${sayi(h.partiAdet)} ${birim})` : 'hamur partisi'],
      [sureYaz(h.toplamDk), 'toplam süre (yaklaşık, sırayla)'],
    ];
    if (t.hamur_parca_gr) kutular.splice(3, 0, [hamurKg >= 1 ? `${sayi(hamurKg, 1)} kg` : `${sayi(h.hamurGr)} gr`, 'toplam hamur']);
    document.getElementById('kutular').innerHTML = kutular.map(([b, s]) => `<div class="kutu"><b>${b}</b><span>${s}</span></div>`).join('');

    const uyarilar = (t.buyuk_miktar || []).filter(u => adet >= u.esik && !(u.esik >= 300 && profil?.id === 'firin')).map(u => yerTut(u.metin, t, h, adet));
    if (h.parti > 1) uyarilar.unshift(`Hamur tek seferde yoğrulamaz: <b>${sayi(h.parti)} partiye</b> böl, her partide yaklaşık <b>${sayi(h.partiAdet)} ${birim}</b> çıkar. Aşağıdaki "parti başına" miktarları kullan.`);
    document.getElementById('uyari').innerHTML = uyarilar.length
      ? `<div class="uyarilar"><h3>⚠️ Bu miktar için dikkat</h3><ul>${uyarilar.map(u => `<li>${u}</li>`).join('')}</ul></div>` : '';

    let grup = null, html = '<ul class="malzemeler">';
    t.malzemeler.forEach((m, i) => {
      if (m.grup && m.grup !== grup) { grup = m.grup; html += `</ul><div class="grup-baslik">${kacir(grup)}</div><ul class="malzemeler">`; }
      const y = miktarYaz(m, h.oran);
      const parti = h.parti > 1 && m.partiye_bol !== false ? `parti başına ${miktarYaz(m, h.oran / h.parti).ana}` : '';
      const ekler = [y.ek, parti, m.not && kacir(m.not)].filter(Boolean).join(' · ');
      html += `<li class="${tamamlanan.has(i) ? 'tamam' : ''}"><input type="checkbox" data-i="${i}" ${tamamlanan.has(i) ? 'checked' : ''}>
        <span class="mik">${y.ana}</span><span>${kacir(m.ad)}${ekler ? `<span class="ek">${ekler}</span>` : ''}</span></li>`;
    });
    document.getElementById('malzemeler').innerHTML = html + '</ul>';

    document.getElementById('adimlar').innerHTML = (t.adimlar || []).map((a, i) => {
      const s = h.adimSureleri[i];
      const sure = s.dk ? `<span class="sure">⏱ ${sureYaz(s.dk)}${s.kat > 1 ? ` (${sayi(s.kat)} × ${sureYaz(s.birDk)})` : ''}</span>` : '';
      return `<li><h4>${kacir(a.baslik)}${sure}</h4>
        ${a.metin.split('\n').map(p => `<p>${yerTut(p, t, h, adet)}</p>`).join('')}
        ${a.puf ? `<div class="puf">💡 ${yerTut(a.puf, t, h, adet)}</div>` : ''}</li>`;
    }).join('');

    if (besin) {
      const p = besin.parca, pismis = t.pismis_gr || null;
      const yaz = (v, k) => k === 'kcal' ? sayi(Math.round(v)) : sayi(v, v < 10 ? 1 : 0);
      const satir = ([k, ad, br, ref]) => `<tr class="${ad.startsWith('—') ? 'alt-satir' : ''}"><td>${ad}</td>
        <td>${yaz(p[k], k)} ${br}</td>
        ${pismis ? `<td>${yaz(p[k] / pismis * 100, k)} ${br}</td>` : ''}
        <td>${yaz(p[k] * adet, k)} ${br}</td>
        <td>${ref ? `%${sayi(p[k] / ref * 100)}` : '—'}</td></tr>`;
      document.getElementById('besin').innerHTML = `
        <div class="kcal-buyuk"><b>${sayi(Math.round(p.kcal))} kcal</b><span>1 ekmek${pismis ? ` (pişmiş ~${sayi(pismis)} gr)` : ''}</span></div>
        <div class="tablo-kap"><table class="besin">
          <thead><tr><th></th><th>1 ekmek</th>${pismis ? '<th>100 gr</th>' : ''}<th>${sayi(adet)} ${birim}</th><th>Günlük*</th></tr></thead>
          <tbody>${BESIN_ALAN.map(satir).join('')}</tbody>
        </table></div>
        <p class="dipnot">Makro dağılımı (1 ekmek): karbonhidrat %${sayi(p.karbonhidrat * 4 / p.kcal * 100)} · protein %${sayi(p.protein * 4 / p.kcal * 100)} · yağ %${sayi(p.yag * 9 / p.kcal * 100)} (enerjiye oranla).</p>
        <p class="dipnot">Değerler malzemelerden hesaplanmış tahmini değerlerdir; laboratuvar analizi değildir. 1 ekmek = ${sayi(t.hamur_parca_gr, 1)} gr hamur. Kaynak: USDA FoodData Central.
        *Günlük referans alım: 2000 kcal, 70 g yağ, 20 g doymuş yağ, 260 g karbonhidrat, 90 g şeker, 50 g protein, 6 g tuz (yetişkin).</p>`;
    }
  };

  document.getElementById('adet').addEventListener('input', e => { const v = parseInt(e.target.value); if (v >= 1) { adet = v; ciz(); } });
  document.getElementById('firin').addEventListener('input', e => { const v = parseInt(e.target.value); if (v >= 1) { firinElle = v; ciz(); } });
  document.getElementById('hizli').addEventListener('click', e => {
    const n = e.target.closest('button')?.dataset.n; if (!n) return;
    adet = +n; document.getElementById('adet').value = adet; ciz();
  });
  document.getElementById('profiller')?.addEventListener('click', e => {
    const p = e.target.closest('button')?.dataset.p; if (!p) return;
    profilId = p; firinElle = null; ciz();
  });
  document.getElementById('malzemeler').addEventListener('change', e => {
    const i = +e.target.dataset.i; e.target.checked ? tamamlanan.add(i) : tamamlanan.delete(i); ciz();
  });
  ciz();
}

// ---------- Aylık beslenme planı ----------
// Veri: plan/aylik.json (menü), plan/yemekler.json (1 porsiyon malzeme + yapılış), plan/fiyatlar.json (fiyat + besin + saklama)
// Sekmeler: #/plan/bugun?gun=3 · menu · alisveris?d=2 · defter · fiyatlar · ayarlar
const PLAN_KAYIT = 'aylik-plan-ayar';
const GUN_ADI = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
const GUN_TAM = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
const PLAN_SEKME = [['bugun', '📅', 'Bugün'], ['menu', '🍽️', 'Menü'], ['alisveris', '🛒', 'Alışveriş'], ['defter', '📒', 'Defter'], ['fiyatlar', '💲', 'Fiyatlar'], ['ayarlar', '⚙️', 'Ayarlar']];
const tl = n => `${sayi(Math.round(n))} TL`;
const tarihYaz = d => d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' });
const isoGun = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function sonrakiPazartesi() {
  const d = new Date(); d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7));
  return isoGun(d);
}

async function planSayfasi(sekme, params) {
  if (!PLAN_SEKME.some(([s]) => s === sekme)) sekme = 'bugun';
  const [plan, fiyatVeri, yemek] = await Promise.all([getir('plan/aylik.json'), getir('plan/fiyatlar.json'), getir('plan/yemekler.json')]);
  const M = fiyatVeri.malzemeler;
  const G = plan.gunler.length, N = plan.alisveris_gun || 7;
  const MARKETLER = [['orta', 'A101–BİM–ŞOK ortası'], ['a101', 'A101'], ['bim', 'BİM'], ['sok', 'ŞOK'], ['migros', 'Migros'], ['enucuz', 'Her ürün en ucuz yerden']];
  const SUTUN = [['a101', 'A101'], ['bim', 'BİM'], ['sok', 'ŞOK'], ['migros', 'Migros']];

  // ---- Ayarlar (tarayıcıda saklanır)
  let kayit = {};
  try { kayit = JSON.parse(localStorage.getItem(PLAN_KAYIT)) || {}; } catch {}
  const varsayilanSabit = () => fiyatVeri.sabit.map(x => x.tutar);
  const ayar = {
    kisi: Object.fromEntries(plan.kisiler.map(k => [k.id, kayit.kisi?.[k.id] ?? k.varsayilan])),
    baslangic: kayit.baslangic || sonrakiPazartesi(),
    fire: kayit.fire ?? 5,
    elle: kayit.elle || {},
    paketElle: kayit.paketElle || {},   // { yumurta: { 0: 110 } } — paket raf fiyatı elle
    kaynak: kayit.kaynak || 'orta',
    sabit: kayit.sabit || varsayilanSabit(),
    fiyatTarih: kayit.fiyatTarih || fiyatVeri.guncelleme || '',
    odenen: kayit.odenen || {},
  };
  const kaydet = () => localStorage.setItem(PLAN_KAYIT, JSON.stringify({
    kisi: ayar.kisi, baslangic: ayar.baslangic, fire: ayar.fire, elle: ayar.elle, paketElle: ayar.paketElle, kaynak: ayar.kaynak,
    sabit: ayar.sabit, fiyatTarih: ayar.fiyatTarih, odenen: ayar.odenen }));

  // ---- Fiyat ve miktar yardımcıları
  const kaynakFiyat = (id, k = ayar.kaynak) => {
    const m = M[id], mk = m.marketler || {};
    if (k === 'enucuz') { const v = Object.values(mk).map(x => x.fiyat); return v.length ? Math.min(...v) : m.fiyat; }
    return k === 'orta' ? m.fiyat : (mk[k]?.fiyat ?? m.fiyat);
  };
  // Paket seçenekleri: 'paketler' (farklı boylar, raf fiyatlı) ya da tek 'paket'. miktar: kg / lt / adet
  const paketler = id => M[id].paketler || (M[id].paket ? [M[id].paket] : []);
  const carpan = id => M[id].birim === 'adet' ? 1 : 1000;                     // kg→gr, lt→ml
  const paketFiyat = (id, j) => {
    const p = paketler(id)[j];
    if (ayar.elle[id] != null) return p.miktar * ayar.elle[id];
    return ayar.paketElle[id]?.[j] ?? p.fiyat ?? p.miktar * kaynakFiyat(id);
  };
  // Birim fiyat: elle yazılan > (raf fiyatlı paket varsa) en ucuz paketin birim fiyatı > seçili market
  const fiyat = id => {
    if (ayar.elle[id] != null) return ayar.elle[id];
    if (M[id].paketler) return Math.min(...M[id].paketler.map((p, j) => paketFiyat(id, j) / p.miktar));
    return kaynakFiyat(id);
  };
  // Eksik miktar için en ucuz paket birleşimi (eşitlikte az artan, sonra az paket)
  const enIyiAlim = (id, eksik) => {
    const ps = paketler(id).map((p, j) => ({ j, boy: p.miktar * carpan(id), tl: paketFiyat(id, j) }));
    let en = null;
    const dene = (k, adet, kalan, tl) => {
      if (k === ps.length) {
        if (kalan > 1e-9) return;
        const alinan = adet.reduce((s, n, i) => s + n * ps[i].boy, 0), sayi_ = adet.reduce((s, n) => s + n, 0);
        const aday = { adet: [...adet], alinan, tl, artan: alinan - eksik, sayi: sayi_ };
        if (!en || tl < en.tl - 0.01 || Math.abs(tl - en.tl) <= 0.01 && (aday.artan < en.artan - 1e-6 || Math.abs(aday.artan - en.artan) <= 1e-6 && sayi_ < en.sayi)) en = aday;
        return;
      }
      const son = k === ps.length - 1, ust = Math.ceil(Math.max(0, kalan) / ps[k].boy - 1e-9);
      for (let n = son ? ust : 0; n <= ust; n++) { adet[k] = n; dene(k + 1, adet, kalan - n * ps[k].boy, tl + n * ps[k].tl); }
    };
    dene(0, [], eksik, 0);
    return en;
  };
  const alimYaz = (id, adet) => paketler(id).map((p, j) => adet[j] ? `${sayi(adet[j])} × ${kacir(p.ad)}` : '').filter(Boolean).join(' + ');
  const malzemeTL = (id, q) => (M[id].birim === 'adet' ? q : q / 1000) * (fiyat(id) || 0);
  const malzemeGr = (id, q) => M[id].birim === 'adet' ? q * (M[id].adet_gr || 0) : q;
  const kesir = c => {   // 2.25 → "2¼"
    const ceyrek = Math.round(c * 4) / 4, tam = Math.floor(ceyrek), k = ['', '¼', '½', '¾'][Math.round((ceyrek - tam) * 4)];
    return `${tam || (k ? '' : '0')}${k}`;
  };
  // Mutfak ölçüsü: "3 tane", "2½ su bardağı", "4 dilim" (yoksa '')
  const olcuYaz = (id, q) => {
    const olc = M[id].olcu; if (!olc?.length) return '';
    for (const [j, o] of olc.entries()) {
      const c = q / o.miktar, son = j === olc.length - 1;
      if (c < 0.7 && !son) continue;
      if (c < 0.2) return '';                                   // çok az: gram yeter
      if (M[id].tam || o.ad === 'diş' || o.ad === 'dilim' || c >= 3 && ['tane', 'adet', 'sap', 'demet'].includes(o.ad)) return `${sayi(Math.max(1, Math.round(c)))} ${o.ad}`;
      if (c > 12 && !son) continue;
      return `${c >= 10 ? sayi(Math.round(c)) : kesir(c)} ${o.ad}`;
    }
    return '';
  };
  const agirlikYaz = (id, q) => {
    const m = M[id];
    if (m.birim === 'adet') return `${sayi(Math.max(q > 0 ? 1 : 0, Math.round(q)))} adet`;
    return miktarYaz({ miktar: q, birim: m.birim === 'kg' ? 'gr' : 'ml' }, 1).ana;
  };
  // Alışveriş için: "2,9 kg (≈ 19 tane)" · Mutfak için: "2 su bardağı (360 gr)"
  const miktarGoster = (id, q, mutfak = false) => {
    const m = M[id], a = agirlikYaz(id, q);
    if (m.birim === 'adet') return a;
    if (mutfak) {
      const o = olcuYaz(id, q) || (m.tane_gr ? `${sayi(Math.max(1, Math.round(q / m.tane_gr)))} tane` : '');
      return o ? `${o} <span class="gr">(${a})</span>` : a;
    }
    if (m.tane_gr) return `${a} (≈ ${sayi(Math.max(1, Math.round(q / m.tane_gr)))} tane)`;
    const t = m.olcu?.find(o => ['tane', 'adet', 'demet', 'sap'].includes(o.ad));
    return t && q / t.miktar >= 0.7 ? `${a} (≈ ${sayi(Math.round(q / t.miktar))} ${t.ad})` : a;
  };
  // Bölünemeyen şeyler (yumurta, yufka yaprağı, zeytin tanesi, peynir dilimi…) tam sayıya
  const yuvarla = (id, q) => {
    const m = M[id]; if (!m.tam) return q;
    const birim = m.birim === 'adet' ? 1 : (m.olcu?.[0]?.miktar || m.tane_gr || 1);
    return Math.max(1, Math.round(q / birim)) * birim;
  };
  const adKucuk = id => kacir(M[id].ad.toLocaleLowerCase('tr-TR'));
  const besinTopla = mal => Object.entries(mal).reduce((s, [id, q]) => {
    s.tl += malzemeTL(id, q); s.kcal += M[id].kcal * malzemeGr(id, q) / 100; s.protein += M[id].protein * malzemeGr(id, q) / 100; return s;
  }, { tl: 0, kcal: 0, protein: 0 });
  const meyve = plan.hane_meyve ? Object.fromEntries(Object.entries(plan.hane_meyve.tane).map(([id, n]) => [id, n * (M[id].tane_gr || 0)])) : {};
  const paketBirim = m => { const p = m.paketler?.[0] || m.paket; return p ? Math.min(...(m.paketler || [p]).map(x => x.miktar)) * (m.birim === 'adet' ? 1 : 1000) : null; };   // en küçük paket (gr / ml / adet)

  // ---- Bütün hesap (her değişiklikte yeniden)
  const hesapla = () => {
    const porsiyon = plan.kisiler.reduce((s, k) => s + (ayar.kisi[k.id] || 0) * k.kat, 0);
    const kisiSayisi = plan.kisiler.reduce((s, k) => s + (ayar.kisi[k.id] || 0), 0);
    const fireK = 1 + ayar.fire / 100;
    const meyveO = besinTopla(meyve);
    const meyveKisi = kisiSayisi ? meyveO.kcal / kisiSayisi : 0;
    const bas = new Date(ayar.baslangic + 'T12:00:00');
    const gunler = plan.gunler.map((g, i) => {
      const tarih = new Date(bas); tarih.setDate(bas.getDate() + i);
      let tutar = meyveO.tl * fireK, kcal = 0, protein = 0;
      const mal = {};   // bu günün bütün malzemesi (fire dahil), alışveriş için
      const ekle = (id, q) => { mal[id] = (mal[id] || 0) + q; };
      const ogunler = plan.ogunler.map(([oid, oad]) => ({ oid, oad, yemekler: (g[oid] || []).map(did => {
        const kisi = besinTopla(yemek[did].malzemeler);   // 1 porsiyon besin
        const mik = Object.fromEntries(Object.entries(yemek[did].malzemeler).map(([id, q]) => [id, yuvarla(id, q * porsiyon)]));
        const t = besinTopla(mik).tl * fireK;
        for (const [id, q] of Object.entries(mik)) ekle(id, q * fireK);
        tutar += t; kcal += kisi.kcal; protein += kisi.protein;
        return { did, tl: t, mik };
      }) }));
      for (const [id, q] of Object.entries(meyve)) ekle(id, q * fireK);
      const ana = g.aksam.find(d => !/corba|ezogelin|kara_mercimek/.test(d)) || g.aksam[0];
      return { i, tarih, ogunler, mal, tl: tutar, kcal: kcal + meyveKisi, protein,
        aksam: yemek[ana].ad, taze: Object.keys(mal).filter(id => M[id].saklama === 'taze') };
    });
    const sabitTL = ayar.sabit.reduce((s, x) => s + (+x || 0), 0);
    const tuketim = gunler.reduce((s, g) => s + g.tl, 0) + sabitTL;

    // Alışveriş dönemleri + evdeki stok: paketli ürün tam paket alınır, artan sonraki döneme kalır
    const donemler = [], stok = {};
    for (let g1 = 0; g1 < G; g1 += N) {
      const g2 = Math.min(G, g1 + N) - 1;
      const lazim = {}, kullanim = {}, taze = [];
      for (let i = g1; i <= g2; i++) for (const [id, q] of Object.entries(gunler[i].mal)) {
        if (M[id].saklama === 'taze') { taze.push({ i, id, q }); continue; }
        lazim[id] = (lazim[id] || 0) + q;
        if (M[id].saklama === 'buzluk') (kullanim[id] ||= []).push({ i, q });
      }
      const satir = Object.entries(lazim).map(([id, q]) => {
        const pk = paketBirim(M[id]), once = stok[id] || 0;
        let adet = null, alinan = q, tutar = malzemeTL(id, q);
        if (pk) {
          const eksik = q - once;
          const al = eksik <= pk * 0.03 ? { adet: paketler(id).map(() => 0), alinan: 0, tl: 0 } : enIyiAlim(id, eksik);
          adet = al.adet; alinan = al.alinan; tutar = al.tl;
          stok[id] = Math.max(0, once + alinan - q);
        }
        return { id, lazim: q, once, adet, alinan, sonra: pk ? stok[id] : 0, tl: tutar };
      });
      const k = donemler.length;
      const tazeTL = taze.reduce((s, t) => s + malzemeTL(t.id, t.q), 0);
      const sabit = k === 0 ? sabitTL : 0;
      const kasaAna = satir.reduce((s, x) => s + x.tl, 0) + sabit;
      donemler.push({ k, g1, g2, satir, kullanim, taze, tazeTL, sabit, kasaAna, kasa: kasaAna + tazeTL });
    }
    // Tüm ay: dönemlerin toplamı
    const birlesik = {};
    for (const d of donemler) for (const x of d.satir) {
      const b = birlesik[x.id] ||= { id: x.id, lazim: 0, once: 0, adet: x.adet ? x.adet.map(() => 0) : null, alinan: 0, sonra: 0, tl: 0 };
      b.lazim += x.lazim; b.alinan += x.alinan; b.tl += x.tl; if (b.adet) x.adet.forEach((n, j) => { b.adet[j] += n; }); b.sonra = x.sonra;
    }
    const ayTaze = donemler.flatMap(d => d.taze), ayTazeTL = donemler.reduce((s, d) => s + d.tazeTL, 0);
    const aySatir = Object.values(birlesik);
    const ay = { k: 'ay', g1: 0, g2: G - 1, satir: aySatir, kullanim: {}, taze: ayTaze, tazeTL: ayTazeTL, sabit: sabitTL,
      kasaAna: aySatir.reduce((s, x) => s + x.tl, 0) + sabitTL };
    ay.kasa = ay.kasaAna + ayTazeTL;
    const kalanDeger = aySatir.reduce((s, x) => s + malzemeTL(x.id, x.sonra), 0);
    return { porsiyon, kisiSayisi, fireK, meyveO, meyveKisi, gunler, sabitTL, donemler, ay, tuketim, kalanDeger };
  };

  // Bugünün plan günü (başlangıçtan önce → 1. gün)
  const bugunIndex = () => {
    const fark = Math.floor((new Date(isoGun(new Date()) + 'T12:00:00') - new Date(ayar.baslangic + 'T12:00:00')) / 864e5);
    return Math.min(G - 1, Math.max(0, fark));
  };
  let secGun = params.has('gun') ? Math.min(G - 1, Math.max(0, (parseInt(params.get('gun')) || 1) - 1)) : bugunIndex();
  let secDonem = params.has('d') ? Math.max(0, parseInt(params.get('d')) || 0) : Math.floor(bugunIndex() / N);

  // ---- Kabuk: başlık + özet şerit + sekmeler
  document.title = `${plan.ad} — Yemek Tarifleri`;
  app.innerHTML = `
    <div class="plan-ust">
      <h1 class="plan-baslik">🗓️ ${kacir(plan.ad)}</h1>
      <a class="serit" id="serit" href="#/plan/ayarlar"></a>
    </div>
    <nav class="sekmeler" id="sekmeler">${PLAN_SEKME.map(([s, ik, ad]) =>
      `<a href="#/plan/${s}" class="${s === sekme ? 'secili' : ''}"><span>${ik}</span>${ad}</a>`).join('')}</nav>
    <div id="sekmeIc"></div>`;
  const ic = document.getElementById('sekmeIc');

  const seritCiz = h => {
    document.getElementById('serit').innerHTML = `
      <span><b>${sayi(h.kisiSayisi)}</b> kişi</span>
      <span>Bu ay alışveriş <b>${tl(h.ay.kasa)}</b></span>
      <span>Günlük ort. <b>${tl(h.tuketim / G)}</b></span>
      <span class="serit-ayar">⚙️ değiştir</span>`;
  };

  // ---- Ortak parçalar
  const malzemeSatiri = mik => Object.entries(mik).map(([id, q]) => `${miktarGoster(id, q, true)} ${adKucuk(id)}`).join(' · ');
  const aralik = (h, d) => `${tarihYaz(h.gunler[d.g1].tarih)} – ${tarihYaz(h.gunler[d.g2].tarih)}`;
  const gunKisa = (h, i) => `${GUN_ADI[h.gunler[i].tarih.getDay()]} ${tarihYaz(h.gunler[i].tarih)}`;

  // Alışveriş listesi: d = bir dönem ya da h.ay
  const listeHTML = (h, d, kisa = false) => {
    const tumAy = d.k === 'ay';
    const alinacak = d.satir.filter(x => x.alinan > 0), evde = d.satir.filter(x => x.alinan === 0);
    const gruplar = {};
    for (const x of alinacak) (gruplar[M[x.id].kategori] ||= []).push(x);
    let govde = '';
    for (const kat of [...new Set(Object.values(M).map(m => m.kategori))]) {
      if (!gruplar[kat]) continue;
      const katTL = gruplar[kat].reduce((s, x) => s + x.tl, 0);
      const satirlar = gruplar[kat].sort((a, b) => b.tl - a.tl).map(x => {
        const m = M[x.id];
        const al = x.adet ? alimYaz(x.id, x.adet) : miktarGoster(x.id, x.alinan);
        const notlar = [];
        if (m.tercih) notlar.push(`🏷️ <b>${kacir(m.tercih.market.toLocaleUpperCase('tr-TR'))} · ${kacir(m.tercih.marka)}</b>`);
        if (x.adet) {
          const pk = paketBirim(m);
          if (x.once > pk * 0.05) notlar.push(`evde ${agirlikYaz(x.id, x.once)} vardı`);
          notlar.push(`${tumAy ? 'ayda' : 'bu dönem'} lazım ${agirlikYaz(x.id, x.lazim)}`);
          if (x.sonra > pk * 0.05) notlar.push(`artan ${agirlikYaz(x.id, x.sonra)} ${tumAy ? 'ay sonunda evde kalır' : 'sonraki alışverişe kalır'}`);
        }
        let buz = '';
        if (m.saklama === 'buzluk' && d.kullanim[x.id]) {
          const yaz = k => `<b>${gunKisa(h, k.i)}</b> ${miktarGoster(x.id, k.q)}`;
          const ku = d.kullanim[x.id];
          const bugun = ku.find(k => k.i === d.g1), yarin = ku.find(k => k.i === d.g1 + 1), sonra = ku.filter(k => k.i > d.g1 + 1);
          buz = `<span class="buz">${[
            bugun && `🍳 ${miktarGoster(x.id, bugun.q)} alışveriş günü pişecek`,
            yarin && `🧊 ${yaz(yarin)} — ertesi gün pişecek, buzdolabında kalsın`,
            sonra.length && `❄️ poşetlere bölüp buzluğa koy: ${sonra.map(yaz).join(' · ')}`,
          ].filter(Boolean).join('<br>')}</span>`;
        }
        return `<tr><td><label class="tik"><input type="checkbox"> <span>${kacir(m.ad)}${notlar.length ? `<span class="ek">${notlar.join(' · ')}</span>` : ''}${buz}</span></label></td>
          <td class="al">${al}</td><td>${tl(x.tl)}</td></tr>`;
      }).join('');
      govde += `<tr class="kat-satir"><td colspan="2">${kacir(kat)}</td><td>${tl(katTL)}</td></tr>${satirlar}`;
    }
    if (d.sabit) govde += fiyatVeri.sabit.map((s, i) => `<tr><td>${kacir(s.ad)}<span class="ek">ayda bir alınır</span></td><td class="al">—</td><td>${tl(+ayar.sabit[i] || 0)}</td></tr>`).join('');
    const evdeHTML = evde.length ? `<details class="evde-var"><summary>✅ Evde var, bu sefer alma (${evde.length} kalem)</summary><ul>${evde.map(x =>
      `<li>${kacir(M[x.id].ad)} — lazım ${agirlikYaz(x.id, x.lazim)}, evde ${agirlikYaz(x.id, x.once)}</li>`).join('')}</ul></details>` : '';
    const taze = d.taze.length ? `
      <div class="taze-kutu"><h3>🐟 Taze alınacaklar — alışveriş gününde değil, pişirileceği gün</h3><ul>${d.taze.map(t =>
        `<li><b>${GUN_TAM[h.gunler[t.i].tarih.getDay()]} ${tarihYaz(h.gunler[t.i].tarih)}</b> (${t.i + 1}. gün): ${miktarGoster(t.id, t.q)} ${adKucuk(t.id)} <span class="soluk">≈ ${tl(malzemeTL(t.id, t.q))}</span></li>`).join('')}</ul>
        <p class="dipnot">${[...new Set(d.taze.map(t => M[t.id].saklama_not).filter(Boolean))].map(kacir).join(' ')}</p></div>` : '';
    return `
      <div class="tablo-kap"><table class="besin alisveris"><thead><tr><th>${tumAy ? 'Ay boyunca alınacaklar' : 'Alışveriş gününde al'}</th><th>Al</th><th>Tutar</th></tr></thead>
      <tbody>${govde}</tbody><tfoot><tr><td colspan="2">${tumAy ? 'Market toplamı (ay)' : 'Kasaya ödenecek'}</td><td>${tl(d.kasaAna)}</td></tr></tfoot></table></div>
      ${evdeHTML}${taze}
      ${d.taze.length ? `<p class="toplam-satir">Taze alınacaklar dahil ${tumAy ? 'ayın' : 'bu dönemin'} toplamı: <b>${tl(d.kasa)}</b></p>` : ''}
      ${kisa ? '' : `<p class="dipnot">Paketli ürünler tam paket alınır (ör. ayçiçek yağı 5 lt, yumurta 30'lu); artan kısım evde kalır ve sonraki alışverişte hesaba katılır. Açık satılan sebze-meyve gerektiği kadar alınır. %${sayi(ayar.fire)} fire payı dahildir.${tumAy ? ` Ay sonunda evde ≈ ${tl(h.kalanDeger)} değerinde ürün kalır.` : ''}</p>`}`;
  };

  // Tek yemek: tarifi olan yemek açılır kart (malzemeler + numaralı adımlar), olmayan tek satır
  const malzemeListesi = mik => `<ul class="malz">${Object.entries(mik).map(([id, q]) => {
    const o = M[id].birim === 'adet' ? '' : (olcuYaz(id, q) || (M[id].tane_gr ? `${sayi(Math.max(1, Math.round(q / M[id].tane_gr)))} tane` : ''));
    return `<li><span class="m-mik">${o || agirlikYaz(id, q)}</span><span class="m-ad">${adKucuk(id)}${o ? ` <span class="gr">${agirlikYaz(id, q)}</span>` : ''}</span></li>`;
  }).join('')}</ul>`;
  // Servis: ortaya mı konur, yoksa kim tabağına ne kadar alır (yetişkin erkek ölçüsü × kişi katsayısı)
  const servisBilgi = ym => {
    const sv = ym.servis;
    if (!sv || sv.tip === 'ortaya') return { etiket: '<span class="y-ortaya" title="Ortaya konur, herkes kendi alır">ortaya</span>', tabak: '' };
    const kisiler = plan.kisiler.filter(k => ayar.kisi[k.id] > 0);
    const pay = k => sv.tam ? Math.max(1, Math.round(sv.miktar * k.kat)) : sv.miktar * k.kat;
    const payYaz = c => sv.tam ? sayi(c) : kesir(c);
    const toplam = kisiler.reduce((s, k) => s + ayar.kisi[k.id] * pay(k), 0);
    const hacim = sv.ml ? ` (≈ ${sayi(Math.round(toplam * sv.ml / 100) / 10, 1)} lt)` : '';
    const cikan = `${payYaz(toplam)} ${sv.birim}${hacim}`;
    const satir = kisiler.map(k => `<li><span>${kacir(k.kisa || k.ad)}${ayar.kisi[k.id] > 1 ? ` <small>×${ayar.kisi[k.id]}</small>` : ''}</span><b>${payYaz(pay(k))} ${sv.birim}</b></li>`).join('');
    return {
      etiket: `<span class="y-cikan" title="Bu kadar çıkar">≈ ${cikan}</span>`,
      tabak: `<div class="tabak"><h4>🍽️ Tabaklara, kişi başı <small>— tencereden ≈ ${cikan} çıkar</small></h4><ul>${satir}</ul></div>`,
      kisa: kisiler.map(k => `${kacir(k.kisa || k.ad)} ${payYaz(pay(k))}`).join(' · ') + ` ${sv.birim}`,
    };
  };
  const yemekHTML = y => {
    const ym = y.did ? yemek[y.did] : { ad: y.ad, servis: { tip: 'ortaya' } };
    const sv = servisBilgi(ym);
    if (!ym.adimlar?.length) return `<div class="yemek basit"><div class="y-bas"><b>${kacir(ym.ad)}</b><span class="y-sag">${sv.etiket}<span class="y-tl">${tl(y.tl)}</span></span></div>
      <div class="y-kisa">${Object.entries(y.mik).map(([id, q]) => `${miktarGoster(id, q, true)} ${adKucuk(id)}`).join(' · ')}${ym.yapilis ? ` <span class="soluk">— ${kacir(ym.yapilis)}</span>` : ''}</div>
      ${sv.kisa ? `<div class="y-kisa">🍽️ ${sv.kisa}</div>` : ''}</div>`;
    return `<details class="yemek"><summary class="y-bas"><b>${kacir(ym.ad)}</b><span class="y-sag">${sv.etiket}${ym.sure_dk ? `<span class="y-sure">⏱ ${sureYaz(ym.sure_dk)}</span>` : ''}<span class="y-tl">${tl(y.tl)}</span></span></summary>
      <div class="y-ic">${sv.tabak}<h4>Malzemeler</h4>${malzemeListesi(y.mik)}<h4>Yapılışı</h4><ol class="adim">${ym.adimlar.map(a => `<li>${kacir(a)}</li>`).join('')}</ol></div></details>`;
  };

  // Bir günün tam görünümü
  const gunHTML = (h, i) => {
    const g = h.gunler[i];
    const yarin = h.gunler[i + 1];
    const kartlar = [];
    if (i % N === 0) {
      const d = h.donemler[Math.floor(i / N)];
      kartlar.push(`<details class="kart-uyari alisveris-kart"><summary>🛒 <b>Bugün alışveriş günü</b> — ${d.g1 + 1}–${d.g2 + 1}. gün (${aralik(h, d)}) için kasaya ≈ <b>${tl(d.kasaAna)}</b>${d.taze.length ? ` + taze ${tl(d.tazeTL)}` : ''} <span class="ac-kapa">listeyi göster</span></summary>${listeHTML(h, d, true)}</details>`);
    }
    if (g.taze.length) kartlar.push(`<div class="kart-uyari taze">🐟 <b>Bugün taze al:</b> ${g.taze.map(id => `${miktarGoster(id, g.mal[id])} ${adKucuk(id)}`).join(', ')}<span class="soluk"> — ${kacir(g.aksam)}</span></div>`);
    if (yarin) {
      // Yarın yeni alışveriş varsa ya da bugün alışveriş günüyse (et buzdolabında) buzluktan çıkarılacak bir şey yok
      const buz = Object.keys(yarin.mal).filter(id => M[id].saklama === 'buzluk' && (i + 1) % N > 1);
      if (buz.length) kartlar.push(`<div class="kart-uyari buzluk">❄️ <b>Bu akşam buzluktan buzdolabına al</b> (yarın: ${kacir(yarin.aksam)}): ${buz.map(id => `${miktarGoster(id, yarin.mal[id])} ${adKucuk(id)}`).join(', ')}</div>`);
    }
    return `
      <div class="gun-gezgin">
        <button class="btn" data-git="${i - 1}" ${i === 0 ? 'disabled' : ''}>‹</button>
        <div><b>${i + 1}. gün</b> · ${GUN_TAM[g.tarih.getDay()]} ${g.tarih.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' })}${i === bugunIndex() ? ' <span class="rozet">bugün</span>' : ''}</div>
        <button class="btn" data-git="${i + 1}" ${i === G - 1 ? 'disabled' : ''}>›</button>
      </div>
      ${kartlar.join('')}
      <div class="ozet-kutular">
        <div class="kutu"><b>${tl(g.tl)}</b><span>bugün tüketilen</span></div>
        <div class="kutu"><b>${sayi(h.kisiSayisi)} kişi</b><span>${sayi(h.porsiyon, 2)} porsiyon yapılır</span></div>
        <div class="kutu"><b>${sayi(Math.round(g.kcal))} kcal</b><span>yetişkin erkek (kadın ≈ ${sayi(Math.round(g.kcal * 0.82))})</span></div>
      </div>
      <div class="ogun-izgara">
      ${g.ogunler.map(o => `<section class="panel ogun"><h3>${o.oad}<span>${tl(o.yemekler.reduce((s, y) => s + y.tl, 0) + (o.oid === 'gece' && plan.hane_meyve ? h.meyveO.tl * h.fireK : 0))}</span></h3>
        <div class="yemekler">${o.yemekler.map(y => yemekHTML(y)).join('')}
          ${o.oid === 'gece' && plan.hane_meyve ? yemekHTML({ did: null, ad: 'Meyve (bütün aile)', mik: meyve, tl: h.meyveO.tl * h.fireK }) : ''}</div></section>`).join('')}
      </div>
      <p class="dipnot">Miktarlar ${sayi(h.kisiSayisi)} kişi (${sayi(h.porsiyon, 2)} porsiyon) içindir; su bardağı 200 ml, yemek kaşığı 15 ml. Kişi sayısını ⚙️ Ayarlar'dan değiştir.</p>`;
  };

  // ---- Sekmeler
  const SEKME = {
    bugun: () => {
      const ciz = () => {
        const h = hesapla(); seritCiz(h);
        ic.innerHTML = gunHTML(h, secGun);
        history.replaceState(null, '', `#/plan/bugun?gun=${secGun + 1}`);
      };
      ic.addEventListener('click', e => {
        const g = e.target.closest('[data-git]')?.dataset.git; if (g == null) return;
        secGun = Math.min(G - 1, Math.max(0, +g)); ciz(); window.scrollTo(0, 0);
      });
      ciz();
    },

    menu: () => {
      const h = hesapla(); seritCiz(h);
      const bi = bugunIndex();
      let html = '';
      h.gunler.forEach((g, i) => {
        if (i % N === 0) {
          const d = h.donemler[i / N];
          html += `<a class="menu-alisveris" href="#/plan/alisveris?d=${d.k}">🛒 Alışveriş günü · ${aralik(h, d)} · ≈ ${tl(d.kasa)}<span>listeyi aç ›</span></a>`;
        }
        html += `<a class="menu-gun ${i === bi ? 'bugun' : ''}" href="#/plan/bugun?gun=${i + 1}">
          <span class="gun-no">${i + 1}</span><span class="gun-tarih">${GUN_ADI[g.tarih.getDay()]} ${tarihYaz(g.tarih)}</span>
          <span class="gun-yemek">${kacir(g.aksam)}${g.taze.length ? ' <span title="Taze balık günü">🐟</span>' : ''}</span><span class="gun-tl">${tl(g.tl)}</span></a>`;
      });
      ic.innerHTML = `<section class="panel"><p class="dipnot">Güne dokununca o günün bütün öğünleri, miktarları ve yapılışı açılır. 🐟 = taze balık günü.</p><div class="menu-liste">${html}</div></section>`;
    },

    alisveris: () => {
      const ciz = () => {
        const h = hesapla(); seritCiz(h);
        secDonem = Math.min(secDonem, h.donemler.length);
        const dh = secDonem === h.donemler.length ? h.ay : h.donemler[secDonem];
        ic.innerHTML = `
          <section class="panel">
            <h2>Alışveriş günleri</h2>
            <div class="donem-sec">${h.donemler.map(d => `<button data-d="${d.k}" class="${d.k === secDonem ? 'secili' : ''}">
              <b>${GUN_ADI[h.gunler[d.g1].tarih.getDay()]} ${tarihYaz(h.gunler[d.g1].tarih)}</b><small>${d.g1 + 1}–${d.g2 + 1}. gün · ${tl(d.kasa)}</small></button>`).join('')}
              <button data-d="${h.donemler.length}" class="${secDonem === h.donemler.length ? 'secili' : ''}"><b>Tüm ay</b><small>${G} gün · ${tl(h.ay.kasa)}</small></button></div>
          </section>
          <section class="panel">${secDonem < h.donemler.length ? `<h2>🛒 ${GUN_TAM[h.gunler[dh.g1].tarih.getDay()]} ${tarihYaz(h.gunler[dh.g1].tarih)} alışverişi <span class="soluk">(${aralik(h, h.donemler[secDonem])})</span></h2>` : '<h2>Bütün ayın ihtiyacı</h2>'}
            ${listeHTML(h, dh)}</section>`;
        history.replaceState(null, '', `#/plan/alisveris?d=${secDonem}`);
      };
      ic.addEventListener('click', e => { const d = e.target.closest('[data-d]')?.dataset.d; if (d != null) { secDonem = +d; ciz(); } });
      ciz();
    },

    defter: () => {
      const ciz = () => {
        const h = hesapla(); seritCiz(h);
        let topPlan = 0, topOdenen = 0;
        const satir = h.donemler.map(d => {
          const p = d.kasa, o = ayar.odenen[d.k]; topPlan += p; if (o) topOdenen += o;
          const fark = o ? o - p : null;
          return `<tr><td><a href="#/plan/alisveris?d=${d.k}">${GUN_ADI[h.gunler[d.g1].tarih.getDay()]} ${tarihYaz(h.gunler[d.g1].tarih)}</a><span class="ek-satir">${d.g1 + 1}–${d.g2 + 1}. gün</span></td><td>${tl(p)}</td>
            <td><input type="number" inputmode="decimal" min="0" step="1" data-o="${d.k}" value="${o ?? ''}" placeholder="—"></td>
            <td class="${fark == null ? '' : fark > 0 ? 'fazla' : 'az'}">${fark == null ? '—' : (fark > 0 ? '+' : '') + tl(fark)}</td></tr>`;
        }).join('');
        ic.innerHTML = `<section class="panel"><h2>Harcama defteri</h2>
          <p class="dipnot">Her alışverişten sonra kasada ödediğin tutarı yaz (o dönemde aldığın taze balık dahil); planla farkı görürsün. Bu tarayıcıda saklanır.</p>
          <div class="tablo-kap"><table class="besin" id="defter"><thead><tr><th>Alışveriş</th><th>Plan</th><th>Ödenen</th><th>Fark</th></tr></thead>
          <tbody>${satir}</tbody><tfoot><tr><td>Toplam</td><td>${tl(topPlan)}</td><td>${topOdenen ? tl(topOdenen) : '—'}</td><td class="${topOdenen ? (topOdenen > topPlan ? 'fazla' : 'az') : ''}">${topOdenen ? (topOdenen > topPlan ? '+' : '') + tl(topOdenen - topPlan) : ''}</td></tr></tfoot></table></div></section>`;
      };
      ic.addEventListener('change', e => {
        const k = e.target.dataset.o; if (k == null) return;
        const v = parseFloat(e.target.value);
        if (v > 0) ayar.odenen[k] = v; else delete ayar.odenen[k];
        kaydet(); ciz();
      });
      ciz();
    },

    fiyatlar: () => {
      ic.innerHTML = `
        <section class="panel">
          <div class="kaynak-sec"><span>Hesapta kullanılacak fiyat:</span><div class="hizli" id="kaynaklar"></div></div>
          <div class="fiyat-butonlar">
            <button class="btn" id="fiyatIndir">⬇️ Fiyat dosyasını indir</button>
            <label class="btn">⬆️ Fiyat dosyası yükle<input type="file" id="fiyatYukle" accept=".json,application/json" hidden></label>
            <button class="btn" id="fiyatSifirla">Market fiyatlarına dön</button>
          </div>
          <p class="dipnot">Market fiyatları <a href="https://marketfiyati.org.tr" target="_blank" rel="noopener">Market Fiyatı (TÜBİTAK)</a> sitesinden; her markette o malzemenin en ucuz uygun ürünü (ürün adı için fiyatın üstüne gel). "Kullanılan" sütununa kendi fiyatını yazarsan hesap ona göre yapılır; ✕ ile market fiyatına dönersin. Fiyat tarihi: <b id="fiyatTarih"></b></p>
          <div class="tablo-kap"><table class="besin fiyat-tablo" id="fiyatlar"></table></div>
          <p class="dipnot">Market fiyatlarını yenilemek için projede <code>python3 araclar/fiyat_guncelle.py</code> çalıştır. Kendi fiyatlarını kalıcı yapmak için indirdiğin dosyayı <code>plan/fiyatlar.json</code> yerine koy.</p>
        </section>`;
      const ft = document.getElementById('fiyatlar');
      const hucre = (id, k) => { const v = M[id].marketler?.[k]; return v ? `<td class="mf" data-k="${k}" title="${kacir(v.urun)} — raf fiyatı ${sayi(v.raf, 2)} TL">${sayi(v.fiyat, 2)}</td>` : `<td class="mf soluk" data-k="${k}">—</td>`; };
      let kat = null, satir = '';
      for (const [id, m] of Object.entries(M)) {
        if (m.kategori !== kat) { kat = m.kategori; satir += `<tr class="kat-satir"><td colspan="${SUTUN.length + 2}">${kacir(kat)}</td></tr>`; }
        satir += `<tr data-id="${id}"><td>${kacir(m.ad)} <span class="soluk">/${m.birim}</span></td>${SUTUN.map(([k]) => hucre(id, k)).join('')}
          <td class="kullanilan"><input type="number" inputmode="decimal" min="0" step="0.5" data-f="${id}"><button class="sil" data-sil="${id}" title="Market fiyatına dön">✕</button></td></tr>`;
        if (m.paketler) satir += `<tr class="paket-satir"><td colspan="${SUTUN.length + 2}">🏷️ ${m.tercih ? `<b>${kacir(m.tercih.market.toLocaleUpperCase('tr-TR'))} · ${kacir(m.tercih.marka)}</b> — ` : ''}paket raf fiyatları:
          ${m.paketler.map((p, j) => `<label title="${kacir(p.urun || '')}">${kacir(p.ad)} <input type="number" inputmode="decimal" min="0" step="0.5" data-p="${id}" data-j="${j}"> TL</label>`).join(' ')}
          ${m.tercih?.not ? `<span class="ek">${kacir(m.tercih.not)}</span>` : ''}</td></tr>`;
      }
      satir += `<tr class="kat-satir"><td colspan="${SUTUN.length + 2}">Aylık sabit</td></tr>` + fiyatVeri.sabit.map((s, i) =>
        `<tr><td>${kacir(s.ad)}</td>${SUTUN.map(() => '<td></td>').join('')}<td class="kullanilan"><input type="number" min="0" step="10" data-s="${i}"> /ay</td></tr>`).join('');
      ft.innerHTML = `<thead><tr><th>Malzeme (TL)</th>${SUTUN.map(([, ad]) => `<th>${ad}</th>`).join('')}<th>Kullanılan</th></tr></thead><tbody>${satir}</tbody>`;

      const guncelle = (yaz = true) => {
        seritCiz(hesapla());
        document.getElementById('kaynaklar').innerHTML = MARKETLER.map(([k, ad]) => `<button data-kaynak="${k}" class="${k === ayar.kaynak ? 'secili' : ''}">${ad}</button>`).join('');
        document.getElementById('fiyatTarih').textContent = ayar.fiyatTarih ? new Date(ayar.fiyatTarih + 'T12:00:00').toLocaleDateString('tr-TR') : '—';
        ft.querySelectorAll('td.mf').forEach(td => td.classList.toggle('secili-sutun', td.dataset.k === ayar.kaynak));
        ft.querySelectorAll('tr[data-id]').forEach(tr => {
          const id = tr.dataset.id, inp = tr.querySelector('input');
          tr.classList.toggle('elle', ayar.elle[id] != null || !!ayar.paketElle[id] && Object.keys(ayar.paketElle[id]).length > 0);
          if (yaz || document.activeElement !== inp) inp.value = +fiyat(id).toFixed(2);
        });
        ft.querySelectorAll('input[data-s]').forEach(i => { if (yaz || document.activeElement !== i) i.value = ayar.sabit[i.dataset.s]; });
        ft.querySelectorAll('input[data-p]').forEach(i => { if (yaz || document.activeElement !== i) i.value = +paketFiyat(i.dataset.p, +i.dataset.j).toFixed(2); });
      };
      ic.addEventListener('input', e => {
        const v = parseFloat(e.target.value); if (!(v >= 0)) return;
        if (e.target.dataset.f) ayar.elle[e.target.dataset.f] = v;
        else if (e.target.dataset.p) { const id = e.target.dataset.p; delete ayar.elle[id]; (ayar.paketElle[id] ||= {})[e.target.dataset.j] = v; }
        else if (e.target.dataset.s) ayar.sabit[+e.target.dataset.s] = v;
        else return;
        ayar.fiyatTarih = isoGun(new Date()); kaydet(); guncelle(false);
      });
      ic.addEventListener('click', e => {
        const sil = e.target.dataset.sil;
        if (sil) { delete ayar.elle[sil]; delete ayar.paketElle[sil]; kaydet(); guncelle(); return; }
        const k = e.target.closest('[data-kaynak]')?.dataset.kaynak;
        if (k) { ayar.kaynak = k; kaydet(); guncelle(); }
      });
      document.getElementById('fiyatSifirla').addEventListener('click', () => {
        if (!confirm('Elle yazdığın bütün fiyatlar silinip market fiyatlarına dönülsün mü?')) return;
        ayar.elle = {}; ayar.paketElle = {}; ayar.kaynak = 'orta'; ayar.sabit = varsayilanSabit(); ayar.fiyatTarih = fiyatVeri.guncelleme || '';
        kaydet(); guncelle();
      });
      document.getElementById('fiyatIndir').addEventListener('click', () => {
        const veri = { ...fiyatVeri, guncelleme: ayar.fiyatTarih || isoGun(new Date()),
          malzemeler: Object.fromEntries(Object.entries(M).map(([id, m]) => [id, { ...m, fiyat: +fiyat(id).toFixed(2),
            ...(m.paketler ? { paketler: m.paketler.map((p, j) => ({ ...p, fiyat: +paketFiyat(id, j).toFixed(2) })) } : {}) }])),
          sabit: fiyatVeri.sabit.map((s, i) => ({ ...s, tutar: +ayar.sabit[i] || 0 })) };
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([JSON.stringify(veri, null, 1)], { type: 'application/json' }));
        a.download = 'fiyatlar.json'; a.click(); URL.revokeObjectURL(a.href);
      });
      document.getElementById('fiyatYukle').addEventListener('change', async e => {
        const f = e.target.files[0]; if (!f) return;
        try {
          const veri = JSON.parse(await f.text());
          let n = 0;
          for (const [id, m] of Object.entries(veri.malzemeler || {})) if (M[id] && +m.fiyat >= 0) {
            if (M[id].paketler && m.paketler) {   // paketli: paket raf fiyatları
              delete ayar.elle[id]; ayar.paketElle[id] = {};
              m.paketler.forEach((p, j) => { if (M[id].paketler[j] && +p.fiyat >= 0 && Math.abs(+p.fiyat - (M[id].paketler[j].fiyat ?? -1)) > 0.005) ayar.paketElle[id][j] = +p.fiyat; });
            } else if (Math.abs(+m.fiyat - kaynakFiyat(id)) > 0.005) ayar.elle[id] = +m.fiyat; else delete ayar.elle[id];
            n++;
          }
          (veri.sabit || []).forEach((s, i) => { if (i < ayar.sabit.length && +s.tutar >= 0) ayar.sabit[i] = +s.tutar; });
          ayar.fiyatTarih = veri.guncelleme || isoGun(new Date());
          kaydet(); guncelle();
          alert(`${n} fiyat yüklendi.`);
        } catch (h) { alert('Dosya okunamadı: ' + h.message); }
        e.target.value = '';
      });
      guncelle();
    },

    ayarlar: () => {
      ic.innerHTML = `
        <section class="panel"><h2>Evde kimler var?</h2>
          <div class="kisiler">${plan.kisiler.map(k => `
            <label class="kisi"><span>${kacir(k.ad)}<small>porsiyon ×${sayi(k.kat, 2)}</small></span>
              <input type="number" inputmode="numeric" min="0" max="20" data-k="${k.id}" value="${ayar.kisi[k.id] || 0}"></label>`).join('')}</div>
          <div class="ayar">
            <label>Planın 1. günü: <input id="baslangic" type="date" value="${ayar.baslangic}"></label>
            <label>Fire / artık payı: <input id="fire" type="number" min="0" max="30" value="${ayar.fire}"> %</label>
          </div>
          <p class="dipnot" id="karsilastir"></p>
        </section>
        <section class="panel notlar"><h2>Bu menü neye göre hazırlandı?</h2><ul>
          <li>Yemekler senin listenden seçildi. Aralıkta olduğumuz için patlıcan, biber dolması, taze fasulye, semizotu gibi yaz yemekleri yok; mevsimi gelince eklenebilir.</li>
          <li>Haftada 2 balık (hamsi ve istavritin mevsimi), 2 tavuk, 2–3 kuru baklagil var. Kırmızı et haftada 1–2 öğün, sebzelerin içinde az kıyma olarak.</li>
          <li>Günde iki öğün var: doyurucu bir kahvaltı ve çorbalı akşam yemeği. Gece çayının yanında meyve ve kuruyemiş, cumartesi kısır, pazar ev tatlısı var. Lise öğrencisi okulda öğle yiyorsa ona ayrıca beslenme konabilir.</li>
          <li>Alışveriş ${N} günde bir yapılır. Paketli ürünler (yağ, bakliyat, yumurta, yufka…) tam paket alınır, artanı evde kalır ve sonraki alışverişte hesaba katılır. Kıyma ve tavuk alışveriş günü alınır, pişeceği güne göre bölünüp buzluğa konur. Balık taze olsun diye pişirileceği gün alınır.</li>
          <li>Meyve bütün aile için hesaplandı: her gün ${plan.hane_meyve ? Object.entries(plan.hane_meyve.tane).map(([id, n]) => `${n} ${adKucuk(id)}`).join(', ') : ''}. </li>
          <li>Lise öğrencisi büyüme çağında olduğu için tam yetişkin porsiyonu yer. Kadın porsiyonu erkeğinkinin %82'si (TÜRK-İŞ oranı).</li>
          <li>Fiyatlar zincir marketlerin raf fiyatlarıdır. Paketli tam buğday ekmeği pahalıdır (~200 TL/kg); fırından alıyorsan 💲 Fiyatlar'dan kendi fiyatını yaz.</li>
          <li>Kalori ve protein yaklaşık değerlerdir. Diyabet, tansiyon, alerji gibi özel bir durum varsa diyetisyene danış.</li>
        </ul></section>`;
      const karsilastir = h => {
        const turkis = { erkek: 11780.71, kadin: 9692.92, lise: 11649.46, cocuk: 9700, kucuk: 6384.86 };
        const ti = plan.kisiler.reduce((s, k) => s + (ayar.kisi[k.id] || 0) * (turkis[k.id] || 0), 0);
        document.getElementById('karsilastir').innerHTML = ti
          ? `TÜRK-İŞ'in Kasım 2026 hesabına göre bu evin sağlıklı beslenmesi için gereken aylık gıda harcaması ≈ <b>${tl(ti)}</b> (Ankara, daha geniş sepet). Bu menünün aylık alışverişi ≈ <b>${tl(h.ay.kasa)}</b>.` : '';
      };
      const yenile = () => { const h = hesapla(); seritCiz(h); karsilastir(h); };
      ic.addEventListener('input', e => {
        if (e.target.dataset.k) { ayar.kisi[e.target.dataset.k] = Math.max(0, parseInt(e.target.value) || 0); }
        else if (e.target.id === 'fire') { const v = parseFloat(e.target.value); if (!(v >= 0)) return; ayar.fire = v; }
        else return;
        kaydet(); yenile();
      });
      document.getElementById('baslangic').addEventListener('change', e => { if (e.target.value) { ayar.baslangic = e.target.value; kaydet(); yenile(); } });
      yenile();
    },
  };
  SEKME[sekme]();
}

// ---------- Yönlendirme ----------
async function yonlendir() {
  const [yol, sorgu] = (location.hash.slice(1) || '/').split('?');
  const params = new URLSearchParams(sorgu || '');
  const parca = yol.split('/').filter(Boolean);
  try {
    if (parca[0] === 'plan') await planSayfasi(parca[1], params);
    else if (parca[0] === 'tarif' && parca[1]) await tarifSayfasi(decodeURIComponent(parca[1]), params);
    else { document.title = 'Yemek Tarifleri'; await anaSayfa(); }
  } catch (h) {
    app.innerHTML = `<p>Bir sorun oldu: ${kacir(h.message)}</p>`;
  }
}
let sonYol = null;
window.addEventListener('hashchange', () => {
  const yol = location.hash.split('?')[0];
  // Plan sekmelerinde aynı sekmeye tekrar dokunmak da yeniden çizer (ör. "Bugün" → bugüne dön)
  if (yol !== sonYol || yol.startsWith('#/plan')) { if (yol !== sonYol) window.scrollTo(0, 0); sonYol = yol; yonlendir(); }
});
sonYol = location.hash.split('?')[0];
yonlendir();
