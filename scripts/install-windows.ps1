$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$Tools = Join-Path $ProjectRoot ".tools"
$NodeDir = Join-Path $Tools "node"
$FfmpegDir = Join-Path $Tools "ffmpeg"
$UvDir = Join-Path $Tools "uv"
$VenvDir = Join-Path $Tools "python-venv"
New-Item -ItemType Directory -Force -Path $Tools, $NodeDir, $FfmpegDir, $UvDir | Out-Null

function Download-File([string]$Url, [string]$Destination) {
  Write-Host "Downloading $Url" -ForegroundColor Cyan
  Invoke-WebRequest -Uri $Url -OutFile $Destination -UseBasicParsing
}
function Find-Executable([string]$Base, [string]$Name) {
  $found = Get-ChildItem -Path $Base -Filter $Name -Recurse -File | Select-Object -First 1
  if (-not $found) { throw "Could not find $Name after extracting package." }
  return $found.FullName
}

Write-Host "`n[1/5] Installing a project-local Node.js runtime..." -ForegroundColor Yellow
$nodeExe = Join-Path $NodeDir "node.exe"
$npmCmd = Join-Path $NodeDir "npm.cmd"
if (-not (Test-Path $nodeExe) -or -not (Test-Path $npmCmd)) {
  if (-not [Environment]::Is64BitOperatingSystem) {
    throw "This one-click installer currently supports 64-bit Windows only."
  }
  # Use the official latest-v22.x checksum manifest instead of filtering index.json.
  # The index's platform metadata can vary and caused the previous release lookup to fail.
  $manifestUrl = "https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt"
  $manifest = (Invoke-WebRequest -Uri $manifestUrl -UseBasicParsing).Content
  $nodeMatch = [regex]::Match($manifest, '(?m)^[A-Fa-f0-9]{64}\s+node-(v22\.\d+\.\d+)-win-x64\.zip\s*$')
  if (-not $nodeMatch.Success) {
    throw "Could not resolve the official latest Node.js 22 Windows x64 ZIP from $manifestUrl"
  }
  $nodeVersion = $nodeMatch.Groups[1].Value
  $nodeZip = Join-Path $env:TEMP "ultrafast-node.zip"
  $nodeExtract = Join-Path $env:TEMP "ultrafast-node-extract"
  Download-File "https://nodejs.org/dist/$nodeVersion/node-$nodeVersion-win-x64.zip" $nodeZip
  if (Test-Path $nodeExtract) { Remove-Item $nodeExtract -Recurse -Force }
  Expand-Archive $nodeZip $nodeExtract -Force
  $nodeSource = Get-ChildItem $nodeExtract -Directory | Select-Object -First 1
  Copy-Item (Join-Path $nodeSource.FullName "*") $NodeDir -Recurse -Force
  Remove-Item $nodeZip,$nodeExtract -Recurse -Force
}
$env:PATH = "$NodeDir;$env:PATH"
& $nodeExe --version
if ($LASTEXITCODE -ne 0) { throw "Bundled Node.js failed to start." }
if (-not (Test-Path $npmCmd)) { throw "The downloaded Node.js archive does not contain npm.cmd." }

Write-Host "`n[2/5] Installing project-local FFmpeg + FFprobe..." -ForegroundColor Yellow
$ffmpegExe = Join-Path $FfmpegDir "bin\ffmpeg.exe"
$ffprobeExe = Join-Path $FfmpegDir "bin\ffprobe.exe"
if (-not (Test-Path $ffmpegExe) -or -not (Test-Path $ffprobeExe)) {
  $ffmpegZip = Join-Path $env:TEMP "ultrafast-ffmpeg.zip"
  $ffmpegExtract = Join-Path $env:TEMP "ultrafast-ffmpeg-extract"
  Download-File "https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip" $ffmpegZip
  if (Test-Path $ffmpegExtract) { Remove-Item $ffmpegExtract -Recurse -Force }
  Expand-Archive $ffmpegZip $ffmpegExtract -Force
  $bin = Get-ChildItem $ffmpegExtract -Directory | ForEach-Object { Join-Path $_.FullName "bin" } | Where-Object { Test-Path (Join-Path $_ "ffmpeg.exe") } | Select-Object -First 1
  if (-not $bin) { throw "FFmpeg archive did not contain ffmpeg.exe." }
  New-Item -ItemType Directory -Force -Path (Join-Path $FfmpegDir "bin") | Out-Null
  Copy-Item (Join-Path $bin "*") (Join-Path $FfmpegDir "bin") -Recurse -Force
  Remove-Item $ffmpegZip,$ffmpegExtract -Recurse -Force
}
& $ffmpegExe -version | Select-Object -First 1

Write-Host "`n[3/5] Installing a project-local Python + yt-dlp environment..." -ForegroundColor Yellow
$uvExe = Join-Path $UvDir "uv.exe"
if (-not (Test-Path $uvExe)) {
  $uvZip = Join-Path $env:TEMP "ultrafast-uv.zip"
  $uvExtract = Join-Path $env:TEMP "ultrafast-uv-extract"
  Download-File "https://github.com/astral-sh/uv/releases/latest/download/uv-x86_64-pc-windows-msvc.zip" $uvZip
  if (Test-Path $uvExtract) { Remove-Item $uvExtract -Recurse -Force }
  Expand-Archive $uvZip $uvExtract -Force
  $uvFound = Find-Executable $uvExtract "uv.exe"
  Copy-Item $uvFound $uvExe -Force
  Remove-Item $uvZip,$uvExtract -Recurse -Force
}
$env:UV_PYTHON_INSTALL_DIR = Join-Path $Tools "python"
$pythonExe = Join-Path $VenvDir "Scripts\python.exe"
$ytDlpExe = Join-Path $VenvDir "Scripts\yt-dlp.exe"
if (-not (Test-Path $pythonExe)) {
  & $uvExe venv --python 3.12 $VenvDir
  if ($LASTEXITCODE -ne 0) { throw "Could not create the local Python environment." }
}
& $uvExe pip install --python $pythonExe --upgrade "yt-dlp[default]"
if ($LASTEXITCODE -ne 0) { throw "Could not install yt-dlp and its EJS dependencies." }
& $ytDlpExe --version
if ($LASTEXITCODE -ne 0) { throw "The project-local yt-dlp installation failed." }

Write-Host "`n[4/5] Installing project npm dependencies..." -ForegroundColor Yellow
Push-Location $ProjectRoot
try {
  & (Join-Path $NodeDir "npm.cmd") install --no-audit --no-fund
  if ($LASTEXITCODE -ne 0) { throw "npm dependency installation failed." }

  Write-Host "`n[5/5] Writing project-local configuration..." -ForegroundColor Yellow
  $ffmpegConfig = $ffmpegExe.Replace("\", "/")
  $ffprobeConfig = $ffprobeExe.Replace("\", "/")
  $ytConfig = $ytDlpExe.Replace("\", "/")
  $envText = @"
# Generated automatically by INSTALL.bat. All media tools are stored inside .tools.
PORT=4100
HOST=127.0.0.1
FRONTEND_ORIGIN=http://localhost:3000
FFMPEG_PATH=$ffmpegConfig
FFPROBE_PATH=$ffprobeConfig
YTDLP_PATH=$ytConfig
TEMP_DIR=./tmp
MAX_FILE_SIZE_BYTES=107374182400
MAX_JOB_SECONDS=43200
MAX_CONCURRENT_JOBS=2
RATE_LIMIT_WINDOW_MS=60000
RATE_LIMIT_MAX=12
NEXT_PUBLIC_API_BASE_URL=http://localhost:4100
"@
  [System.IO.File]::WriteAllText((Join-Path $ProjectRoot ".env"), $envText, (New-Object System.Text.UTF8Encoding($false)))
  New-Item -ItemType Directory -Force -Path (Join-Path $ProjectRoot "tmp") | Out-Null
} finally { Pop-Location }

Write-Host "`nINSTALLATION COMPLETE" -ForegroundColor Green
Write-Host "Everything is installed inside: $Tools"
Write-Host "Run START.bat to launch UltraFast."
