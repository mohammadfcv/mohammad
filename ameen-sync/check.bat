@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. Download it from https://nodejs.org & pause & exit /b 1)
if not exist config.json (copy config.example.json config.json >nul & echo config.json created. Edit the connection settings, save, then run this file again. & notepad config.json & exit /b 1)
set /p CODE=Material code or barcode: 
node src\cli.js check "%CODE%"
pause
