"""Kiosk Magazynek TPV – aplikacja (serwer lokalny + Edge na pełnym ekranie).

Dane trzymane są we wspólnym folderze sieciowym (config.json -> "dane"), więc każdy
komputer z tą aplikacją widzi te same stany. Zgłoszenia "Do zamówienia" idą do bazy
Zakupy-TPV (ten sam Apps Script co strona i apka zakupowa), a statusy wracają do kiosku.

Uruchomienie:  python magazynek.py            (serwer + Edge na pełnym ekranie)
               python magazynek.py --serwer   (sam serwer, bez przeglądarki)
Tylko biblioteka standardowa Pythona.
"""
import json
import os
import socket
import subprocess
import sys
import threading
import time
import traceback
import urllib.request
import uuid
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

BASE = Path(sys.executable).parent if getattr(sys, 'frozen', False) else Path(__file__).resolve().parent
RES = Path(getattr(sys, '_MEIPASS', BASE))

DOMYSLNE = {
    "dane": r"\\PLGORFS001\Pub\REPAIRCENTER\Magazynek",
    "port": 8765,
    "kiosk": "Kiosk magazynek",
    "zakupy_url": "https://script.google.com/macros/s/AKfycbxaocet4gWbk0cF7xe2gYxBNjVK18gxQACz_PB_KZfmojoztuggqChtmJX8qAEBMXGsfw/exec",
    "zakupy_odswiez_min": 5,
    "pelny_ekran": True,
}
STATUS_KONCOWE = {"Odebrane", "Odrzucone"}


def log(*a):
    linia = " ".join([datetime.now().strftime('%Y-%m-%d %H:%M:%S')] + [str(x) for x in a])
    if sys.stdout:
        print(linia, flush=True)
    try:
        with open(BASE / "magazynek.log", "a", encoding="utf-8") as f:
            f.write(linia + "\n")
    except OSError:
        pass


def wczytaj_config():
    p = BASE / "config.json"
    cfg = dict(DOMYSLNE)
    if p.exists():
        cfg.update(json.loads(p.read_text(encoding="utf-8-sig")))
    else:
        p.write_text(json.dumps(cfg, ensure_ascii=False, indent=2), encoding="utf-8")
    return cfg


def teraz():
    return datetime.now(timezone.utc).isoformat()


def num(v):
    try:
        return float(str(v).replace(",", ".").strip())
    except (TypeError, ValueError):
        return 0.0


def czysta(x):
    """Liczby całkowite bez .0 (ładniej w JSON)."""
    return int(x) if isinstance(x, float) and x.is_integer() else x


# --------------------------------------------------------------------------- dane
class Magazyn:
    """Pliki JSON we wspólnym folderze + plik blokady (kilka komputerów naraz)."""

    def __init__(self, folder):
        self.dir = Path(folder)
        self.lokalny_lock = threading.Lock()

    # --- blokada międzykomputerowa
    def _lock(self):
        lf = self.dir / ".lock"
        start = time.time()
        while True:
            try:
                fd = os.open(str(lf), os.O_CREAT | os.O_EXCL | os.O_WRONLY)
                os.write(fd, f"{socket.gethostname()} {teraz()}".encode())
                os.close(fd)
                return lf
            except FileExistsError:
                try:
                    if time.time() - lf.stat().st_mtime > 30:  # porzucona blokada
                        lf.unlink()
                        continue
                except FileNotFoundError:
                    continue
                if time.time() - start > 20:
                    raise RuntimeError("Folder danych zajęty (blokada) – spróbuj za chwilę")
                time.sleep(0.15)

    def transakcja(self, fn):
        self.dir.mkdir(parents=True, exist_ok=True)
        with self.lokalny_lock:
            lf = self._lock()
            try:
                return fn()
            finally:
                try:
                    lf.unlink()
                except FileNotFoundError:
                    pass

    # --- pliki
    def czytaj(self, nazwa, domyslne):
        p = self.dir / nazwa
        if not p.exists():
            return domyslne
        return json.loads(p.read_text(encoding="utf-8-sig") or "null") or domyslne

    def zapisz(self, nazwa, dane):
        p = self.dir / nazwa
        tmp = p.with_suffix(p.suffix + f".{socket.gethostname()}.tmp")
        tmp.write_text(json.dumps(dane, ensure_ascii=False, indent=1), encoding="utf-8")
        os.replace(tmp, p)

    def ruchy(self):
        p = self.dir / "ruchy.jsonl"
        if not p.exists():
            return []
        out = []
        for line in p.read_text(encoding="utf-8-sig").splitlines():
            line = line.strip()
            if line:
                try:
                    out.append(json.loads(line))
                except ValueError:
                    pass
        return out

    def dopisz_ruchy(self, lista):
        if not lista:
            return
        with open(self.dir / "ruchy.jsonl", "a", encoding="utf-8") as f:
            for r in lista:
                f.write(json.dumps(r, ensure_ascii=False) + "\n")

    # --- operacje (wywoływać wewnątrz transakcji)
    def wszystko(self, dni=400):
        od = datetime.now(timezone.utc) - timedelta(days=dni)

        def nowy(r):
            try:
                return datetime.fromisoformat(str(r.get("data")).replace("Z", "+00:00")) >= od
            except ValueError:
                return True
        return {
            "pozycje": self.czytaj("pozycje.json", []),
            "pracownicy": self.czytaj("pracownicy.json", []),
            "ruchy": [r for r in self.ruchy() if nowy(r)],
            "zgloszenia": self.czytaj("zgloszenia.json", []),
            "czas": teraz(),
        }

    def upsert(self, nazwa, lista, bez=()):
        dane = self.czytaj(nazwa, [])
        idx = {str(o.get("id")): i for i, o in enumerate(dane)}
        for o in lista:
            if not o.get("id"):
                continue
            o = {k: v for k, v in o.items() if k not in bez}
            if nazwa == "pozycje.json":
                o["zmieniono"] = teraz()
            i = idx.get(str(o["id"]))
            if i is None:
                if nazwa == "pozycje.json":
                    o.setdefault("stan", 0)
                    o.setdefault("w_drodze", 0)
                idx[str(o["id"])] = len(dane)
                dane.append(o)
            else:
                dane[i].update(o)
        self.zapisz(nazwa, dane)

    def zapisz_ruchy(self, ruchy, juz=None):
        """Ta sama logika co w kiosku i w Apps Script. Ruch o tym samym id zapisuje się raz."""
        juz = juz if juz is not None else {str(r.get("id")) for r in self.ruchy()}
        poz = self.czytaj("pozycje.json", [])
        idx = {str(p.get("id")): p for p in poz}
        zgl = self.czytaj("zgloszenia.json", [])
        nowe, przyjete = [], []
        for m in ruchy:
            mid = str(m.get("id") or "")
            if not mid:
                continue
            if mid in juz:
                przyjete.append(mid)
                continue
            p = idx.get(str(m.get("pozycja_id")))
            if not p:
                continue
            st, wd, il = num(p.get("stan")), num(p.get("w_drodze")), num(m.get("ilosc"))
            ilosc = il
            t = m.get("typ")
            if t == "WYDANIE":
                p["stan"] = st - il
            elif t == "ZWROT":
                p["stan"] = st + il
            elif t == "PRZYJECIE":
                p["stan"] = st + il
                p["w_drodze"] = max(0, wd - il)
                if m.get("zgloszenie_id"):
                    for z in zgl:
                        if z["id"] == m["zgloszenie_id"]:
                            z["przyjete"] = teraz()
            elif t == "INWENTARYZACJA":
                p["stan"] = il
                ilosc = il - st
            elif t == "ZAMOWIONE":
                p["w_drodze"] = wd + il
            elif t == "KOREKTA_W_DRODZE":
                p["w_drodze"] = max(0, wd + il)
            elif t == "ANULUJ_W_DRODZE":
                p["w_drodze"] = 0
            else:
                continue
            p["stan"], p["w_drodze"] = czysta(p["stan"]), czysta(p["w_drodze"])
            p["zmieniono"] = teraz()
            juz.add(mid)
            przyjete.append(mid)
            rec = dict(m)
            rec.update(pozycja=p.get("nazwa"), ilosc=czysta(ilosc), stan_po=p["stan"], data=m.get("data") or teraz())
            nowe.append(rec)
        if nowe:
            self.dopisz_ruchy(nowe)
            self.zapisz("pozycje.json", poz)
            self.zapisz("zgloszenia.json", zgl)
        return przyjete


# --------------------------------------------------------------------------- Zakupy-TPV
class Zakupy:
    def __init__(self, url):
        self.url = url

    def _post(self, payload):
        req = urllib.request.Request(self.url, data=json.dumps(payload).encode("utf-8"),
                                     headers={"Content-Type": "text/plain;charset=utf-8"}, method="POST")
        with urllib.request.urlopen(req, timeout=40) as r:
            r.read()

    def dodaj(self, produkt, strefa, ilosc, jednostka, link, kto, priorytet, cena):
        self._post({"action": "add", "produkt": produkt, "strefa": strefa, "ilosc": ilosc, "jednostka": jednostka,
                    "link": link, "kto": kto, "priorytet": priorytet, "cena": cena})

    def lista(self):
        with urllib.request.urlopen(self.url, timeout=40) as r:
            data = json.loads(r.read().decode("utf-8"))
        if not isinstance(data, list):
            raise RuntimeError("Nieprawidłowa odpowiedź Zakupy-TPV")
        return data


def odswiez_statusy(mag, zak):
    """Dopasowuje zgłoszenia kiosku do zamówień w Zakupy-TPV i przepisuje statusy."""
    def otwarte():
        return [z for z in mag.czytaj("zgloszenia.json", []) if z.get("status") not in STATUS_KONCOWE]
    if not mag.transakcja(otwarte):
        return 0
    zam = zak.lista()  # poza blokadą – może trwać kilka sekund

    def aktualizuj():
        zgl = mag.czytaj("zgloszenia.json", [])
        uzyte = {str(z.get("zakupy_id")) for z in zgl if z.get("zakupy_id")}
        po_id = {str(o.get("id")): o for o in zam}
        korekty, zmian = [], 0
        for z in sorted(zgl, key=lambda x: x.get("czas", "")):
            o = po_id.get(str(z.get("zakupy_id"))) if z.get("zakupy_id") else None
            if o is None and not z.get("zakupy_id"):
                for c in zam:
                    if (str(c.get("id")) not in uzyte and str(c.get("produkt", "")).strip() == z["produkt"].strip()
                            and str(c.get("kto", "")).strip() == z["kto"].strip()
                            and num(c.get("ilosc")) == num(z["ilosc"])):
                        o = c
                        z["zakupy_id"] = c.get("id")
                        uzyte.add(str(c.get("id")))
                        break
            if o is None:
                continue
            nowy = o.get("status") or "Oczekujące"
            if nowy != z.get("status"):
                if nowy == "Odrzucone" and z.get("status") != "Odrzucone":
                    korekty.append({"id": "zgl-odrz-" + z["id"], "typ": "KOREKTA_W_DRODZE", "pozycja_id": z["pozycja_id"],
                                    "ilosc": -num(z["ilosc"]), "uwagi": "odrzucone w Zakupy-TPV: " + str(o.get("powod") or ""),
                                    "urzadzenie": "Zakupy-TPV", "data": teraz()})
                z["status"] = nowy
                z["powod"] = o.get("powod") or ""
                z["status_czas"] = teraz()
                zmian += 1
        if zmian:
            mag.zapisz("zgloszenia.json", zgl)
        if korekty:
            mag.zapisz_ruchy(korekty)
        return zmian
    return mag.transakcja(aktualizuj)


# --------------------------------------------------------------------------- HTTP
def kiosk_html():
    for d in (BASE, RES, BASE.parent, BASE.parent.parent):  # plik obok exe ma pierwszenstwo (latwa aktualizacja)
        p = d / "kiosk.html"
        if p.exists():
            return p.read_text(encoding="utf-8")
    raise FileNotFoundError("Brak pliku kiosk.html obok aplikacji")


def zrob_handler(cfg, mag, zak, stan):
    class H(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def _wyslij(self, kod, body, typ):
            b = body.encode("utf-8") if isinstance(body, str) else body
            self.send_response(kod)
            self.send_header("Content-Type", typ)
            self.send_header("Content-Length", str(len(b)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(b)

        def _json(self, o, kod=200):
            self._wyslij(kod, json.dumps(o, ensure_ascii=False), "application/json; charset=utf-8")

        def do_GET(self):
            if self.path.split("?")[0] in ("/", "/kiosk.html", "/index.html"):
                inj = ("<script>window.MAGAZYN_API='/api';window.MAGAZYN_INFO=" +
                       json.dumps({"dane": str(mag.dir), "kiosk": cfg["kiosk"], "komputer": socket.gethostname()}, ensure_ascii=False) +
                       ";</script>")
                html = kiosk_html().replace("<head>", "<head>\n" + inj, 1)
                return self._wyslij(200, html, "text/html; charset=utf-8")
            self._wyslij(404, "Nie znaleziono", "text/plain; charset=utf-8")

        def do_POST(self):
            if self.path.split("?")[0] != "/api":
                return self._wyslij(404, "Nie znaleziono", "text/plain")
            try:
                n = int(self.headers.get("Content-Length") or 0)
                b = json.loads(self.rfile.read(n).decode("utf-8") or "{}")
                self._json(akcja(b))
            except Exception as e:  # noqa: BLE001
                log("Błąd API:", e)
                traceback.print_exc()
                self._json({"ok": False, "blad": str(e)})

    def akcja(b):
        a = b.get("akcja")
        dni = int(b.get("dni") or 400)
        if a == "zakupy_odswiez":
            odswiez_statusy(mag, zak)
            stan["ostatnie_zakupy"] = time.time()
            return dict(ok=True, **mag.transakcja(lambda: mag.wszystko(dni)))
        if a == "zakupy_wyslij":
            return wyslij_do_zakupow(b, dni)

        def fn():
            wynik = {"ok": True}
            if a == "pobierz":
                pass
            elif a == "ruchy":
                wynik["przyjete"] = mag.zapisz_ruchy(b.get("ruchy") or [])
            elif a == "pozycje":
                mag.upsert("pozycje.json", b.get("pozycje") or [], bez=() if b.get("ze_stanem") else ("stan", "w_drodze"))
            elif a == "pracownicy":
                mag.upsert("pracownicy.json", b.get("pracownicy") or [])
            else:
                return {"ok": False, "blad": "Nieznana akcja: %s" % a}
            wynik.update(mag.wszystko(dni))
            return wynik
        return mag.transakcja(fn)

    def wyslij_do_zakupow(b, dni):
        pozycje = {str(p["id"]): p for p in mag.transakcja(lambda: mag.czytaj("pozycje.json", []))}
        kto = (b.get("kto") or cfg["kiosk"]).strip()
        kto_z = kto + " (kiosk)"
        strefa, priorytet = b.get("strefa") or "LCDR", b.get("priorytet") or "Normalny"
        wyslane, bledy = [], []
        for it in b.get("pozycje") or []:
            p = pozycje.get(str(it.get("pozycja_id")))
            q = num(it.get("ilosc"))
            if not p or q <= 0:
                continue
            cena = round(num(p.get("cena")) * q, 2) if num(p.get("cena")) else ""
            try:
                zak.dodaj(p["nazwa"], strefa, czysta(q), p.get("jednostka") or "PCS", p.get("link") or "", kto_z, priorytet, cena)
                wyslane.append((p, q))
            except Exception as e:  # noqa: BLE001
                bledy.append("%s: %s" % (p.get("nazwa"), e))

        def zapisz():
            zgl = mag.czytaj("zgloszenia.json", [])
            ruchy = []
            for p, q in wyslane:
                zid = uuid.uuid4().hex[:10]
                zgl.append({"id": zid, "czas": teraz(), "pozycja_id": p["id"], "produkt": p["nazwa"], "ilosc": czysta(q),
                            "jednostka": p.get("jednostka") or "PCS", "kto": kto_z, "pracownik": kto, "strefa": strefa,
                            "status": "Oczekujące", "zakupy_id": None})
                ruchy.append({"id": "zgl-" + zid, "typ": "ZAMOWIONE", "pozycja_id": p["id"], "ilosc": q, "data": teraz(),
                              "pracownik": kto, "pracownik_nr": b.get("kto_nr") or "", "uwagi": "zgłoszone do Zakupy-TPV",
                              "urzadzenie": b.get("urzadzenie") or cfg["kiosk"], "zgloszenie_id": zid})
            mag.zapisz("zgloszenia.json", zgl)
            mag.zapisz_ruchy(ruchy)
            return mag.wszystko(dni)
        dane = mag.transakcja(zapisz)
        return dict(ok=not bledy or bool(wyslane), wyslane=len(wyslane), bledy=bledy,
                    blad="; ".join(bledy) if bledy and not wyslane else "", **dane)

    return H


def petla_zakupow(cfg, mag, zak, stan):
    co = max(1, int(cfg.get("zakupy_odswiez_min") or 5)) * 60
    while True:
        time.sleep(20)
        if time.time() - stan.get("ostatnie_zakupy", 0) < co:
            continue
        try:
            n = odswiez_statusy(mag, zak)
            if n:
                log("Zakupy-TPV: zmieniono statusy:", n)
        except Exception as e:  # noqa: BLE001
            log("Zakupy-TPV niedostępne:", e)
        stan["ostatnie_zakupy"] = time.time()


def otworz_edge(url, pelny):
    profil = Path(os.environ.get("LOCALAPPDATA", str(BASE))) / "KioskMagazynek"
    args = ["--no-first-run", f"--user-data-dir={profil}"]
    args += ["--kiosk", url, "--edge-kiosk-type=fullscreen"] if pelny else ["--app=" + url]
    for exe in (r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
                r"C:\Program Files\Microsoft\Edge\Application\msedge.exe"):
        if os.path.exists(exe):
            return subprocess.Popen([exe] + args)
    os.startfile(url)  # awaryjnie domyślna przeglądarka


def main():
    cfg = wczytaj_config()
    url = f"http://127.0.0.1:{cfg['port']}/"
    sam_serwer = "--serwer" in sys.argv
    okno = "--okno" in sys.argv
    try:
        srv = ThreadingHTTPServer(("127.0.0.1", int(cfg["port"])), BaseHTTPRequestHandler)
        srv.server_close()
    except OSError:
        log("Aplikacja już działa – otwieram okno kiosku.")
        if not sam_serwer:
            otworz_edge(url, cfg.get("pelny_ekran", True) and not okno)
        return
    mag, zak, stan = Magazyn(cfg["dane"]), Zakupy(cfg["zakupy_url"]), {}
    try:
        mag.dir.mkdir(parents=True, exist_ok=True)
        log("Dane:", mag.dir)
    except OSError as e:
        log("UWAGA: folder danych niedostępny (%s). Kiosk zapisze pobrania lokalnie i dośle je później." % e)
    srv = ThreadingHTTPServer(("127.0.0.1", int(cfg["port"])), zrob_handler(cfg, mag, zak, stan))
    threading.Thread(target=petla_zakupow, args=(cfg, mag, zak, stan), daemon=True).start()
    log("Kiosk Magazynek działa:", url)
    if not sam_serwer:
        otworz_edge(url, cfg.get("pelny_ekran", True) and not okno)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
