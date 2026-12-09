@echo off
rem Kiosk Magazynek TPV - pelny ekran w Edge (wyjscie: Alt+F4)
rem Osobny profil Edge, zeby nie mieszac z normalna przegladarka.
rem Po scaleniu do main mozna uzywac wersji z GitHub Pages:
rem   set "URL=https://r3f1.github.io/Zakupy-TPV/kiosk.html"
set "URL=%~dp0..\kiosk.html"
start "" msedge --kiosk "%URL%" --edge-kiosk-type=fullscreen --no-first-run --user-data-dir="%LOCALAPPDATA%\KioskMagazynek"
