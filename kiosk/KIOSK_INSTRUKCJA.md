# Kiosk Magazynek TPV

Prosty kiosk dotykowy do magazynku. Rejestruje, kto co bierze. Pokazuje stany i minima. Przygotowuje listę do zamówienia (Excel pod PR-kę w Eflow albo zgłoszenie do Zakupy-TPV).

## Pliki
- `kiosk.html` to cała aplikacja (jeden plik, bez instalacji).
- `apps-script/Magazynek.gs` to backend w arkuszu Google.
- `START_KIOSK.bat` uruchamia kiosk w Edge na pełnym ekranie. Wyjście: Alt+F4.

## Wersja zalecana: aplikacja (dane w folderze sieciowym)
- Pliki aplikacji są w `\\PLGORFS001\Pub\REPAIRCENTER\Magazynek\aplikacja`, a dane leżą piętro wyżej (`pozycje.json`, `pracownicy.json`, `ruchy.jsonl`, `zgloszenia.json`).
- Instalacja na komputerze: uruchom `INSTALUJ_KIOSK.bat` z tego folderu. Skopiuje `Magazynek.exe` do `%USERPROFILE%\Magazynek`, zrobi skrót na pulpicie i zapyta, czy włączyć autostart.
- Jeśli `.exe` zostanie zablokowane przez zabezpieczenia firmy, masz dwie drogi:
  - poproś IT o dopuszczenie `Magazynek.exe`,
  - zainstaluj Pythona i uruchom `START_MAGAZYNEK.bat`. Wersja w Pythonie robi dokładnie to samo.
- Zgłoszenia „Do zamówienia” trafiają do bazy Zakupy-TPV: widać je na stronie (konto łukasz) i w apce zakupowej. Statusy wracają do kiosku co 5 minut. „Odebrane” trafia do przyjęcia na stan, „Odrzucone” zdejmuje ilość „w drodze”.
- `config.json` obok aplikacji zawiera folder danych, port, adres Zakupy-TPV i nazwę kiosku.
- Dziennik działania zapisuje się w pliku `magazynek.log` obok aplikacji.

## Wersja alternatywna: arkusz Google (raz)
1. Utwórz nowy arkusz Google „Magazynek TPV”.
2. Otwórz Rozszerzenia → Apps Script. Wklej `Magazynek.gs` i zmień `KLUCZ` na własny.
3. Uruchom funkcję `setup`. Utworzy zakładki Pozycje, Pracownicy i Ruchy.
4. Wybierz Wdróż → Nowe wdrożenie → Aplikacja internetowa. Ustaw „Wykonaj jako: Ja” i „Dostęp: Każdy”. Skopiuj URL.
5. W kiosku wejdź w Admin (PIN startowy `1234`, zmień go!) → Ustawienia. Wklej URL i KLUCZ, potem kliknij „Testuj połączenie”.

Bez adresu arkusza kiosk działa w **trybie lokalnym**: dane są w pamięci przeglądarki. Wtedy rób kopię zapasową.

## Codzienna praca
- **Pobranie:** skan karty (albo „Wpisz ID” lub wybór z listy) → kategoria → pozycja → ilość → Zatwierdź. Po 8 s kiosk sam się wylogowuje.
- **Stany:** kolory oznaczają stan: czerwony to brak, pomarańczowy to stan na minimum lub niżej, zielony to OK.
- **Do zamówienia:** pozycje ze stanem na minimum lub niżej. Ilość proponowana to max − stan − w drodze. Możesz:
  - **Excel pod PR-kę:** nazwa, ilość, cena, Payment Item, MPK, data potrzeby.
  - **Wyślij do Zakupy-TPV:** zgłoszenia trafiają do tej samej bazy co strona, więc dalej obsłuży je apka zakupowa (szkic w Eflow).
  - **Oznacz jako zamówione:** pozycja dostaje status „w drodze”.
- **Admin:**
  - przyjęcie dostawy (zmniejsza „w drodze”),
  - inwentaryzacja,
  - pozycje (min/max/cena),
  - pracownicy (ID karty, rola admin),
  - import i eksport Excela.

## Czytnik kart
Czytnik USB działa jak klawiatura: wpisuje numer i Enter. Kiosk sam to rozpoznaje. Zera na początku numeru nie mają znaczenia. Osoba z rolą „admin” otwiera panel Admin swoją kartą.

## Import
- Pozycje: zakładka „Cennik” z `Zamowienia_Eflow_PR.xlsx` (wybierasz kategorie) albo szablon z kiosku.
- Pracownicy: Excel z kolumnami **ID** i **Imię i nazwisko** (opcjonalnie Dział, Rola).

## Ważne
- Repo jest publiczne. Nazwisk, stanów i cen nie wrzucamy do repo: są tylko w arkuszu Google i w kiosku.
- Folder `DANE_nie_do_repo` jest tylko lokalny.
