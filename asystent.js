/*
 * Asystent TPV 2.0: bot rozumie pytania o zamówienia, magazynek, wydatki i ludzi.
 * Odpowiada na danych ze strony i kiosku. Sam niczego nie wysyła, nie zatwierdza i nie zamawia:
 * najwyżej dokłada do koszyka, wypełnia formularz albo daje szkic maila do skopiowania.
 * Dane osób (kto ile pobiera) widzi tylko kierownik i konto zakupów, tak jak w zakładce Zużycie.
 */
const AS = { szkice: [], ostatni: '' };
const asWidziOsoby = () => ['kierownik', 'lukasz'].includes(currentRole);
const asPoz = () => (MAG ? MAG.pozycje : []);
const asN = t => normalizeAiText(t);
const asTemat = t => t.slice(0, Math.max(3, Math.min(t.length, t.length > 5 ? t.length - 2 : t.length)));
const asJedn = p => p.jednostka || 'szt.';
const asLiczba = v => String(Math.round(v * 10) / 10).replace('.', ',');
const asOdmiana = (n, a, b, c) => n === 1 ? a : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20)) ? b : c;
const asKarta = (tytul, meta, przyciski = '', klasa = '') => `<div class="ai-result-card ${klasa}"><div class="ai-result-title">${tytul}</div>${meta ? `<div class="ai-result-meta">${meta}</div>` : ''}${przyciski ? `<div class="ai-result-actions">${przyciski}</div>` : ''}</div>`;
const asBtn = (tekst, akcja, ikona = '', klasa = '') => `<button class="ai-mini-btn ${klasa}" onclick="${akcja}">${ikona ? `<i class="bi ${ikona} me-1"></i>` : ''}${tekst}</button>`;
const asStatusZam = z => !z ? '' : z.status === 'Odebrane' ? 'dotarło, czeka na przyjęcie w kiosku' : z.status === 'Zamówione' ? 'w drodze' : z.status === 'Zaakceptowane' ? 'zaakceptowane, do kupienia' : z.status === 'Oczekujące' ? 'czeka na akceptację' : String(z.status || 'zamówione').toLowerCase();

const SLOWA_POMIN = new Set(['ile', 'mamy', 'jest', 'sa', 'stan', 'na', 'stanie', 'w', 'kiosku', 'magazynku', 'magazynie', 'kto', 'najwiecej', 'bierze', 'pobiera', 'zuzywa', 'bierze', 'zamow', 'zamowic', 'dodaj', 'do', 'koszyka', 'przygotuj', 'zamowienie', 'na', 'starczy', 'wystarczy', 'czy', 'jeszcze', 'zostalo', 'sztuk', 'szt', 'opakowan', 'mail', 'maila', 'napisz', 'szkic', 'zapytanie', 'ofertowe', 'o', 'oferte', 'dla', 'dostawcy', 'tego', 'ten', 'te', 'tym', 'miesiacu', 'miesiac', 'ostatnio', 'pokaz', 'sprawdz', 'i', 'a', 'z', 'ze', 'sie', 'po', 'od', 'mi', 'nam', 'nas', 'prosze', 'daj', 'ktore', 'jakie', 'co', 'czego', 'dni', 'dzien', 'ranking', 'osob', 'osoby', 'pracownikow', 'ludzi', 'trzeba', 'teraz', 'wszystko', 'nasz', 'nasze', 'jak', 'duzo', 'malo', 'kiedy']);

/* Pozycje kiosku pasujące do pytania (odporne na odmianę: rękawiczek/rękawiczki). */
function asSzukajPoz(pytanie, limit = 6) {
    const slowa = asN(pytanie).split(' ').filter(s => s && !SLOWA_POMIN.has(s));
    if (!slowa.length) return [];
    return asPoz().map(p => {
        const nazwa = asN(`${p.nazwa} ${p.kategoria || ''} ${p.kod || ''}`), wyrazy = nazwa.split(' ');
        let pkt = 0, dlugie = 0;
        slowa.forEach(s => {
            if (s.length <= 3) { if (wyrazy.includes(s)) pkt += /^\d+$/.test(s) || s.length <= 2 ? 3 : 2; return; }
            const rdzen = asTemat(s);
            if (wyrazy.some(w => w === s)) dlugie += 5;
            else if (wyrazy.some(w => w.length >= 4 && (w.startsWith(rdzen) || s.startsWith(asTemat(w))))) dlugie += 4;
            else if (nazwa.includes(rdzen)) dlugie += 2;
        });
        return { p, pkt: dlugie >= 4 ? pkt + dlugie : 0 };
    }).filter(x => x.pkt >= 4).sort((a, b) => b.pkt - a.pkt).filter((x, i, l) => x.pkt >= l[0].pkt - 2).slice(0, limit).map(x => x.p);
}

/* Miesiąc z pytania: „w tym miesiącu”, „w zeszłym”, „w listopadzie”. */
function asMiesiac(q) {
    const teraz = new Date();
    if (/(zeszl|poprzedni|ubiegl)\w* miesi/.test(q)) return poprzMies(kluczMies(teraz));
    const nazwy = ['stycz', 'lut', 'marc', 'kwie', 'maj', 'czerw', 'lip', 'sierp', 'wrze', 'pazdz', 'listop', 'grud'];
    const i = nazwy.findIndex(n => new RegExp(`\\b${n}`).test(q));
    if (i < 0) return kluczMies(teraz);
    return kluczMies(new Date(teraz.getFullYear() - (i > teraz.getMonth() ? 1 : 0), i, 1));
}

function asStarczyTekst(p) {
    const s = starczy(p);
    if (!(s.dzien > 0)) return 'nie schodzi';
    if (s.dni > 365) return 'starczy na ponad rok';
    return s.dni < 1 ? 'już brak' : `starczy na ok. ${Math.round(s.dni)} ${asOdmiana(Math.round(s.dni), 'dzień', 'dni', 'dni')}`;
}

function asKartaPoz(p, ile = null) {
    const zam = otwarteZam(p.id), mn = liczba(p.min), st = stanPoz(p);
    const kolor = st === 'brak' ? 'var(--tpv-danger)' : st === 'nisko' ? '#d97706' : 'var(--tpv-success, #168a57)';
    const meta = [`na stanie <b style="color:${kolor}">${asLiczba(liczba(p.stan))} ${escapeHtml(asJedn(p))}</b>`, mn ? `min ${mn}, max ${liczba(p.max) || '-'}` : 'bez automatu',
        liczba(p.w_drodze) ? `w drodze ${asLiczba(liczba(p.w_drodze))}` : '', asStarczyTekst(p), zam ? `zamówione: ${asStatusZam(zam)}` : '',
        p.pauza ? 'automat wstrzymany' : '', liczba(p.cena) ? `${formatPrice(liczba(p.cena))}${p.waluta && p.waluta !== 'PLN' ? ' ' + escapeHtml(p.waluta) : ''} / ${escapeHtml(asJedn(p))}` : ''].filter(Boolean).join(' · ');
    const przyc = mozeZamawiac() && !zam ? asBtn(`Do koszyka${ile ? ' ' + ile : ''}`, `asDoKoszyka(['${escapeHtml(p.id)}'], ${ile ? Number(ile) : 'null'})`, 'bi-cart-plus', 'primary') : '';
    return asKarta(escapeHtml(p.nazwa), meta, przyc);
}

/* ---------- odpowiedzi ---------- */
function asPomoc() {
    const l = [['Odprawa', 'co dziś wymaga uwagi, z magazynkiem i PR-kami'], ['Co trzeba zamówić?', 'braki poniżej minimum i to, co jest już w drodze'],
        ['Ile mamy rękawiczek M?', 'stan, minimum i na ile starczy'], ['Ile wydaliśmy w tym miesiącu?', 'zamówienia i pobrania z kiosku'],
        asWidziOsoby() ? ['Kto najwięcej bierze ściereczek?', 'ranking osób z kiosku'] : null,
        mozeZamawiac() ? ['Zamów 10 opasek ESD', 'dokłada do koszyka, wysyłasz sam'] : null,
        ['Napisz maila do kierownika o akceptację', 'szkic do skopiowania, nic nie wysyłam'], ['Zapytanie ofertowe na etykiety', 'szkic maila do dostawcy']].filter(Boolean);
    return `<strong>Co umiem</strong><div class="ai-result-list">${l.map(([p, o]) => asKarta(escapeHtml(p), escapeHtml(o), asBtn('Zapytaj', `sendAiMessage(${escapeHtml(JSON.stringify(p))})`))).join('')}</div>
        <br><span style="color:var(--tpv-muted)">Niczego sam nie wysyłam ani nie zatwierdzam. Każdą decyzję klikasz Ty.</span>`;
}

function asCoZamowic() {
    if (!MAG) return 'Nie mam jeszcze danych z kiosku. Spróbuj za chwilę.';
    const nisko = asPoz().filter(p => liczba(p.min) > 0 && liczba(p.stan) <= liczba(p.min));
    const bez = nisko.filter(p => !otwarteZam(p.id) && !p.pauza), juz = nisko.filter(p => otwarteZam(p.id)), wstrz = nisko.filter(p => !otwarteZam(p.id) && p.pauza);
    const wkrotce = asPoz().filter(p => !nisko.includes(p) && !otwarteZam(p.id) && starczy(p).dni < 14);
    if (!nisko.length && !wkrotce.length) return '<strong>Nic nie trzeba zamawiać.</strong><br>Wszystko w magazynku jest powyżej minimum i starczy na dłużej niż 2 tygodnie.';
    const koszt = bez.reduce((t, p) => t + (wPLN(p) ? liczba(p.cena) * ileZamowic(p) : 0), 0);
    let h = bez.length ? '' : '<strong>Nic nowego do zamówienia.</strong> Braki są już zamówione.<br>';
    if (bez.length) {
        h += `<strong>Do zamówienia: ${bez.length} ${asOdmiana(bez.length, 'pozycja', 'pozycje', 'pozycji')}</strong>${koszt ? ` <span style="color:var(--tpv-muted)">(ok. ${formatPrice(koszt)})</span>` : ''}
            <div class="ai-result-list">${bez.map(p => asKartaPoz(p, ileZamowic(p))).join('')}</div>`;
        if (mozeZamawiac() && bez.length > 1) h += `<div class="ai-result-actions mt-2">${asBtn('Wszystkie do koszyka', `asDoKoszyka(${escapeHtml(JSON.stringify(bez.map(p => String(p.id))))})`, 'bi-cart-plus', 'primary')}</div>`;
        if (!mozeZamawiac()) h += `<div class="ai-result-actions mt-2">${asBtn('Szkic maila z listą', `sendAiMessage('Napisz maila z listą do zamówienia')`, 'bi-envelope')}</div>`;
    }
    if (juz.length) h += `<br><strong>Już zamówione</strong><div class="ai-result-list">${juz.map(p => asKarta(escapeHtml(p.nazwa), `stan ${asLiczba(liczba(p.stan))} ${escapeHtml(asJedn(p))} · ${asStatusZam(otwarteZam(p.id))}`)).join('')}</div>`;
    if (wstrz.length) h += `<br><strong>Poniżej minimum, ale automat wstrzymany</strong><div class="ai-result-list">${wstrz.map(p => asKarta(escapeHtml(p.nazwa), `stan ${asLiczba(liczba(p.stan))} ${escapeHtml(asJedn(p))}`)).join('')}</div>`;
    if (wkrotce.length) h += `<br><strong>Skończy się w ciągu 2 tygodni</strong><div class="ai-result-list">${wkrotce.map(p => asKartaPoz(p, ileZamowic(p) > 1 ? ileZamowic(p) : null)).join('')}</div>`;
    return h + '<br><span style="color:var(--tpv-muted)">Kiosk sam zamawia pozycje z automatem, gdy stan spadnie do minimum.</span>';
}

function asStan(pytanie) {
    if (!MAG) return 'Nie mam jeszcze danych z kiosku. Spróbuj za chwilę.';
    const l = asSzukajPoz(pytanie);
    if (!l.length) return { niePasuje: true };
    return `<strong>${l.length === 1 ? 'Magazynek' : 'Pasujące pozycje w magazynku'}</strong><div class="ai-result-list">${l.map(p => asKartaPoz(p)).join('')}</div>`;
}

function asWydatki(q) {
    const k = asMiesiac(q), pop = poprzMies(k), wMies = (r, m) => kluczMies(new Date(r.dataZam)) === m;
    const zam = m => globalData.filter(r => normalizeStatus(r.status) !== 'odrzucone' && wMies(r, m));
    const teraz = zam(k), przed = zam(pop), suma = l => l.reduce((t, r) => t + liczba(r.cena), 0);
    const bezCeny = teraz.filter(r => !liczba(r.cena)).length;
    let h = `<strong>Wydatki: ${escapeHtml(nazwaMies(k))}</strong><div class="ai-result-list">`;
    h += asKarta(`Zamówienia: ${formatPrice(suma(teraz))}`, `${teraz.length} ${asOdmiana(teraz.length, 'zamówienie', 'zamówienia', 'zamówień')} bez odrzuconych${bezCeny ? `, ${bezCeny} bez ceny (nie liczone)` : ''} · poprzedni miesiąc ${formatPrice(suma(przed))}`,
        asBtn('Koszty', `toggleAiPanel(false);switchAppView('costs', el('nav-costs'))`, 'bi-pie-chart'));
    if (asWidziOsoby()) {
        if (ZUZ.dane) {
            const m = liczMiesiac(k), mp = liczMiesiac(pop), top = [...m.l].sort((a, b) => b.zl - a.zl)[0];
            h += asKarta(`Pobrania z kiosku: ${zlote(m.zl)}`, `${m.pob} ${asOdmiana(m.pob, 'pobranie', 'pobrania', 'pobrań')}${mp.pob ? ` · poprzedni miesiąc ${zlote(mp.zl)}` : ''}${top ? ` · najwięcej kosztuje ${escapeHtml(top.nazwa)} (${zlote(top.zl)})` : ''}`,
                asBtn('Zużycie', `toggleAiPanel(false);switchAppView('zuzycie', el('nav-zuzycie'))`, 'bi-graph-down-arrow'));
        } else h += asKarta('Pobrania z kiosku', ZUZ.blad ? escapeHtml(ZUZ.blad) : 'Jeszcze wczytuję dane z kiosku. Zapytaj za chwilę.');
    }
    return h + '</div>';
}

function asKto(pytanie, q) {
    if (!asWidziOsoby()) return 'Dane o tym, kto ile pobiera, widzi tylko kierownik i konto zakupów.';
    if (!ZUZ.dane) return ZUZ.blad ? escapeHtml(ZUZ.blad) : 'Jeszcze wczytuję dane z kiosku. Zapytaj za chwilę.';
    const ile = /(kwartal|3 miesi|trzy miesi)/.test(q) ? 3 : /(rok|rocz|ogolem|w sumie|zawsze|od poczatku)/.test(q) ? 13 : 1;
    const mies = []; let k = asMiesiac(q); for (let i = 0; i < ile; i++) { mies.push(k); k = poprzMies(k); }
    const prod = asSzukajPoz(pytanie), ids = new Set(prod.map(p => String(p.id))), osoby = new Map();
    mies.forEach(m => Object.keys(ZUZ.osoby[m] || {}).forEach(o => {
        const x = liczMiesiac(m, o), l = ids.size ? x.l.filter(y => ids.has(String(y.id))) : x.l;
        const s = osoby.get(o) || { o, il: 0, pob: 0, zl: 0, jedn: '' };
        l.forEach(y => { s.il += y.il; s.pob += y.pob; s.zl += y.zl; s.jedn = y.jedn; });
        if (s.pob || s.il) osoby.set(o, s);
    }));
    const l = [...osoby.values()].sort((a, b) => ids.size ? b.il - a.il : b.zl - a.zl).slice(0, 8);
    const okres = ile === 1 ? nazwaMies(mies[0]) : ile === 3 ? 'ostatnie 3 miesiące' : 'ostatni rok';
    const co = prod.length === 1 ? prod[0].nazwa : prod.length > 2 ? `${prod[0].nazwa.split(' ')[0]} i podobne (${prod.length} ${asOdmiana(prod.length, 'produkt', 'produkty', 'produktów')})` : prod.length ? prod.map(p => p.nazwa).join(', ') : 'wszystko z kiosku';
    const jedn = new Set(prod.map(asJedn)).size === 1 ? asJedn(prod[0]) : 'szt.';
    if (!l.length) return `W okresie „${escapeHtml(okres)}” nikt nie pobrał: ${escapeHtml(co)}.${ile === 1 ? `<div class="ai-result-actions mt-2">${asBtn('Sprawdź 3 miesiące', `sendAiMessage(${escapeHtml(JSON.stringify(pytanie + ' w ostatnie 3 miesiące'))})`)}</div>` : ''}`;
    const mx = Math.max(...l.map(x => ids.size ? x.il : x.zl)) || 1;
    return `<strong>Kto najwięcej bierze: ${escapeHtml(co)}</strong><br><span style="color:var(--tpv-muted)">${escapeHtml(okres)}</span><div class="ai-result-list">${l.map((x, i) =>
        asKarta(`${i + 1}. ${escapeHtml(x.o)}`, `${ids.size ? `${asLiczba(x.il)} ${escapeHtml(jedn)} · ` : ''}${x.pob} ${asOdmiana(x.pob, 'pobranie', 'pobrania', 'pobrań')} · ${zlote(x.zl)}<div class="zuz-bar mt-1"><span style="width:${((ids.size ? x.il : x.zl) / mx * 100).toFixed(1)}%"></span></div>`)).join('')}</div>
        <div class="ai-result-actions mt-2">${asBtn('Pełne zużycie', `toggleAiPanel(false);switchAppView('zuzycie', el('nav-zuzycie'))`, 'bi-graph-down-arrow')}</div>`;
}

function asPr() {
    if (!['lukasz', 'kierownik'].includes(currentRole)) return 'PR-ki prowadzi konto zakupów.';
    if (!MAG) return 'Nie mam jeszcze danych z kiosku. Spróbuj za chwilę.';
    const g = prMale();
    const szkice = MAG.pr.filter(x => x.s === 'szkic').length, bledy = MAG.pr.filter(x => x.s === 'błąd').length;
    let h = `<strong>PR-ki z magazynku</strong><br><span style="color:var(--tpv-muted)">PR robimy od ${PR_MIN} zł, najlepiej ${PR_MIN}–${PR_MAX} zł.</span><div class="ai-result-list">`;
    g.forEach(x => {
        const brak = Math.max(0, PR_MIN - x.zaakc - x.czeka), podp = brak ? prPodpowiedzi(x.zaakc + x.czeka).slice(0, 3) : [];
        h += asKarta(`Strefa ${escapeHtml(x.strefa)}: ${formatPrice(x.zaakc + x.czeka)}`, `zaakceptowane ${formatPrice(x.zaakc)}, czeka na akceptację ${formatPrice(x.czeka)}${brak ? ` · do ${PR_MIN} zł brakuje <b>${formatPrice(brak)}</b>` : ' · wystarczy na PR'}${podp.length ? `<br>Można dołożyć: ${podp.map(x => `${escapeHtml(x.p.nazwa)} ${x.ile} ${escapeHtml(asJedn(x.p))} (${formatPrice(x.kw)})`).join(', ')}` : ''}`);
    });
    if (!g.length) h += asKarta('Nic nie czeka na zebranie kwoty', 'Wszystkie zamówienia z magazynku mają już PR albo są powyżej 500 zł.');
    if (szkice || bledy) h += asKarta(`Szkice PR: ${szkice}${bledy ? `, błędy: ${bledy}` : ''}`, 'Szkice sprawdzasz i wysyłasz w Eflow sam.');
    return h + '</div>';
}

function asOdprawa() {
    const aktywne = globalData.filter(r => normalizeStatus(r.status) !== 'odebrane'), wg = s => aktywne.filter(r => normalizeStatus(r.status) === s);
    const karty = [];
    const najst = l => l.length ? Math.max(...l.map(r => daysSince(r.dataZam))) : 0;
    if (currentRole === 'kierownik') {
        const ocz = wg('oczekujące'), pil = ocz.filter(r => String(r.priorytet).toUpperCase() === 'PILNE');
        if (ocz.length) karty.push(asKarta(`${ocz.length} do akceptacji${pil.length ? `, w tym ${pil.length} pilne` : ''}`, `najstarsze czeka ${najst(ocz)} ${asOdmiana(najst(ocz), 'dzień', 'dni', 'dni')} · razem ${formatPrice(ocz.reduce((t, r) => t + liczba(r.cena), 0))}`, asBtn('Decyduj po kolei', 'toggleAiPanel(false);zacznijDecyzje()', 'bi-check2-square', 'primary')));
    } else if (currentRole === 'lukasz') {
        const kup = wg('zaakceptowane'), droga = wg('zamówione');
        if (kup.length) karty.push(asKarta(`${kup.length} do kupienia`, `razem ${formatPrice(kup.reduce((t, r) => t + liczba(r.cena), 0))}`, asBtn('Pokaż', `aiNavigateToStatus('zaakceptowane')`, 'bi-cart-check')));
        if (droga.length) karty.push(asKarta(`${droga.length} w drodze`, `najdłużej ${najst(droga)} ${asOdmiana(najst(droga), 'dzień', 'dni', 'dni')} od zgłoszenia`, asBtn('Pokaż', `aiNavigateToStatus('zamówione')`, 'bi-truck')));
        const male = MAG ? prMale().filter(x => x.zaakc + x.czeka < PR_MIN) : [];
        if (male.length) karty.push(asKarta('PR-ki czekają na 500 zł', male.map(x => `${escapeHtml(x.strefa)}: brakuje ${formatPrice(PR_MIN - x.zaakc - x.czeka)}`).join(' · '), asBtn('Szczegóły', `sendAiMessage('Jak stoją PR-ki?')`)));
        const nie = MAG ? nieprzyjete() : [];
        if (nie.length) karty.push(asKarta(`${nie.length} odebrane, nieprzyjęte w kiosku`, nie.map(x => escapeHtml(x.nazwa)).slice(0, 3).join(', ') + '. Przyjmij w kiosku albo na stronie.'));
    } else if (currentRole === 'lider') {
        const moje = aktywne.filter(isOwner), odrz = moje.filter(r => normalizeStatus(r.status) === 'odrzucone'), odb = moje.filter(r => normalizeStatus(r.status) === 'do odbioru');
        if (odrz.length) karty.push(asKarta(`${odrz.length} odrzucone do poprawy`, odrz.slice(0, 3).map(r => escapeHtml(r.produkt)).join(', '), asBtn('Pokaż', `aiNavigateToStatus('odrzucone')`)));
        if (odb.length) karty.push(asKarta(`${odb.length} do odbioru`, odb.slice(0, 3).map(r => escapeHtml(r.produkt)).join(', '), asBtn('Pokaż', `aiNavigateToStatus('do odbioru')`)));
    }
    if (MAG) {
        const braki = asPoz().filter(p => liczba(p.min) > 0 && liczba(p.stan) <= liczba(p.min) && !otwarteZam(p.id) && !p.pauza);
        if (braki.length) karty.push(asKarta(`${braki.length} w magazynku poniżej minimum, niezamówione`, braki.slice(0, 4).map(p => escapeHtml(p.nazwa)).join(', '), asBtn('Co zamówić?', `sendAiMessage('Co trzeba zamówić?')`, 'bi-box-seam')));
    }
    const pilne = aktywne.filter(r => String(r.priorytet).toUpperCase() === 'PILNE' && (currentRole !== 'lider' || isOwner(r)));
    if (pilne.length && currentRole !== 'kierownik') karty.push(asKarta(`${pilne.length} pilne w toku`, pilne.slice(0, 3).map(r => `#${escapeHtml(r.id)} ${escapeHtml(r.produkt)}`).join(', '), asBtn('Pokaż', `sendAiMessage('Pokaż pilne zamówienia')`, 'bi-fire')));
    if (asWidziOsoby() && ZUZ.dane) {
        const k = kluczMies(new Date()), m = liczMiesiac(k), o = osobyMiesiac(k)[0];
        if (m.pob) karty.push(asKarta(`Kiosk w tym miesiącu: ${zlote(m.zl)}`, `${m.pob} ${asOdmiana(m.pob, 'pobranie', 'pobrania', 'pobrań')}${o ? ` · najwięcej ${escapeHtml(o.o)} (${zlote(o.zl)})` : ''}`, asBtn('Kto ile bierze?', `sendAiMessage('Kto najwięcej bierze?')`, 'bi-people')));
    }
    if (!karty.length) return '<strong>Wszystko ogarnięte.</strong><br>Nie widzę nic, co czeka na Ciebie, a magazynek jest powyżej minimum.';
    return `<strong>Odprawa na dziś</strong><div class="ai-result-list">${karty.join('')}</div>`;
}

/* ---------- koszyk i formularz: tylko przygotowanie, wysyła człowiek ---------- */
function asDoKoszyka(ids, ile = null) {
    if (!mozeZamawiac()) return showToast('To konto nie zamawia z magazynku.', 'danger');
    const dodane = [];
    ids.forEach(id => { const p = asPoz().find(x => String(x.id) === String(id)); if (!p || otwarteZam(p.id)) return; ustawIlosc(p.id, ile || ileZamowic(p)); dodane.push(p.nazwa); });
    if (!dodane.length) return showToast('Te pozycje są już zamówione.', 'danger');
    toggleAiPanel(false);
    switchAppView('quick', el('nav-quick'));
    rysujMagazyn(); rysujKoszyk();
    showToast(`W koszyku: ${dodane.length} ${asOdmiana(dodane.length, 'pozycja', 'pozycje', 'pozycji')}. Sprawdź i wyślij sam.`);
}

function asZamow(pytanie, q) {
    const ile = Number((q.match(/\b(\d{1,4})\b/) || [])[1]) || null;
    const l = asSzukajPoz(pytanie.replace(/\b\d{1,4}\b/g, ' '));
    if (l.length && !mozeZamawiac()) return `To konto nie zamawia z magazynku. Mogę przygotować szkic maila do zakupów.<div class="ai-result-list">${l.slice(0, 3).map(p => asKartaPoz(p)).join('')}</div><div class="ai-result-actions mt-2">${asBtn('Szkic maila', `sendAiMessage(${escapeHtml(JSON.stringify('Napisz maila do zakupów o ' + l[0].nazwa))})`, 'bi-envelope')}</div>`;
    if (l.length) {
        const zam = l.filter(p => otwarteZam(p.id));
        return `<strong>Mogę dołożyć do koszyka</strong><br>Nic nie wysyłam. Koszyk sprawdzasz i wysyłasz sam.<div class="ai-result-list">${l.slice(0, 4).map(p => asKartaPoz(p, ile || ileZamowic(p))).join('')}</div>${zam.length ? `<br><span style="color:var(--tpv-muted)">${zam.map(p => escapeHtml(p.nazwa)).join(', ')}: już zamówione, nie dubluję.</span>` : ''}`;
    }
    const nazwa = pytanie.replace(/^\s*(zamow|zamów|dodaj do koszyka|przygotuj zamowienie( na)?|przygotuj zamówienie( na)?)\s*/i, '').replace(/^\d{1,4}\s*(szt\.?|sztuk|opak\w*)?\s*/i, '').trim();
    if (currentRole === 'lider' && nazwa.length >= 3) {
        return `Tego nie ma w magazynku. Mogę wpisać to do nowego zapotrzebowania. Uzupełnisz link i cenę, a wyślesz sam.<div class="ai-result-actions mt-2">${asBtn('Wypełnij formularz', `asFormularz(${escapeHtml(JSON.stringify(nazwa))}, ${ile || 'null'})`, 'bi-pencil-square', 'primary')}${asBtn('Znajdź w sieci', `setAiMode('web', false);sendAiMessage(${escapeHtml(JSON.stringify(nazwa))})`, 'bi-globe2')}</div>`;
    }
    return { niePasuje: true };
}

function asFormularz(nazwa, ile) {
    toggleAiPanel(false);
    switchAppView('new-order', el('nav-new-order'));
    const ust = (id, v) => { const x = el(id); if (!x || v === null || v === undefined) return; x.value = v; x.dispatchEvent(new Event('input', { bubbles: true })); x.dispatchEvent(new Event('change', { bubbles: true })); };
    ust('produkt', nazwa); if (ile) ust('ilosc', ile);
    showToast('Formularz wypełniony. Uzupełnij link i cenę, potem wyślij.');
}

/* ---------- szkice maili: tylko tekst do skopiowania ---------- */
function asSzkic(temat, tresc, opis) {
    const i = AS.szkice.push({ temat, tresc }) - 1;
    return `<strong>${escapeHtml(opis)}</strong><div class="as-szkic"><div class="as-szkic-t">Temat: ${escapeHtml(temat)}</div><div class="as-szkic-b">${escapeHtml(tresc)}</div></div>
        <div class="ai-result-actions mt-2">${asBtn('Kopiuj', `asKopiujSzkic(${i})`, 'bi-clipboard', 'primary')}${asBtn('Otwórz w Outlooku', `asOutlook(${i})`, 'bi-envelope')}</div>
        <span style="color:var(--tpv-muted);font-size:10.5px">To tylko szkic. Nic nie zostało wysłane.</span>`;
}
function asKopiujSzkic(i) { const s = AS.szkice[i]; if (!s) return; navigator.clipboard.writeText(`${s.temat}\n\n${s.tresc}`).then(() => showToast('Szkic skopiowany.')).catch(() => showToast('Nie udało się skopiować.', 'danger')); }
function asOutlook(i) { const s = AS.szkice[i]; if (!s) return; location.href = `mailto:?subject=${encodeURIComponent(s.temat)}&body=${encodeURIComponent(s.tresc.slice(0, 1600))}`; }

function asMail(pytanie, q) {
    const podpis = `\n\nPozdrawiam\n${currentUser || ''}`;
    const lista = rows => rows.map(r => `- #${r.id} ${r.produkt}, ${r.ilosc || '-'} ${r.jednostka || 'PCS'}${liczba(r.cena) ? `, ${formatPrice(liczba(r.cena))}` : ''}${String(r.priorytet).toUpperCase() === 'PILNE' ? ' (PILNE)' : ''}, od ${formatDate(r.dataZam)}`).join('\n');
    if (/(ofert|dostawc|zapytani|wycen)/.test(q)) {
        const p = asSzukajPoz(pytanie)[0], ile = Number((q.match(/\b(\d{1,5})\b/) || [])[1]) || (p ? ileZamowic(p) : null);
        const nazwa = p ? p.nazwa : pytanie.replace(/.*?(na|o)\s+/i, '').trim() || '[nazwa produktu]';
        return asSzkic(`Zapytanie ofertowe: ${nazwa}`, `Dzień dobry,\n\nprosimy o ofertę na:\n- ${nazwa}${p && p.kod ? ` (kod ${p.kod})` : ''}${ile ? `, ilość ${ile} ${p ? asJedn(p) : 'szt.'}` : ''}\n\nProsimy o cenę netto, termin dostawy i koszt wysyłki.${podpis}`, 'Szkic zapytania ofertowego');
    }
    if (/(akcept|kierownik|decyz)/.test(q)) {
        const ocz = globalData.filter(r => normalizeStatus(r.status) === 'oczekujące');
        if (!ocz.length) return 'Nic nie czeka na akceptację, więc nie ma o czym przypominać.';
        const suma = ocz.reduce((t, r) => t + liczba(r.cena), 0);
        return asSzkic(`Zamówienia czekają na akceptację (${ocz.length})`, `Dzień dobry,\n\nna stronie Zakupy-TPV czeka na akceptację ${ocz.length} ${asOdmiana(ocz.length, 'zamówienie', 'zamówienia', 'zamówień')}${suma ? ` na ok. ${formatPrice(suma)}` : ''}:\n${lista(ocz.slice(0, 15))}\n\nProszę o decyzję, żeby zakupy mogły ruszyć.${podpis}`, 'Szkic przypomnienia do kierownika');
    }
    if (/(odbi|odebra)/.test(q)) {
        const odb = globalData.filter(r => normalizeStatus(r.status) === 'do odbioru');
        if (!odb.length) return 'Nic nie czeka na odbiór.';
        return asSzkic(`Do odbioru: ${odb.length} ${asOdmiana(odb.length, 'pozycja', 'pozycje', 'pozycji')}`, `Dzień dobry,\n\ndotarły zamówienia, proszę o odbiór i potwierdzenie na stronie:\n${lista(odb.slice(0, 15))}${podpis}`, 'Szkic informacji o odbiorze');
    }
    const p = asSzukajPoz(pytanie);
    if (p.length && /\bo\b|w sprawie/.test(q) && !/(liste|lista|brak|zamowienia)/.test(q)) {
        return asSzkic(`Zamówienie: ${p[0].nazwa}`, `Dzień dobry,\n\nproszę o zamówienie do magazynku:\n- ${p[0].nazwa}, ${ileZamowic(p[0])} ${asJedn(p[0])} (na stanie ${asLiczba(liczba(p[0].stan))}, minimum ${liczba(p[0].min) || '-'})${podpis}`, 'Szkic prośby o zamówienie');
    }
    const braki = asPoz().filter(x => liczba(x.min) > 0 && liczba(x.stan) <= liczba(x.min) && !otwarteZam(x.id));
    if (!braki.length) return 'Magazynek jest powyżej minimum, nie ma czego zgłaszać. Napisz np. „zapytanie ofertowe na etykiety” albo „mail do kierownika o akceptację”.';
    return asSzkic(`Braki w magazynku (${braki.length})`, `Dzień dobry,\n\nponiżej minimum są:\n${braki.map(x => `- ${x.nazwa}: stan ${asLiczba(liczba(x.stan))} ${asJedn(x)}, minimum ${liczba(x.min)}, proponuję ${ileZamowic(x)} ${asJedn(x)}`).join('\n')}${podpis}`, 'Szkic listy braków');
}

/* ---------- rozpoznanie pytania ---------- */
function asIntencja(pytanie) {
    const q = asN(pytanie);
    if (/^(pomoc|help|co umiesz|co potrafisz|co mozesz|jak (ci|z toba)|w czym (mi )?pomozesz)/.test(q)) return { h: asPomoc() };
    if (/(mail|maila|wiadomosc|napisz|szkic|zapytanie ofert|przypomnij|przypomnienie)/.test(q)) return { h: asMail(pytanie, q) };
    if (/\bkto\b.*(najwiecej|bierze|pobiera|zuzywa|bral|pobral)|ranking|kto ile/.test(q)) return { h: asKto(pytanie, q) };
    if (/(ile|jak duzo).*(wydal|wydaj|kosztowal|poszlo)|wydatk|ile kosztuje nas|koszty (w|za)/.test(q)) return { h: asWydatki(q) };
    if (/\bpr\b|\bpr ki\b|prk|paczk.*500|do 500/.test(q)) return { h: asPr() };
    if (/\b(co|czego)\b.*(zamowic|domowic|dokupic|kupic|brakuje|konczy)|ponizej min|braki|konczy sie|co sie konczy|do zamowienia/.test(q) && !asSzukajPoz(pytanie).length) return { h: asCoZamowic() };
    if (/^(zamow|zamów|dodaj do koszyka|przygotuj zamowienie)/.test(q) || /^(zamow|dodaj)\b/.test(q)) { const z = asZamow(pytanie, q); if (!z.niePasuje) return { h: z }; }
    if (/(ile (mamy|jest|zostalo|lezy)|na stanie|stan\b|starczy|wystarczy|w kiosku|w magazyn|czy mamy|czy jest|czy sa)/.test(q)) { const s = asStan(pytanie); if (!s.niePasuje) return { h: s }; }
    if (/(odprawa|co (dzis|dzisiaj|nowego|slychac)|co mam (do )?zrobic|co wymaga|wymaga uwagi|podsumuj|podsumowanie|zadania)/.test(q)) return { h: asOdprawa() };
    return null;
}

/* ---------- podpięcie do istniejącego bota ---------- */
const asStaraOdp = answerLocalAssistant, asStaryLokalny = shouldUseLocalAssistantFirst, asStareWyslij = sendAiMessage, asStareAkcje = buildGeminiActionsHtml, asStaryFormat = formatGeminiAnswer;

answerLocalAssistant = function (pytanie, fallback = false) {
    const x = asIntencja(pytanie);
    if (x) return { handled: true, html: x.h };
    const s = asStaraOdp(pytanie, fallback);
    if (!s.handled && !fallback) { const st = MAG ? asStan(pytanie) : null; if (st && !st.niePasuje) return { handled: true, html: st }; }
    if (!s.handled) s.text = 'Nie złapałem pytania. Napisz np. „co trzeba zamówić”, „ile mamy rękawiczek L”, „ile wydaliśmy w tym miesiącu” albo „pomoc”.';
    return s;
};
shouldUseLocalAssistantFirst = function (pytanie, wymuszone = false) { return wymuszone || Boolean(asIntencja(pytanie)) || asStaryLokalny(pytanie, wymuszone); };

async function asDane() {
    // świeżo otwarta strona: kiosk i zamówienia mogą się jeszcze wczytywać, poczekaj do 8 s
    if (!MAG || Date.now() - magCzas > 120000) wczytajMagazyn(!MAG).catch(() => {});
    if (asWidziOsoby()) wczytajZuzycie().catch(() => {});
    const gotowe = () => MAG && !wczytajMagazyn.trwa && (!asWidziOsoby() || (ZUZ.dane && !ZUZ.trwa) || ZUZ.blad);
    if (gotowe()) return;
    // pierwsze wczytanie kiosku (ze zdjęciami) bywa wolne: pokaż „pisze…” i poczekaj do 25 s
    const pisze = addAiTyping(); setAiBusy(true);
    for (let t = 0; t < 125 && !gotowe(); t++) await new Promise(r => setTimeout(r, 200));
    pisze?.remove(); setAiBusy(false);
}
sendAiMessage = async function (wymuszony = '') { if (aiActiveMode !== 'web' && !aiBusy && String(wymuszony || el('aiInput')?.value || '').trim()) await asDane(); return asStareWyslij(wymuszony); };

buildAiWelcomeHtml = function () {
    if (aiActiveMode === 'web') return `Opisz produkt, którego szukasz, najlepiej z <strong>parametrami, ilością i krajem zakupu</strong>. Pokażę oferty z linkami.`;
    const powitanie = currentUser ? `Cześć, <strong>${escapeHtml(currentUser)}</strong>.` : 'Cześć.';
    return `${powitanie} Pomagam ogarniać zamówienia, magazynek i wydatki. Sam niczego nie wysyłam ani nie zatwierdzam.<div class="ai-result-actions mt-2">${asBtn('Odprawa', `sendAiMessage('Odprawa')`, 'bi-sunrise', 'primary')}${asBtn('Co umiem', `sendAiMessage('Pomoc')`, 'bi-question-circle')}</div>`;
};

runAiQuickAction = function (a) {
    toggleAiPanel(true);
    const pyt = { attention: 'Odprawa', urgent: 'Pokaż pilne zamówienia', oldest: 'Które aktywne zgłoszenia czekają najdłużej?', order: 'Co trzeba zamówić?', spend: 'Ile wydaliśmy w tym miesiącu?', who: 'Kto najwięcej bierze?', mail: 'Pomoc' }[a];
    if (a === 'mail') { const i = el('aiInput'); if (i) { i.value = 'Napisz maila do kierownika o akceptację'; i.focus(); resizeAiInput(i); } return; }
    if (pyt) return sendAiMessage(pyt);
    const i = el('aiInput'); if (i) { i.value = 'Znajdź wcześniej zamawiany produkt: '; i.focus(); resizeAiInput(i); }
};

/* Gemini dostaje też magazynek, zużycie i (dla kierownika i zakupów) ranking osób. */
const asStaryKontekst = buildGeminiDataContext;
buildGeminiDataContext = function () {
    const baza = JSON.parse(asStaryKontekst());
    baza.dzisiaj = new Date().toLocaleDateString('pl-PL');
    baza.zasadyPR = `PR od ${PR_MIN} zł, najlepiej ${PR_MIN}-${PR_MAX} zł. Zamówienia z magazynku czekają, aż uzbiera się ${PR_MIN} zł.`;
    if (MAG) {
        baza.magazynek = asPoz().map(p => ({ nazwa: p.nazwa, kategoria: p.kategoria, stan: liczba(p.stan), min: liczba(p.min), max: liczba(p.max), wDrodze: liczba(p.w_drodze), jednostka: asJedn(p),
            cena: liczba(p.cena) || null, waluta: p.waluta || 'PLN', zuzycie30dni: liczba(p.zuzycie30), starczyDni: Number.isFinite(starczy(p).dni) ? Math.round(starczy(p).dni) : null,
            zamowione: asStatusZam(otwarteZam(p.id)) || null, automatWstrzymany: Boolean(p.pauza) }));
        if (['lukasz', 'kierownik'].includes(currentRole)) baza.prPaczki = prMale().map(x => ({ strefa: x.strefa, zaakceptowaneZl: x.zaakc, czekaZl: x.czeka, brakujeDo500: Math.max(0, PR_MIN - x.zaakc - x.czeka) }));
    }
    if (asWidziOsoby() && ZUZ.dane) {
        const k = kluczMies(new Date()), mies = [k, poprzMies(k), poprzMies(poprzMies(k))];
        baza.zuzycieKiosku = mies.map(m => { const x = liczMiesiac(m); return { miesiac: nazwaMies(m), zl: Math.round(x.zl), pobran: x.pob, produkty: [...x.l].sort((a, b) => b.zl - a.zl).slice(0, 12).map(y => ({ nazwa: y.nazwa, ilosc: y.il, pobran: y.pob, zl: Math.round(y.zl) })) }; }).filter(x => x.pobran);
        baza.osobyKiosk = mies.map(m => ({ miesiac: nazwaMies(m), osoby: osobyMiesiac(m).slice(0, 12).map(x => ({ osoba: x.o, zl: Math.round(x.zl), pobran: x.pob, produkty: [...x.l].sort((a, b) => b.il - a.il).slice(0, 5).map(y => `${y.nazwa} ${y.il} ${y.jedn}`) })) })).filter(x => x.osoby.length);
    } else baza.osobyKiosk = 'Brak dostępu: dane osób widzi tylko kierownik i konto zakupów. Nie zgaduj ich.';
    return JSON.stringify(baza);
};

/* Do odpowiedzi Gemini: przyciski do pozycji magazynku i kopiowanie tekstu (np. maila). */
buildGeminiActionsHtml = function (pytanie, odp) {
    const h = asStareAkcje(pytanie, odp), t = asN(odp);
    const poz = asPoz().filter(p => asN(p.nazwa).length >= 6 && t.includes(asN(p.nazwa))).slice(0, 3);
    return h + (poz.length ? `<div class="ai-result-list">${poz.map(p => asKartaPoz(p)).join('')}</div>` : '');
};
formatGeminiAnswer = function (v, pytanie = '') {
    const tekst = typeof v === 'object' && v ? String(v.text || '') : String(v || ''), i = AS.szkice.push({ temat: '', tresc: tekst }) - 1;
    return asStaryFormat(v, pytanie) + `<div class="ai-result-actions mt-2">${asBtn('Kopiuj', `asKopiujTekst(${i})`, 'bi-clipboard')}</div>`;
};
function asKopiujTekst(i) { const s = AS.szkice[i]; if (s) navigator.clipboard.writeText(s.tresc).then(() => showToast('Skopiowano.')).catch(() => showToast('Nie udało się skopiować.', 'danger')); }

/* Licznik na przycisku bota liczy też braki w magazynku. */
const asStareUwagi = getRoleAttentionItems;
getRoleAttentionItems = function () {
    const l = asStareUwagi();
    if (MAG && currentRole !== 'kierownik') {
        const braki = asPoz().filter(p => liczba(p.min) > 0 && liczba(p.stan) <= liczba(p.min) && !otwarteZam(p.id) && !p.pauza).length;
        if (braki) l.push({ label: `${braki} poniżej minimum w magazynku`, status: 'wszystkie' });
    }
    return l.slice(0, 9);
};
