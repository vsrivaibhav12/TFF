@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. The Tally connector needs it too. & pause & exit /b 1)
node tally-auto-sync.mjs setup
pause
