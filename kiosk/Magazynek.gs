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
               'zakupy_id', 'status_czas', 'przyjete']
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
      return { ok: true, rola: String(v[i][2]), nazwa: String(v[i][3] || v[i][0]) };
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
  const zmienione = {}, nowe = [], przyjete = [], zglPrzyjete = [];

  ruchy.forEach(function (m) {
    if (!m.id) return;
    if (juz[String(m.id)]) { przyjete.push(m.id); return; }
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
    else if (m.typ === 'PRZYJECIE') { row[c.stan] = st + il; row[c.w_drodze] = Math.max(0, wd - il); if (m.zgloszenie_id) zglPrzyjete.push(m.zgloszenie_id); }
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

/** Usuwa zgłoszenia z zakładki Zgloszenia (tylko w kiosku; w Zakupy-TPV zostają). */
function usunZgl(ids) {
  const T = czytaj('Zgloszenia'), chce = {};
  ids.forEach(function (i) { chce[String(i)] = true; });
  let n = 0;
  for (let i = T.rows.length - 1; i >= 0; i--) {
    if (chce[String(T.rows[i][0])]) { T.sh.deleteRow(i + 2); n++; }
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

/** Automatyczne zamawianie: stan <= min i brak otwartego zgłoszenia -> zgłoszenie do Zakupy-TPV. */
function autoZamow() {
  const otw = otwarteZgl(), l = [];
  lista('Pozycje').forEach(function (p) {
    if (/^(nie|false|0)$/i.test(String(p.aktywna))) return;
    const s = Number(p.stan) || 0, wd = Number(p.w_drodze) || 0, mn = Number(p.min) || 0, mx = Number(p.max) || 0;
    if (mn <= 0 || s > mn || otw[String(p.id)]) return;
    const q = Math.max(0, Math.ceil((mx > mn ? mx : mn * 2) - s - wd));
    if (q > 0) l.push({ pozycja_id: p.id, ilosc: q });
  });
  if (!l.length) return 0;
  return wyslijDoZakupow({ kto: 'Automat', pozycje: l, urzadzenie: 'automat' }).wyslane;
}

function wyslijDoZakupow(b) {
  const poz = {}; lista('Pozycje').forEach(function (p) { poz[String(p.id)] = p; });
  const otw = otwarteZgl();
  const kto = String(b.kto || 'Kiosk magazynek').trim(), ktoZ = kto + ' (kiosk)';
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
               pracownik: kto, strefa: strefa, status: 'Oczekujące', powod: '', zakupy_id: '', status_czas: '', przyjete: '' });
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

function odswiezStatusyBezLocka() {
  const zgl = lista('Zgloszenia');
  if (!zgl.some(function (z) { return KONCOWE.indexOf(z.status) < 0; })) return 0;
  const zam = JSON.parse(UrlFetchApp.fetch(ZAKUPY_URL, { muteHttpExceptions: true, followRedirects: true }).getContentText());
  if (!Array.isArray(zam)) throw new Error('Nieprawidłowa odpowiedź Zakupy-TPV');
  const poId = {}; zam.forEach(function (o) { poId[String(o.id)] = o; });
  const uzyte = {}; zgl.forEach(function (z) { if (z.zakupy_id) uzyte[String(z.zakupy_id)] = true; });
  const zmiany = [], korekty = [];
  zgl.sort(function (a, b) { return String(a.czas).localeCompare(String(b.czas)); }).forEach(function (z) {
    let o = z.zakupy_id ? poId[String(z.zakupy_id)] : null;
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
    if (!o) return;
    const nowy = o.status || 'Oczekujące';
    if (nowy !== z.status) {
      if (nowy === 'Odrzucone') korekty.push({ id: 'zgl-odrz-' + z.id, typ: 'KOREKTA_W_DRODZE', pozycja_id: z.pozycja_id,
        ilosc: -Number(z.ilosc), uwagi: 'odrzucone w Zakupy-TPV: ' + (o.powod || ''), urzadzenie: 'Zakupy-TPV' });
      zm.status = nowy; zm.powod = o.powod || ''; zm.status_czas = new Date();
    }
    if (Object.keys(zm).length > 1) zmiany.push(zm);
  });
  if (zmiany.length) upsert('Zgloszenia', zmiany, false);
  if (korekty.length) zapiszRuchy(korekty);
  return zmiany.length;
}
