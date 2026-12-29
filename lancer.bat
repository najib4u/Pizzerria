@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Forno Vivo - Serveur local

:: Choisir un port libre (8765 a 8775)
set PORT=0
for /f "delims=" %%P in ('powershell -NoProfile -Command "$p=8765; while($p -le 8775){ if(-not (Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue)){ Write-Output $p; break }; $p++ }"') do set PORT=%%P
if "%PORT%"=="0" (
  echo Aucun port libre entre 8765 et 8775. Fermez les autres serveurs Forno Vivo et reessayez.
  pause
  exit /b 1
)

:: Ouvrir Firefox uniquement quand le serveur repond (HTTP 200)
start "" /b powershell -NoProfile -Command "for($i=0;$i -lt 40;$i++){ try { if((Invoke-WebRequest -Uri 'http://127.0.0.1:%PORT%/index.html' -UseBasicParsing -TimeoutSec 1).StatusCode -eq 200){ Start-Process 'http://127.0.0.1:%PORT%/index.html'; break } } catch {}; Start-Sleep -Milliseconds 250 }"

echo ===================================================
echo  Forno Vivo - Serveur local sur le port %PORT%
echo  Commandes : http://127.0.0.1:%PORT%/index.html
echo  Admin     : http://127.0.0.1:%PORT%/admin.html
echo  Gardez cette fenetre ouverte pendant l'utilisation.
echo ===================================================

where python >nul 2>nul
if %errorlevel%==0 (
  python -m http.server %PORT% --bind 127.0.0.1
  goto :end
)

where node >nul 2>nul
if %errorlevel%==0 (
  node -e "const h=require('http'),f=require('fs'),p=require('path'),port=Number(process.argv[1]);h.createServer((q,s)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u==='/')u='/index.html';const x=p.join(process.cwd(),p.basename(u));if(!f.existsSync(x)){s.writeHead(404);s.end();return;}s.writeHead(200,{'Content-Type':x.endsWith('.html')?'text/html; charset=utf-8':x.endsWith('.js')?'application/javascript; charset=utf-8':x.endsWith('.css')?'text/css; charset=utf-8':'application/octet-stream'});f.createReadStream(x).pipe(s);}).listen(port,'127.0.0.1');" %PORT%
  goto :end
)

echo Python ou Node.js est introuvable : impossible de lancer le serveur.
echo Utilisez les boutons "Exporter JSON" / "Importer JSON" pour transferer les donnees.

:end
pause
