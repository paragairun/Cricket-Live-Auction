#requires -RunAsAdministrator
$ErrorActionPreference = "Stop"
$ProjectRoot = $PSScriptRoot
$BackendDir = Join-Path $ProjectRoot "backend"
$FrontendDir = Join-Path $ProjectRoot "frontend"
$Nssm = Join-Path $BackendDir "nssm\nssm-2.24\win64\nssm.exe"
$BackendService = "auction-backend"
$FrontendService = "auction-frontend"
$BackendPort = 8000
$FrontendPort = 3000

if (-not (Test-Path $Nssm)) { throw "Bundled NSSM not found: $Nssm" }
foreach ($service in @($BackendService, $FrontendService)) {
    if (-not (Get-Service -Name $service -ErrorAction SilentlyContinue)) {
        throw "Service '$service' was not found. Run install-windows.ps1 first."
    }
}

Write-Host "Configuring Cricket Auction for same-network projector access..." -ForegroundColor Cyan
& $Nssm stop $BackendService
& $Nssm stop $FrontendService
& $Nssm set $BackendService AppParameters "-m uvicorn app.main:app --host 0.0.0.0 --port $BackendPort"
$nextCli = Join-Path $FrontendDir "node_modules\next\dist\bin\next"
$nextParameters = '"' + $nextCli + '" start --hostname 0.0.0.0 --port ' + $FrontendPort
& $Nssm set $FrontendService AppParameters $nextParameters

foreach ($ruleName in @("Cricket Auction LAN Frontend", "Cricket Auction LAN Backend")) {
    Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue | Remove-NetFirewallRule
}
New-NetFirewallRule -DisplayName "Cricket Auction LAN Frontend" -Direction Inbound -Action Allow -Protocol TCP -LocalPort $FrontendPort -RemoteAddress LocalSubnet -Profile Any | Out-Null
New-NetFirewallRule -DisplayName "Cricket Auction LAN Backend" -Direction Inbound -Action Allow -Protocol TCP -LocalPort $BackendPort -RemoteAddress LocalSubnet -Profile Any | Out-Null

& $Nssm start $BackendService
& $Nssm start $FrontendService
Start-Sleep -Seconds 3
try {
    $health = Invoke-RestMethod "http://127.0.0.1:$BackendPort/api/health" -TimeoutSec 5
    Write-Host "Backend health: $($health.status)" -ForegroundColor Green
} catch {
    Write-Warning "Backend health check failed. Check backend\backend-error.log."
}

Write-Host ""
Write-Host "LAN access is enabled. On the projector laptop, open:" -ForegroundColor Green
Get-NetIPAddress -AddressFamily IPv4 |
    Where-Object { $_.IPAddress -notmatch '^(127\.|169\.254\.)' } |
    Select-Object InterfaceAlias, IPAddress |
    Format-Table -AutoSize
Write-Host "URL format: http://<HOST-LAN-IP>:$FrontendPort"
Write-Host "Only devices on the same local subnet are allowed through the Windows firewall."
