#requires -RunAsAdministrator
[CmdletBinding()]
param()
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
$ProjectRoot = $PSScriptRoot
$BackendDir = Join-Path $ProjectRoot "backend"
$FrontendDir = Join-Path $ProjectRoot "frontend"
$Nssm = Join-Path $BackendDir "nssm\nssm-2.24\win64\nssm.exe"
$BackendService = "auction-backend"
$FrontendService = "auction-frontend"
$BackendPort = 8000
$FrontendPort = 3000

function Write-Step([string]$Message) {
    Write-Host ""
    Write-Host "==> $Message" -ForegroundColor Cyan
}
function Invoke-Checked([string]$File, [string[]]$Arguments, [string]$WorkingDirectory) {
    Push-Location $WorkingDirectory
    try {
        & $File @Arguments
        if ($LASTEXITCODE -ne 0) { throw "Command failed with exit code $($LASTEXITCODE): $File $($Arguments -join ' ')" }
    } finally { Pop-Location }
}
function Refresh-Path {
    $machine = [Environment]::GetEnvironmentVariable("Path", "Machine")
    $user = [Environment]::GetEnvironmentVariable("Path", "User")
    $env:Path = "$machine;$user"
}
function Ensure-WinGet {
    $existingWinget = Get-Command winget.exe -ErrorAction SilentlyContinue
    if ($existingWinget) {
        & $existingWinget.Source --version *> $null
        if ($LASTEXITCODE -eq 0) { return }
        Write-Host "WinGet exists but is not healthy; repairing it." -ForegroundColor Yellow
    }
    Write-Step "Bootstrapping Microsoft's Windows Package Manager"
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    try {
        if (-not (Get-PackageProvider -Name NuGet -ErrorAction SilentlyContinue)) {
            Install-PackageProvider -Name NuGet -MinimumVersion 2.8.5.201 -Force -Scope AllUsers | Out-Null
        }
        Install-Module -Name Microsoft.WinGet.Client -Repository PSGallery -Scope AllUsers -Force -AllowClobber -ErrorAction Stop
        Import-Module Microsoft.WinGet.Client -Force -ErrorAction Stop
        Repair-WinGetPackageManager -AllUsers -Force -Latest -ErrorAction Stop | Out-Null
    } catch {
        throw "Could not bootstrap WinGet automatically. Windows App Installer is required. Details: $($_.Exception.Message)"
    }
    Refresh-Path
    if (-not (Get-Command winget.exe -ErrorAction SilentlyContinue)) {
        throw "WinGet bootstrap completed but winget.exe is still unavailable. Restart Windows and rerun this installer."
    }
}
function Install-WinGetPackage([string]$PackageId, [string]$FriendlyName) {
    Write-Step "Installing $FriendlyName"
    $winget = (Get-Command winget.exe -ErrorAction Stop).Source
    & $winget install --id $PackageId --exact --silent --accept-package-agreements --accept-source-agreements --disable-interactivity
    if ($LASTEXITCODE -ne 0) { throw "WinGet failed to install $FriendlyName (exit code $LASTEXITCODE)." }
    Refresh-Path
}
function Ensure-Git {
    if (-not (Get-Command git.exe -ErrorAction SilentlyContinue)) { Install-WinGetPackage "Git.Git" "Git for Windows" }
    $git = Get-Command git.exe -ErrorAction SilentlyContinue
    if (-not $git) { throw "Git installation could not be verified after installation." }
    $version = (& $git.Source --version 2>&1).ToString()
    if ($LASTEXITCODE -ne 0 -or $version -notmatch '^git version ') { throw "Git is installed but failed its version check." }
    Write-Host "Git: $version" -ForegroundColor Green
}
function Ensure-Python {
    $launcher = Get-Command py.exe -ErrorAction SilentlyContinue
    $valid = $false
    if ($launcher) { & $launcher.Source -3.12 --version *> $null; $valid = ($LASTEXITCODE -eq 0) }
    if (-not $valid) {
        Install-WinGetPackage "Python.Python.3.12" "Python 3.12"
        $launcher = Get-Command py.exe -ErrorAction SilentlyContinue
    }
    if (-not $launcher) { throw "Python Launcher (py.exe) was not found after installing Python 3.12." }
    & $launcher.Source -3.12 -c "import sys; print(sys.version)"
    if ($LASTEXITCODE -ne 0) { throw "Python 3.12 installation failed verification." }
    return $launcher.Source
}
function Ensure-Node {
    $node = Get-Command node.exe -ErrorAction SilentlyContinue
    $valid = $false
    if ($node) { $major = [int]((& $node.Source -p "process.versions.node.split('.')[0]").Trim()); $valid = ($LASTEXITCODE -eq 0 -and $major -ge 20) }
    if (-not $valid) {
        if ($node) {
            Write-Step "Upgrading the existing Node.js installation to a supported LTS version"
            $winget = (Get-Command winget.exe -ErrorAction Stop).Source
            & $winget upgrade --id OpenJS.NodeJS.LTS --exact --silent --accept-package-agreements --accept-source-agreements --disable-interactivity --include-unknown
            if ($LASTEXITCODE -ne 0) { throw "Could not upgrade the existing Node.js installation. Exit code: $LASTEXITCODE." }
            Refresh-Path
        } else {
            Install-WinGetPackage "OpenJS.NodeJS.LTS" "Node.js LTS (includes npm)"
        }
        $node = Get-Command node.exe -ErrorAction SilentlyContinue
    }
    if (-not $node) { throw "Node.js was not found after installation." }
    $major = [int]((& $node.Source -p "process.versions.node.split('.')[0]").Trim())
    if ($LASTEXITCODE -ne 0 -or $major -lt 20) { throw "Node.js 20 or newer is required. Found $(& $node.Source --version)." }
    $npm = Get-Command npm.cmd -ErrorAction SilentlyContinue
    if (-not $npm) {
        Write-Step "Repairing Node.js because npm is missing"
        $winget = (Get-Command winget.exe -ErrorAction Stop).Source
        & $winget install --id OpenJS.NodeJS.LTS --exact --force --silent --accept-package-agreements --accept-source-agreements --disable-interactivity
        if ($LASTEXITCODE -ne 0) { throw "Could not repair Node.js/npm. Exit code: $LASTEXITCODE." }
        Refresh-Path
        $npm = Get-Command npm.cmd -ErrorAction SilentlyContinue
    }
    if (-not $npm) { throw "npm is still unavailable after repairing Node.js." }
    & $npm.Source --version | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "npm failed its version check." }
    return @{ Node = $node.Source; Npm = $npm.Source }
}
function Ensure-Nssm {
    if (-not (Test-Path $Nssm)) {
        Write-Step "Downloading the missing NSSM service manager"
        $downloadDir = Join-Path $env:TEMP "cricket-auction-nssm"
        $archive = Join-Path $downloadDir "nssm-2.24.zip"
        New-Item -ItemType Directory -Force -Path $downloadDir | Out-Null
        Invoke-WebRequest -Uri "https://nssm.cc/release/nssm-2.24.zip" -OutFile $archive -UseBasicParsing
        Expand-Archive -LiteralPath $archive -DestinationPath $downloadDir -Force
        $downloadedNssm = Join-Path $downloadDir "nssm-2.24\win64\nssm.exe"
        if (-not (Test-Path $downloadedNssm)) { throw "The NSSM download did not contain the expected 64-bit executable." }
        New-Item -ItemType Directory -Force -Path (Split-Path $Nssm -Parent) | Out-Null
        Copy-Item -LiteralPath $downloadedNssm -Destination $Nssm -Force
    }
    if (-not (Test-Path $Nssm) -or (Get-Item $Nssm).Length -lt 100000) { throw "NSSM is missing or appears incomplete: $Nssm" }
    & $Nssm version *> $null
    if ($LASTEXITCODE -ne 0) { throw "The bundled/downloaded NSSM executable failed its version check." }
    Write-Host "NSSM: verified ($Nssm)" -ForegroundColor Green
}
function Remove-ExistingService([string]$ServiceName) {
    $existing = Get-Service -Name $ServiceName -ErrorAction SilentlyContinue
    if ($null -eq $existing) { return }
    Write-Host "Service '$ServiceName' already exists." -ForegroundColor Yellow
    $answer = Read-Host "Replace its NSSM configuration? App database and uploads will NOT be deleted (Y/N)"
    if ($answer -notmatch '^(Y|YES)$') { throw "Installation cancelled. Existing service '$ServiceName' was left unchanged." }
    & $Nssm stop $ServiceName 2>$null | Out-Null
    Start-Sleep -Seconds 2
    & $Nssm remove $ServiceName confirm
    if ($LASTEXITCODE -ne 0) { throw "Could not remove '$ServiceName'. Stop it from Services and rerun the installer." }
}

Write-Host "Cricket Auction Platform - Windows ZIP Installer" -ForegroundColor Green
Write-Host "Project folder: $ProjectRoot"
if (-not [Environment]::Is64BitOperatingSystem) { throw "This installer requires 64-bit Windows because the application service manager is the 64-bit NSSM build." }
$windowsBuild = [int](Get-CimInstance Win32_OperatingSystem).BuildNumber
if ($windowsBuild -lt 17763) { throw "Windows 10 version 1809 (build 17763) or newer is required. Found build $windowsBuild." }
if (-not (Test-Path (Join-Path $BackendDir "app\main.py"))) { throw "Backend source not found. Extract the complete GitHub ZIP and run this script from its root folder." }
if (-not (Test-Path (Join-Path $BackendDir "requirements.txt"))) { throw "backend\requirements.txt is missing from this ZIP." }
if (-not (Test-Path (Join-Path $FrontendDir "package.json"))) { throw "frontend\package.json is missing from this ZIP." }
if (-not (Test-Path (Join-Path $FrontendDir "package-lock.json"))) { throw "frontend\package-lock.json is missing; a reproducible npm ci install cannot run." }

Write-Step "Preparing the Windows package installer"
Ensure-WinGet

Write-Step "Installing and verifying system prerequisites"
Ensure-Git
$python = Ensure-Python
$nodeTools = Ensure-Node
$node = $nodeTools.Node
$npm = $nodeTools.Npm
Ensure-Nssm
Write-Host "Python launcher: $python (Python 3.12)"
Write-Host "Node.js: $(& $node --version)"
Write-Host "npm: $(& $npm --version)"
Write-Host "Git is installed for future repository maintenance. This ZIP installation uses the files in the extracted ZIP; it does not require a .git folder or run git pull." -ForegroundColor Green

Write-Step "Preparing the backend environment"
$venvDir = Join-Path $BackendDir "venv"
$venvPython = Join-Path $venvDir "Scripts\python.exe"
$venvVersion = $null
if (Test-Path $venvPython) {
    $venvVersion = (& $venvPython -c "import sys; print(f'{sys.version_info.major}.{sys.version_info.minor}')").Trim()
    if ($LASTEXITCODE -ne 0 -or $venvVersion -ne "3.12") {
        Write-Host "Recreating only the backend virtual environment to use the verified Python 3.12 runtime." -ForegroundColor Yellow
        Remove-Item -LiteralPath $venvDir -Recurse -Force
    }
}
if (-not (Test-Path $venvPython)) { Invoke-Checked $python @("-3.12", "-m", "venv", $venvDir) $BackendDir }
Invoke-Checked $venvPython @("-m", "pip", "install", "--upgrade", "pip") $BackendDir
Invoke-Checked $venvPython @("-m", "pip", "install", "-r", "requirements.txt") $BackendDir
Invoke-Checked $venvPython @("-m", "pip", "check") $BackendDir
Invoke-Checked $venvPython @("-c", "import fastapi, uvicorn, sqlalchemy, aiosqlite, alembic, PIL, boto3, openpyxl, reportlab") $BackendDir
$backendEnv = Join-Path $BackendDir ".env"
if (-not (Test-Path $backendEnv)) {
    $randomBytes = New-Object byte[] 32
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($randomBytes) } finally { $rng.Dispose() }
    $secret = -join ($randomBytes | ForEach-Object { $_.ToString("x2") })
    @(
        "ENVIRONMENT=local"
        "SECRET_KEY=$secret"
        "DATABASE_URL=sqlite+aiosqlite:///./auction.db"
        "UPLOAD_DIR=./uploads"
        "SITE_URL=http://localhost:3000"
        "CORS_ORIGINS=http://localhost:3000,http://127.0.0.1:3000"
    ) | Set-Content -Path $backendEnv -Encoding UTF8
    Write-Host "Created backend\.env with a generated local secret and SQLite database."
} else {
    Write-Host "Existing backend\.env found; leaving it unchanged." -ForegroundColor Yellow
}
New-Item -ItemType Directory -Force -Path (Join-Path $BackendDir "uploads") | Out-Null

Write-Step "Validating backend configuration and database"
Invoke-Checked $venvPython @("-c", "from app.core.config import settings; assert settings.SECRET_KEY; assert settings.DATABASE_URL; print('Backend settings: OK')") $BackendDir
$dbCheckScript = @'
import asyncio
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine
from app.core.config import settings

async def main():
    engine = create_async_engine(settings.DATABASE_URL)
    try:
        async with engine.connect() as connection:
            await connection.execute(text("SELECT 1"))
    finally:
        await engine.dispose()

asyncio.run(main())
print("Database connection: OK")
'@
Invoke-Checked $venvPython @("-c", $dbCheckScript) $BackendDir

Write-Step "Installing frontend dependencies and building the app"
$env:NEXT_PUBLIC_API_URL = "http://127.0.0.1:$BackendPort/api"
$env:NEXT_PUBLIC_WS_URL = "ws://127.0.0.1:$BackendPort/api/auction/ws"
$npm = (Get-Command npm.cmd).Source
Invoke-Checked $npm @("ci") $FrontendDir
Invoke-Checked $npm @("run", "build") $FrontendDir

Write-Step "Registering the backend and frontend as Windows services"
Remove-ExistingService $BackendService
Remove-ExistingService $FrontendService
& $Nssm install $BackendService $venvPython
if ($LASTEXITCODE -ne 0) { throw "NSSM could not install $BackendService." }
Invoke-Checked $Nssm @("set", $BackendService, "AppDirectory", $BackendDir) $ProjectRoot
Invoke-Checked $Nssm @("set", $BackendService, "AppParameters", "-m uvicorn app.main:app --host 0.0.0.0 --port $BackendPort") $ProjectRoot
Invoke-Checked $Nssm @("set", $BackendService, "Description", "Cricket Auction Platform - FastAPI Backend") $ProjectRoot
Invoke-Checked $Nssm @("set", $BackendService, "Start", "SERVICE_AUTO_START") $ProjectRoot
Invoke-Checked $Nssm @("set", $BackendService, "AppStdout", (Join-Path $BackendDir "backend.log")) $ProjectRoot
Invoke-Checked $Nssm @("set", $BackendService, "AppStderr", (Join-Path $BackendDir "backend-error.log")) $ProjectRoot
Invoke-Checked $Nssm @("set", $BackendService, "AppRotateFiles", "1") $ProjectRoot
Invoke-Checked $Nssm @("set", $BackendService, "AppRotateBytes", "10485760") $ProjectRoot
Invoke-Checked $Nssm @("set", $BackendService, "AppRestartDelay", "3000") $ProjectRoot

$nextCli = Join-Path $FrontendDir "node_modules\next\dist\bin\next"
& $Nssm install $FrontendService $node
if ($LASTEXITCODE -ne 0) { throw "NSSM could not install $FrontendService." }
Invoke-Checked $Nssm @("set", $FrontendService, "AppDirectory", $FrontendDir) $ProjectRoot
$nextParameters = '"' + $nextCli + '" start --hostname 0.0.0.0 --port ' + $FrontendPort
Invoke-Checked $Nssm @("set", $FrontendService, "AppParameters", $nextParameters) $ProjectRoot
Invoke-Checked $Nssm @("set", $FrontendService, "Description", "Cricket Auction Platform - Next.js Frontend") $ProjectRoot
Invoke-Checked $Nssm @("set", $FrontendService, "Start", "SERVICE_AUTO_START") $ProjectRoot
Invoke-Checked $Nssm @("set", $FrontendService, "AppStdout", (Join-Path $FrontendDir "frontend.log")) $ProjectRoot
Invoke-Checked $Nssm @("set", $FrontendService, "AppStderr", (Join-Path $FrontendDir "frontend-error.log")) $ProjectRoot
Invoke-Checked $Nssm @("set", $FrontendService, "AppRotateFiles", "1") $ProjectRoot
Invoke-Checked $Nssm @("set", $FrontendService, "AppRotateBytes", "10485760") $ProjectRoot
Invoke-Checked $Nssm @("set", $FrontendService, "AppRestartDelay", "3000") $ProjectRoot

Write-Step "Allowing same-subnet LAN access"
foreach ($ruleName in @("Cricket Auction LAN Frontend", "Cricket Auction LAN Backend")) {
    Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue | Remove-NetFirewallRule
}
New-NetFirewallRule -DisplayName "Cricket Auction LAN Frontend" -Direction Inbound -Action Allow -Protocol TCP -LocalPort $FrontendPort -RemoteAddress LocalSubnet -Profile Any | Out-Null
New-NetFirewallRule -DisplayName "Cricket Auction LAN Backend" -Direction Inbound -Action Allow -Protocol TCP -LocalPort $BackendPort -RemoteAddress LocalSubnet -Profile Any | Out-Null

Write-Step "Starting services"
& $Nssm start $BackendService
if ($LASTEXITCODE -ne 0) { throw "Could not start $BackendService. Check backend\backend-error.log." }
Start-Sleep -Seconds 3
& $Nssm start $FrontendService
if ($LASTEXITCODE -ne 0) { throw "Could not start $FrontendService. Check frontend\frontend-error.log." }

Write-Step "Checking local health"
$backendHealthy = $false
for ($i = 0; $i -lt 20; $i++) {
    try {
        $health = Invoke-RestMethod "http://127.0.0.1:$BackendPort/api/health" -TimeoutSec 3
        if ($health.status -eq "ok") { $backendHealthy = $true; break }
    } catch {}
    Start-Sleep -Seconds 2
}
if (-not $backendHealthy) {
    throw "Backend health check failed. Review backend\backend-error.log and backend\backend.log; installation is not complete."
} else {
    Write-Host "Backend health: OK (database: $($health.database); timer: $($health.auction_timer))" -ForegroundColor Green
}
try {
    $null = Invoke-WebRequest "http://127.0.0.1:$FrontendPort" -UseBasicParsing -TimeoutSec 10
    Write-Host "Frontend HTTP check: responded" -ForegroundColor Green
} catch {
    throw "Frontend health check failed. Review frontend\frontend-error.log and frontend\frontend.log; installation is not complete."
}
Write-Host ""
Write-Host "Installation steps completed." -ForegroundColor Green
Write-Host "Open locally: http://localhost:$FrontendPort"
Write-Host "For a second laptop, use http://<HOST-LAN-IP>:$FrontendPort (same Wi-Fi/hotspot)."
Write-Host "LAN firewall access is restricted to the local subnet."
Write-Host "Backend API health: http://localhost:$BackendPort/api/health"
Write-Host "Services: $BackendService, $FrontendService"
Write-Host "Git, Python 3.12, Node.js LTS, npm, WinGet and NSSM have all been installed/verified."
Write-Host "Back up backend\auction.db and backend\uploads."
