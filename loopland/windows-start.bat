@echo off
rem LOOPLAND Windows start: double-click this file.
rem 1) check Node.js 22.5+  2) npm ci if node_modules is missing  3) build the dashboard if web\dist is missing  4) npm start
chcp 65001 >nul
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 goto nonode
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=5)?0:1)"
if errorlevel 1 goto oldnode

if exist "node_modules\" goto deps_ok
echo [LOOPLAND] 처음 실행: 패키지를 설치한다. 몇 분 걸릴 수 있다.
call npm ci
if errorlevel 1 goto fail
:deps_ok

if exist "web\dist\index.html" goto web_ok
echo [LOOPLAND] 대시보드 화면을 빌드한다.
call npm run build:web
if errorlevel 1 goto fail
:web_ok

echo [LOOPLAND] 서버를 켠다. 브라우저에서 http://127.0.0.1:4300 을 연다. 끄려면 이 창에서 Ctrl+C.
echo [LOOPLAND] 처음 실행이면 아래에 운영자 키가 한 번만 나온다. 적어 둬라.
call npm start
goto end

:nonode
echo [LOOPLAND] Node.js가 없다. https://nodejs.org 에서 22 LTS를 설치하고 다시 실행하라.
goto end

:oldnode
for /f "delims=" %%v in ('node -v') do set NODEV=%%v
echo [LOOPLAND] Node.js 22.5 이상이 필요하다. 지금 버전: %NODEV%
echo [LOOPLAND] https://nodejs.org 에서 22 LTS를 설치하고 다시 실행하라.
goto end

:fail
echo [LOOPLAND] 준비 단계에서 실패했다. 위의 오류 메시지를 확인하라.

:end
endlocal
pause
