@echo off
cd /d "%~dp0"
echo Cashier - Open http://127.0.0.1:3000/ once the server starts.
echo Leave this window open while using Cashier. Press Ctrl+C to stop.
node local.mjs
pause
