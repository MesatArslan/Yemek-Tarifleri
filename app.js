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
function hesapla(t, adet, firinTepsi) {
  const oran = adet / t.taban.adet;
  const tepsiAdet = t.taban.tepsi_adet || t.taban.adet;
  const tepsi = Math.ceil(adet / tepsiAdet);
  const partiAdet = t.parti?.adet || Infinity;
  const parti = Math.max(1, Math.ceil(adet / partiAdet));
  const tur = Math.max(1, Math.ceil(tepsi / Math.max(1, firinTepsi)));
  let toplamDk = 0;
  const adimSureleri = (t.adimlar || []).map(a => {
    const kat = { parti, tur, tepsi }[a.tekrar] || 1;
    const dk = (a.sure_dk || 0) * kat;
    toplamDk += dk;
    return { dk, kat };
  });
  return { oran, tepsi, tepsiAdet, parti, partiAdet: Math.ceil(adet / parti), tur, toplamDk, adimSureleri };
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
  document.title = `${t.ad} — Yemek Tarifleri`;

  let adet = Math.max(1, parseInt(params.get('adet')) || t.taban.adet);
  let firin = Math.max(1, parseInt(params.get('firin')) || t.firin?.tepsi || 1);
  const tamamlanan = new Set();
  const hizlilar = [...new Set([10, t.taban.adet, 50, 100, 250, 500, 1000])].sort((a, b) => a - b);
  const birim = kacir(t.taban.birim || 'adet');

  app.innerHTML = `
    <a class="geri" href="#/">← Tüm tarifler</a>
    <h1>${t.emoji || ''} ${kacir(t.ad)}</h1>
    <p class="ozet">${kacir(t.ozet || '')}</p>
    <section class="panel">
      <div class="miktar-satir">
        <label for="adet">Kaç ${birim} yapacaksın?</label>
        <input id="adet" type="number" min="1" step="1" value="${adet}">
        <span>${birim}</span>
      </div>
      <div class="hizli" id="hizli"></div>
      <div class="ayar">
        <label>Fırına aynı anda giren tepsi: <input id="firin" type="number" min="1" value="${firin}"></label>
        <span>1 tepsi = ${sayi(t.taban.tepsi_adet || t.taban.adet)} ${birim}</span>
        <button class="btn yazdir" onclick="window.print()">🖨️ Yazdır</button>
      </div>
      <div class="ozet-kutular" id="kutular"></div>
    </section>
    <div id="uyari"></div>
    <section class="panel"><h2>Malzemeler</h2><div id="malzemeler"></div></section>
    <section class="panel"><h2>Yapılışı</h2><ol class="adimlar" id="adimlar"></ol></section>
    ${t.notlar?.length ? `<section class="panel notlar"><h2>Notlar ve püf noktaları</h2><ul>${t.notlar.map(n => `<li>${kacir(n)}</li>`).join('')}</ul></section>` : ''}
  `;

  const ciz = () => {
    const h = hesapla(t, adet, firin);
    history.replaceState(null, '', `#/tarif/${id}?adet=${adet}&firin=${firin}`);

    document.getElementById('hizli').innerHTML = hizlilar.map(n =>
      `<button data-n="${n}" class="${n === adet ? 'secili' : ''}">${sayi(n)}${n === t.taban.adet ? ` (${t.taban.etiket || '1 tepsi'})` : ''}</button>`).join('');

    document.getElementById('kutular').innerHTML = [
      [sayi(h.tepsi), 'tepsi'],
      [sayi(h.tur), 'fırın turu'],
      [sayi(h.parti), h.parti > 1 ? `hamur partisi (her biri ~${sayi(h.partiAdet)} ${birim})` : 'hamur partisi'],
      [sureYaz(h.toplamDk), 'toplam süre (yaklaşık, sırayla)'],
    ].map(([b, s]) => `<div class="kutu"><b>${b}</b><span>${s}</span></div>`).join('');

    const uyarilar = (t.buyuk_miktar || []).filter(u => adet >= u.esik).map(u => yerTut(u.metin, t, h, adet));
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
      const sure = s.dk ? `<span class="sure">⏱ ${sureYaz(s.dk)}${s.kat > 1 ? ` (${sayi(s.kat)} × ${sureYaz(a.sure_dk)})` : ''}</span>` : '';
      return `<li><h4>${kacir(a.baslik)}${sure}</h4>
        ${a.metin.split('\n').map(p => `<p>${yerTut(p, t, h, adet)}</p>`).join('')}
        ${a.puf ? `<div class="puf">💡 ${yerTut(a.puf, t, h, adet)}</div>` : ''}</li>`;
    }).join('');
  };

  document.getElementById('adet').addEventListener('input', e => { const v = parseInt(e.target.value); if (v >= 1) { adet = v; ciz(); } });
  document.getElementById('firin').addEventListener('input', e => { const v = parseInt(e.target.value); if (v >= 1) { firin = v; ciz(); } });
  document.getElementById('hizli').addEventListener('click', e => {
    const n = e.target.closest('button')?.dataset.n; if (!n) return;
    adet = +n; document.getElementById('adet').value = adet; ciz();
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
