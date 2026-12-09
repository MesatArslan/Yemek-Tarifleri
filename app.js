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

// ---------- Yönlendirme ----------
async function yonlendir() {
  const [yol, sorgu] = (location.hash.slice(1) || '/').split('?');
  const params = new URLSearchParams(sorgu || '');
  const parca = yol.split('/').filter(Boolean);
  try {
    if (parca[0] === 'tarif' && parca[1]) await tarifSayfasi(decodeURIComponent(parca[1]), params);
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
