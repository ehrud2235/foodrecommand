@echo off
rem Temporary Stop - Windows starter: double-click to run the server and open the browser.
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Node.js is not installed.
  echo  Install the LTS version from https://nodejs.org and run this file again.
  echo.
  pause
  exit /b 1
)

echo Installing packages (first run takes a minute)...
call npm install --no-audit --no-fund
if errorlevel 1 goto fail

echo Building the page...
call npm run build
if errorlevel 1 goto fail

echo.
echo  Opening http://localhost:3000 in a few seconds.
echo  Keep this window open while people are in the stop. Close it to stop the server.
echo.
start "" /min cmd /c "ping -n 4 127.0.0.1 >nul & start http://localhost:3000"
call npm start
goto end

:fail
echo.
echo  Something went wrong. Check the messages above.
pause

:end
endlocal
