/**
 * Kiosk Magazynek TPV – backend w Google Sheets (Apps Script).
 *
 * Instalacja (raz):
 * 1. Utwórz nowy arkusz Google, np. "Magazynek TPV".
 * 2. Rozszerzenia → Apps Script → wklej ten plik (zastąp całą zawartość Code.gs).
 * 3. Zmień KLUCZ poniżej na własny (dowolny tekst, np. 12+ znaków).
 * 4. Uruchom raz funkcję "setup" (zaakceptuj uprawnienia) – utworzy zakładki.
 * 5. Wdróż → Nowe wdrożenie → Aplikacja internetowa:
 *      Wykonaj jako: Ja,  Kto ma dostęp: Każdy.
 *    Skopiuj adres URL (kończy się na /exec).
 * 6. W kiosku: Admin → Ustawienia → wklej URL i KLUCZ → Testuj połączenie.
 *
 * Po każdej zmianie tego kodu: Wdróż → Zarządzaj wdrożeniami → Edytuj → Nowa wersja.
 */

const KLUCZ = 'ZMIEN-MNIE';

const ARK = {
  Pozycje: ['id', 'kategoria', 'nazwa', 'jednostka', 'stan', 'min', 'max', 'w_drodze', 'cena', 'waluta',
            'payment_item', 'mpk', 'link', 'aktywna', 'zmieniono', 'kod'],
  Pracownicy: ['id', 'nr', 'imie', 'dzial', 'rola', 'aktywny'],
  Ruchy: ['id', 'data', 'typ', 'pracownik', 'pracownik_nr', 'pozycja_id', 'pozycja', 'ilosc', 'stan_po', 'uwagi', 'urzadzenie']
};

const LICZBY = ['stan', 'min', 'max', 'w_drodze', 'cena', 'ilosc', 'stan_po'];

function setup() {
  const ss = SpreadsheetApp.getActive();
  Object.keys(ARK).forEach(function (n) {
    const h = ARK[n];
    let sh = ss.getSheetByName(n) || ss.insertSheet(n);
    if (sh.getLastRow() === 0) {
      sh.appendRow(h);
      sh.setFrozenRows(1);
      sh.getRange(1, 1, 1, h.length).setFontWeight('bold');
    } else {
      // dopisz brakujące kolumny (gdy kod się zmieni)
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
  if (b.klucz !== KLUCZ) return out({ ok: false, blad: 'Zły klucz' });
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    setup();
    const wynik = { ok: true };
    if (b.akcja === 'pobierz') { /* tylko odczyt */ }
    else if (b.akcja === 'ruchy') wynik.przyjete = zapiszRuchy(b.ruchy || []);
    else if (b.akcja === 'pozycje') upsert('Pozycje', b.pozycje || [], true);
    else if (b.akcja === 'pracownicy') upsert('Pracownicy', b.pracownicy || [], false);
    else return out({ ok: false, blad: 'Nieznana akcja: ' + b.akcja });
    return out(Object.assign(wynik, wszystko(Number(b.dni || 400))));
  } catch (err) {
    return out({ ok: false, blad: String(err) });
  } finally {
    lock.releaseLock();
  }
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

function wszystko(dni) {
  const od = new Date(Date.now() - dni * 86400000);
  const P = czytaj('Pozycje'), W = czytaj('Pracownicy'), R = czytaj('Ruchy');
  const ruchy = R.rows.map(function (r) { return obiekt(R.h, r); })
    .filter(function (r) { return r.id && new Date(r.data) >= od; });
  return {
    pozycje: P.rows.map(function (r) { return obiekt(P.h, r); }).filter(function (o) { return o.id; }),
    pracownicy: W.rows.map(function (r) { return obiekt(W.h, r); }).filter(function (o) { return o.id; }),
    ruchy: ruchy,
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
  const zmienione = {};
  const nowe = [];
  const przyjete = [];

  ruchy.forEach(function (m) {
    if (!m.id) return;
    if (juz[String(m.id)]) { przyjete.push(m.id); return; }
    const i = idx[String(m.pozycja_id)];
    if (i === undefined) return;
    const row = P.rows[i];
    const st = Number(row[c.stan]) || 0, wd = Number(row[c.w_drodze]) || 0, il = Number(m.ilosc) || 0;
    let ilosc = il;
    if (m.typ === 'WYDANIE') row[c.stan] = st - il;
    else if (m.typ === 'ZWROT') row[c.stan] = st + il;
    else if (m.typ === 'PRZYJECIE') { row[c.stan] = st + il; row[c.w_drodze] = Math.max(0, wd - il); }
    else if (m.typ === 'INWENTARYZACJA') { row[c.stan] = il; ilosc = il - st; }
    else if (m.typ === 'ZAMOWIONE') row[c.w_drodze] = wd + il;
    else if (m.typ === 'ANULUJ_W_DRODZE') row[c.w_drodze] = 0;
    else return;
    zmienione[i] = true;
    juz[String(m.id)] = true;
    przyjete.push(m.id);
    const rec = {
      id: m.id, data: m.data ? new Date(m.data) : new Date(), typ: m.typ, pracownik: m.pracownik || '',
      pracownik_nr: m.pracownik_nr || '', pozycja_id: m.pozycja_id, pozycja: row[c.nazwa], ilosc: ilosc,
      stan_po: row[c.stan], uwagi: m.uwagi || '', urzadzenie: m.urzadzenie || ''
    };
    nowe.push(R.h.map(function (k) { return rec[k] === undefined ? '' : rec[k]; }));
  });

  if (nowe.length) R.sh.getRange(R.sh.getLastRow() + 1, 1, nowe.length, nowe[0].length).setValues(nowe);
  Object.keys(zmienione).forEach(function (i) {
    i = Number(i);
    P.rows[i][c.zmieniono] = new Date();
    P.sh.getRange(i + 2, 1, 1, P.h.length).setValues([P.rows[i]]);
  });
  return przyjete;
}
