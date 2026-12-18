# Instalador rápido de Lit Template DX para VS Code (Windows PowerShell)
# Uso: irm https://devtoolscli.github.io/lit-template-dx/install.ps1 | iex

$ErrorActionPreference = 'Stop'

$ReleaseVsixUrl = 'https://github.com/DevToolsCli/lit-template-dx/releases/latest/download/lit-template-dx.vsix'
$PagesVsixUrl = 'https://devtoolscli.github.io/lit-template-dx/lit-template-dx.vsix'

function Resolve-EditorCommand {
  if ($env:LIT_TEMPLATE_DX_EDITOR) {
    $cmd = Get-Command $env:LIT_TEMPLATE_DX_EDITOR -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    throw "No se encontró el editor '$($env:LIT_TEMPLATE_DX_EDITOR)' en el PATH."
  }

  foreach ($candidate in @('code', 'code-insiders', 'cursor', 'windsurf')) {
    $cmd = Get-Command $candidate -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
  }

  throw "No se detectó VS Code (code, code-insiders, cursor o windsurf) en el PATH. Descarga manual: $ReleaseVsixUrl"
}

$editorBin = Resolve-EditorCommand
$tmpVsix = Join-Path $env:TEMP ("lit-template-dx-" + [guid]::NewGuid().ToString('N') + ".vsix")

try {
  Write-Host "-> Descargando última versión de lit-template-dx.vsix (GitHub Releases latest)..." -ForegroundColor Cyan
  try {
    Invoke-WebRequest -Uri $ReleaseVsixUrl -OutFile $tmpVsix -UseBasicParsing -Headers @{ 'Cache-Control' = 'no-cache' }
  } catch {
    Write-Host "-> Reintentando desde GitHub Pages..." -ForegroundColor Yellow
    $ts = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
    Invoke-WebRequest -Uri "$PagesVsixUrl?t=$ts" -OutFile $tmpVsix -UseBasicParsing -Headers @{ 'Cache-Control' = 'no-cache' }
  }

  # Validar firma ZIP/VSIX (PK = 0x50 0x4B)
  $bytes = [System.IO.File]::ReadAllBytes($tmpVsix)
  if ($bytes.Length -lt 1024 -or $bytes[0] -ne 0x50 -or $bytes[1] -ne 0x4B) {
    throw "El archivo descargado no parece un .vsix válido."
  }

  Write-Host "-> Instalando última versión de devtoolscli.lit-template-dx..." -ForegroundColor Cyan
  & $editorBin --install-extension $tmpVsix --force
  if ($LASTEXITCODE -ne 0) {
    throw "Falló la instalación con código de salida $LASTEXITCODE."
  }

  Write-Host "OK: Lit Template DX (última versión) instalada correctamente." -ForegroundColor Green
  Write-Host "    Si tienes VS Code abierto, ejecuta: Developer: Reload Window"
} finally {
  if (Test-Path $tmpVsix) {
    Remove-Item $tmpVsix -Force -ErrorAction SilentlyContinue
  }
}
