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
    const r = await fetch(LOGIN_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ ...body, token: sesjaToken(), bez_zdjec: Boolean(MAG) }) });
    const j = await r.json();
    if (!j.ok) {
        if (j.sesja === false) magStan = 'sesja';
        const e = new Error(j.blad || 'Błąd arkusza'); e.odSerwera = true; throw e;
    }
    if (j.pozycje) {
        const foto = new Map((MAG ? MAG.pozycje : []).map(p => [String(p.id), p.zdjecie]));
        const nowaBezZdjecia = MAG && j.pozycje.some(p => !foto.has(String(p.id)));
        j.pozycje.forEach(p => { if (p.zdjecie === undefined) p.zdjecie = foto.get(String(p.id)) || ''; });
        if (nowaBezZdjecia) setTimeout(() => { MAG = null; wczytajMagazyn(true); }, 1000);
        MAG = { pozycje: j.pozycje, zgloszenia: j.zgloszenia || [], historia: j.historia || [], pr: j.pr || [] }; magStan = 'ok'; magCzas = Date.now();
    }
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
    document.querySelectorAll('.tylko-zakupy').forEach(x => x.classList.toggle('d-none-important', currentRole !== 'lukasz'));
    document.querySelectorAll('.tylko-kier').forEach(x => x.classList.toggle('d-none-important', !['kierownik', 'lukasz'].includes(currentRole)));
    ZUZ.dane = null;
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

function kafelHtml(p, i, podglad = false) {
    const s = stanPoz(p), z = otwarteZam(p.id), ile = KOSZ[p.id], id = escapeHtml(p.id), j = escapeHtml(p.jednostka || 'PCS'), prop = ileZamowic(p);
    const znak = z ? '<span class="qz-znak zam">Zamówione</span>' : s === 'brak' ? '<span class="qz-znak brak">Brak</span>' : s === 'nisko' ? '<span class="qz-znak nisko">Kończy się</span>' : '';
    let dol = '';
    if (z) dol = `<div class="qz-zam"><i class="bi bi-truck fs-5"></i><span>${escapeHtml(z.ilosc)} ${j} · ${escapeHtml(z.status || 'Oczekujące')}<br>${escapeHtml(z.pracownik || '')}</span></div>`;
    else if (podglad) dol = '<div class="qz-zam"><i class="bi bi-box-arrow-up fs-5"></i><span>Pobierasz w kiosku</span></div>';
    else if (mozeZamawiac()) dol = ile
        ? `<div class="krok"><button type="button" data-q="minus" aria-label="Mniej">−</button><input data-q="ile" type="number" min="1" max="9999" value="${ile}" aria-label="Ilość"><button type="button" data-q="plus" aria-label="Więcej">+</button></div>`
        : `<button type="button" class="btn btn-primary" data-q="dodaj"><i class="bi bi-cart-plus me-2"></i>Dodaj${prop > 1 ? ' ' + prop + ' ' + j : ''}</button>`;
    const pauza = !z && p.pauza && s !== 'ok' ? `<div class="qz-stan text-danger">Odrzucone. Automat zamówi po ${formatDate(p.pauza)}</div>` : '';
    return `<article class="surface-card qz-kafel ${ile && !z ? 'wybrany' : ''}" data-poz="${id}" style="--i:${i}">
        <div class="qz-foto">${dobreZdjecie(p.zdjecie) ? `<img src="${p.zdjecie}" alt="">` : `<i class="bi ${ikonaKat(p.kategoria)}"></i>`}</div>${znak}
        <div class="qz-tresc"><div class="qz-nazwa">${escapeHtml(p.nazwa)}</div>
            <div class="qz-stan"><span>Na stanie: <b>${escapeHtml(p.stan)} ${j}</b></span>${liczba(p.min) ? `<span>min. ${escapeHtml(p.min)}</span>` : ''}</div>${pasekStanu(p)}
            <div class="qz-stan"><span>${liczba(p.cena) ? formatPrice(p.cena) + ' / ' + j : 'bez ceny'}</span></div>
            ${pauza}<div class="qz-dol">${dol}</div></div></article>`;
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
    el('quickKat').innerHTML = [['wszystkie', 'Wszystkie', MAG.pozycje.length], ['jest', 'Na stanie', MAG.pozycje.filter(p => p.stan > 0).length], ['konczy', 'Brak / kończy się', nKon], ...kat.map(k => [k, k, MAG.pozycje.filter(p => p.kategoria === k).length])]
        .map(([v, t, n]) => `<button type="button" class="qz-chip ${QZ.kat === v ? 'on' : ''} ${v === 'konczy' && n ? 'uwaga' : ''}" data-kat="${escapeHtml(v)}">${escapeHtml(t)} · ${n}</button>`).join('');
    const q = klucz(QZ.szukaj), waga = { nisko: 0, brak: 1, ok: 2 };
    const l = MAG.pozycje.filter(p => (QZ.kat === 'wszystkie' || (QZ.kat === 'konczy' ? stanPoz(p) !== 'ok' : QZ.kat === 'jest' ? p.stan > 0 : p.kategoria === QZ.kat)) && (!q || klucz(p.nazwa + ' ' + p.kategoria + ' ' + p.kod).includes(q)))
        .sort((a, b) => waga[stanPoz(a)] - waga[stanPoz(b)] || String(a.nazwa).localeCompare(String(b.nazwa), 'pl'));
    box.classList.toggle('anim', animuj);
    // nie przerywaj wpisywania ilości
    if (!box.contains(document.activeElement) || document.activeElement.dataset.q !== 'ile')
        box.innerHTML = l.map((p, i) => kafelHtml(p, i)).join('') || '<div class="surface-card table-empty" style="grid-column:1/-1"><i class="bi bi-search"></i><strong>Nic nie znaleziono</strong></div>';
    rysujPanelStanu();
    rysujKoszyk();
}

// Panel główny: zakupy i kierownik widzą braki, liderzy to, co jest na stanie (podgląd, towar pobiera się w kiosku)
function rysujPanelStanu() {
    const braki = currentRole !== 'lider';
    const pilnowane = MAG.pozycje.filter(p => liczba(p.min) > 0 && stanPoz(p) !== 'ok');
    const l = !braki ? MAG.pozycje.filter(p => p.stan > 0).sort((a, b) => String(a.nazwa).localeCompare(String(b.nazwa), 'pl'))
        : (pilnowane.length ? pilnowane : MAG.pozycje.filter(p => stanPoz(p) === 'brak')).slice(0, 12);
    const tytul = !braki ? 'Na stanie w magazynie' : pilnowane.length ? 'Kończy się w magazynie' : 'Brak na stanie';
    el('konczySieBox').innerHTML = l.length ? `<div class="surface-card dashboard-card mt-3"><div class="section-heading"><div><h2>${tytul}</h2><p>${braki ? 'Stan prosto z kiosku.' : 'Stan prosto z kiosku. Towar pobierasz fizycznie w kiosku.'}</p></div>
        <button class="btn btn-soft-primary" onclick="QZ.kat='${braki ? 'konczy' : 'jest'}';switchAppView('quick',el('nav-quick'))">Zobacz wszystkie</button></div><div class="konczy-sie">${l.map((p, i) => kafelHtml(p, i, !braki)).join('')}</div></div>` : '';
}

/* ---------- PR: od 500 zł, celujemy do 1000 zł (tak samo liczy apka zakupowa) ---------- */
const PR_MIN = 500, PR_MAX = 1000;
const prWg = row => MAG && MAG.pr.find(x => x.id === String(row.id) && x.d === String(row.dataZam || ''));
// zamówienie ma już szkic albo czeka z innego powodu niż kwota
const prPozaPaczka = row => { const x = prWg(row); return Boolean(x && !['błąd', 'w trakcie'].includes(x.s) && !(x.s === 'czeka' && /^zbieram/.test(x.o))); };
const wPLN = p => !p || (p.waluta || 'PLN') === 'PLN';

function prPlakietka(row) {
    const x = prWg(row); if (!x || normalizeStatus(row.status) !== 'zaakceptowane' || !['lukasz', 'kierownik'].includes(currentRole)) return '';
    const [k, i, t] = x.o && x.s !== 'czeka' ? ['uwaga', 'bi-exclamation-triangle', x.o] : x.s === 'szkic' ? ['ok', 'bi-file-earmark-check', `Szkic ${x.n || 'PR'}`]
        : x.s === 'ręcznie' ? ['ok', 'bi-file-earmark-check', 'PR zrobiona ręcznie'] : x.s === 'czeka' ? ['czeka', 'bi-hourglass-split', /^zbieram/.test(x.o) ? 'Czeka na PR od 500 zł' : x.o] : ['czeka', 'bi-arrow-repeat', 'Szkic PR w trakcie'];
    return `<div class="pr-znak ${k}"><i class="bi ${i}"></i>${escapeHtml(t)}</div>`;
}

// Małe zamówienia produktów z magazynku, które same nie zrobią PR-ki, wg strefy. Reszta może iść z zaliczki, więc jej nie zbieramy.
function prMale() {
    const g = new Map();
    globalData.forEach(r => {
        const s = normalizeStatus(r.status), kw = liczba(r.cena);
        if (!['oczekujące', 'zaakceptowane'].includes(s) || !kw || kw >= PR_MIN || prPozaPaczka(r) || !pozycjaWg(r.produkt) || !wPLN(pozycjaWg(r.produkt))) return;
        const k = r.strefa || 'LCDR'; if (!g.has(k)) g.set(k, []); g.get(k).push(r);
    });
    return [...g].sort((a, b) => (b[0] === 'LCDR') - (a[0] === 'LCDR')).map(([strefa, l]) => {
        const suma = f => l.filter(r => normalizeStatus(r.status) === f).reduce((t, r) => t + liczba(r.cena), 0);
        return { strefa, l, zaakc: suma('zaakceptowane'), czeka: suma('oczekujące') };
    });
}

// Co dołożyć: najbliżej minimum, bez już zamówionych i wstrzymanych, razem najwyżej 1000 zł
function prPodpowiedzi(suma) {
    return MAG.pozycje.filter(p => liczba(p.min) > 0 && liczba(p.cena) && wPLN(p) && !otwarteZam(p.id) && !p.pauza && !KOSZ[p.id] && p.stan <= liczba(p.min) * 3)
        .map(p => { const mn = liczba(p.min), mx = liczba(p.max), ile = Math.max(0, Math.ceil((mx > mn ? mx : mn * 2) - p.stan - liczba(p.w_drodze))); return { p, ile, kw: ile * liczba(p.cena) }; })
        .filter(x => x.ile && suma + x.kw <= PR_MAX).sort((a, b) => a.p.stan / a.p.min - b.p.stan / b.p.min).slice(0, 4);
}

function rysujPaczkiPr() {
    const g = ['lukasz', 'kierownik'].includes(currentRole) ? prMale() : [];
    el('prBox').innerHTML = g.map(({ strefa, l, zaakc, czeka }) => {
        const razem = zaakc + czeka, brak = PR_MIN - razem, w = x => Math.min(100, x / PR_MIN * 100);
        const pod = MAG && currentRole === 'lukasz' && strefa === 'LCDR' && brak > 0 ? prPodpowiedzi(razem) : [];
        const opis = brak > 0 ? `Brakuje <b>${formatPrice(brak)}</b>. Szkic powstanie, gdy zbierze się ${PR_MIN} zł.` : czeka && zaakc < PR_MIN ? 'Kwota wystarczy. Szkic powstanie po akceptacji kierownika.' : 'Kwota wystarczy. Szkic zrobi się sam.';
        return `<div class="surface-card dashboard-card mt-3 pr-karta"><div class="pr-gora"><div><h2>Magazynek: zbieram na PR · ${escapeHtml(strefa)}</h2><p>${opis}</p></div><div class="pr-kwota"><b>${formatPrice(razem)}</b><span>z ${PR_MIN} zł</span></div></div>
            <div class="pr-pasek" role="img" aria-label="Zebrane ${Math.round(razem)} z ${PR_MIN} zł"><span class="zaakc" style="width:${w(zaakc)}%"></span><span class="czeka" style="width:${Math.min(100 - w(zaakc), w(czeka))}%"></span></div>
            <div class="pr-legenda">${zaakc ? `<span><i class="zaakc"></i>zaakceptowane ${formatPrice(zaakc)}</span>` : ''}${czeka ? `<span><i class="czeka"></i>czeka na kierownika ${formatPrice(czeka)}</span>` : ''}</div>
            <div class="pr-lista">${l.map(r => `<button type="button" class="pr-poz" onclick="openOrderDetails(${Number(r.id)})">${fotoHtml(r.produkt)}<span><b>${escapeHtml(r.produkt)}</b><small>${escapeHtml(r.ilosc)} ${escapeHtml(r.jednostka || 'PCS')} · ${formatPrice(r.cena)}</small></span></button>`).join('')}
            ${pod.map(x => `<button type="button" class="pr-poz dodaj" data-dobierz="${escapeHtml(x.p.id)}" data-ile="${x.ile}">${fotoHtml(x.p.nazwa)}<span><b>${escapeHtml(x.p.nazwa)}</b><small>zostało ${escapeHtml(x.p.stan)} · dołóż ${x.ile} za ${formatPrice(x.kw)}</small></span><i class="bi bi-plus-lg"></i></button>`).join('')}</div></div>`;
    }).join('');
}

function rysujKoszyk() {
    const l = MAG ? Object.keys(KOSZ).map(id => MAG.pozycje.find(p => String(p.id) === id)).filter(Boolean) : [];
    el('koszIle').textContent = l.length;
    el('koszLista').innerHTML = l.length ? l.map(p => `<div class="koszyk-poz">${fotoHtml(p.nazwa)}<div><b>${escapeHtml(p.nazwa)}</b><small>${KOSZ[p.id]} ${escapeHtml(p.jednostka || 'PCS')}${liczba(p.cena) ? ' · ' + formatPrice(liczba(p.cena) * KOSZ[p.id]) : ''}${otwarteZam(p.id) ? ' · <span class="text-danger">już zamówione</span>' : ''}</small></div><button type="button" data-usun="${escapeHtml(p.id)}" aria-label="Usuń z koszyka"><i class="bi bi-trash"></i></button></div>`).join('')
        : '<div class="koszyk-pusty"><i class="bi bi-cart3"></i>Koszyk jest pusty.<br>Kliknij „Dodaj” przy produkcie.</div>';
    el('koszSuma').textContent = formatPrice(l.reduce((t, p) => t + liczba(p.cena) * KOSZ[p.id], 0));
    const kwK = l.filter(wPLN).reduce((t, p) => t + liczba(p.cena) * KOSZ[p.id], 0), juz = (MAG ? prMale() : []).filter(g => g.strefa === el('koszStrefa').value).reduce((t, g) => t + g.zaakc + g.czeka, 0);
    el('koszPr').innerHTML = !kwK ? '' : kwK + juz >= PR_MIN ? '<i class="bi bi-check-circle-fill"></i>Wystarczy na PR' : `<i class="bi bi-info-circle"></i>Do PR brakuje ${formatPrice(PR_MIN - kwK - juz)}. Zamówienie poczeka na kolejne.`;
    el('koszPr').className = 'kosz-pr ' + (kwK + juz >= PR_MIN ? 'ok' : '');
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
        ${prPlakietka(row)}${row.powod ? `<div class="powod">${escapeHtml(row.powod)}</div>` : ''}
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
const DEC = { l: [], i: 0, powod: false, ok: 0, nie: 0, ile: 0, dla: null };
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
    if (DEC.dla !== r.id) { DEC.dla = r.id; DEC.ile = liczba(r.ilosc) || 1; }
    const inna = DEC.ile !== liczba(r.ilosc);
    w.innerHTML = `<div class="surface-card decyzja"><div class="dec-gora"><span>${DEC.i + 1} z ${DEC.l.length}</span><div class="pasek"><span style="width:${DEC.i / DEC.l.length * 100}%"></span></div><button class="btn btn-ghost" onclick="zamknijDecyzje()">Zamknij</button></div>
        <div class="dec-srodek">${fotoHtml(r.produkt)}<div>${r.priorytet === 'PILNE' ? '<span class="urgent-badge mb-2"><i class="bi bi-fire"></i>PILNE</span>' : ''}<h2>${escapeHtml(r.produkt)}</h2>
            <div class="text-muted">${escapeHtml(r.strefa || '-')} · ${escapeHtml(r.kto || '-')} · ${formatDate(r.dataZam)}</div>
            <div class="dec-dane"><div><small>Ilość (${escapeHtml(r.jednostka || 'PCS')})<span id="decBylo">${inna ? `, było ${escapeHtml(r.ilosc)}` : ''}</span></small><div class="krok mt-1"><button type="button" aria-label="Mniej" onclick="decIlosc(DEC.ile-1)">−</button><input type="number" min="1" max="99999" aria-label="Ilość" value="${DEC.ile}" oninput="decWpisz(this.value)"><button type="button" aria-label="Więcej" onclick="decIlosc(DEC.ile+1)">+</button></div></div><div><small>Podana cena</small><span id="decCena">${r.cena ? formatPrice(inna ? liczba(r.cena) / (liczba(r.ilosc) || 1) * DEC.ile : r.cena) : 'brak'}</span></div>
            ${p ? `<div><small>Na stanie w magazynie</small>${escapeHtml(p.stan)} ${escapeHtml(p.jednostka)}</div><div><small>Minimum</small>${liczba(p.min) || 'nieustawione'}</div>` : ''}</div>
            ${r.powod ? `<div class="detail-box mb-2">${escapeHtml(r.powod)}</div>` : ''}${link !== '#' ? `<a class="btn btn-soft-primary" href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer"><i class="bi bi-box-arrow-up-right me-2"></i>Zobacz w sklepie</a>` : ''}</div></div>
        ${DEC.powod ? `<div class="dec-powody">${POWODY.map(t => `<button type="button" class="qz-chip" onclick="el('decTekst').value=this.textContent">${t}</button>`).join('')}</div><textarea id="decTekst" class="form-control" rows="2" placeholder="Powód odrzucenia (wybierz albo wpisz)"></textarea>
            <div class="dec-przyciski"><button class="btn btn-ghost" onclick="DEC.powod=false;rysujDecyzje()">Wróć</button><button class="btn btn-danger" onclick="decyduj('Odrzucone')">Odrzuć</button></div>`
        : `<div class="dec-przyciski"><button class="btn btn-outline-danger" onclick="DEC.powod=true;rysujDecyzje()"><i class="bi bi-x-lg me-2"></i>Odrzuć</button><button class="btn btn-success" onclick="decyduj('Zaakceptowane')"><i class="bi bi-check-lg me-2"></i>Akceptuj<span id="decAkc">${inna ? ' ' + DEC.ile : ''}</span></button></div>
            <div class="text-center mt-3"><button class="btn btn-ghost" onclick="DEC.i++;rysujDecyzje()">Pomiń na razie</button></div>`}</div>`;
}

function decIlosc(n) { DEC.ile = Math.min(99999, Math.max(1, Math.round(Number(n) || 1))); rysujDecyzje(); }

function decWpisz(v) {
    const r = globalData.find(x => x.id == DEC.l[DEC.i]); if (!r) return;
    DEC.ile = Math.min(99999, Math.max(1, Math.round(Number(v) || liczba(r.ilosc) || 1)));
    const inna = DEC.ile !== liczba(r.ilosc);
    el('decBylo').textContent = inna ? `, było ${r.ilosc}` : '';
    if (r.cena) el('decCena').textContent = formatPrice(liczba(r.cena) / (liczba(r.ilosc) || 1) * DEC.ile);
    if (el('decAkc')) el('decAkc').textContent = inna ? ' ' + DEC.ile : '';
}

// Zmienia ilość i sprawdza w bazie, czy naprawdę się zapisała
async function zmienIlosc(id, ile) {
    await fetch(SCRIPT_URL, { method: 'POST', body: JSON.stringify({ action: 'edit', id, newQty: ile }), headers: { 'Content-Type': 'text/plain;charset=utf-8' } });
    const dane = await (await fetch(SCRIPT_URL)).json(), w = Array.isArray(dane) && dane.find(x => x.id == id);
    if (!w || liczba(w.ilosc) !== ile) throw new Error('ilość się nie zapisała');
    globalData.find(x => x.id == id).ilosc = ile;
}

async function decyduj(status) {
    const id = DEC.l[DEC.i], powod = status === 'Odrzucone' ? el('decTekst').value.trim() : '';
    if (status === 'Odrzucone' && !powod) { el('decTekst').focus(); showToast('Podaj powód odrzucenia.', 'danger'); return; }
    el('decWarstwa').querySelectorAll('button').forEach(b => { b.disabled = true; });
    let uwaga = powod;
    const bylo = liczba(globalData.find(x => x.id == id).ilosc);
    if (status === 'Zaakceptowane' && DEC.ile !== bylo) {
        try { await zmienIlosc(id, DEC.ile); uwaga = `Kierownik zmienił ilość: ${bylo} → ${DEC.ile}`; }
        catch (e) { showToast('Nie zaakceptowano: ' + e.message, 'danger'); await loadData(); rysujDecyzje(); return; }
    }
    await updateStatus(id, status, uwaga, null, true);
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
        if (!['Odebrane', 'Usunięte', 'Zmiana ilości'].includes(status)) await magApi({ akcja: 'strona_uzgodnij' });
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
    const pr = prPlakietka(row);
    return (pr ? `<div class="mt-4"><div class="detail-label mb-2">Wniosek PR</div>${pr}</div>` : '') + (l.length ? `<div class="mt-4"><div class="detail-label mb-2">Kto i kiedy</div><div class="hist">${l.map(h => `<div><b>${escapeHtml(h.status)}</b> – ${escapeHtml(h.kto)}<small>${formatDate(h.czas, true)}${h.uwagi ? ' · ' + escapeHtml(h.uwagi) : ''}</small></div>`).join('')}</div></div>` : '');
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

/* ---------- zużycie z kiosku (kierownik, zakupy) ---------- */
const ZUZ = { dane: null, osoby: {}, osoba: '', czas: 0, trwa: false, blad: '' };
const kluczMies = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
const nazwaMies = k => { const [r, m] = k.split('-').map(Number); return new Date(r, m - 1, 1).toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' }); };
const poprzMies = k => { const [r, m] = k.split('-').map(Number); return kluczMies(new Date(r, m - 2, 1)); };
const zlote = v => formatPrice(Math.round(v * 100) / 100);

async function wczytajZuzycie(wymus = false) {
    if (ZUZ.trwa || (!wymus && ZUZ.dane && Date.now() - ZUZ.czas < 120000)) return;
    ZUZ.trwa = true;
    try {
        if (!MAG) await wczytajMagazyn(true);
        const j = await magApi({ akcja: 'strona_zuzycie' });
        ZUZ.dane = j.zuzycie || {}; ZUZ.osoby = j.osoby || {}; ZUZ.czas = Date.now(); ZUZ.blad = '';
    } catch (e) { ZUZ.blad = e.odSerwera ? e.message : 'Brak połączenia z kioskiem. Spróbuj za chwilę.'; }
    finally { ZUZ.trwa = false; }
    if (currentView === 'zuzycie') rysujZuzycie();
}

/* Liczby za miesiąc. Ceny w USD/EUR przeliczone tak jak w kiosku (domyślny kurs kiosku). */
const KURS_ZUZ = { PLN: 1, USD: 4.0, EUR: 4.3 };
function liczMiesiac(k, kto = null) {
    const m = (kto === null ? (ZUZ.dane || {})[k] : ((ZUZ.osoby || {})[k] || {})[kto]) || {}, poz = new Map((MAG ? MAG.pozycje : []).map(p => [String(p.id), p]));
    const l = Object.keys(m).map(id => { const p = poz.get(id), [il, pob] = m[id];
        return { id, p, nazwa: p ? p.nazwa : 'Usunięta pozycja', jedn: p ? p.jednostka || 'szt.' : '', il, pob, zl: p ? liczba(p.cena) * (KURS_ZUZ[p.waluta || 'PLN'] || 0) * il : 0, bezCeny: !p || !liczba(p.cena) || !KURS_ZUZ[p.waluta || 'PLN'] }; })
        .filter(x => x.il > 0 || x.pob > 0);
    return { l, zl: l.reduce((t, x) => t + x.zl, 0), pob: l.reduce((t, x) => t + x.pob, 0), bezCeny: l.filter(x => x.bezCeny && x.il > 0).length };
}

function zmianaHtml(teraz, przed, odwrotnie = false) {
    if (!przed && !teraz) return '<span class="zuz-zm">bez zmian</span>';
    if (!przed) return '<span class="zuz-zm nowe">nowe</span>';
    const pr = Math.round((teraz - przed) / przed * 100), wiecej = pr > 0;
    if (!pr) return '<span class="zuz-zm">bez zmian</span>';
    return `<span class="zuz-zm ${wiecej !== odwrotnie ? 'gora' : 'dol'}"><i class="bi bi-arrow-${wiecej ? 'up' : 'down'}-right"></i>${wiecej ? '+' : ''}${pr}%</span>`;
}

/* Ranking osób za miesiąc: pobrania, koszt, zmiana do poprzedniego. */
function osobyMiesiac(k) {
    const pop = poprzMies(k), przed = new Map(Object.keys((ZUZ.osoby || {})[pop] || {}).map(o => [o, liczMiesiac(pop, o)]));
    return Object.keys((ZUZ.osoby || {})[k] || {}).map(o => ({ o, ...liczMiesiac(k, o), przed: przed.get(o) }))
        .filter(x => x.pob > 0 || x.zl > 0).sort((a, b) => b.zl - a.zl || b.pob - a.pob);
}
const inicjaly = t => String(t || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(x => x[0].toUpperCase()).join('');

function osobyHtml(k, brakPorown) {
    const l = osobyMiesiac(k), mx = Math.max(1, ...l.map(x => x.zl));
    if (!l.length) return '<p class="text-muted mb-0">W tym miesiącu nikt nic nie pobrał z kiosku.</p>';
    return `<div class="zuz-osoby">${l.map((x, i) => { const otw = ZUZ.osoba === x.o, prod = [...x.l].sort((a, b) => b.zl - a.zl || b.il - a.il);
        return `<div class="zuz-os ${otw ? 'otw' : ''}"><button type="button" class="zuz-os-g" data-zuz-osoba="${escapeHtml(x.o)}" aria-expanded="${otw}">
            <span class="zuz-nr">${i + 1}</span><span class="zuz-av">${escapeHtml(inicjaly(x.o))}</span>
            <span class="zuz-os-n"><b>${escapeHtml(x.o)}</b><span class="zuz-bar"><span style="width:${(x.zl / mx * 100).toFixed(1)}%"></span></span></span>
            <span class="zuz-os-l"><b>${zlote(x.zl)}</b><small>${x.pob} pobr. · ${x.l.length} produkt${x.l.length === 1 ? '' : x.l.length < 5 ? 'y' : 'ów'}</small></span>
            ${brakPorown ? '<span class="zuz-zm">brak porównania</span>' : zmianaHtml(x.zl, x.przed ? x.przed.zl : 0)}<i class="bi bi-chevron-down zuz-strz"></i></button>
          ${otw ? `<div class="zuz-os-p">${prod.map(y => `<div class="zuz-os-r">${fotoHtml(y.nazwa)}<span class="product-name">${escapeHtml(y.nazwa)}</span><span>${String(y.il).replace('.', ',')} ${escapeHtml(y.jedn)} · ${y.pob} pobr.</span><b>${y.bezCeny ? '–' : zlote(y.zl)}</b></div>`).join('')}</div>` : ''}</div>`; }).join('')}</div>`;
}

function starczy(p) {
    const dzien = liczba(p.zuzycie30) / 30;
    return { p, dzien, dni: dzien > 0 ? Math.max(0, liczba(p.stan)) / dzien : Infinity };
}

function rysujZuzycie() {
    const box = el('zuzBox'), sel = el('zuzMiesiac');
    if (!ZUZ.dane) { box.innerHTML = `<div class="surface-card p-4 ${ZUZ.blad ? 'text-danger' : 'text-muted'}">${escapeHtml(ZUZ.blad || 'Wczytuję dane z kiosku…')}</div>`; return; }
    const teraz = kluczMies(new Date()), mies = [...new Set([teraz, ...Object.keys(ZUZ.dane)])].sort().reverse().slice(0, 13);
    const wybrany = mies.includes(sel.value) ? sel.value : teraz;
    sel.innerHTML = mies.map(k => `<option value="${k}" ${k === wybrany ? 'selected' : ''}>${nazwaMies(k)}${k === teraz ? ' (do dziś)' : ''}</option>`).join('');
    const A = liczMiesiac(wybrany), B = liczMiesiac(poprzMies(wybrany)), przedWg = new Map(B.l.map(x => [x.id, x]));
    const zm = (x, y) => B.l.length ? zmianaHtml(x, y) : '<span class="zuz-zm">brak porównania</span>';
    const top = [...A.l].sort((a, b) => b.pob - a.pob || b.il - a.il)[0];
    const ponizej = (MAG ? MAG.pozycje : []).filter(p => liczba(p.min) > 0 && liczba(p.stan) <= liczba(p.min));
    const lista10 = [...A.l].sort((a, b) => b.zl - a.zl || b.il - a.il).slice(0, 10), mx = Math.max(1, ...lista10.map(x => x.zl || 0));
    const st = (MAG ? MAG.pozycje : []).map(starczy).sort((a, b) => a.dni - b.dni);
    const kolor = d => d < 14 ? 'zle' : d < 30 ? 'uwaga' : 'ok';
    const ileDni = x => x.dni === Infinity ? 'nie schodzi' : x.dni < 1 ? 'mniej niż dzień' : Math.floor(x.dni) + (Math.floor(x.dni) === 1 ? ' dzień' : ' dni');
    const dataKonca = x => x.dni === Infinity || x.dni > 365 ? '' : new Date(Date.now() + x.dni * 864e5).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' });
    const czyTeraz = wybrany === teraz;
    box.innerHTML = `<div class="zuz-kpi anim">
        <div class="surface-card"><span>Wydano z magazynku</span><b>${zlote(A.zl)}</b>${zm(A.zl, B.zl)}<small>${czyTeraz ? 'od początku miesiąca' : nazwaMies(wybrany)} · poprzednio ${zlote(B.zl)}</small></div>
        <div class="surface-card" style="--i:1"><span>Pobrań</span><b>${A.pob}</b>${zm(A.pob, B.pob)}<small>poprzednio ${B.pob}</small></div>
        <div class="surface-card" style="--i:2"><span>Najczęściej brane</span><b class="zuz-top">${top ? escapeHtml(top.nazwa) : '–'}</b><small>${top ? `${top.pob} pobr. · ${String(top.il).replace('.', ',')} ${escapeHtml(top.jedn)}` : 'brak pobrań w tym miesiącu'}</small></div>
        <div class="surface-card ${ponizej.length ? 'zuz-alarm' : ''}" style="--i:3"><span>Poniżej minimum</span><b>${ponizej.length}</b><small>${ponizej.length ? escapeHtml(ponizej.slice(0, 3).map(p => p.nazwa).join(', ')) + (ponizej.length > 3 ? '…' : '') : 'wszystko powyżej minimum'} · stan na dziś</small></div>
      </div>
      <div class="zuz-siatka anim">
        <div class="surface-card"><div class="zuz-h"><h3>Top 10 produktów</h3><span class="text-muted">${nazwaMies(wybrany)} · zmiana do ${nazwaMies(poprzMies(wybrany))}</span></div>
          ${lista10.length ? `<table class="zuz-tab"><thead><tr><th>Produkt</th><th class="n">Ilość</th><th class="n">Koszt</th><th class="n">Zmiana</th></tr></thead><tbody>
          ${lista10.map((x, i) => { const b = przedWg.get(x.id); return `<tr><td><div class="zuz-prod"><span class="zuz-nr">${i + 1}</span>${fotoHtml(x.nazwa)}<div><div class="product-name">${escapeHtml(x.nazwa)}</div><div class="zuz-bar"><span style="width:${(x.zl / mx * 100).toFixed(1)}%"></span></div></div></div></td>
            <td class="n">${String(x.il).replace('.', ',')} ${escapeHtml(x.jedn)}<small>${x.pob} pobr.</small></td><td class="n"><b>${x.bezCeny ? '–' : zlote(x.zl)}</b></td><td class="n">${zm(x.il, b ? b.il : 0)}</td></tr>`; }).join('')}</tbody></table>`
          : '<p class="text-muted mb-0">W tym miesiącu nikt nic nie pobrał z kiosku.</p>'}
          ${A.bezCeny ? `<p class="text-muted small mt-3 mb-0">${A.bezCeny} poz. bez ceny w kartotece nie wchodzi do kwot.</p>` : ''}</div>
        <div class="surface-card"><div class="zuz-h"><h3>Na ile starczy</h3><span class="text-muted">stan ÷ średnie zużycie z 30 dni</span></div>
          <div class="zuz-starczy">${st.map(x => `<div class="zuz-st ${x.dni === Infinity ? 'brak' : kolor(x.dni)}"><div class="zuz-st-n">${fotoHtml(x.p.nazwa)}<div><div class="product-name">${escapeHtml(x.p.nazwa)}</div>
            <small>na stanie ${String(liczba(x.p.stan)).replace('.', ',')} ${escapeHtml(x.p.jednostka || '')}${x.dzien ? ` · ok. ${(x.dzien * 7).toFixed(x.dzien * 7 < 10 ? 1 : 0).replace('.', ',')} na tydzień` : ''}${otwarteZam(x.p.id) ? ' · <i class="bi bi-truck"></i> zamówione' : ''}</small></div></div>
            <div class="zuz-st-d"><b>${ileDni(x)}</b>${dataKonca(x) ? `<small>do ok. ${dataKonca(x)}</small>` : ''}</div></div>`).join('')}</div></div>
      </div>
      <div class="surface-card zuz-kto anim"><div class="zuz-h"><h3>Kto najwięcej pobiera</h3><span class="text-muted">${nazwaMies(wybrany)} · kliknij osobę, żeby zobaczyć jej produkty</span></div>${osobyHtml(wybrany, !B.l.length)}</div>
      <p class="text-muted small mt-3">Dane z kiosku z ${new Date(ZUZ.czas).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}. Koszt = ilość × cena z kartoteki kiosku, USD po 4,00 zł, EUR po 4,30 zł. Cofnięte pobrania i zwroty są odjęte.</p>`;
}

function eksportZuzycia() {
    if (!ZUZ.dane) return showToast('Dane z kiosku jeszcze się wczytują.', 'warning');
    const k = el('zuzMiesiac').value || kluczMies(new Date()), A = liczMiesiac(k), B = new Map(liczMiesiac(poprzMies(k)).l.map(x => [x.id, x]));
    const st = new Map((MAG ? MAG.pozycje : []).map(p => [String(p.id), starczy(p)]));
    const num = v => String(Math.round(v * 100) / 100).replace('.', ',');
    const w = [['Miesiąc', 'Produkt', 'Kategoria', 'Jednostka', 'Ilość', 'Pobrań', 'Cena', 'Waluta', 'Koszt zł', 'Ilość poprzedni miesiąc', 'Zmiana %', 'Na stanie', 'Starczy dni']];
    [...A.l].sort((a, b) => b.zl - a.zl || b.il - a.il).forEach(x => { const b = B.get(x.id), s = st.get(x.id), p = x.p || {};
        w.push([nazwaMies(k), x.nazwa, p.kategoria || '', x.jedn, num(x.il), x.pob, num(liczba(p.cena)), p.waluta || 'PLN', x.bezCeny ? '' : num(x.zl), b ? num(b.il) : 0,
            b && b.il ? Math.round((x.il - b.il) / b.il * 100) : '', num(liczba(p.stan)), s && s.dni !== Infinity ? Math.floor(s.dni) : '']); });
    w.push([], ['Razem', '', '', '', '', A.pob, '', '', num(A.zl)]);
    const os = osobyMiesiac(k);
    if (os.length) {
        w.push([], ['Pracownicy – ' + nazwaMies(k)], ['Pracownik', 'Pobrań', 'Koszt zł', 'Koszt poprzedni miesiąc', 'Zmiana %', 'Produkt', 'Ilość', 'Jednostka', 'Koszt produktu zł']);
        os.forEach(x => { const pz = x.przed ? x.przed.zl : 0;
            [...x.l].sort((a, b) => b.zl - a.zl || b.il - a.il).forEach((y, i) => w.push(i ? ['', '', '', '', '', y.nazwa, num(y.il), y.jedn, y.bezCeny ? '' : num(y.zl)]
                : [x.o, x.pob, num(x.zl), num(pz), pz ? Math.round((x.zl - pz) / pz * 100) : '', y.nazwa, num(y.il), y.jedn, y.bezCeny ? '' : num(y.zl)])); });
    }
    const pole = v => /[";\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + w.map(r => r.map(pole).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = 'zuzycie-kiosk-' + k + '.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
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

/* ---------- zgodność strony z kioskiem ---------- */
const OTWARTE = ['oczekujące', 'zaakceptowane', 'zamówione', 'do odbioru'];
const otwartaRow = r => OTWARTE.includes(normalizeStatus(r.status));

// Otwarte zamówienie tego samego produktu (na stronie albo w kiosku)
function otwarteTegoProduktu(nazwa, pozaId = null) {
    const r = globalData.find(x => otwartaRow(x) && klucz(x.produkt) === klucz(nazwa) && String(x.id) !== String(pozaId));
    if (r) return { ilosc: r.ilosc, jednostka: r.jednostka || 'PCS', status: r.status, kto: r.kto };
    const p = pozycjaWg(nazwa), z = p && otwarteZam(p.id);
    return z && String(z.zakupy_id) !== String(pozaId) ? { ilosc: z.ilosc, jednostka: z.jednostka || 'PCS', status: z.status, kto: z.pracownik } : null;
}

// true = można wysłać. Produkt z magazynu ma zawsze tylko jedno otwarte zamówienie; przy innych tylko pytamy
async function wolnoZamowic(nazwa, pozaId = null) {
    if (pozycjaWg(nazwa)) { // ktoś mógł zamówić przed chwilą w kiosku
        el('busyOverlay')?.classList.add('on');
        try { const dane = await (await fetch(SCRIPT_URL)).json(); if (Array.isArray(dane)) { globalData = dane; przeliczCeny(); } } catch (_) { /* zostają dane z ekranu */ }
        el('busyOverlay')?.classList.remove('on');
    }
    const o = otwarteTegoProduktu(nazwa, pozaId);
    if (!o) return true;
    const opis = `„${nazwa}” jest już zamówione: ${o.ilosc} ${o.jednostka}, ${String(o.status).toLowerCase()} (${o.kto || '-'}).`;
    if (pozycjaWg(nazwa)) { pilnujZgodnosci(true); await openDialog({ title: 'To już jest zamówione', message: opis + ' Nie wysyłam drugi raz, żeby kierownik miał tylko jedno zamówienie.', confirmText: 'Rozumiem' }); return false; }
    return Boolean(await openDialog({ title: 'To już jest zamówione', message: opis + ' Zamówić mimo to jeszcze raz?', confirmText: 'Zamów jeszcze raz' }));
}

function roznice() {
    if (!MAG) return [];
    const l = [], wg = new Map(globalData.map(r => [String(r.id), r]));
    MAG.zgloszenia.filter(z => z.zakupy_id && z.status !== 'Odrzucone' && !z.przyjete).forEach(z => {
        const p = MAG.pozycje.find(x => String(x.id) === String(z.pozycja_id)), r = wg.get(String(z.zakupy_id)), n = p ? p.nazwa : 'Zamówienie ' + z.zakupy_id;
        if (!r) { if (OTWARTE.slice(0, 3).includes(normalizeStatus(z.status))) l.push(`${n}: jest w kiosku, nie ma na stronie`); }
        else if (liczba(r.ilosc) !== liczba(z.ilosc)) l.push(`${n}: strona ${r.ilosc}, kiosk ${z.ilosc}`);
        else if (normalizeStatus(r.status) !== normalizeStatus(z.status)) l.push(`${n}: strona „${r.status}”, kiosk „${z.status}”`);
    });
    globalData.filter(r => otwartaRow(r) && pozycjaWg(r.produkt) && !MAG.zgloszenia.some(z => String(z.zakupy_id) === String(r.id))).forEach(r => l.push(`${r.produkt} (#${r.id}): jest na stronie, nie ma w kiosku`));
    return l;
}

// Odebrane na stronie, ale nieprzyjęte na stan (np. zerwało się połączenie)
const nieprzyjete = () => MAG ? MAG.zgloszenia.filter(z => z.status === 'Odebrane' && !z.przyjete).map(z => ({ z, r: globalData.find(x => String(x.id) === String(z.zakupy_id)), nazwa: (MAG.pozycje.find(p => String(p.id) === String(z.pozycja_id)) || {}).nazwa || 'Zamówienie ' + z.zakupy_id })) : [];

async function pilnujZgodnosci(wymus = false) {
    const b = el('zgodnosc'), l = roznice(), np = nieprzyjete().length, podpis = l.join('|');
    b.style.display = MAG ? '' : 'none';
    b.className = 'zgodnosc ' + (l.length || np ? 'zle' : 'ok');
    b.innerHTML = l.length ? `<i class="bi bi-arrow-repeat"></i>Różnice z kioskiem: ${l.length}` : np ? `<i class="bi bi-box-seam"></i>Do przyjęcia na stan: ${np}` : '<i class="bi bi-check-circle-fill"></i>Zgodne z kioskiem';
    b.title = l.join('\n');
    if (!l.length || !sesjaToken() || pilnujZgodnosci.trwa || window.tpvZapisTrwa || (!wymus && Date.now() - (pilnujZgodnosci.kiedy || 0) < (podpis === pilnujZgodnosci.co ? 600000 : 60000))) return;
    pilnujZgodnosci.trwa = true; pilnujZgodnosci.kiedy = Date.now(); pilnujZgodnosci.co = podpis;
    const zapisy = window.tpvZapisy || 0;
    try {
        await magApi({ akcja: 'strona_uzgodnij' });
        const dane = await (await fetch(SCRIPT_URL)).json();
        if (Array.isArray(dane) && zapisy === (window.tpvZapisy || 0)) { globalData = dane; ostatnieDane = Date.now(); }
    } catch (_) { /* spróbuje znów za minutę */ } finally { pilnujZgodnosci.trwa = false; }
    if (!document.querySelector('.row-checkbox:checked')) renderAll();
}

async function pokazZgodnosc() {
    const l = roznice(), np = nieprzyjete(), moje = np.filter(x => x.r && mozeOdebrac(x.r));
    const tresc = [...l, ...np.map(x => `${x.nazwa}: odebrane (${x.z.ilosc} ${x.z.jednostka || 'PCS'}), ale jeszcze nie na stanie`)];
    const ok = await openDialog({ title: 'Strona i kiosk', message: tresc.length ? tresc.join('\n') + (np.length && !moje.length ? '\n\nDostawę przyjmie na stan lider strefy albo kiosk.' : '') : 'Wszystkie otwarte zamówienia mają tę samą ilość i status na stronie i w kiosku.',
        confirmText: moje.length ? 'Przyjmij na stan' : l.length ? 'Uzgodnij teraz' : 'OK' });
    if (!ok) return;
    for (const x of moje) { try { await magApi({ akcja: 'strona_odbierz', id: String(x.r.id) }); showToast(`${x.nazwa}: stan w kiosku zwiększony.`); } catch (e) { showToast(e.message, 'danger'); } }
    if (moje.length) renderAll();
    if (l.length) pilnujZgodnosci(true);
}

// Kwota zamówienia z magazynu = cena za sztukę z chwili zamówienia × aktualna ilość (baza trzyma kwotę sprzed zmiany ilości)
function przeliczCeny() {
    if (!MAG) return;
    const wg = new Map(MAG.zgloszenia.filter(z => z.zakupy_id && liczba(z.cena_j)).map(z => [String(z.zakupy_id), z]));
    globalData.forEach(r => {
        const z = wg.get(String(r.id)), p = z && MAG.pozycje.find(x => String(x.id) === String(z.pozycja_id));
        if (p && klucz(p.nazwa) === klucz(r.produkt)) r.cena = Math.round(liczba(z.cena_j) * liczba(r.ilosc) * 100) / 100;
    });
}

/* ---------- limity ---------- */
const limDo = (p, mn, mx) => mn > 0 && p.stan <= mn ? Math.max(0, Math.ceil((mx > mn ? mx : mn * 2) - p.stan - liczba(p.w_drodze))) : 0;

function rysujLimity() {
    if (!MAG) { el('limityBox').innerHTML = '<tr><td colspan="6" class="table-empty">Wczytuję listę z magazynu…</td></tr>'; return; }
    const l = [...MAG.pozycje].sort((a, b) => (liczba(a.min) > 0) - (liczba(b.min) > 0) || liczba(b.zuzycie30) - liczba(a.zuzycie30) || String(a.nazwa).localeCompare(String(b.nazwa), 'pl'));
    el('limityBox').innerHTML = l.map(p => `<tr data-lim="${escapeHtml(p.id)}"><td><div class="prod-foto">${fotoHtml(p.nazwa)}<div class="product-name">${escapeHtml(p.nazwa)}</div></div></td>
        <td><b>${escapeHtml(p.stan)}</b> ${escapeHtml(p.jednostka || 'PCS')}</td><td>${liczba(p.zuzycie30) || '-'}</td>
        <td><input class="form-control lim-pole" data-l="min" type="number" min="0" value="${liczba(p.min) || ''}" placeholder="brak" aria-label="Minimum"></td>
        <td><input class="form-control lim-pole" data-l="max" type="number" min="0" value="${liczba(p.max) || ''}" placeholder="2 × min" aria-label="Uzupełnij do"></td><td class="lim-opis"></td></tr>`).join('');
    document.querySelectorAll('[data-lim]').forEach(opiszLimit); licznikLimitow();
}

function czytajLimit(tr) {
    const p = MAG.pozycje.find(x => String(x.id) === tr.dataset.lim), v = k => Math.max(0, Math.round(Number(tr.querySelector(`[data-l=${k}]`).value) || 0));
    const mn = v('min'), mx = v('max');
    return { p, mn, mx, zle: mx > 0 && mx <= mn, zmiana: mn !== liczba(p.min) || mx !== liczba(p.max) };
}

function opiszLimit(tr) {
    const { p, mn, mx, zle, zmiana } = czytajLimit(tr), z = otwarteZam(p.id), j = p.jednostka || 'PCS', ile = limDo(p, mn, mx);
    tr.classList.toggle('lim-zmiana', zmiana);
    tr.querySelector('.lim-opis').innerHTML = zle ? '<span class="text-danger">„Uzupełnij do” musi być większe niż minimum</span>' : !mn ? '<span class="text-muted">bez automatu</span>'
        : z ? `już zamówione: ${escapeHtml(z.ilosc)} ${escapeHtml(j)}` : p.pauza && ile ? `automat wstrzymany do ${formatDate(p.pauza)}` : ile ? `<b class="text-danger">zamówi od razu ${ile} ${escapeHtml(j)}</b>` : `przy ${mn} zamówi ok. ${(mx > mn ? mx : mn * 2) - mn} ${escapeHtml(j)}`;
    const kw = mn && !zle && wPLN(p) ? ((mx > mn ? mx : mn * 2) - mn) * liczba(p.cena) : 0;
    if (kw) tr.querySelector('.lim-opis').innerHTML += `<small class="lim-pr ${kw >= PR_MIN ? 'ok' : ''}">${formatPrice(kw)} · ${kw >= PR_MIN ? 'osobna PR' : 'połączy się z innymi do 500 zł'}</small>`;
}

function licznikLimitow() {
    const l = MAG ? [...document.querySelectorAll('[data-lim]')].map(czytajLimit).filter(x => x.zmiana) : [];
    el('limityZapisz').disabled = !l.length || l.some(x => x.zle);
    el('limityZapisz').innerHTML = `<i class="bi bi-check2 me-2"></i>Zapisz limity${l.length ? ` (${l.length})` : ''}`;
    return l;
}

async function zapiszLimity() {
    const l = licznikLimitow(); if (!l.length || l.some(x => x.zle)) return;
    const od = l.filter(x => limDo(x.p, x.mn, x.mx) && !otwarteZam(x.p.id) && !x.p.pauza);
    if (od.length && !(await openDialog({ title: 'Zapisać limity?', message: `Te produkty są już poniżej limitu, więc kierownik od razu dostanie zamówienia:\n${od.map(x => `• ${x.p.nazwa}: ${limDo(x.p, x.mn, x.mx)} ${x.p.jednostka || 'PCS'}`).join('\n')}`, confirmText: 'Zapisz i zamów' }))) return;
    el('limityZapisz').disabled = true; el('busyOverlay')?.classList.add('on');
    try {
        const j = await magApi({ akcja: 'strona_limity', pozycje: l.map(x => ({ id: x.p.id, min: x.mn, max: x.mx })) });
        showToast(`Zapisano limity: ${j.zapisane}.` + (j.auto ? ` Wysłano zamówień do kierownika: ${j.auto}.` : ''));
        rysujLimity(); loadData();
    } catch (e) { showToast(e.odSerwera ? e.message : 'Brak odpowiedzi. Odśwież stronę i sprawdź limity.', 'danger'); licznikLimitow(); }
    finally { el('busyOverlay')?.classList.remove('on'); }
}

function v3Render() {
    pilnujZgodnosci();
    ['stat-oczekujace', 'stat-zaakceptowane', 'stat-zamowione', 'stat-do-odbioru'].forEach((id, i) => { const c = getCounts(); policz(el(id), [c.pending, c.approved, c.shipping, c.pickup][i]); });
    rysujMagazyn();
    rysujPaczkiPr();
    if (currentView === 'costs') rysujKoszty();
    // nie nadpisuj limitów, które ktoś właśnie wpisuje
    if (currentView === 'limits' && !document.querySelector('.lim-zmiana') && !el('limityBox').contains(document.activeElement)) rysujLimity();
    el('btnDecyzje').classList.toggle('d-none-important', currentRole !== 'kierownik' || !globalData.some(r => normalizeStatus(r.status) === 'oczekujące'));
}

function v3Widok(view) {
    if (view === 'quick') { rysujMagazyn(true); wczytajMagazyn(); }
    if (view === 'costs') rysujKoszty();
    if (view === 'limits') rysujLimity();
    if (view === 'zuzycie') { rysujZuzycie(); wczytajZuzycie(); }
    if (view === 'orders') rysujTablice.animuj = true;
}

document.addEventListener('click', e => {
    const kat = e.target.closest('[data-kat]'); if (kat) { QZ.kat = kat.dataset.kat; rysujMagazyn(true); return; }
    const dob = e.target.closest('[data-dobierz]');
    if (dob) { ustawIlosc(dob.dataset.dobierz, Number(dob.dataset.ile)); rysujMagazyn(); rysujPaczkiPr(); showToast('Dodano do koszyka. Wyślij go w „Szybkie zamówienie”.'); return; }
    const us = e.target.closest('[data-usun]'); if (us) { ustawIlosc(us.dataset.usun, 0); rysujMagazyn(); return; }
    const b = e.target.closest('button[data-q]'); if (!b) return;
    const kafel = b.closest('[data-poz]'), id = kafel.dataset.poz, p = MAG.pozycje.find(x => String(x.id) === id); if (!p) return;
    if (b.dataset.q === 'dodaj') { ustawIlosc(id, ileZamowic(p)); dolecDoKoszyka(kafel); }
    else ustawIlosc(id, (KOSZ[id] || 0) + (b.dataset.q === 'plus' ? 1 : -1));
    rysujMagazyn();
});
document.addEventListener('change', e => {
    if (!e.target.dataset || e.target.dataset.q !== 'ile') return;
    ustawIlosc(e.target.closest('[data-poz]').dataset.poz, e.target.value); e.target.blur(); setTimeout(rysujMagazyn, 300); // później, żeby nie zgubić kliknięcia w inny kafelek
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') zamknijDecyzje(); });
el('quickSzukaj').addEventListener('input', function () { QZ.szukaj = this.value; rysujMagazyn(); });
el('kosztyOkres').addEventListener('change', rysujKoszty);
el('zuzMiesiac').addEventListener('change', () => { ZUZ.osoba = ''; rysujZuzycie(); });
el('zuzBox').addEventListener('click', e => { const b = e.target.closest('[data-zuz-osoba]'); if (!b) return; ZUZ.osoba = ZUZ.osoba === b.dataset.zuzOsoba ? '' : b.dataset.zuzOsoba; rysujZuzycie(); });
el('koszStrefa').addEventListener('change', rysujKoszyk);
setInterval(() => { if (currentRole !== 'none' && !document.hidden && Date.now() - magCzas > 110000 && sesjaToken()) wczytajMagazyn(); }, 30000);
el('limityBox').addEventListener('input', e => { const tr = e.target.closest('[data-lim]'); if (tr) { opiszLimit(tr); licznikLimitow(); } });
