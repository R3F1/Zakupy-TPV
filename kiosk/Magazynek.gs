/**
 * Kiosk Magazynek TPV – backend w Google Sheets (Apps Script).
 * Synchronizacja z Zakupy-TPV: zgłoszenia z kiosku trafiają do bazy Zakupy-TPV,
 * a statusy (Zaakceptowane / Zamówione / Do odbioru / Odebrane / Odrzucone) wracają co 5 min.
 *
 * Instalacja (raz):
 * 1. Utwórz nowy arkusz Google, np. "Magazynek TPV".
 * 2. Rozszerzenia → Apps Script → wklej ten plik (zastąp całą zawartość Code.gs).
 * 3. Zmień KLUCZ poniżej na własny (dowolny tekst, 12+ znaków). Ten sam wpiszesz w kiosku.
 * 4. Wybierz funkcję "start" i kliknij Uruchom (zaakceptuj uprawnienia).
 *    Utworzy zakładki i automatyczne odświeżanie statusów z Zakupy-TPV co 5 min.
 * 5. Wdróż → Nowe wdrożenie → Aplikacja internetowa:
 *      Wykonaj jako: Ja,  Kto ma dostęp: Każdy.   Skopiuj adres URL (/exec).
 * 6. W kiosku: Menu → Administracja → Ustawienia → wklej URL i KLUCZ → Testuj połączenie.
 *
 * Po każdej zmianie kodu: Wdróż → Zarządzaj wdrożeniami → Edytuj → Nowa wersja.
 */

const KLUCZ = 'ZMIEN-MNIE';
// Baza Zakupy-TPV (ten sam adres co w index.html strony Zakupy i w apce zakupowej)
const ZAKUPY_URL = 'https://script.google.com/macros/s/AKfycbxaocet4gWbk0cF7xe2gYxBNjVK18gxQACz_PB_KZfmojoztuggqChtmJX8qAEBMXGsfw/exec';

const ARK = {
  Pozycje: ['id', 'kategoria', 'nazwa', 'jednostka', 'stan', 'min', 'max', 'w_drodze', 'cena', 'waluta',
            'payment_item', 'mpk', 'link', 'aktywna', 'zmieniono', 'kod', 'zdjecie'],
  Pracownicy: ['id', 'nr', 'imie', 'dzial', 'rola', 'aktywny'],
  Ruchy: ['id', 'data', 'typ', 'pracownik', 'pracownik_nr', 'pozycja_id', 'pozycja', 'ilosc', 'stan_po', 'uwagi', 'urzadzenie', 'zgloszenie_id'],
  Zgloszenia: ['id', 'czas', 'pozycja_id', 'produkt', 'ilosc', 'jednostka', 'kto', 'pracownik', 'strefa', 'status', 'powod',
               'zakupy_id', 'status_czas', 'przyjete', 'cena_j']
};
const TEKST = { Pracownicy: ['nr'], Pozycje: ['kod'], Zgloszenia: ['zakupy_id'] }; // bez gubienia zer na początku
const LICZBY = ['stan', 'min', 'max', 'w_drodze', 'cena', 'ilosc', 'stan_po'];
const KONCOWE = ['Odebrane', 'Odrzucone'];

/** Uruchom raz ręcznie: zakładki + automatyczne odświeżanie statusów co 5 minut. */
function start() {
  setup();
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'odswiezStatusy') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('odswiezStatusy').timeBased().everyMinutes(5).create();
}

function setup() {
  const ss = SpreadsheetApp.getActive();
  Object.keys(ARK).forEach(function (n) {
    const h = ARK[n];
    let sh = ss.getSheetByName(n) || ss.insertSheet(n);
    if (sh.getLastRow() === 0) {
      sh.appendRow(h);
      sh.setFrozenRows(1);
      sh.getRange(1, 1, 1, h.length).setFontWeight('bold');
      (TEKST[n] || []).forEach(function (k) { sh.getRange(1, h.indexOf(k) + 1, sh.getMaxRows(), 1).setNumberFormat('@'); });
    } else {
      const cur = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
      h.forEach(function (c) {
        if (cur.indexOf(c) < 0) { sh.getRange(1, sh.getLastColumn() + 1).setValue(c).setFontWeight('bold'); }
      });
    }
  });
}

function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.klucz !== KLUCZ) return out({ ok: false, blad: 'Zły klucz' });
  setup();
  return out(Object.assign({ ok: true }, wszystko(Number(p.dni || 400))));
}

function doPost(e) {
  let b;
  try { b = JSON.parse(e.postData.contents); } catch (x) { return out({ ok: false, blad: 'Zły JSON' }); }
  if (b.akcja === 'login') return out(logowanie(b));
  if (b.akcja === 'konfig') return out(konfiguracja(b));
  if (/^strona_/.test(String(b.akcja))) return out(strona(b));
  if (b.klucz !== KLUCZ) return out({ ok: false, blad: 'Zły klucz' });
  if (b.akcja === 'hasla') return out(ustawHasla(b.konta || []));
  if (b.akcja === 'ustaw_pin') { PropertiesService.getScriptProperties().setProperty('PIN_ADMIN', String(b.pin || '')); return out({ ok: true }); }
  const lock = LockService.getScriptLock();
  lock.waitLock(28000);
  try {
    setup();
    const wynik = { ok: true };
    if (b.akcja === 'pobierz') { /* tylko odczyt */ }
    else if (b.akcja === 'ruchy') {
      wynik.przyjete = zapiszRuchy(b.ruchy || []);
      try { wynik.auto = autoZamow(); } catch (err) { wynik.auto_blad = String(err); }
    }
    else if (b.akcja === 'auto_zamow') wynik.auto = autoZamow();
    else if (b.akcja === 'pr_stan') wynik.pr = zapiszStanPr(b.pr);
    else if (b.akcja === 'zgl_usun') wynik.usuniete = usunZgl(b.ids || []);
    else if (b.akcja === 'pozycje') upsert('Pozycje', b.ze_stanem ? b.pozycje || [] : bez(b.pozycje || [], ['stan', 'w_drodze']), true);
    else if (b.akcja === 'pracownicy') upsert('Pracownicy', b.pracownicy || [], false);
    else if (b.akcja === 'zakupy_wyslij') Object.assign(wynik, wyslijDoZakupow(b));
    else if (b.akcja === 'zakupy_odswiez') wynik.zmian = odswiezStatusyBezLocka();
    else return out({ ok: false, blad: 'Nieznana akcja: ' + b.akcja });
    return out(Object.assign(wynik, wszystko(Number(b.dni || 400))));
  } catch (err) {
    return out({ ok: false, blad: String(err) });
  } finally {
    lock.releaseLock();
  }
}

/* ---------- logowanie do strony Zakupy-TPV (hasła w ukrytej zakładce "Hasla") ---------- */

/** Kiosk, który stracił ustawienia: PIN admina → klucz kiosku. PIN trzymany we właściwościach skryptu (PIN_ADMIN). Limit 5 prób / 15 min. */
function konfiguracja(b) {
  const pin = String(b.pin || '').trim(), wzor = PropertiesService.getScriptProperties().getProperty('PIN_ADMIN');
  if (!wzor) return { ok: false, blad: 'PIN admina nie jest ustawiony w skrypcie' };
  const cache = CacheService.getScriptCache(), proby = Number(cache.get('konfig_bledy') || 0);
  if (proby >= 5) return { ok: false, blad: 'Za dużo prób. Spróbuj za 15 minut.' };
  Utilities.sleep(800);
  if (!pin || pin !== wzor) { cache.put('konfig_bledy', String(proby + 1), 900); return { ok: false, blad: 'Zły PIN' }; }
  cache.remove('konfig_bledy');
  return { ok: true, klucz: KLUCZ, pin: wzor };
}

function logowanie(b) {
  const login = String(b.login || '').trim().toLowerCase();
  const haslo = String(b.haslo || '');
  if (!login || !haslo) return { ok: false, blad: 'Podaj login i hasło' };
  const cache = CacheService.getScriptCache(), ck = 'blad_' + Utilities.base64EncodeWebSafe(login).slice(0, 200);
  const proby = Number(cache.get(ck) || 0);
  if (proby >= 8) return { ok: false, blad: 'Za dużo prób. Spróbuj za 10 minut.' };
  const sh = SpreadsheetApp.getActive().getSheetByName('Hasla');
  if (!sh) return { ok: false, blad: 'Brak zakładki Hasla' };
  const v = sh.getDataRange().getDisplayValues(); v.shift();
  for (let i = 0; i < v.length; i++) {
    if (String(v[i][0]).trim().toLowerCase() === login && String(v[i][1]) === haslo && String(v[i][4] || 'TAK').toUpperCase() !== 'NIE') {
      cache.remove(ck);
      return { ok: true, rola: String(v[i][2]), nazwa: String(v[i][3] || v[i][0]), token: nowyToken(login) };
    }
  }
  cache.put(ck, String(proby + 1), 600);
  Utilities.sleep(700);
  return { ok: false, blad: 'Błędny identyfikator lub hasło.' };
}

/** Akcja "hasla" (z kluczem): dopisuje/aktualizuje konta w zakładce Hasla. */
function ustawHasla(konta) {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName('Hasla');
  if (!sh) {
    sh = ss.insertSheet('Hasla');
    sh.appendRow(['login', 'haslo', 'rola', 'nazwa', 'aktywne']);
    sh.setFrozenRows(1); sh.getRange(1, 1, 1, 5).setFontWeight('bold');
    sh.getRange(1, 1, sh.getMaxRows(), 2).setNumberFormat('@');
    sh.hideSheet();
  }
  const v = sh.getDataRange().getValues(), idx = {};
  v.forEach(function (r, i) { if (i) idx[String(r[0]).trim().toLowerCase()] = i + 1; });
  konta.forEach(function (k) {
    const l = String(k.login || '').trim().toLowerCase(); if (!l) return;
    const row = [l, String(k.haslo || ''), k.rola || '', k.nazwa || '', k.aktywne || 'TAK'];
    if (idx[l]) sh.getRange(idx[l], 1, 1, 5).setValues([row]); else { sh.appendRow(row); idx[l] = sh.getLastRow(); }
  });
  return { ok: true, kont: Object.keys(idx).length };
}

function bez(lista, pola) {
  return lista.map(function (o) { const c = {}; Object.keys(o).forEach(function (k) { if (pola.indexOf(k) < 0) c[k] = o[k]; }); return c; });
}

/* ---------- odczyt ---------- */

function czytaj(nazwa) {
  const sh = SpreadsheetApp.getActive().getSheetByName(nazwa);
  const v = sh.getDataRange().getValues();
  const h = v.shift();
  return { sh: sh, h: h, rows: v };
}

function obiekt(h, r) {
  const o = {};
  h.forEach(function (k, i) {
    let x = r[i];
    if (x instanceof Date) x = x.toISOString();
    if (LICZBY.indexOf(k) >= 0) x = (x === '' || x === null) ? (k === 'max' || k === 'min' || k === 'cena' ? '' : 0) : Number(x);
    o[k] = x;
  });
  return o;
}

function lista(nazwa) {
  const T = czytaj(nazwa);
  return T.rows.map(function (r) { return obiekt(T.h, r); }).filter(function (o) { return o.id; });
}

function wszystko(dni) {
  const od = new Date(Date.now() - dni * 86400000);
  return {
    pozycje: lista('Pozycje'),
    pracownicy: lista('Pracownicy'),
    ruchy: lista('Ruchy').filter(function (r) { return new Date(r.data) >= od; }),
    zgloszenia: lista('Zgloszenia'),
    czas: new Date().toISOString()
  };
}

/* ---------- zapis ---------- */

function upsert(nazwa, lista, znacznikCzasu) {
  const T = czytaj(nazwa);
  const idCol = T.h.indexOf('id');
  const index = {};
  T.rows.forEach(function (r, i) { index[String(r[idCol])] = i; });
  lista.forEach(function (o) {
    if (!o.id) return;
    if (znacznikCzasu) o.zmieniono = new Date();
    const i = index[String(o.id)];
    if (i === undefined) {
      T.sh.appendRow(T.h.map(function (k) { return o[k] === undefined ? '' : o[k]; }));
      index[String(o.id)] = T.rows.length;
      T.rows.push(T.h.map(function (k) { return o[k]; }));
    } else {
      const row = T.rows[i].slice();
      T.h.forEach(function (k, c) { if (o[k] !== undefined) row[c] = o[k]; });
      T.rows[i] = row;
      T.sh.getRange(i + 2, 1, 1, T.h.length).setValues([row]);
    }
  });
}

/** Zapisuje ruchy i aktualizuje stany. Ten sam ruch (id) nie zapisze się dwa razy. */
function zapiszRuchy(ruchy) {
  const R = czytaj('Ruchy');
  const juz = {};
  R.rows.forEach(function (r) { juz[String(r[0])] = true; });
  const P = czytaj('Pozycje');
  const c = {}; P.h.forEach(function (k, i) { c[k] = i; });
  const idx = {}; P.rows.forEach(function (r, i) { idx[String(r[c.id])] = i; });
  const zmienione = {}, nowe = [], przyjete = [], zglPrzyjete = [], juzPrzyjete = {}, zglIlosc = {}, zglDostawa = {};
  if (ruchy.some(function (m) { return m.typ === 'PRZYJECIE'; }))
    lista('Zgloszenia').forEach(function (z) {
      zglIlosc[String(z.id)] = Number(z.ilosc) || 0;
      if (z.przyjete) juzPrzyjete[String(z.id)] = true;
      else if (['Zaakceptowane', 'Zamówione', 'Do odbioru', 'Odebrane'].indexOf(z.status) >= 0) zglDostawa[String(z.pozycja_id)] = String(z.id);
    });

  ruchy.forEach(function (m) {
    if (!m.id) return;
    if (juz[String(m.id)]) { przyjete.push(m.id); return; }
    // dostawa wpisana w kiosku bez wskazania zamówienia: przypisz do tego, które jest w drodze
    if (m.typ === 'PRZYJECIE' && !m.zgloszenie_id && zglDostawa[String(m.pozycja_id)] && !juzPrzyjete[zglDostawa[String(m.pozycja_id)]]) m.zgloszenie_id = zglDostawa[String(m.pozycja_id)];
    // ta sama dostawa przyjęta już na stronie albo w kiosku – nie dodawaj drugi raz
    if (m.typ === 'PRZYJECIE' && m.zgloszenie_id) {
      if (juzPrzyjete[String(m.zgloszenie_id)]) { przyjete.push(m.id); return; }
      juzPrzyjete[String(m.zgloszenie_id)] = true;
    }
    const i = idx[String(m.pozycja_id)];
    if (i === undefined) return;
    const row = P.rows[i];
    const st = Number(row[c.stan]) || 0, wd = Number(row[c.w_drodze]) || 0, il = Number(m.ilosc) || 0;
    let ilosc = il, uw = m.uwagi || '';
    if (m.typ === 'WYDANIE') { // stan nigdy poniżej zera; pobranie ponad stan oznaczone jako rozbieżność
      if (il > st && !/ponad stan/.test(uw)) uw = (uw ? uw + '; ' : '') + '⚠ pobrano ponad stan (było ' + st + ')';
      row[c.stan] = Math.max(0, st - il);
    }
    else if (m.typ === 'ZWROT') row[c.stan] = st + il;
    else if (m.typ === 'PRZYJECIE') { row[c.stan] = st + il; row[c.w_drodze] = Math.max(0, wd - (m.zgloszenie_id && zglIlosc[String(m.zgloszenie_id)] !== undefined ? zglIlosc[String(m.zgloszenie_id)] : il)); if (m.zgloszenie_id) zglPrzyjete.push(m.zgloszenie_id); }
    else if (m.typ === 'INWENTARYZACJA') { row[c.stan] = il; ilosc = il - st; }
    else if (m.typ === 'ZAMOWIONE') row[c.w_drodze] = wd + il;
    else if (m.typ === 'KOREKTA_W_DRODZE') row[c.w_drodze] = Math.max(0, wd + il);
    else if (m.typ === 'ANULUJ_W_DRODZE') row[c.w_drodze] = 0;
    else return;
    zmienione[i] = true;
    juz[String(m.id)] = true;
    przyjete.push(m.id);
    const rec = {
      id: m.id, data: m.data ? new Date(m.data) : new Date(), typ: m.typ, pracownik: m.pracownik || '',
      pracownik_nr: m.pracownik_nr || '', pozycja_id: m.pozycja_id, pozycja: row[c.nazwa], ilosc: ilosc,
      stan_po: row[c.stan], uwagi: uw, urzadzenie: m.urzadzenie || '', zgloszenie_id: m.zgloszenie_id || ''
    };
    nowe.push(R.h.map(function (k) { return rec[k] === undefined ? '' : rec[k]; }));
  });

  if (nowe.length) R.sh.getRange(R.sh.getLastRow() + 1, 1, nowe.length, nowe[0].length).setValues(nowe);
  Object.keys(zmienione).forEach(function (i) {
    i = Number(i);
    P.rows[i][c.zmieniono] = new Date();
    P.sh.getRange(i + 2, 1, 1, P.h.length).setValues([P.rows[i]]);
  });
  if (zglPrzyjete.length) upsert('Zgloszenia', zglPrzyjete.map(function (id) { return { id: id, przyjete: new Date() }; }), false);
  return przyjete;
}

/* ---------- Zakupy-TPV ---------- */

/** Usuwa zakończone zgłoszenia z zakładki Zgloszenia (w Zakupy-TPV zostają). Otwartych nie rusza, bo rozjechałoby się "w drodze". */
function usunZgl(ids) {
  const T = czytaj('Zgloszenia'), chce = {};
  ids.forEach(function (i) { chce[String(i)] = true; });
  const st = T.h.indexOf('status'), prz = T.h.indexOf('przyjete');
  let n = 0;
  for (let i = T.rows.length - 1; i >= 0; i--) {
    if (chce[String(T.rows[i][0])] && (T.rows[i][st] === 'Odrzucone' || T.rows[i][prz])) { T.sh.deleteRow(i + 2); n++; }
  }
  return n;
}

/** Otwarte zgłoszenia (nieodrzucone i jeszcze nieprzyjęte na stan), wg pozycja_id. */
function otwarteZgl() {
  const o = {};
  lista('Zgloszenia').forEach(function (z) {
    if (z.status !== 'Odrzucone' && !z.przyjete) (o[String(z.pozycja_id)] = o[String(z.pozycja_id)] || []).push(z);
  });
  return o;
}

/** Po odrzuceniu (albo usunięciu) zamówienia automat milczy 7 dni dla tej pozycji. Ręcznie można zamówić zawsze. */
const PAUZA_DNI = 7;
function wstrzymane() {
  const o = {};
  lista('Zgloszenia').forEach(function (z) {
    if (z.status !== 'Odrzucone') return;
    const t = new Date(z.status_czas || z.czas).getTime() + PAUZA_DNI * 86400000;
    if (t > Date.now() && t > (o[String(z.pozycja_id)] || 0)) o[String(z.pozycja_id)] = t;
  });
  return o;
}

/** Automatyczne zamawianie: stan <= min i brak otwartego zgłoszenia -> zgłoszenie do Zakupy-TPV. */
function autoZamow() {
  const otw = otwarteZgl(), stop = wstrzymane(), l = [], kand = [];
  let grosze = 0; // suma nowych zamówień tańszych niż PR_MIN
  lista('Pozycje').forEach(function (p) {
    if (/^(nie|false|0)$/i.test(String(p.aktywna))) return;
    const s = Number(p.stan) || 0, wd = Number(p.w_drodze) || 0, mn = Number(p.min) || 0, mx = Number(p.max) || 0;
    if (mn <= 0 || otw[String(p.id)] || stop[String(p.id)]) return;
    const q = Math.max(0, Math.ceil((mx > mn ? mx : mn * 2) - s - wd)), kw = wPLN(p) ? kwota(p.cena) * q : 0;
    if (q <= 0) return;
    if (s <= mn) { l.push({ pozycja_id: p.id, ilosc: q }); if (kw < PR_MIN) grosze += kw; }
    else if (kw && s <= mn * 2) kand.push({ pozycja_id: p.id, ilosc: q, kwota: kw, blisko: s / mn });
  });
  const dobrane = dobierzDoPr(grosze, kand);
  let n = 0;
  if (l.length) n += wyslijDoZakupow({ kto: 'Automat', pozycje: l, urzadzenie: 'automat' }).wyslane;
  if (dobrane.length) n += wyslijDoZakupow({ kto: 'Automat, dobrane do PR', pozycje: dobrane, urzadzenie: 'automat' }).wyslane;
  return n;
}

const PR_MIN = 500, PR_MAX = 1000; // PR nie może być poniżej 500 zł; celujemy do 1000 zł (tak samo liczy apka zakupowa)
function wPLN(p) { return (p.waluta || 'PLN') === 'PLN'; }

/**
 * Tanie zamówienie samo nie zrobi PR-ki. Automat dokłada wtedy produkty, które też się kończą (stan do 2 × minimum),
 * ale tylko gdy razem wychodzi 500–1000 zł. Rusza przy nowym tanim zamówieniu albo gdy zaakceptowane czeka na PR ponad 3 dni.
 */
function dobierzDoPr(nowe, kand) {
  const poz = {}, pr = {}; let suma = nowe, czeka = false;
  lista('Pozycje').forEach(function (p) { poz[String(p.id)] = p; });
  stanPr().forEach(function (x) { if (x.s !== 'błąd' && !(x.s === 'czeka' && /^zbieram/.test(x.o))) pr[x.id] = true; });
  lista('Zgloszenia').forEach(function (z) {
    const p = poz[String(z.pozycja_id)], kw = kwota(z.cena_j) * (Number(z.ilosc) || 0);
    if (!p || !wPLN(p) || z.przyjete || ['Oczekujące', 'Zaakceptowane'].indexOf(z.status) < 0 || (z.strefa || 'LCDR') !== 'LCDR' || pr[String(z.zakupy_id)] || kw >= PR_MIN) return;
    suma += kw;
    if (z.status === 'Zaakceptowane' && kw && Date.now() - new Date(z.czas).getTime() > 3 * 86400000) czeka = true;
  });
  if ((!nowe && !czeka) || suma >= PR_MIN) return [];
  const out = [];
  kand.sort(function (a, b) { return a.blisko - b.blisko; }).forEach(function (k) {
    if (suma < PR_MIN && suma + k.kwota <= PR_MAX) { suma += k.kwota; out.push({ pozycja_id: k.pozycja_id, ilosc: k.ilosc }); }
  });
  return suma >= PR_MIN ? out : [];
}

/** Etap PR (szkic, numer) przysyłany przez apkę zakupową. Służy tylko do pokazania na stronie. */
function stanPr() {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('PR_STAN') || '[]'); } catch (e) { return []; }
}
function zapiszStanPr(l) {
  l = (l || []).map(function (x) { return { id: String(x.id), d: String(x.d || ''), s: String(x.s || ''), n: String(x.n || ''), o: String(x.o || '').slice(0, 90) }; });
  while (l.length && Utilities.newBlob(JSON.stringify(l)).getBytes().length > 8500) l.shift(); // limit właściwości skryptu to 9 kB
  PropertiesService.getScriptProperties().setProperty('PR_STAN', JSON.stringify(l));
  return l.length;
}

function wyslijDoZakupow(b) {
  try { odswiezStatusyBezLocka(); } catch (err) { console.log('przed wysłaniem: ' + err); }
  const w = wyslijDoZakupow_(b);
  if (w.wyslane) { try { odswiezStatusyBezLocka(); } catch (err) { console.log('po wysłaniu: ' + err); } }
  return w;
}

function wyslijDoZakupow_(b) {
  const poz = {}; lista('Pozycje').forEach(function (p) { poz[String(p.id)] = p; });
  const otw = otwarteZgl();
  const kto = String(b.kto || 'Kiosk magazynek').trim(), ktoZ = b.strona ? kto : kto + ' (kiosk)';
  const strefa = b.strefa || 'LCDR', priorytet = b.priorytet || 'Normalny';
  const zgl = [], ruchy = [], bledy = [], pominiete = [];
  (b.pozycje || []).forEach(function (it) {
    const p = poz[String(it.pozycja_id)], q = Number(it.ilosc) || 0;
    if (!p || q <= 0) return;
    if (otw[String(p.id)]) {
      const z = otw[String(p.id)][0];
      pominiete.push(p.nazwa + ' – już zamówione: ' + z.ilosc + ' ' + (z.jednostka || '') + ', ' + (z.status || 'Oczekujące') + ' (' + z.pracownik + ')');
      return;
    }
    otw[String(p.id)] = [{ ilosc: q, status: 'Oczekujące', pracownik: kto }];
    const cena = Number(p.cena) ? Math.round(Number(p.cena) * q * 100) / 100 : '';
    try {
      const r = UrlFetchApp.fetch(ZAKUPY_URL, {
        method: 'post', contentType: 'text/plain;charset=utf-8', muteHttpExceptions: true, followRedirects: true,
        payload: JSON.stringify({ action: 'add', produkt: p.nazwa, strefa: strefa, ilosc: q, jednostka: p.jednostka || 'PCS',
          link: p.link || '', kto: ktoZ, priorytet: priorytet, cena: cena })
      });
      if (r.getResponseCode() >= 400) throw new Error('HTTP ' + r.getResponseCode());
    } catch (err) { bledy.push(p.nazwa + ': ' + err); return; }
    const zid = Utilities.getUuid().slice(0, 10);
    zgl.push({ id: zid, czas: new Date(), pozycja_id: p.id, produkt: p.nazwa, ilosc: q, jednostka: p.jednostka || 'PCS', kto: ktoZ,
               pracownik: kto, strefa: strefa, status: 'Oczekujące', powod: '', zakupy_id: '', status_czas: '', przyjete: '', cena_j: Number(p.cena) || '' });
    ruchy.push({ id: 'zgl-' + zid, typ: 'ZAMOWIONE', pozycja_id: p.id, ilosc: q, data: new Date().toISOString(), pracownik: kto,
                 pracownik_nr: b.kto_nr || '', uwagi: 'zgłoszone do Zakupy-TPV', urzadzenie: b.urzadzenie || '', zgloszenie_id: zid });
  });
  if (zgl.length) upsert('Zgloszenia', zgl, false);
  if (ruchy.length) zapiszRuchy(ruchy);
  return { wyslane: zgl.length, bledy: bledy, pominiete: pominiete };
}

/** Wyzwalacz co 5 min (funkcja start) – odświeża statusy zgłoszeń z Zakupy-TPV. */
function odswiezStatusy() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return 0;
  try {
    const n = odswiezStatusyBezLocka();
    try { autoZamow(); } catch (err) { console.log('autoZamow: ' + err); }
    return n;
  } finally { lock.releaseLock(); }
}

function kwota(x) { return Number(String(x === undefined || x === null ? '' : x).replace(',', '.')) || 0; }

/** Numer po usuniętym zamówieniu może dostać nowe, więc sam numer nie wystarcza: produkt musi się zgadzać, a zamówienie nie może być nowsze niż przyjęcie. */
function toSamo(z, o) {
  return Boolean(o) && String(o.produkt || '').trim().toLowerCase() === String(z.produkt || '').trim().toLowerCase()
    && !(z.przyjete && new Date(o.dataZam) > new Date(z.przyjete));
}

/**
 * Jedno zamówienie = jedno zgłoszenie, z tym samym statusem i ilością. Zakupy-TPV są źródłem prawdy:
 * - zmiana statusu, ilości, odrzucenie, usunięcie i wznowienie przechodzą do kiosku razem z "w drodze",
 * - zamówienie produktu z magazynu złożone poza kioskiem (formularz, apka) też dostaje zgłoszenie.
 */
function odswiezStatusyBezLocka() {
  const zgl = lista('Zgloszenia'), zam = zamowieniaZakupy();
  const poId = {}; zam.forEach(function (o) { poId[String(o.id)] = o; });
  const uzyte = {}; zgl.forEach(function (z) { const o = poId[String(z.zakupy_id)]; if (z.zakupy_id && (!o || toSamo(z, o))) uzyte[String(z.zakupy_id)] = true; });
  const zmiany = [], ruchy = [], otwarte = {};
  const korekta = function (z, typ, ilosc, uwagi) {
    ruchy.push({ id: 'uzg-' + Utilities.getUuid().slice(0, 13), typ: typ, pozycja_id: z.pozycja_id, ilosc: ilosc, uwagi: uwagi, urzadzenie: 'Zakupy-TPV', zgloszenie_id: z.id });
  };
  zgl.sort(function (a, b) { return String(a.czas).localeCompare(String(b.czas)); });
  zgl.forEach(function (z) { if (z.status !== 'Odrzucone' && !z.przyjete) otwarte[String(z.pozycja_id)] = true; });
  zgl.forEach(function (z) {
    let o = z.zakupy_id ? poId[String(z.zakupy_id)] : null;
    if (!toSamo(z, o)) o = null;
    const zm = { id: z.id };
    if (!o && !z.zakupy_id) {
      for (let i = 0; i < zam.length; i++) {
        const c = zam[i];
        if (!uzyte[String(c.id)] && String(c.produkt || '').trim() === String(z.produkt).trim()
            && String(c.kto || '').trim() === String(z.kto).trim() && Number(c.ilosc) === Number(z.ilosc)) {
          o = c; zm.zakupy_id = String(c.id); uzyte[String(c.id)] = true; break;
        }
      }
    }
    if (!o) {
      // usunięte w Zakupy-TPV; pusta lista może oznaczać czyszczenie archiwum, wtedy nic nie anulujemy
      if (z.zakupy_id && zam.length && !z.przyjete && ['Oczekujące', 'Zaakceptowane', 'Zamówione'].indexOf(z.status || 'Oczekujące') >= 0) {
        korekta(z, 'KOREKTA_W_DRODZE', -Number(z.ilosc), 'usunięte w Zakupy-TPV');
        zmiany.push({ id: z.id, status: 'Odrzucone', powod: 'usunięte w Zakupy-TPV', status_czas: new Date() });
      }
      return;
    }
    // przyjęte na stan w kiosku -> zamówienie zamyka się też w Zakupy-TPV
    if (z.przyjete && ['Zaakceptowane', 'Zamówione', 'Do odbioru'].indexOf(o.status) >= 0) {
      const uw = (o.powod ? o.powod + '; ' : '') + 'przyjęte w kiosku';
      const odp = UrlFetchApp.fetch(ZAKUPY_URL, { method: 'post', contentType: 'text/plain;charset=utf-8', muteHttpExceptions: true, followRedirects: true,
        payload: JSON.stringify({ action: 'update', id: o.id, newStatus: 'Odebrane', reason: uw }) });
      if (odp.getResponseCode() < 400) { o.status = 'Odebrane'; o.powod = uw; }
    }
    const nowy = o.status || 'Oczekujące', stary = z.status || 'Oczekujące', bylo = Number(z.ilosc) || 0, jest = Number(o.ilosc) || bylo;
    if (!z.przyjete) {
      if (nowy === 'Odrzucone' && stary !== 'Odrzucone') korekta(z, 'KOREKTA_W_DRODZE', -bylo, 'odrzucone w Zakupy-TPV: ' + (o.powod || ''));
      else if (nowy !== 'Odrzucone' && stary === 'Odrzucone') { korekta(z, 'ZAMOWIONE', jest, 'wznowione w Zakupy-TPV'); otwarte[String(z.pozycja_id)] = true; }
      else if (nowy !== 'Odrzucone' && jest !== bylo) korekta(z, 'KOREKTA_W_DRODZE', jest - bylo, 'zmiana ilości w Zakupy-TPV: ' + bylo + ' → ' + jest);
      if (jest !== bylo) zm.ilosc = jest;
    }
    if (nowy !== z.status) { zm.status = nowy; zm.powod = o.powod || ''; zm.status_czas = new Date(); }
    if (Object.keys(zm).length > 1) zmiany.push(zm);
  });
  const poNazwie = {};
  lista('Pozycje').forEach(function (p) { if (!/^(nie|false|0)$/i.test(String(p.aktywna))) poNazwie[String(p.nazwa).trim().toLowerCase()] = p; });
  zam.forEach(function (o) {
    const p = poNazwie[String(o.produkt || '').trim().toLowerCase()];
    if (!p || uzyte[String(o.id)] || otwarte[String(p.id)] || KONCOWE.indexOf(o.status) >= 0 || !(Number(o.ilosc) > 0)) return;
    otwarte[String(p.id)] = true;
    const z = { id: Utilities.getUuid().slice(0, 10), czas: o.dataZam ? new Date(o.dataZam) : new Date(), pozycja_id: p.id, produkt: p.nazwa, ilosc: Number(o.ilosc),
      jednostka: o.jednostka || p.jednostka || 'PCS', kto: tekst(o.kto, 80), pracownik: tekst(o.kto, 80), strefa: o.strefa || '', status: o.status || 'Oczekujące',
      powod: tekst(o.powod), zakupy_id: String(o.id), status_czas: new Date(), przyjete: '', cena_j: kwota(o.cena) / Number(o.ilosc) || '' };
    zmiany.push(z);
    korekta(z, 'ZAMOWIONE', z.ilosc, 'zamówione w Zakupy-TPV');
  });
  if (zmiany.length) upsert('Zgloszenia', zmiany, false);
  if (ruchy.length) zapiszRuchy(ruchy);
  return zmiany.length;
}

/* ---------- strona Zakupy-TPV: sesja po zalogowaniu (bez klucza kiosku) ---------- */

function b64(x) { return Utilities.base64EncodeWebSafe(x).replace(/=+$/, ''); }

function podpis(t) {
  const P = PropertiesService.getScriptProperties();
  let s = P.getProperty('SEKRET_STRONY');
  if (!s) { s = Utilities.getUuid() + Utilities.getUuid(); P.setProperty('SEKRET_STRONY', s); }
  return b64(Utilities.computeHmacSha256Signature(t, s, Utilities.Charset.UTF_8));
}

/** Token ważny 30 dni; w środku tylko login i data ważności. */
function nowyToken(login) {
  const t = b64(Utilities.newBlob(JSON.stringify({ l: login, e: Date.now() + 30 * 86400000 })).getBytes());
  return t + '.' + podpis(t);
}

/** Token -> {nazwa, rola} albo null. Konto jest sprawdzane za każdym razem, więc wyłączenie go w "Hasla" działa od razu. */
function ktoToken(token) {
  const c = String(token || '').split('.');
  if (c.length !== 2 || podpis(c[0]) !== c[1]) return null;
  let d;
  try {
    const tresc = c[0] + '==='.slice(0, (4 - c[0].length % 4) % 4);
    d = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(tresc)).getDataAsString());
  } catch (x) { return null; }
  if (!d.l || Number(d.e) < Date.now()) return null;
  const sh = SpreadsheetApp.getActive().getSheetByName('Hasla');
  if (!sh) return null;
  const v = sh.getDataRange().getDisplayValues();
  for (let i = 1; i < v.length; i++) {
    if (String(v[i][0]).trim().toLowerCase() === d.l && String(v[i][4] || 'TAK').toUpperCase() !== 'NIE')
      return { nazwa: String(v[i][3] || v[i][0]), rola: String(v[i][2]) };
  }
  return null;
}

/** Tekst z zewnątrz nie może stać się formułą w arkuszu. */
function tekst(x, max) {
  const t = String(x === undefined || x === null ? '' : x).slice(0, max || 300);
  return /^[=+\-@]/.test(t) ? "'" + t : t;
}

function strona(b) {
  const u = ktoToken(b.token);
  if (!u) return { ok: false, sesja: false, blad: 'Sesja wygasła. Zaloguj się ponownie.' };
  if (b.akcja === 'strona_lista') return Object.assign({ ok: true }, daneStrony(b.bez_zdjec));
  if (b.akcja === 'strona_zuzycie') {
    if (u.rola !== 'kierownik' && u.rola !== 'lukasz') return { ok: false, blad: 'Zużycie widzi kierownik i konto zakupów.' };
    const z = zuzycieMiesiace();
    return { ok: true, zuzycie: z.poz, osoby: z.osoby, czas: new Date().toISOString() };
  }
  const mozeZamawiac = u.rola === 'lider' || u.rola === 'lukasz';
  const lock = LockService.getScriptLock();
  try { lock.waitLock(28000); } catch (x) { return { ok: false, blad: 'Arkusz jest zajęty. Spróbuj za chwilę.' }; }
  try {
    const w = { ok: true };
    if (b.akcja === 'strona_zamow') {
      if (!mozeZamawiac) return { ok: false, blad: 'To konto nie może zamawiać.' };
      const l = (b.pozycje || []).slice(0, 60).map(function (x) { return { pozycja_id: String(x.pozycja_id), ilosc: Math.min(9999, Math.ceil(Number(x.ilosc) || 0)) }; });
      Object.assign(w, wyslijDoZakupow({ kto: u.nazwa, strona: true, pozycje: l, urzadzenie: 'strona Zakupy-TPV',
        strefa: ['LCDR', 'LCM', 'OCR'].indexOf(b.strefa) >= 0 ? b.strefa : 'LCDR', priorytet: b.priorytet === 'PILNE' ? 'PILNE' : 'Normalny' }));
    }
    else if (b.akcja === 'strona_odbierz') {
      if (!mozeZamawiac) return { ok: false, blad: 'To konto nie może potwierdzać odbioru.' };
      w.magazyn = odbierzZeStrony(String(b.id || ''), u);
    }
    else if (b.akcja === 'strona_uzgodnij') {
      if (b.id) w.zmiana = uzgodnijZgl(String(b.id));
      w.zmian = odswiezStatusyBezLocka();
    }
    else if (b.akcja === 'strona_limity') {
      if (u.rola !== 'lukasz') return { ok: false, blad: 'Limity może zmieniać tylko konto zakupów.' };
      const zna = {}; lista('Pozycje').forEach(function (p) { zna[String(p.id)] = true; });
      const l = (b.pozycje || []).slice(0, 300).filter(function (x) { return zna[String(x.id)]; }).map(function (x) {
        const mn = Math.min(99999, Math.max(0, Math.round(Number(x.min) || 0))), mx = Math.min(99999, Math.max(0, Math.round(Number(x.max) || 0)));
        if (mx && mx <= mn) throw new Error('Maksimum musi być większe od minimum');
        return { id: String(x.id), min: mn, max: mx };
      });
      upsert('Pozycje', l, true);
      w.zapisane = l.length;
      w.auto = autoZamow();
    }
    else if (b.akcja === 'strona_historia') { zapiszHistorie(b, u); return w; }
    else return { ok: false, blad: 'Nieznana akcja' };
    return Object.assign(w, daneStrony(b.bez_zdjec));
  } catch (err) {
    return { ok: false, blad: String(err) };
  } finally { lock.releaseLock(); }
}

/** Tylko to, czego strona potrzebuje: bez pracowników, pobrań, numerów kart i MPK. */
function daneStrony(bezZdjec) {
  const H = SpreadsheetApp.getActive().getSheetByName('Historia');
  let hist = [];
  if (H && H.getLastRow() > 1) {
    const n = Math.min(1000, H.getLastRow() - 1);
    hist = H.getRange(H.getLastRow() - n + 1, 1, n, 6).getValues().map(function (r) {
      return { czas: r[0] instanceof Date ? r[0].toISOString() : r[0], id: String(r[1]), status: r[2], kto: r[3], rola: r[4], uwagi: r[5] };
    });
  }
  const zuzycie = {}, od = Date.now() - 30 * 86400000, stop = wstrzymane();
  lista('Ruchy').forEach(function (m) {
    if (new Date(m.data).getTime() < od) return;
    const n = m.typ === 'WYDANIE' ? Number(m.ilosc) : m.typ === 'ZWROT' ? -Number(m.ilosc) : 0;
    if (n) zuzycie[String(m.pozycja_id)] = (zuzycie[String(m.pozycja_id)] || 0) + n;
  });
  return {
    pozycje: lista('Pozycje').filter(function (p) { return !/^(nie|false|0)$/i.test(String(p.aktywna)); }).map(function (p) {
      return { id: p.id, kategoria: p.kategoria, nazwa: p.nazwa, jednostka: p.jednostka, stan: p.stan, min: p.min, max: p.max,
               w_drodze: p.w_drodze, cena: p.cena, waluta: p.waluta || 'PLN', link: p.link, kod: p.kod, zdjecie: bezZdjec ? undefined : p.zdjecie,
               zuzycie30: Math.max(0, zuzycie[String(p.id)] || 0), pauza: stop[String(p.id)] ? new Date(stop[String(p.id)]).toISOString() : '' };
    }),
    zgloszenia: lista('Zgloszenia').map(function (z) {
      return { pozycja_id: z.pozycja_id, ilosc: z.ilosc, jednostka: z.jednostka, pracownik: z.pracownik, status: z.status,
               zakupy_id: String(z.zakupy_id || ''), czas: z.czas, przyjete: z.przyjete, cena_j: z.cena_j || '' };
    }),
    pr: stanPr(), historia: hist, czas: new Date().toISOString()
  };
}

/**
 * Zużycie z kiosku miesiąc po miesiącu (13 miesięcy): poz = { 'RRRR-MM': { pozycja_id: [ilość, pobrań] } },
 * osoby = { 'RRRR-MM': { pracownik: { pozycja_id: [ilość, pobrań] } } }. Tylko dla kierownika i konta zakupów.
 * Cofnięte pobranie odejmuje ilość i pobranie, zwrot tylko ilość.
 */
function zuzycieMiesiace() {
  const t = new Date(), od = new Date(t.getFullYear(), t.getMonth() - 12, 1).getTime(), out = {}, os = {}, tz = Session.getScriptTimeZone();
  lista('Ruchy').forEach(function (m) {
    if (m.typ !== 'WYDANIE' && m.typ !== 'ZWROT') return;
    const d = new Date(m.data), il = Number(m.ilosc) || 0;
    if (!(d.getTime() >= od) || !il) return;
    const k = Utilities.formatDate(d, tz, 'yyyy-MM'), id = String(m.pozycja_id), kto = String(m.pracownik || '').trim() || '(bez nazwiska)';
    const o = (os[k] = os[k] || {}), op = (o[kto] = o[kto] || {});
    [(out[k] = out[k] || {}), op].forEach(function (g) {
      const x = g[id] = g[id] || [0, 0];
      if (m.typ === 'WYDANIE') { x[0] += il; x[1] += 1; }
      else { x[0] -= il; if (/cofnięte/.test(String(m.uwagi || ''))) x[1] -= 1; }
    });
  });
  const dodatnie = function (g) { Object.keys(g).forEach(function (id) { g[id][0] = Math.max(0, g[id][0]); g[id][1] = Math.max(0, g[id][1]); }); };
  Object.keys(out).forEach(function (k) { dodatnie(out[k]); });
  Object.keys(os).forEach(function (k) { Object.keys(os[k]).forEach(function (kto) { dodatnie(os[k][kto]); }); });
  return { poz: out, osoby: os };
}

function zglZakupy(id) {
  if (!id) return null;
  const l = lista('Zgloszenia').filter(function (z) { return String(z.zakupy_id) === id; });
  return l.filter(function (z) { return !z.przyjete; }).pop() || l.pop() || null;
}

function zamowieniaZakupy() {
  const l = JSON.parse(UrlFetchApp.fetch(ZAKUPY_URL, { muteHttpExceptions: true, followRedirects: true }).getContentText());
  if (!Array.isArray(l)) throw new Error('Nieprawidłowa odpowiedź Zakupy-TPV');
  return l;
}

/** Odbiór potwierdzony na stronie: stan rośnie raz (ruch ma stałe id, a zgłoszenie dostaje datę przyjęcia). */
function odbierzZeStrony(id, u) {
  odswiezStatusyBezLocka();
  const z = zglZakupy(id);
  if (!z) return 'spoza_kiosku';
  if (z.przyjete) return 'juz_przyjete';
  const o = zamowieniaZakupy().filter(function (x) { return String(x.id) === id; })[0];
  if (!o || o.status !== 'Odebrane') throw new Error('Zamówienie nie ma jeszcze statusu Odebrane');
  uzgodnijZgl(id);
  zapiszRuchy([{ id: 'odb-' + z.id, typ: 'PRZYJECIE', pozycja_id: z.pozycja_id, ilosc: Number(o.ilosc) || Number(z.ilosc), data: new Date().toISOString(),
    pracownik: u.nazwa, uwagi: 'odbiór potwierdzony w Zakupy-TPV', urzadzenie: 'strona Zakupy-TPV', zgloszenie_id: z.id }]);
  upsert('Zgloszenia', [{ id: z.id, status: 'Odebrane', status_czas: new Date() }], false);
  return 'przyjete';
}

/** Po edycji ilości albo usunięciu zamówienia na stronie wyrównuje zgłoszenie i "w drodze" w kiosku. */
function uzgodnijZgl(id) {
  const z = zglZakupy(id);
  if (!z || z.przyjete || z.status === 'Odrzucone') return '';
  const o = zamowieniaZakupy().filter(function (x) { return String(x.id) === id; })[0];
  const bylo = Number(z.ilosc) || 0, jest = toSamo(z, o) ? Number(o.ilosc) || 0 : 0;
  if (o && !toSamo(z, o)) return ''; // ten numer ma już inne zamówienie, wyrówna je pełne uzgadnianie
  if (o && bylo === jest) return '';
  zapiszRuchy([{ id: 'uzg-' + Utilities.getUuid().slice(0, 13), typ: 'KOREKTA_W_DRODZE', pozycja_id: z.pozycja_id, ilosc: jest - bylo,
    uwagi: o ? 'zmiana ilości w Zakupy-TPV' : 'usunięte w Zakupy-TPV', urzadzenie: 'strona Zakupy-TPV' }]);
  upsert('Zgloszenia', [o ? { id: z.id, ilosc: jest } : { id: z.id, status: 'Odrzucone', powod: 'usunięte w Zakupy-TPV', status_czas: new Date() }], false);
  return o ? 'ilosc' : 'usuniete';
}

function zapiszHistorie(b, u) {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName('Historia');
  if (!sh) {
    sh = ss.insertSheet('Historia');
    sh.appendRow(['czas', 'zakupy_id', 'status', 'kto', 'rola', 'uwagi']);
    sh.setFrozenRows(1); sh.getRange(1, 1, 1, 6).setFontWeight('bold');
  }
  const l = (b.ids || []).slice(0, 100).map(function (id) {
    return [new Date(), tekst(id, 20), tekst(b.status, 40), u.nazwa, u.rola, tekst(b.uwagi)];
  });
  if (l.length) sh.getRange(sh.getLastRow() + 1, 1, l.length, 6).setValues(l);
}
