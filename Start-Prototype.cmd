@echo off
setlocal
title Theme 01 Flight Prototype
pushd "%~dp0"
if errorlevel 1 goto folder_error

where node.exe >nul 2>&1
if errorlevel 1 goto missing_node
if not exist "node_modules\vite\bin\vite.js" goto missing_dependencies

if /i "%~1"=="--check" (
  echo Launcher checks passed.
  popd
  exit /b 0
)

echo Starting Theme 01 Flight Prototype...
echo The browser will open when the local server is ready.
echo Keep this window open while playing.
echo Close this window to stop the server.
echo.
if /i "%~1"=="--playtest" (
  node "node_modules\vite\bin\vite.js" --host 127.0.0.1 --open /playtest.html
) else (
  node "node_modules\vite\bin\vite.js" --host 127.0.0.1 --open
)
set "launch_result=%errorlevel%"
popd
if not "%launch_result%"=="0" pause
exit /b %launch_result%

:missing_node
echo ERROR: Node.js was not found. Install Node.js and try again.
popd
pause
exit /b 1

:missing_dependencies
echo ERROR: The local Vite installation was not found.
echo Run npm.cmd ci in this project folder, then try again.
popd
pause
exit /b 1

:folder_error
echo ERROR: Could not open the project folder.
pause
exit /b 1
