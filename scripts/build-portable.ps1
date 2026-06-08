# Construye una distribución portable usando el runtime de Electron SIN MODIFICAR.
# Como no se altera el binario, conserva su hash/reputación y Smart App Control de
# Windows 11 lo permite (a diferencia del .exe de electron-builder, que es un binario
# único sin reputación y SAC bloquea).
#
# Resultado:
#   release\AudioForge-portable\AudioForge.exe   (ejecutable)
#   release\AudioForge-Win64-Portable.zip        (para distribuir)
$ErrorActionPreference = 'Stop'
$root  = Split-Path -Parent $PSScriptRoot
$out   = Join-Path $root 'release\AudioForge-portable'
$edist = Join-Path $root 'node_modules\electron\dist'

Write-Host '==> Compilando interfaz (Vite)...'
Push-Location $root
$env:NODE_ENV = 'production'
npm run build:renderer | Out-Null
Pop-Location

Write-Host '==> Ensamblando runtime de Electron (sin modificar)...'
Remove-Item -Recurse -Force $out -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force -Path $out | Out-Null
Copy-Item "$edist\*" -Destination $out -Recurse -Force
Remove-Item "$out\resources\default_app.asar" -Force -ErrorAction SilentlyContinue

Write-Host '==> Copiando la aplicacion...'
$app = Join-Path $out 'resources\app'
New-Item -ItemType Directory -Force -Path $app, "$out\resources\bin" | Out-Null
# Copiar carpetas completas a destinos INEXISTENTES (Copy-Item con "\*" sobre destino
# ya creado es errático y puede dejar dist vacío). Aquí $app\electron y $app\dist NO
# existen aún, así que copiar la carpeta crea el destino con todo su contenido.
Copy-Item "$root\electron"     -Destination "$app\electron" -Recurse -Force
Copy-Item "$root\dist"         -Destination "$app\dist"     -Recurse -Force
Copy-Item "$root\package.json" -Destination "$app\package.json" -Force
# Verificación: el renderer debe estar presente o el ZIP sería inservible.
if (-not (Test-Path "$app\dist\index.html") -or -not (Get-ChildItem "$app\dist\assets\*.js" -ErrorAction SilentlyContinue)) {
  throw "ERROR: dist no se copio correctamente a $app\dist"
}

Write-Host '==> Copiando FFmpeg...'
Copy-Item "$root\node_modules\ffmpeg-static\ffmpeg.exe"            -Destination "$out\resources\bin\ffmpeg.exe"  -Force
Copy-Item "$root\node_modules\ffprobe-static\bin\win32\x64\ffprobe.exe" -Destination "$out\resources\bin\ffprobe.exe" -Force

Write-Host '==> Renombrando launcher (hash intacto -> reputacion SAC preservada)...'
Rename-Item "$out\electron.exe" 'AudioForge.exe'

Write-Host '==> Comprimiendo ZIP...'
$zip = Join-Path $root 'release\AudioForge-Win64-Portable.zip'
Remove-Item $zip -Force -ErrorAction SilentlyContinue
Compress-Archive -Path "$out\*" -DestinationPath $zip -CompressionLevel Optimal

$mb = [math]::Round((Get-Item $zip).Length/1MB,0)
Write-Host "==> Listo: $zip ($mb MB)"
