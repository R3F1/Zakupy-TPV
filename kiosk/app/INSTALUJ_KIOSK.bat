@echo off
rem Instalacja / aktualizacja Kiosku Magazynek TPV na tym komputerze.
rem Kopiuje aplikacje z folderu sieciowego do %USERPROFILE%\Magazynek,
rem tworzy skrot na pulpicie i (opcjonalnie) autostart po zalogowaniu.
setlocal
set "SRC=%~dp0"
set "DST=%USERPROFILE%\Magazynek"
taskkill /im Magazynek.exe /f >nul 2>&1
if not exist "%DST%" mkdir "%DST%"
copy /y "%SRC%Magazynek.exe" "%DST%\" >nul || (echo Nie udalo sie skopiowac Magazynek.exe & pause & exit /b 1)
copy /y "%SRC%kiosk.html" "%DST%\" >nul
if not exist "%DST%\config.json" copy /y "%SRC%config.json" "%DST%\" >nul
powershell -NoProfile -Command "$s=(New-Object -ComObject WScript.Shell); $l=$s.CreateShortcut([Environment]::GetFolderPath('Desktop')+'\Kiosk Magazynek.lnk'); $l.TargetPath='%DST%\Magazynek.exe'; $l.WorkingDirectory='%DST%'; $l.Save()"
choice /c TN /m "Uruchamiac kiosk automatycznie po zalogowaniu (komputer w magazynku)"
if errorlevel 2 goto start
powershell -NoProfile -Command "$s=(New-Object -ComObject WScript.Shell); $l=$s.CreateShortcut([Environment]::GetFolderPath('Startup')+'\Kiosk Magazynek.lnk'); $l.TargetPath='%DST%\Magazynek.exe'; $l.WorkingDirectory='%DST%'; $l.Save()"
:start
echo Zainstalowano w %DST%. Uruchamiam kiosk...
start "" "%DST%\Magazynek.exe"
endlocal
