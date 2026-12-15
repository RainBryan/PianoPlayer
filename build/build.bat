@echo off
REM ----------------------------------------------------------------
REM   Build Piano Player for Windows. Run from anywhere.
REM
REM   dist\PianoPlayer.exe        portable single exe
REM   dist\PianoPlayer-Setup.exe  installer (needs Inno Setup 6:
REM                               winget install JRSoftware.InnoSetup)
REM ----------------------------------------------------------------

setlocal
cd /d "%~dp0\.."

echo.
echo [1/5] Installing requirements...
python -m pip install --upgrade pip >NUL
python -m pip install -r requirements.txt
if errorlevel 1 goto :error

echo.
echo [2/5] Cleaning previous build...
if exist build\PianoPlayer rmdir /s /q build\PianoPlayer
if exist build\PianoPlayer-app rmdir /s /q build\PianoPlayer-app
if exist dist\PianoPlayer.exe del /q dist\PianoPlayer.exe
if exist dist\PianoPlayer-app rmdir /s /q dist\PianoPlayer-app
if exist dist\PianoPlayer-Setup.exe del /q dist\PianoPlayer-Setup.exe

echo.
echo [3/5] Building the portable exe...
python -m PyInstaller build\PianoPlayer.spec --clean --noconfirm
if errorlevel 1 goto :error

echo.
echo [4/5] Building the app folder for the installer...
python -m PyInstaller build\PianoPlayer-app.spec --clean --noconfirm
if errorlevel 1 goto :error

echo.
echo [5/5] Building the installer...
for /f "usebackq delims=" %%v in (`python -c "import re;print(re.search(r'APP_VERSION\s*=\s*.([0-9.]+)', open('bridge.py', encoding='utf-8').read()).group(1))"`) do set APPVER=%%v
if "%APPVER%"=="" goto :error
set ISCC=
if exist "%LOCALAPPDATA%\Programs\Inno Setup 6\ISCC.exe" set ISCC="%LOCALAPPDATA%\Programs\Inno Setup 6\ISCC.exe"
if exist "%ProgramFiles(x86)%\Inno Setup 6\ISCC.exe" set ISCC="%ProgramFiles(x86)%\Inno Setup 6\ISCC.exe"
if exist "%ProgramFiles%\Inno Setup 6\ISCC.exe" set ISCC="%ProgramFiles%\Inno Setup 6\ISCC.exe"
if not defined ISCC (
    echo Inno Setup 6 not found. Install it with:  winget install JRSoftware.InnoSetup
    goto :error
)
%ISCC% /Q /DAppVersion=%APPVER% build\installer.iss
if errorlevel 1 goto :error

echo.
echo ================================================================
echo   SUCCESS  -  v%APPVER%
echo     dist\PianoPlayer.exe        (portable)
echo     dist\PianoPlayer-Setup.exe  (installer)
echo ================================================================
echo.
goto :eof

:error
echo.
echo ================================================================
echo   BUILD FAILED
echo ================================================================
exit /b 1
