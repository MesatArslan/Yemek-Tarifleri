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
// Veri: plan/aylik.json (menü), plan/yemekler.json (1 porsiyon malzeme + yapılış), plan/fiyatlar.json (fiyat + besin)
const PLAN_KAYIT = 'aylik-plan-ayar';
const GUN_ADI = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
const tl = n => `${sayi(Math.round(n))} TL`;
const tarihYaz = d => d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' });

function sonrakiPazartesi() {
  const d = new Date(); d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function planSayfasi() {
  const [plan, fiyatVeri, yemek] = await Promise.all([getir('plan/aylik.json'), getir('plan/fiyatlar.json'), getir('plan/yemekler.json')]);
  document.title = `${plan.ad} — Yemek Tarifleri`;
  const M = fiyatVeri.malzemeler;
  const MARKETLER = [['orta', 'A101–BİM–ŞOK ortası'], ['a101', 'A101'], ['bim', 'BİM'], ['sok', 'ŞOK'], ['migros', 'Migros'], ['enucuz', 'Her ürün en ucuz yerden']];
  const SUTUN = [['a101', 'A101'], ['bim', 'BİM'], ['sok', 'ŞOK'], ['migros', 'Migros']];
  const varsayilanSabit = () => fiyatVeri.sabit.map(x => x.tutar);
  let kayit = {};
  try { kayit = JSON.parse(localStorage.getItem(PLAN_KAYIT)) || {}; } catch {}
  const ayar = {
    kisi: Object.fromEntries(plan.kisiler.map(k => [k.id, kayit.kisi?.[k.id] ?? k.varsayilan])),
    baslangic: kayit.baslangic || sonrakiPazartesi(),
    fire: kayit.fire ?? 5,
    elle: kayit.elle || {},          // kullanıcının kendi yazdığı fiyatlar (varsa bunlar geçerli)
    kaynak: kayit.kaynak || 'orta',
    sabit: kayit.sabit || varsayilanSabit(),
    fiyatTarih: kayit.fiyatTarih || fiyatVeri.guncelleme || '',
    odenen: kayit.odenen || {},
    donem: 0,
  };
  const kaydet = () => localStorage.setItem(PLAN_KAYIT, JSON.stringify({
    kisi: ayar.kisi, baslangic: ayar.baslangic, fire: ayar.fire, elle: ayar.elle, kaynak: ayar.kaynak, sabit: ayar.sabit, fiyatTarih: ayar.fiyatTarih, odenen: ayar.odenen }));

  // Alışveriş dönemleri: her N günde bir (ör. 1–4, 5–8 … 29–30)
  const N = plan.alisveris_gun || 7, G = plan.gunler.length;
  const DONEMLER = [[1, G, 'Tüm ay']];
  for (let g = 1; g <= G; g += N) DONEMLER.push([g, Math.min(G, g + N - 1), `${g}–${Math.min(G, g + N - 1)}. gün`]);

  const miktarGoster = (id, q) => {
    const m = M[id];
    if (m.birim === 'adet') return `${sayi(q < 1 ? Math.round(q * 10) / 10 : Math.ceil(q - 0.05), 1)} adet`;
    const ana = miktarYaz({ miktar: q, birim: m.birim === 'kg' ? 'gr' : 'ml' }, 1).ana;
    return m.tane_gr ? `${ana} (≈ ${sayi(Math.round(q / m.tane_gr))} tane)` : ana;
  };
  const kaynakFiyat = (id, k = ayar.kaynak) => {
    const m = M[id], mk = m.marketler || {};
    if (k === 'enucuz') { const v = Object.values(mk).map(x => x.fiyat); return v.length ? Math.min(...v) : m.fiyat; }
    return k === 'orta' ? m.fiyat : (mk[k]?.fiyat ?? m.fiyat);
  };
  const fiyat = id => ayar.elle[id] ?? kaynakFiyat(id);
  const malzemeTL = (id, q) => (M[id].birim === 'adet' ? q : q / 1000) * (fiyat(id) || 0);
  const malzemeGr = (id, q) => M[id].birim === 'adet' ? q * (M[id].adet_gr || 0) : q;
  const besinTopla = mal => Object.entries(mal).reduce((s, [id, q]) => {
    s.tl += malzemeTL(id, q); s.kcal += M[id].kcal * malzemeGr(id, q) / 100; s.protein += M[id].protein * malzemeGr(id, q) / 100; return s;
  }, { tl: 0, kcal: 0, protein: 0 });
  const meyve = plan.hane_meyve ? Object.fromEntries(Object.entries(plan.hane_meyve.tane).map(([id, n]) => [id, n * (M[id].tane_gr || 0)])) : {};

  app.innerHTML = `
    <a class="geri" href="#/">← Tüm tarifler</a>
    <h1>🗓️ ${kacir(plan.ad)}</h1>
    <p class="ozet">Evin 30 günlük kahvaltı, öğle, ara öğün ve akşam menüsü. Her gün kaç porsiyon yapılacağı, hangi malzemeden ne kadar gideceği, yemeğin yapılışı ve o günün maliyeti burada. Altta ${N} günde bir yapılacak alışverişin listesi ve harcama defteri var.</p>
    <section class="panel">
      <h2>Evde kimler var?</h2>
      <div class="kisiler" id="kisiler"></div>
      <div class="ayar">
        <label>Başlangıç: <input id="baslangic" type="date" value="${ayar.baslangic}"></label>
        <label>Fire / artık payı: <input id="fire" type="number" min="0" max="30" value="${ayar.fire}"> %</label>
        <button class="btn yazdir" onclick="window.print()">🖨️ Yazdır</button>
      </div>
      <div class="kaynak-sec"><span>Fiyatlar:</span><div class="hizli" id="kaynaklar"></div></div>
      <div class="ozet-kutular" id="planKutular"></div>
      <p class="dipnot" id="karsilastir"></p>
    </section>
    <section class="panel"><h2>Gün gün menü</h2><p class="dipnot">Güne dokununca öğünler, yapılacak miktarlar ve yapılışı açılır.</p><div id="gunler"></div></section>
    <section class="panel"><h2>Alışveriş listesi</h2><div class="hizli" id="donemler"></div><div id="alisveris"></div></section>
    <section class="panel"><h2>Harcama defteri</h2><p class="dipnot">Her alışverişten sonra kasada ödediğin tutarı yaz; planla farkı görürsün. Bu tarayıcıda saklanır.</p><div class="tablo-kap"><table class="besin" id="defter"></table></div></section>
    <section class="panel"><h2>Fiyatlar (TL)</h2>
      <p class="dipnot">Market fiyatları <a href="https://marketfiyati.org.tr" target="_blank" rel="noopener">Market Fiyatı (TÜBİTAK)</a> sitesinden alındı; her markette o malzemenin en ucuz uygun ürünü (ürün adı için fiyatın üstüne gel). "Kullanılan" sütununa kendi ödediğin fiyatı yazarsan hesap ona göre yapılır ve bu tarayıcıda saklanır; ✕ ile market fiyatına dönersin. Fiyat tarihi: <b id="fiyatTarih"></b></p>
      <div class="fiyat-butonlar">
        <button class="btn" id="fiyatIndir">⬇️ Fiyat dosyasını indir</button>
        <label class="btn">⬆️ Fiyat dosyası yükle<input type="file" id="fiyatYukle" accept=".json,application/json" hidden></label>
        <button class="btn" id="fiyatSifirla">Varsayılana dön</button>
      </div>
      <div class="tablo-kap"><table class="besin fiyat-tablo" id="fiyatlar"></table></div>
      <p class="dipnot">Market fiyatlarını yenilemek için projede <code>python3 araclar/fiyat_guncelle.py</code> çalıştır. Kendi fiyatlarını kalıcı yapmak için indirdiğin dosyayı <code>plan/fiyatlar.json</code> yerine koy.</p></section>
    <section class="panel notlar"><h2>Bu menü neye göre hazırlandı?</h2><ul>
      <li>Yemekler senin listenden seçildi. Aralıkta olduğumuz için patlıcan, biber dolması, taze fasulye, semizotu gibi yaz yemekleri yok; mevsimi gelince eklenebilir.</li>
      <li>Haftada 2 balık (hamsi ve istavritin mevsimi), 2 tavuk, 2–3 kuru baklagil var. Kırmızı et haftada 1–2 öğün, sebzelerin içinde az kıyma olarak.</li>
      <li>Meyve bütün aile için hesaplandı: her gün ${plan.hane_meyve ? Object.entries(plan.hane_meyve.tane).map(([id, n]) => `${n} ${M[id].ad.toLocaleLowerCase('tr-TR')}`).join(', ') : ''}. Kuruyemiş ve süt ürünü her gün ara öğünde var, pazar günleri ev tatlısı var.</li>
      <li>Ekmek tam buğday, pilavların çoğu bulgur, kızartma haftada en çok 1 kez (balık).</li>
      <li>Lise öğrencisi büyüme çağında olduğu için tam yetişkin porsiyonu yer. Okulda yiyorsa öğle porsiyonu beslenme çantasına konabilir (mücver, börek, gözleme, kısır uygun).</li>
      <li>Kadın porsiyonu erkek porsiyonunun %82'si alındı (TÜRK-İŞ gıda harcaması oranı).</li>
      <li>Fiyatlar zincir marketlerin bugünkü raf fiyatlarıdır. Paketli tam buğday ekmeği pahalıdır (~200 TL/kg); fırından alıyorsan "Kullanılan" sütununa kendi fiyatını yaz. Taze balık zincirlerde az bulunduğu için balıkçı fiyatını yazman daha doğru olur.</li>
      <li>Kalori ve protein malzemelerden hesaplanmış yaklaşık değerlerdir. Diyabet, tansiyon, alerji gibi özel bir durum varsa diyetisyene danış.</li>
    </ul></section>
  `;

  const hesapla = () => {
    const porsiyon = plan.kisiler.reduce((s, k) => s + (ayar.kisi[k.id] || 0) * k.kat, 0);
    const kisiSayisi = plan.kisiler.reduce((s, k) => s + (ayar.kisi[k.id] || 0), 0);
    const fireK = 1 + ayar.fire / 100;
    const meyveO = besinTopla(meyve);
    const bas = new Date(ayar.baslangic + 'T12:00:00');
    const gunler = plan.gunler.map((g, i) => {
      const tarih = new Date(bas); tarih.setDate(bas.getDate() + i);
      let tutar = meyveO.tl * fireK, kcal = 0, protein = 0;
      const ogunler = plan.ogunler.map(([oid, oad]) => ({ oid, oad, yemekler: g[oid].map(did => {
        const o = besinTopla(yemek[did].malzemeler);
        tutar += o.tl * porsiyon * fireK; kcal += o.kcal; protein += o.protein;
        return { did, tl: o.tl * porsiyon * fireK };
      }) }));
      return { i, tarih, ogunler, tl: tutar, kcal, protein, baslik: g.aksam.slice(0, 2).map(d => yemek[d].ad).join(' · ') };
    });
    const sabitTL = ayar.sabit.reduce((s, x) => s + (+x || 0), 0);
    // Dönem malzeme toplamı
    const donemTopla = (g1, g2) => {
      const top = {};
      const ekle = (id, q) => { top[id] = (top[id] || 0) + q; };
      for (const g of plan.gunler.slice(g1 - 1, g2)) {
        for (const [oid] of plan.ogunler) for (const did of g[oid])
          for (const [id, q] of Object.entries(yemek[did].malzemeler)) ekle(id, q * porsiyon * fireK);
        for (const [id, q] of Object.entries(meyve)) ekle(id, q * fireK);
      }
      const sabitPay = sabitTL * (g2 - g1 + 1) / G;
      return { top, tutar: Object.entries(top).reduce((s, [id, q]) => s + malzemeTL(id, q), 0) + sabitPay, sabitPay };
    };
    return { porsiyon, kisiSayisi, fireK, meyveO, gunler, sabitTL, donemTopla };
  };

  const ciz = () => {
    const h = hesapla();
    document.getElementById('kisiler').innerHTML = plan.kisiler.map(k => `
      <label class="kisi"><span>${kacir(k.ad)}<small>porsiyon ×${sayi(k.kat, 2)}</small></span>
        <input type="number" min="0" max="20" data-k="${k.id}" value="${ayar.kisi[k.id] || 0}"></label>`).join('');
    const aylik = h.donemTopla(1, G).tutar;
    const meyveKisi = h.kisiSayisi ? h.meyveO.kcal / h.kisiSayisi : 0;
    document.getElementById('planKutular').innerHTML = [
      [tl(aylik), `${G} günlük toplam`],
      [tl(aylik / G), 'günlük ortalama'],
      [h.kisiSayisi ? tl(aylik / h.kisiSayisi) : '—', 'kişi başı / ay'],
      [tl(aylik / G * N), `${N} günlük alışveriş (ort.)`],
      [sayi(h.porsiyon, 2), `porsiyon / öğün (${sayi(h.kisiSayisi)} kişi)`],
      [`${sayi(Math.round(h.gunler.reduce((s, g) => s + g.kcal, 0) / G + meyveKisi))} kcal`, 'yetişkin erkek / gün (ort.)'],
    ].map(([b, s]) => `<div class="kutu"><b>${b}</b><span>${s}</span></div>`).join('');
    const turkis = { erkek: 11780.71, kadin: 9692.92, lise: 11649.46, cocuk: 9700, kucuk: 6384.86 };
    const ti = plan.kisiler.reduce((s, k) => s + (ayar.kisi[k.id] || 0) * (turkis[k.id] || 0), 0);
    document.getElementById('karsilastir').innerHTML = ti
      ? `Karşılaştırma: TÜRK-İŞ'in Kasım 2026 hesabına göre bu evin sağlıklı beslenmesi için gereken aylık gıda harcaması ≈ <b>${tl(ti)}</b> (Ankara fiyatları, daha geniş ürün sepeti). Bu menü evde pişirilen yemeklerle ≈ <b>${tl(aylik)}</b> tutuyor.` : '';

    // Gün gün
    const acik = new Set([...document.querySelectorAll('#gunler details[open]')].map(d => +d.dataset.i));
    const malzemeSatiri = (mal, kat) => Object.entries(mal).map(([id, q]) => `${miktarGoster(id, q * kat)} ${kacir(M[id].ad.toLocaleLowerCase('tr-TR'))}`).join(' · ');
    document.getElementById('gunler').innerHTML = h.gunler.map(g => `
      <details class="gun" data-i="${g.i}" ${acik.has(g.i) ? 'open' : ''}>
        <summary><span class="gun-no">${g.i + 1}. gün</span><span class="gun-tarih">${GUN_ADI[g.tarih.getDay()]} ${tarihYaz(g.tarih)}</span>
          <span class="gun-yemek">${kacir(g.baslik)}</span><span class="gun-tl">${tl(g.tl)}</span></summary>
        <div class="gun-ic">
          <p class="dipnot">Bugün her yemekten <b>${sayi(h.porsiyon, 2)} porsiyon</b> yapılır (aşağıdaki miktarlar bu kadar içindir, %${sayi(ayar.fire)} fire hariç). Yetişkin erkek ≈ ${sayi(Math.round(g.kcal + meyveKisi))} kcal, ${sayi(Math.round(g.protein))} gr protein · kadın ≈ ${sayi(Math.round(g.kcal * 0.82 + meyveKisi))} kcal.</p>
          ${g.ogunler.map(o => `<div class="ogun"><h4>${o.oad}<span>${tl(o.yemekler.reduce((s, y) => s + y.tl, 0))}</span></h4>
            <ul>${o.yemekler.map(y => { const ym = yemek[y.did]; return `<li><b>${kacir(ym.ad)}</b> <span class="yem-tl">${tl(y.tl)}</span>
              <span class="ek">${malzemeSatiri(ym.malzemeler, h.porsiyon)}</span>
              ${ym.yapilis ? `<span class="yapilis">👩‍🍳 ${kacir(ym.yapilis)}</span>` : ''}</li>`; }).join('')}</ul></div>`).join('')}
          ${plan.hane_meyve ? `<div class="ogun"><h4>${kacir(plan.hane_meyve.ad)}<span>${tl(h.meyveO.tl * h.fireK)}</span></h4><ul><li><span class="ek">${malzemeSatiri(meyve, 1)}</span></li></ul></div>` : ''}
        </div>
      </details>`).join('');

    // Alışveriş listesi
    const [g1, g2] = DONEMLER[ayar.donem];
    const tarihAraligi = (a, b) => { const d1 = new Date(h.gunler[a - 1].tarih), d2 = new Date(h.gunler[b - 1].tarih); return `${tarihYaz(d1)} – ${tarihYaz(d2)}`; };
    document.getElementById('donemler').innerHTML = DONEMLER.map(([a, b, ad], i) => `<button data-d="${i}" class="${i === ayar.donem ? 'secili' : ''}">${ad}${i ? `<small> ${tarihAraligi(a, b)}</small>` : ''}</button>`).join('');
    const { top, tutar, sabitPay } = h.donemTopla(g1, g2);
    const gruplar = {};
    for (const [id, q] of Object.entries(top)) (gruplar[M[id].kategori] ||= []).push([id, q]);
    let html = '';
    for (const kat of [...new Set(Object.values(M).map(m => m.kategori))]) {
      if (!gruplar[kat]) continue;
      let katTL = 0;
      const satirlar = gruplar[kat].sort((a, b) => malzemeTL(b[0], b[1]) - malzemeTL(a[0], a[1])).map(([id, q]) => {
        const m = M[id], t = malzemeTL(id, q); katTL += t;
        const birimMik = m.birim === 'adet' ? q : q / 1000;
        const paket = m.paket ? `${sayi(Math.max(1, Math.ceil(birimMik / m.paket.miktar - 0.05)))} × ${kacir(m.paket.ad)}` : '';
        return `<tr><td><label class="tik"><input type="checkbox"> ${kacir(m.ad)}</label></td><td>${miktarGoster(id, q)}</td><td class="soluk">${paket}</td><td>${tl(t)}</td></tr>`;
      }).join('');
      html += `<tr class="kat-satir"><td colspan="3">${kacir(kat)}</td><td>${tl(katTL)}</td></tr>${satirlar}`;
    }
    html += fiyatVeri.sabit.map((s, i) => `<tr><td>${kacir(s.ad)}</td><td></td><td class="soluk">${g2 - g1 + 1 < G ? 'aylık payı' : 'aylık'}</td><td>${tl(sabitPay * (+ayar.sabit[i] || 0) / (h.sabitTL || 1))}</td></tr>`).join('');
    document.getElementById('alisveris').innerHTML = `
      <div class="tablo-kap"><table class="besin alisveris"><thead><tr><th>Malzeme</th><th>Gereken</th><th>Alınacak</th><th>Tutar</th></tr></thead>
      <tbody>${html}</tbody><tfoot><tr><td colspan="3">Toplam (${g2 - g1 + 1} gün, %${sayi(ayar.fire)} fire dahil)</td><td>${tl(tutar)}</td></tr></tfoot></table></div>
      <p class="dipnot">Paketli ürünlerde (bakliyat, yağ, salça, peynir…) "alınacak" sütunu o dönem için gereken paket sayısıdır; artan bir sonraki döneme kalır. Bakliyat, tahıl ve yağı ayda bir toplu almak daha ucuz olur.</p>`;

    // Harcama defteri
    let topPlan = 0, topOdenen = 0;
    document.getElementById('defter').innerHTML = `<thead><tr><th>Alışveriş</th><th>Plan</th><th>Ödenen</th><th>Fark</th></tr></thead><tbody>${
      DONEMLER.slice(1).map(([a, b, ad], i) => {
        const p = h.donemTopla(a, b).tutar, o = ayar.odenen[i]; topPlan += p; if (o) topOdenen += o;
        const fark = o ? o - p : null;
        return `<tr><td>${ad}<span class="ek-satir">${tarihAraligi(a, b)}</span></td><td>${tl(p)}</td>
          <td><input type="number" min="0" step="1" data-o="${i}" value="${o ?? ''}" placeholder="—"></td>
          <td class="${fark == null ? '' : fark > 0 ? 'fazla' : 'az'}">${fark == null ? '—' : (fark > 0 ? '+' : '') + tl(fark)}</td></tr>`;
      }).join('')}</tbody><tfoot><tr><td>Toplam</td><td>${tl(topPlan)}</td><td>${topOdenen ? tl(topOdenen) : '—'}</td><td></td></tr></tfoot>`;

    // Kaynak seçici
    document.getElementById('kaynaklar').innerHTML = MARKETLER.map(([k, ad]) => `<button data-kaynak="${k}" class="${k === ayar.kaynak ? 'secili' : ''}">${ad}</button>`).join('');
    // Fiyat tablosu: bir kez kurulur; sonra yalnız market sütunları ve işaretler güncellenir (yazarken odak kaybolmasın)
    document.getElementById('fiyatTarih').textContent = ayar.fiyatTarih ? new Date(ayar.fiyatTarih + 'T12:00:00').toLocaleDateString('tr-TR') : '—';
    const ft = document.getElementById('fiyatlar');
    const hucre = (id, k) => { const v = M[id].marketler?.[k]; return v ? `<td class="mf ${ayar.kaynak === k ? 'secili-sutun' : ''}" title="${kacir(v.urun)} — raf fiyatı ${sayi(v.raf, 2)} TL">${sayi(v.fiyat, 2)}</td>` : `<td class="mf soluk">—</td>`; };
    if (!ft.dataset.hazir) {
      ft.dataset.hazir = 1;
      let kat = null, satir = '';
      for (const [id, m] of Object.entries(M)) {
        if (m.kategori !== kat) { kat = m.kategori; satir += `<tr class="kat-satir"><td colspan="${SUTUN.length + 2}">${kacir(kat)}</td></tr>`; }
        satir += `<tr data-id="${id}"><td>${kacir(m.ad)} <span class="soluk">/${m.birim}</span></td>${SUTUN.map(([k]) => hucre(id, k)).join('')}
          <td class="kullanilan"><input type="number" min="0" step="0.5" data-f="${id}" value="${+fiyat(id).toFixed(2)}"><button class="sil" data-sil="${id}" title="Market fiyatına dön">✕</button></td></tr>`;
      }
      satir += `<tr class="kat-satir"><td colspan="${SUTUN.length + 2}">Aylık sabit</td></tr>` + fiyatVeri.sabit.map((s, i) =>
        `<tr><td>${kacir(s.ad)}</td>${SUTUN.map(() => '<td></td>').join('')}<td class="kullanilan"><input type="number" min="0" step="10" data-s="${i}" value="${ayar.sabit[i]}"> /ay</td></tr>`).join('');
      ft.innerHTML = `<thead><tr><th>Malzeme (TL)</th>${SUTUN.map(([, ad]) => `<th>${ad}</th>`).join('')}<th>Kullanılan</th></tr></thead><tbody>${satir}</tbody>`;
    }
    ft.querySelectorAll('tr[data-id]').forEach(tr => {
      const id = tr.dataset.id;
      SUTUN.forEach(([k], j) => tr.children[j + 1].classList.toggle('secili-sutun', ayar.kaynak === k));
      tr.classList.toggle('elle', ayar.elle[id] != null);
      const inp = tr.querySelector('input');
      if (document.activeElement !== inp) inp.value = +fiyat(id).toFixed(2);
    });
  };
  const fiyatlariYaz = () => document.querySelectorAll('#fiyatlar input').forEach(i => {
    i.value = i.dataset.f ? +fiyat(i.dataset.f).toFixed(2) : ayar.sabit[i.dataset.s];
  });
  const bugun = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

  document.getElementById('kisiler').addEventListener('input', e => {
    const k = e.target.dataset.k; if (!k) return;
    ayar.kisi[k] = Math.max(0, parseInt(e.target.value) || 0); kaydet(); ciz();
  });
  document.getElementById('baslangic').addEventListener('change', e => { if (e.target.value) { ayar.baslangic = e.target.value; kaydet(); ciz(); } });
  document.getElementById('fire').addEventListener('input', e => { const v = parseFloat(e.target.value); if (v >= 0) { ayar.fire = v; kaydet(); ciz(); } });
  document.getElementById('donemler').addEventListener('click', e => { const d = e.target.closest('button')?.dataset.d; if (d) { ayar.donem = +d; ciz(); } });
  document.getElementById('defter').addEventListener('change', e => {
    const i = e.target.dataset.o; if (i == null) return;
    const v = parseFloat(e.target.value);
    if (v > 0) ayar.odenen[i] = v; else delete ayar.odenen[i];
    kaydet(); ciz();
  });
  document.getElementById('fiyatlar').addEventListener('input', e => {
    const v = parseFloat(e.target.value); if (!(v >= 0)) return;
    if (e.target.dataset.f) ayar.elle[e.target.dataset.f] = v;
    else if (e.target.dataset.s) ayar.sabit[+e.target.dataset.s] = v;
    else return;
    ayar.fiyatTarih = bugun(); kaydet(); ciz();
  });
  document.getElementById('fiyatlar').addEventListener('click', e => {
    const id = e.target.dataset.sil; if (!id) return;
    delete ayar.elle[id]; kaydet(); fiyatlariYaz(); ciz();
  });
  document.getElementById('kaynaklar').addEventListener('click', e => {
    const k = e.target.closest('button')?.dataset.kaynak; if (!k) return;
    ayar.kaynak = k; kaydet(); fiyatlariYaz(); ciz();
  });
  document.getElementById('fiyatSifirla').addEventListener('click', () => {
    if (!confirm('Elle yazdığın bütün fiyatlar silinip market fiyatlarına dönülsün mü?')) return;
    ayar.elle = {}; ayar.kaynak = 'orta'; ayar.sabit = varsayilanSabit(); ayar.fiyatTarih = fiyatVeri.guncelleme || '';
    kaydet(); fiyatlariYaz(); ciz();
  });
  document.getElementById('fiyatIndir').addEventListener('click', () => {
    const veri = { ...fiyatVeri, guncelleme: ayar.fiyatTarih || bugun(),
      malzemeler: Object.fromEntries(Object.entries(M).map(([id, m]) => [id, { ...m, fiyat: +fiyat(id).toFixed(2) }])),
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
        if (Math.abs(+m.fiyat - kaynakFiyat(id)) > 0.005) ayar.elle[id] = +m.fiyat; else delete ayar.elle[id];
        n++;
      }
      (veri.sabit || []).forEach((s, i) => { if (i < ayar.sabit.length && +s.tutar >= 0) ayar.sabit[i] = +s.tutar; });
      ayar.fiyatTarih = veri.guncelleme || bugun();
      kaydet(); fiyatlariYaz(); ciz();
      alert(`${n} fiyat yüklendi.`);
    } catch (h) { alert('Dosya okunamadı: ' + h.message); }
    e.target.value = '';
  });
  ciz();
}

// ---------- Yönlendirme ----------
async function yonlendir() {
  const [yol, sorgu] = (location.hash.slice(1) || '/').split('?');
  const params = new URLSearchParams(sorgu || '');
  const parca = yol.split('/').filter(Boolean);
  try {
    if (parca[0] === 'plan') await planSayfasi();
    else if (parca[0] === 'tarif' && parca[1]) await tarifSayfasi(decodeURIComponent(parca[1]), params);
    else { document.title = 'Yemek Tarifleri'; await anaSayfa(); }
  } catch (h) {
    app.innerHTML = `<p>Bir sorun oldu: ${kacir(h.message)}</p>`;
  }
}
let sonYol = null;
window.addEventListener('hashchange', () => {
  const yol = location.hash.split('?')[0];
  if (yol !== sonYol) { sonYol = yol; window.scrollTo(0, 0); yonlendir(); }
});
sonYol = location.hash.split('?')[0];
yonlendir();
