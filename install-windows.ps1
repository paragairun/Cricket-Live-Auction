#requires -RunAsAdministrator
[CmdletBinding()]
param([switch]$SkipDependencyInstall)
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
function Ensure-Command([string]$Name, [string]$InstallId, [string]$FriendlyName) {
    if (Get-Command $Name -ErrorAction SilentlyContinue) { return }
    if (-not $SkipDependencyInstall -and (Get-Command winget.exe -ErrorAction SilentlyContinue)) {
        Write-Step "Installing $FriendlyName using Windows Package Manager"
        & winget install --id $InstallId --exact --accept-package-agreements --accept-source-agreements
        if ($LASTEXITCODE -ne 0) { throw "Could not install $FriendlyName. Install it manually and rerun this script." }
        Refresh-Path
    }
    if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
        throw "$FriendlyName is required but was not found. Install it, reopen PowerShell, and rerun this script."
    }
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

Write-Step "Updating the project from GitHub"
$gitCommand = Get-Command git.exe -ErrorAction SilentlyContinue
if ($null -eq $gitCommand) { throw "Git for Windows is required to update the project. Install Git, reopen PowerShell, and rerun this installer." }
$git = $gitCommand.Source
if (-not (Test-Path (Join-Path $ProjectRoot ".git"))) { throw "This folder is not a Git checkout. Clone the project from GitHub, then run the installer from the repository root." }
$insideWorkTree = (& $git -C $ProjectRoot rev-parse --is-inside-work-tree 2>$null).Trim()
if ($LASTEXITCODE -ne 0 -or $insideWorkTree -ne "true") { throw "Could not verify the Git working tree at $ProjectRoot." }
$currentBranch = (& $git -C $ProjectRoot branch --show-current 2>$null).Trim()
if ($LASTEXITCODE -ne 0 -or $currentBranch -ne "main") { throw "The installer updates only the main branch. Check out main and rerun; current branch: '$currentBranch'." }
$originUrl = (& $git -C $ProjectRoot remote get-url origin 2>$null).Trim()
if ($LASTEXITCODE -ne 0 -or -not ($originUrl -eq "https://github.com/paragairun/Cricket-Live-Auction" -or $originUrl -eq "https://github.com/paragairun/Cricket-Live-Auction.git" -or $originUrl -eq "git@github.com:paragairun/Cricket-Live-Auction" -or $originUrl -eq "git@github.com:paragairun/Cricket-Live-Auction.git")) {
    throw "The origin remote does not point to paragairun/Cricket-Live-Auction. No update was attempted."
}
$workingTree = @(& $git -C $ProjectRoot status --porcelain)
if ($LASTEXITCODE -ne 0) { throw "Could not check the Git working tree." }
if ($workingTree.Count -gt 0) { throw "Your project folder has uncommitted changes. Commit or safely back them up before running the installer; no files were changed by Git." }
Write-Host "Fetching and fast-forwarding main from origin. Local changes will never be overwritten."
$previousGitPrompt = $env:GIT_TERMINAL_PROMPT
try {
    $env:GIT_TERMINAL_PROMPT = "0"
    Invoke-Checked $git @("-C", $ProjectRoot, "pull", "--ff-only", "origin", "main") $ProjectRoot
} finally {
    $env:GIT_TERMINAL_PROMPT = $previousGitPrompt
}
Write-Host "Project code is up to date with origin/main." -ForegroundColor Green

if (-not (Test-Path (Join-Path $BackendDir "app\main.py"))) { throw "Backend source not found. Run this script from the project root." }
if (-not (Test-Path (Join-Path $FrontendDir "package.json"))) { throw "Frontend source not found." }
if (-not (Test-Path $Nssm)) { throw "Bundled NSSM executable not found: $Nssm" }

Write-Step "Checking Windows prerequisites"
Ensure-Command "python.exe" "Python.Python.3.12" "Python 3.12"
Ensure-Command "node.exe" "OpenJS.NodeJS.LTS" "Node.js LTS"
Ensure-Command "npm.cmd" "OpenJS.NodeJS.LTS" "npm"
$python = (Get-Command python.exe).Source
$node = (Get-Command node.exe).Source
Write-Host "Python: $(& $python --version)"
Write-Host "Node: $(& $node --version)"
$pythonMajorMinor = (& $python -c "import sys; print(f'{sys.version_info.major}.{sys.version_info.minor}')").Trim()
if ([version]$pythonMajorMinor -lt [version]"3.10") { throw "Python 3.10 or newer is required. Found $pythonMajorMinor." }
$nodeMajor = [int]((& $node -p "process.versions.node.split('.')[0]").Trim())
if ($nodeMajor -lt 18) { throw "Node.js 18 or newer is required." }

Write-Step "Preparing the backend environment"
$venvPython = Join-Path $BackendDir "venv\Scripts\python.exe"
if (-not (Test-Path $venvPython)) { Invoke-Checked $python @("-m", "venv", (Join-Path $BackendDir "venv")) $BackendDir }
Invoke-Checked $venvPython @("-m", "pip", "install", "--upgrade", "pip") $BackendDir
Invoke-Checked $venvPython @("-m", "pip", "install", "-r", "requirements.txt") $BackendDir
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
    Write-Warning "Backend health did not report OK. Review backend\backend-error.log and backend\backend.log."
} else {
    Write-Host "Backend health: OK (database: $($health.database); timer: $($health.auction_timer))" -ForegroundColor Green
}
try {
    $null = Invoke-WebRequest "http://127.0.0.1:$FrontendPort" -UseBasicParsing -TimeoutSec 10
    Write-Host "Frontend HTTP check: responded" -ForegroundColor Green
} catch {
    Write-Warning "Frontend did not respond yet. Review frontend\frontend-error.log and frontend\frontend.log."
}
Write-Host ""
Write-Host "Installation steps completed." -ForegroundColor Green
Write-Host "Open locally: http://localhost:$FrontendPort"
Write-Host "For a second laptop, use http://<HOST-LAN-IP>:$FrontendPort (same Wi-Fi/hotspot)."
Write-Host "LAN firewall access is restricted to the local subnet."
Write-Host "Backend API health: http://localhost:$BackendPort/api/health"
Write-Host "Services: $BackendService, $FrontendService"
Write-Host "NSSM is bundled with this project; no separate NSSM download is required."
Write-Host "Back up backend\auction.db and backend\uploads."
) {
    throw "The origin remote does not point to paragairun/Cricket-Live-Auction. No update was attempted."
}
$workingTree = @(& $git -C $ProjectRoot status --porcelain)
if ($LASTEXITCODE -ne 0) { throw "Could not check the Git working tree." }
if ($workingTree.Count -gt 0) { throw "Your project folder has uncommitted changes. Commit or safely back them up before running the installer; no files were changed by Git." }
Write-Host "Fetching and fast-forwarding main from origin. Local changes will never be overwritten."
$previousGitPrompt = $env:GIT_TERMINAL_PROMPT
try {
    $env:GIT_TERMINAL_PROMPT = "0"
    Invoke-Checked $git @("-C", $ProjectRoot, "pull", "--ff-only", "origin", "main") $ProjectRoot
} finally {
    $env:GIT_TERMINAL_PROMPT = $previousGitPrompt
}
Write-Host "Project code is up to date with origin/main." -ForegroundColor Green

Write-Host "Cricket Auction Platform - Windows Installer" -ForegroundColor Green
Write-Host "Project folder: $ProjectRoot"
if (-not (Test-Path (Join-Path $BackendDir "app\main.py"))) { throw "Backend source not found. Run this script from the project root." }
if (-not (Test-Path (Join-Path $FrontendDir "package.json"))) { throw "Frontend source not found." }
if (-not (Test-Path $Nssm)) { throw "Bundled NSSM executable not found: $Nssm" }

Write-Step "Checking Windows prerequisites"
Ensure-Command "python.exe" "Python.Python.3.12" "Python 3.12"
Ensure-Command "node.exe" "OpenJS.NodeJS.LTS" "Node.js LTS"
Ensure-Command "npm.cmd" "OpenJS.NodeJS.LTS" "npm"
$python = (Get-Command python.exe).Source
$node = (Get-Command node.exe).Source
Write-Host "Python: $(& $python --version)"
Write-Host "Node: $(& $node --version)"
$pythonMajorMinor = (& $python -c "import sys; print(f'{sys.version_info.major}.{sys.version_info.minor}')").Trim()
if ([version]$pythonMajorMinor -lt [version]"3.10") { throw "Python 3.10 or newer is required. Found $pythonMajorMinor." }
$nodeMajor = [int]((& $node -p "process.versions.node.split('.')[0]").Trim())
if ($nodeMajor -lt 18) { throw "Node.js 18 or newer is required." }

Write-Step "Preparing the backend environment"
$venvPython = Join-Path $BackendDir "venv\Scripts\python.exe"
if (-not (Test-Path $venvPython)) { Invoke-Checked $python @("-m", "venv", (Join-Path $BackendDir "venv")) $BackendDir }
Invoke-Checked $venvPython @("-m", "pip", "install", "--upgrade", "pip") $BackendDir
Invoke-Checked $venvPython @("-m", "pip", "install", "-r", "requirements.txt") $BackendDir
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
    Write-Warning "Backend health did not report OK. Review backend\backend-error.log and backend\backend.log."
} else {
    Write-Host "Backend health: OK (database: $($health.database); timer: $($health.auction_timer))" -ForegroundColor Green
}
try {
    $null = Invoke-WebRequest "http://127.0.0.1:$FrontendPort" -UseBasicParsing -TimeoutSec 10
    Write-Host "Frontend HTTP check: responded" -ForegroundColor Green
} catch {
    Write-Warning "Frontend did not respond yet. Review frontend\frontend-error.log and frontend\frontend.log."
}
Write-Host ""
Write-Host "Installation steps completed." -ForegroundColor Green
Write-Host "Open locally: http://localhost:$FrontendPort"
Write-Host "For a second laptop, use http://<HOST-LAN-IP>:$FrontendPort (same Wi-Fi/hotspot)."
Write-Host "LAN firewall access is restricted to the local subnet."
Write-Host "Backend API health: http://localhost:$BackendPort/api/health"
Write-Host "Services: $BackendService, $FrontendService"
Write-Host "NSSM is bundled with this project; no separate NSSM download is required."
Write-Host "Back up backend\auction.db and backend\uploads."
