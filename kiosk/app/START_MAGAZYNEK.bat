@echo off
rem Kiosk Magazynek TPV - uruchamia aplikacje (serwer w tle + Edge na pelnym ekranie).
rem Wyjscie z pelnego ekranu: Alt+F4. Ustawienia: config.json obok tego pliku.
cd /d "%~dp0"
where pyw >nul 2>&1 && (start "" pyw -3 "%~dp0magazynek.py" & exit /b)
where pythonw >nul 2>&1 && (start "" pythonw "%~dp0magazynek.py" & exit /b)
echo Brak Pythona na tym komputerze. Uzyj wersji Magazynek.exe albo zainstaluj Pythona.
pause
