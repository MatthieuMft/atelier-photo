@echo off
cd /d "%~dp0"
if not exist "donnees-demo\Photos" node demo\preparer.js
node server.js --demo
