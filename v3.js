/* TPV Zakupy 3.0 – szybkie zamówienia z listy kiosku, tablica, decyzje, koszty, historia.
   Korzysta ze zmiennych i funkcji z index.html (globalData, currentRole, escapeHtml, updateStatus...). */
let MAG = null, magStan = 'brak', magCzas = 0, KOSZ = {};
const QZ = { kat: 'wszystkie', szukaj: '' };
const el = id => document.getElementById(id);
const mniejRuchu = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const sesjaToken = () => localStorage.getItem('userToken') || sessionStorage.getItem('userToken') || '';
const mozeZamawiac = () => ['lider', 'lukasz'].includes(currentRole);
const liczba = v => Number(String(v ?? '').replace(',', '.')) || 0;
const klucz = t => String(t || '').trim().toLowerCase();
const strefaKonta = () => ['OCR', 'LCM', 'LCDR'].find(s => currentUser.toUpperCase().includes(s)) || '';

/* ---------- magazyn (arkusz kiosku) ---------- */
async function magApi(body) {
    const r = await fetch(LOGIN_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ ...body, token: sesjaToken() }) });
    const j = await r.json();
    if (!j.ok) {
        if (j.sesja === false) magStan = 'sesja';
        const e = new Error(j.blad || 'Błąd arkusza'); e.odSerwera = true; throw e;
    }
    if (j.pozycje) { MAG = { pozycje: j.pozycje, zgloszenia: j.zgloszenia || [], historia: j.historia || [] }; magStan = 'ok'; magCzas = Date.now(); }
    return j;
}

async function wczytajMagazyn(wymus = false) {
    if (!sesjaToken()) { magStan = 'sesja'; rysujMagazyn(); return; }
    if (wczytajMagazyn.trwa || (!wymus && Date.now() - magCzas < 60000)) return;
    wczytajMagazyn.trwa = true;
    if (!MAG) { magStan = 'laduje'; rysujMagazyn(); }
    try { await magApi({ akcja: 'strona_lista' }); }
    catch (_) { if (magStan !== 'sesja' && !MAG) magStan = 'blad'; }
    finally { wczytajMagazyn.trwa = false; }
    // zdjęcia pojawiają się też na liście zamówień; nie ruszaj jej, gdy ktoś coś zaznaczył
    if (document.querySelector('.row-checkbox:checked')) rysujMagazyn(); else renderAll();
}

function v3Start() {
    try { KOSZ = JSON.parse(localStorage.getItem('koszyk:' + currentUser) || '{}') || {}; } catch (_) { KOSZ = {}; }
    const zam = mozeZamawiac();
    el('nav-quick').querySelector('span').textContent = zam ? 'Szybkie zamówienie' : 'Stan magazynu';
    el('quickNaglowek').textContent = zam ? 'Szybkie zamówienie' : 'Stan magazynu';
    el('quickUklad').classList.toggle('bez-koszyka', !zam);
    document.querySelectorAll('.tylko-zam').forEach(x => x.classList.toggle('d-none-important', !zam));
    el('koszStrefa').value = strefaKonta() || localStorage.getItem('koszykStrefa') || 'LCDR';
    ustawWidok(localStorage.getItem('widokZam') || 'tablica');
    wczytajMagazyn(true);
}

const pozycjaWg = nazwa => MAG && MAG.pozycje.find(p => klucz(p.nazwa) === klucz(nazwa));
const otwarteZam = id => MAG && MAG.zgloszenia.find(z => String(z.pozycja_id) === String(id) && !z.przyjete && z.status !== 'Odrzucone');
const stanPoz = p => p.stan <= 0 ? 'brak' : (liczba(p.min) > 0 && p.stan <= liczba(p.min) ? 'nisko' : 'ok');
const ileZamowic = p => {
    const mn = liczba(p.min), mx = liczba(p.max);
    return mn > 0 && p.stan <= mn ? Math.max(1, Math.ceil((mx > mn ? mx : mn * 2) - p.stan - liczba(p.w_drodze))) : 1;
};
const IKONY = [[/rękaw/i, 'bi-hand-index-thumb'], [/ostrz|nóż|noż/i, 'bi-scissors'], [/czyszcz/i, 'bi-droplet-half'], [/chem/i, 'bi-eyedropper'], [/etyk/i, 'bi-tag'], [/esd/i, 'bi-lightning-charge'], [/farb/i, 'bi-palette'], [/odzież/i, 'bi-person-badge']];
const ikonaKat = t => (IKONY.find(x => x[0].test(t || '')) || [0, 'bi-box-seam'])[1];
const dobreZdjecie = z => /^(data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+|https:\/\/[^\s"'<>]+)$/.test(z || '');

function fotoHtml(nazwa) {
    const p = pozycjaWg(nazwa);
    return p && dobreZdjecie(p.zdjecie) ? `<img class="foto" src="${p.zdjecie}" alt="">` : `<span class="foto foto-ikona"><i class="bi ${ikonaKat((p && p.kategoria) || nazwa)}"></i></span>`;
}

function pasekStanu(p) {
    const cel = Math.max(liczba(p.max), liczba(p.min) * 2, 1);
    const proc = liczba(p.max) || liczba(p.min) ? Math.min(100, p.stan / cel * 100) : (p.stan > 0 ? 100 : 0);
    return `<div class="pasek"><span class="${stanPoz(p)}" style="width:${proc}%"></span></div>`;
}

function kafelHtml(p, i) {
    const s = stanPoz(p), z = otwarteZam(p.id), ile = KOSZ[p.id], id = escapeHtml(p.id), j = escapeHtml(p.jednostka || 'PCS'), prop = ileZamowic(p);
    const znak = z ? '<span class="qz-znak zam">Zamówione</span>' : s === 'brak' ? '<span class="qz-znak brak">Brak</span>' : s === 'nisko' ? '<span class="qz-znak nisko">Kończy się</span>' : '';
    let dol = '';
    if (z) dol = `<div class="qz-zam"><i class="bi bi-truck fs-5"></i><span>${escapeHtml(z.ilosc)} ${j} · ${escapeHtml(z.status || 'Oczekujące')}<br>${escapeHtml(z.pracownik || '')}</span></div>`;
    else if (mozeZamawiac()) dol = ile
        ? `<div class="krok"><button type="button" data-q="minus" aria-label="Mniej">−</button><input data-q="ile" type="number" min="1" max="9999" value="${ile}" aria-label="Ilość"><button type="button" data-q="plus" aria-label="Więcej">+</button></div>`
        : `<button type="button" class="btn btn-primary" data-q="dodaj"><i class="bi bi-cart-plus me-2"></i>Dodaj${prop > 1 ? ' ' + prop + ' ' + j : ''}</button>`;
    return `<article class="surface-card qz-kafel ${ile && !z ? 'wybrany' : ''}" data-poz="${id}" style="--i:${i}">
        <div class="qz-foto">${dobreZdjecie(p.zdjecie) ? `<img src="${p.zdjecie}" alt="">` : `<i class="bi ${ikonaKat(p.kategoria)}"></i>`}</div>${znak}
        <div class="qz-tresc"><div class="qz-nazwa">${escapeHtml(p.nazwa)}</div>
            <div class="qz-stan"><span>Na stanie: <b>${escapeHtml(p.stan)} ${j}</b></span>${liczba(p.min) ? `<span>min. ${escapeHtml(p.min)}</span>` : ''}</div>${pasekStanu(p)}
            <div class="qz-stan"><span>${liczba(p.cena) ? formatPrice(p.cena) + ' / ' + j : 'bez ceny'}</span></div>
            <div class="qz-dol">${dol}</div></div></article>`;
}

function rysujMagazyn(animuj = false) {
    const box = el('quickSiatka');
    if (magStan !== 'ok') {
        const t = { laduje: ['bi-hourglass-split', 'Wczytuję listę z magazynu…', ''],
            sesja: ['bi-person-lock', 'Zaloguj się jeszcze raz', '<p class="mt-2">Nowa funkcja potrzebuje świeżego logowania. Wystarczy raz.</p><button class="btn btn-primary" onclick="logout()">Przejdź do logowania</button>'],
            blad: ['bi-wifi-off', 'Nie udało się wczytać magazynu', '<div><button class="btn btn-primary mt-3" onclick="wczytajMagazyn(true)">Spróbuj ponownie</button></div>'], brak: ['bi-box-seam', '', ''] }[magStan];
        box.innerHTML = `<div class="surface-card table-empty" style="grid-column:1/-1"><i class="bi ${t[0]}"></i><strong>${t[1]}</strong>${t[2]}</div>`;
        el('quickKat').innerHTML = ''; el('konczySieBox').innerHTML = ''; rysujKoszyk(); return;
    }
    const kat = [...new Set(MAG.pozycje.map(p => p.kategoria).filter(Boolean))];
    const nKon = MAG.pozycje.filter(p => stanPoz(p) !== 'ok').length;
    el('quickKat').innerHTML = [['wszystkie', 'Wszystkie', MAG.pozycje.length], ['konczy', 'Brak / kończy się', nKon], ...kat.map(k => [k, k, MAG.pozycje.filter(p => p.kategoria === k).length])]
        .map(([v, t, n]) => `<button type="button" class="qz-chip ${QZ.kat === v ? 'on' : ''} ${v === 'konczy' && n ? 'uwaga' : ''}" data-kat="${escapeHtml(v)}">${escapeHtml(t)} · ${n}</button>`).join('');
    const q = klucz(QZ.szukaj), waga = { nisko: 0, brak: 1, ok: 2 };
    const l = MAG.pozycje.filter(p => (QZ.kat === 'wszystkie' || (QZ.kat === 'konczy' ? stanPoz(p) !== 'ok' : p.kategoria === QZ.kat)) && (!q || klucz(p.nazwa + ' ' + p.kategoria + ' ' + p.kod).includes(q)))
        .sort((a, b) => waga[stanPoz(a)] - waga[stanPoz(b)] || String(a.nazwa).localeCompare(String(b.nazwa), 'pl'));
    box.classList.toggle('anim', animuj);
    // nie przerywaj wpisywania ilości
    if (!box.contains(document.activeElement) || document.activeElement.dataset.q !== 'ile')
        box.innerHTML = l.map(kafelHtml).join('') || '<div class="surface-card table-empty" style="grid-column:1/-1"><i class="bi bi-search"></i><strong>Nic nie znaleziono</strong></div>';
    // na panelu najpierw pozycje z pilnowanym minimum, w drugiej kolejności zerowe
    const pilnowane = MAG.pozycje.filter(p => liczba(p.min) > 0 && stanPoz(p) !== 'ok');
    const pokaz = (pilnowane.length ? pilnowane : MAG.pozycje.filter(p => stanPoz(p) === 'brak')).slice(0, 12);
    el('konczySieBox').innerHTML = pokaz.length ? `<div class="surface-card dashboard-card mt-3"><div class="section-heading"><div><h2>${pilnowane.length ? 'Kończy się w magazynie' : 'Brak na stanie'}</h2><p>Stan prosto z kiosku.</p></div>
        <button class="btn btn-soft-primary" onclick="QZ.kat='konczy';switchAppView('quick',el('nav-quick'))">Zobacz wszystkie</button></div><div class="konczy-sie">${pokaz.map(kafelHtml).join('')}</div></div>` : '';
    rysujKoszyk();
}

function rysujKoszyk() {
    const l = MAG ? Object.keys(KOSZ).map(id => MAG.pozycje.find(p => String(p.id) === id)).filter(Boolean) : [];
    el('koszIle').textContent = l.length;
    el('koszLista').innerHTML = l.length ? l.map(p => `<div class="koszyk-poz">${fotoHtml(p.nazwa)}<div><b>${escapeHtml(p.nazwa)}</b><small>${KOSZ[p.id]} ${escapeHtml(p.jednostka || 'PCS')}${liczba(p.cena) ? ' · ' + formatPrice(liczba(p.cena) * KOSZ[p.id]) : ''}${otwarteZam(p.id) ? ' · <span class="text-danger">już zamówione</span>' : ''}</small></div><button type="button" data-usun="${escapeHtml(p.id)}" aria-label="Usuń z koszyka"><i class="bi bi-trash"></i></button></div>`).join('')
        : '<div class="koszyk-pusty"><i class="bi bi-cart3"></i>Koszyk jest pusty.<br>Kliknij „Dodaj” przy produkcie.</div>';
    el('koszSuma').textContent = formatPrice(l.reduce((t, p) => t + liczba(p.cena) * KOSZ[p.id], 0));
    el('koszWyslij').disabled = !l.length || Boolean(rysujKoszyk.wysyla);
    el('navQuickIle').textContent = l.length; el('navQuickIle').style.display = l.length ? '' : 'none';
}

function ustawIlosc(id, n) {
    n = Math.min(9999, Math.max(0, Math.round(Number(n) || 0)));
    if (n) KOSZ[id] = n; else delete KOSZ[id];
    localStorage.setItem('koszyk:' + currentUser, JSON.stringify(KOSZ));
}

function dolecDoKoszyka(kafel) {
    const ile = el('koszIle'), cel = currentView === 'quick' ? ile : el('nav-quick'), img = kafel.querySelector('.qz-foto img');
    ile.classList.remove('bum'); void ile.offsetWidth; ile.classList.add('bum');
    const b = cel.getBoundingClientRect();
    if (!img || mniejRuchu() || !b.width) return;
    const a = img.getBoundingClientRect(), k = document.createElement('img');
    k.src = img.src; k.className = 'lot'; k.alt = ''; k.style.left = a.left + a.width / 2 - 35 + 'px'; k.style.top = a.top + 30 + 'px';
    document.body.appendChild(k);
    const dx = b.left + b.width / 2 - a.left - a.width / 2, dy = b.top - a.top - 45;
    k.animate([{ transform: 'none' }, { transform: `translate(${dx * .5}px,${dy * .5 - 90}px) scale(.8)`, offset: .5 }, { transform: `translate(${dx}px,${dy}px) scale(.15)`, opacity: .4 }], { duration: 620, easing: 'ease-in-out', fill: 'forwards' });
    setTimeout(() => k.remove(), 640);
}

function dodajKonczace() {
    if (!MAG) return;
    const l = MAG.pozycje.filter(p => liczba(p.min) > 0 && stanPoz(p) !== 'ok' && !otwarteZam(p.id) && !KOSZ[p.id]);
    l.forEach(p => ustawIlosc(p.id, ileZamowic(p)));
    showToast(l.length ? `Dodano do koszyka: ${l.length}` : 'Nic do dodania: pozycje z ustawionym minimum są w normie albo już zamówione.', l.length ? 'success' : 'info');
    rysujMagazyn();
}

async function wyslijKoszyk() {
    if (rysujKoszyk.wysyla || !MAG) return;
    const l = Object.keys(KOSZ).filter(id => MAG.pozycje.some(p => String(p.id) === id)).map(id => ({ pozycja_id: id, ilosc: KOSZ[id] }));
    if (!l.length) return;
    rysujKoszyk.wysyla = true; el('busyOverlay')?.classList.add('on');
    const strefa = el('koszStrefa').value, priorytet = el('koszPrio').checked ? 'PILNE' : 'Normalny';
    try {
        const j = await magApi({ akcja: 'strona_zamow', pozycje: l, strefa, priorytet });
        const bledy = j.bledy || [], pom = j.pominiete || [];
        // w koszyku zostają tylko pozycje, których nie udało się wysłać
        l.forEach(x => { const p = MAG.pozycje.find(q => String(q.id) === x.pozycja_id); if (!p || !bledy.some(b => b.startsWith(p.nazwa + ':'))) ustawIlosc(x.pozycja_id, 0); });
        localStorage.setItem('koszykStrefa', strefa); el('koszPrio').checked = false;
        const uwagi = [...pom, ...bledy.map(b => 'Nie wysłano – ' + b)];
        if (j.wyslane) pokazSukces('Zamówienie wysłane', `Pozycji: ${j.wyslane}. Czekają na akceptację kierownika i są widoczne w kiosku.`, uwagi);
        else showToast(uwagi[0] || 'Nic nie wysłano.', 'danger');
    } catch (e) {
        showToast(e.odSerwera ? e.message : 'Brak odpowiedzi. Sprawdź na liście, czy zamówienie dotarło, zanim wyślesz je drugi raz.', 'danger');
    } finally {
        rysujKoszyk.wysyla = false; el('busyOverlay')?.classList.remove('on');
        window.tpvZapisy = (window.tpvZapisy || 0) + 1;
        rysujMagazyn(); loadData();
    }
}

function pokazSukces(tytul, opis, uwagi = []) {
    const kol = ['#2f74f0', '#14b8a6', '#fbbf24', '#f472b6'];
    const w = document.createElement('div'); w.className = 'warstwa';
    w.innerHTML = `<div class="surface-card sukces">${mniejRuchu() ? '' : Array.from({ length: 26 }, (_, i) => `<i class="konf" style="background:${kol[i % 4]};--x:${Math.round(Math.cos(i / 26 * 6.28) * (130 + i * 6 % 110))}px;--y:${Math.round(Math.sin(i / 26 * 6.28) * 150 + 60)}px;--r:${i * 67}deg"></i>`).join('')}
        <svg viewBox="0 0 80 80"><circle cx="40" cy="40" r="35"/><path d="M25 41l11 11 20-23"/></svg><h2>${escapeHtml(tytul)}</h2><p class="text-muted">${escapeHtml(opis)}</p>
        ${uwagi.length ? `<div class="detail-box text-start mb-3">${uwagi.map(escapeHtml).join('<br>')}</div>` : ''}<button class="btn btn-primary px-5">OK</button></div>`;
    document.body.appendChild(w);
    const zamknij = () => w.remove();
    w.querySelector('button').onclick = zamknij; w.onclick = e => { if (e.target === w) zamknij(); };
    w.querySelector('button').focus();
    if (!uwagi.length) setTimeout(zamknij, 6000);
}

/* ---------- tablica ---------- */
const KOLUMNY = [['oczekujące', 'Do akceptacji', '#7c8da6', 'bi-hourglass-split'], ['zaakceptowane', 'Do kupienia', '#e08a12', 'bi-cart-check'], ['zamówione', 'W drodze', '#2f74f0', 'bi-truck'],
    ['do odbioru', 'Do odbioru', '#14b8a6', 'bi-box-seam'], ['odrzucone', 'Odrzucone', '#cf3442', 'bi-x-circle'], ['odebrane', 'Odebrane', '#17a673', 'bi-check-circle']];

function ustawWidok(w) {
    document.body.classList.toggle('widok-tablica', w === 'tablica');
    localStorage.setItem('widokZam', w);
    document.querySelectorAll('.widok-przelacz button').forEach(b => b.classList.toggle('on', b.dataset.widok === w));
    resetBulkSelection();
}

function kartaHtml(row, i) {
    const akcje = getActionButtons(row, false), pilna = row.priorytet === 'PILNE';
    return `<div class="surface-card tab-karta ${pilna ? 'pilna' : ''}" style="--i:${i}" onclick="openOrderDetails(${Number(row.id)})">
        <div class="prod-foto">${fotoHtml(row.produkt)}<div class="min-w-0"><div class="nazwa">${escapeHtml(row.produkt)}</div><div class="meta">#${escapeHtml(row.id)} · ${escapeHtml(row.strefa || '-')} · ${escapeHtml(row.kto || '-')}</div></div></div>
        <div class="dol"><span><b>${escapeHtml(row.ilosc || '-')}</b> ${escapeHtml(row.jednostka || 'PCS')}</span><span class="price-tag">${row.cena ? formatPrice(row.cena) : ''}</span></div>
        <div class="dol" style="margin-top:4px">${wiekHtml(row) || `<span class="wiek">${formatDate(row.dataZam)}</span>`}${pilna ? '<span class="urgent-badge m-0"><i class="bi bi-fire"></i>PILNE</span>' : ''}</div>
        ${row.powod ? `<div class="powod">${escapeHtml(row.powod)}</div>` : ''}
        ${akcje.includes('openOrderDetails') ? '' : `<div class="akcje" onclick="event.stopPropagation()">${akcje}</div>`}</div>`;
}

function rysujTablice(data) {
    const wg = s => data.filter(r => normalizeStatus(r.status) === s);
    const jedna = activeFilters.status !== 'wszystkie';
    const kol = KOLUMNY.filter(([s], i) => jedna ? s === activeFilters.status : i < 4 || (wg(s).length && (s !== 'odebrane' || showArchive)));
    el('tablica').innerHTML = `<div class="${jedna ? 'tab-jedna' : 'tab-kolumny'}">${kol.map(([s, t, k, ik]) => { const l = wg(s);
        return `<section class="tab-kol" style="--k:${k}"><div class="tab-glowa"><i class="bi ${ik}"></i>${t}<span>${l.length}</span></div>
            ${l.length ? `<div class="tab-karty ${rysujTablice.animuj ? 'anim' : ''}">${l.map(kartaHtml).join('')}</div>` : '<div class="tab-pusta">Pusto</div>'}</section>`; }).join('')}</div>`;
    rysujTablice.animuj = false;
}

/* ---------- decyzje kierownika po kolei ---------- */
const DEC = { l: [], i: 0, powod: false, ok: 0, nie: 0 };
const POWODY = ['Za drogo, znajdź tańszą ofertę', 'Za duża ilość', 'Mamy jeszcze na stanie', 'Na razie niepotrzebne', 'Brak linku albo opisu'];

function zacznijDecyzje() {
    DEC.l = globalData.filter(r => normalizeStatus(r.status) === 'oczekujące').sort((a, b) => (b.priorytet === 'PILNE') - (a.priorytet === 'PILNE') || new Date(a.dataZam) - new Date(b.dataZam)).map(r => r.id);
    Object.assign(DEC, { i: 0, powod: false, ok: 0, nie: 0 });
    if (!DEC.l.length) return showToast('Nie ma nic do akceptacji.', 'info');
    const w = document.createElement('div'); w.className = 'warstwa'; w.id = 'decWarstwa'; document.body.appendChild(w); rysujDecyzje();
}
function zamknijDecyzje() { el('decWarstwa')?.remove(); }

function rysujDecyzje() {
    const w = el('decWarstwa'); if (!w) return;
    while (DEC.i < DEC.l.length && normalizeStatus((globalData.find(r => r.id == DEC.l[DEC.i]) || {}).status) !== 'oczekujące') DEC.i++;
    if (DEC.i >= DEC.l.length) { zamknijDecyzje(); if (DEC.ok + DEC.nie) pokazSukces('Gotowe', `Zaakceptowane: ${DEC.ok}, odrzucone: ${DEC.nie}.`); return; }
    const r = globalData.find(x => x.id == DEC.l[DEC.i]), p = pozycjaWg(r.produkt), link = safeUrl(r.link);
    w.innerHTML = `<div class="surface-card decyzja"><div class="dec-gora"><span>${DEC.i + 1} z ${DEC.l.length}</span><div class="pasek"><span style="width:${DEC.i / DEC.l.length * 100}%"></span></div><button class="btn btn-ghost" onclick="zamknijDecyzje()">Zamknij</button></div>
        <div class="dec-srodek">${fotoHtml(r.produkt)}<div>${r.priorytet === 'PILNE' ? '<span class="urgent-badge mb-2"><i class="bi bi-fire"></i>PILNE</span>' : ''}<h2>${escapeHtml(r.produkt)}</h2>
            <div class="text-muted">${escapeHtml(r.strefa || '-')} · ${escapeHtml(r.kto || '-')} · ${formatDate(r.dataZam)}</div>
            <div class="dec-dane"><div><small>Ilość</small>${escapeHtml(r.ilosc)} ${escapeHtml(r.jednostka || 'PCS')}</div><div><small>Podana cena</small>${r.cena ? formatPrice(r.cena) : 'brak'}</div>
            ${p ? `<div><small>Na stanie w magazynie</small>${escapeHtml(p.stan)} ${escapeHtml(p.jednostka)}</div><div><small>Minimum</small>${liczba(p.min) || 'nieustawione'}</div>` : ''}</div>
            ${r.powod ? `<div class="detail-box mb-2">${escapeHtml(r.powod)}</div>` : ''}${link !== '#' ? `<a class="btn btn-soft-primary" href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer"><i class="bi bi-box-arrow-up-right me-2"></i>Zobacz w sklepie</a>` : ''}</div></div>
        ${DEC.powod ? `<div class="dec-powody">${POWODY.map(t => `<button type="button" class="qz-chip" onclick="el('decTekst').value=this.textContent">${t}</button>`).join('')}</div><textarea id="decTekst" class="form-control" rows="2" placeholder="Powód odrzucenia (wybierz albo wpisz)"></textarea>
            <div class="dec-przyciski"><button class="btn btn-ghost" onclick="DEC.powod=false;rysujDecyzje()">Wróć</button><button class="btn btn-danger" onclick="decyduj('Odrzucone')">Odrzuć</button></div>`
        : `<div class="dec-przyciski"><button class="btn btn-outline-danger" onclick="DEC.powod=true;rysujDecyzje()"><i class="bi bi-x-lg me-2"></i>Odrzuć</button><button class="btn btn-success" onclick="decyduj('Zaakceptowane')"><i class="bi bi-check-lg me-2"></i>Akceptuj</button></div>
            <div class="text-center mt-3"><button class="btn btn-ghost" onclick="DEC.i++;rysujDecyzje()">Pomiń na razie</button></div>`}</div>`;
}

async function decyduj(status) {
    const id = DEC.l[DEC.i], powod = status === 'Odrzucone' ? el('decTekst').value.trim() : '';
    if (status === 'Odrzucone' && !powod) { el('decTekst').focus(); showToast('Podaj powód odrzucenia.', 'danger'); return; }
    el('decWarstwa').querySelectorAll('button').forEach(b => { b.disabled = true; });
    await updateStatus(id, status, powod, null, true);
    const r = globalData.find(x => x.id == id);
    if (!r || normalizeStatus(r.status) !== klucz(status)) { rysujDecyzje(); return; } // zapis się nie udał – zostaje na ekranie
    if (status === 'Zaakceptowane') DEC.ok++; else DEC.nie++;
    const k = document.querySelector('#decWarstwa .decyzja');
    if (k && !mniejRuchu()) { k.classList.add(status === 'Zaakceptowane' ? 'w-prawo' : 'w-lewo'); await new Promise(x => setTimeout(x, 320)); }
    DEC.i++; DEC.powod = false; rysujDecyzje();
}

/* ---------- historia i zgodność z kioskiem ---------- */
// Po każdej udanej zmianie na stronie: wpis do historii, a przy odbiorze – dostawa na stan kiosku (liczona raz)
async function poZmianie(ids, status, uwagi = '') {
    if (!sesjaToken()) return;
    ids = [].concat(ids).map(String);
    if (!ids.length) return;
    try {
        for (const id of ids) {
            if (status === 'Odebrane') { const j = await magApi({ akcja: 'strona_odbierz', id }); if (j.magazyn === 'przyjete') showToast('Odebrane. Stan w kiosku został zwiększony.'); }
            if (status === 'Usunięte' || status === 'Zmiana ilości') await magApi({ akcja: 'strona_uzgodnij', id });
        }
    } catch (e) { showToast('Zapisano na stronie, ale kiosk się nie zaktualizował: ' + e.message, 'danger'); }
    try {
        await magApi({ akcja: 'strona_historia', ids, status, uwagi });
        if (MAG) ids.forEach(id => MAG.historia.push({ czas: new Date().toISOString(), id, status, kto: currentUser, uwagi }));
    } catch (_) { /* historia jest dodatkiem, nie blokuje pracy */ }
    rysujMagazyn();
    if (currentDetailId !== null) refreshOpenDetails(currentDetailId);
}

// Zamówienie z kiosku nie ma właściciela na stronie: odbiera je lider tej strefy albo zakupy
function mozeOdebrac(row) {
    if (isOwner(row)) return mozeZamawiac();
    if (!/\(kiosk\)\s*$/i.test(String(row.kto || ''))) return false;
    if (currentRole === 'lukasz') return true;
    return currentRole === 'lider' && (!strefaKonta() || strefaKonta() === row.strefa);
}

function historiaHtml(row) {
    const l = MAG ? MAG.historia.filter(h => String(h.id) === String(row.id)) : [];
    return l.length ? `<div class="mt-4"><div class="detail-label mb-2">Kto i kiedy</div><div class="hist">${l.map(h => `<div><b>${escapeHtml(h.status)}</b> – ${escapeHtml(h.kto)}<small>${formatDate(h.czas, true)}${h.uwagi ? ' · ' + escapeHtml(h.uwagi) : ''}</small></div>`).join('')}</div></div>` : '';
}

/* ---------- koszty ---------- */
function rysujKoszty() {
    const mies = Number(el('kosztyOkres').value), teraz = new Date(), od = new Date(teraz.getFullYear(), teraz.getMonth() - mies + 1, 1);
    const l = globalData.filter(r => normalizeStatus(r.status) !== 'odrzucone' && new Date(r.dataZam) >= od), suma = a => a.reduce((t, r) => t + liczba(r.cena), 0);
    const grupuj = f => { const g = new Map(); l.forEach(r => { const k = f(r); if (!g.has(k)) g.set(k, []); g.get(k).push(r); }); return g; };
    const wiersze = w => { const m = Math.max(1, ...w.map(x => x[1])); return w.length ? w.map(([t, s, n]) => `<div class="kw"><div><span>${escapeHtml(t)} <span class="kw-ile">(${n})</span></span><b>${formatPrice(s)}</b></div><div class="pasek"><span style="width:${s / m * 100}%"></span></div></div>`).join('') : '<p class="text-muted">Brak zamówień w tym okresie.</p>'; };
    const nrMies = d => d.getFullYear() * 12 + d.getMonth(), wgMies = grupuj(r => nrMies(new Date(r.dataZam)));
    const miesiace = Array.from({ length: mies }, (_, i) => new Date(od.getFullYear(), od.getMonth() + i, 1)).map(d => { const x = wgMies.get(nrMies(d)) || []; return [d.toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' }), suma(x), x.length]; });
    const lista = f => [...grupuj(f)].map(([k, x]) => [k, suma(x), x.length]).sort((a, b) => b[1] - a[1]);
    el('kosztyBox').innerHTML = `<div class="koszty-kpi anim"><div class="surface-card"><b>${formatPrice(suma(l))}</b><span>suma podanych cen</span></div><div class="surface-card" style="--i:1"><b>${l.length}</b><span>zamówień (bez odrzuconych)</span></div><div class="surface-card" style="--i:2"><b>${l.filter(r => !liczba(r.cena)).length}</b><span>bez podanej ceny, nie wchodzą do sumy</span></div></div>
        <div class="koszty-siatka anim"><div class="surface-card"><h3>Miesiące</h3>${wiersze(miesiace)}</div><div class="surface-card"><h3>Strefy</h3>${wiersze(lista(r => r.strefa || 'bez strefy'))}</div>
        <div class="surface-card" style="grid-column:1/-1"><h3>Na co idzie najwięcej</h3>${wiersze(lista(r => String(r.produkt || '-').trim()).slice(0, 10))}</div></div>`;
}

/* ---------- spięcie ---------- */
function policz(e, cel) {
    const z = Number(e.dataset.bylo || 0); e.dataset.bylo = cel;
    if (z === cel || mniejRuchu() || document.hidden) { e.textContent = cel; return; }
    const t0 = performance.now(), krok = t => {
        if (Number(e.dataset.bylo) !== cel) return;
        const k = Math.min(1, Math.max(0, (t - t0) / 600));
        e.textContent = Math.round(z + (cel - z) * (1 - (1 - k) ** 3));
        if (k < 1) requestAnimationFrame(krok);
    };
    requestAnimationFrame(krok);
    setTimeout(() => { if (Number(e.dataset.bylo) === cel) e.textContent = cel; }, 800);
}

function v3Render() {
    ['stat-oczekujace', 'stat-zaakceptowane', 'stat-zamowione', 'stat-do-odbioru'].forEach((id, i) => { const c = getCounts(); policz(el(id), [c.pending, c.approved, c.shipping, c.pickup][i]); });
    rysujMagazyn();
    if (currentView === 'costs') rysujKoszty();
    el('btnDecyzje').classList.toggle('d-none-important', currentRole !== 'kierownik' || !globalData.some(r => normalizeStatus(r.status) === 'oczekujące'));
}

function v3Widok(view) {
    if (view === 'quick') { rysujMagazyn(true); wczytajMagazyn(); }
    if (view === 'costs') rysujKoszty();
    if (view === 'orders') rysujTablice.animuj = true;
}

document.addEventListener('click', e => {
    const kat = e.target.closest('[data-kat]'); if (kat) { QZ.kat = kat.dataset.kat; rysujMagazyn(true); return; }
    const us = e.target.closest('[data-usun]'); if (us) { ustawIlosc(us.dataset.usun, 0); rysujMagazyn(); return; }
    const b = e.target.closest('button[data-q]'); if (!b) return;
    const kafel = b.closest('[data-poz]'), id = kafel.dataset.poz, p = MAG.pozycje.find(x => String(x.id) === id); if (!p) return;
    if (b.dataset.q === 'dodaj') { ustawIlosc(id, ileZamowic(p)); dolecDoKoszyka(kafel); }
    else ustawIlosc(id, (KOSZ[id] || 0) + (b.dataset.q === 'plus' ? 1 : -1));
    rysujMagazyn();
});
document.addEventListener('change', e => {
    if (!e.target.dataset || e.target.dataset.q !== 'ile') return;
    ustawIlosc(e.target.closest('[data-poz]').dataset.poz, e.target.value); e.target.blur(); rysujMagazyn();
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') zamknijDecyzje(); });
el('quickSzukaj').addEventListener('input', function () { QZ.szukaj = this.value; rysujMagazyn(); });
el('kosztyOkres').addEventListener('change', rysujKoszty);
setInterval(() => { if (currentRole !== 'none' && !document.hidden && Date.now() - magCzas > 290000 && sesjaToken()) wczytajMagazyn(); }, 60000);
