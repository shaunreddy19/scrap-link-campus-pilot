@echo off
cd /d "%~dp0"
echo Starting SCRAP-LINK Campus Pilot on http://localhost:3000 ...
start "" http://localhost:3000
npm.cmd run dev
pause
