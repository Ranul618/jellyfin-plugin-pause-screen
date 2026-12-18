# Builds the plugin and installs it into a native Windows Jellyfin.
# Needs the .NET 10 SDK:  winget install Microsoft.DotNet.SDK.10
# Run from PowerShell opened as Administrator.
param(
    [string]$Version,                          # server version; detected from -Url if omitted
    [string]$Url = "http://localhost:8096",
    [string]$DataDir                           # Jellyfin data folder; detected if omitted
)
$ErrorActionPreference = "Stop"

$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) { throw "Open PowerShell with 'Run as administrator' and run this again." }
if (-not (Get-Command dotnet -ErrorAction SilentlyContinue)) {
    throw ".NET SDK not found. Run 'winget install Microsoft.DotNet.SDK.10', then open a new PowerShell window."
}

# Find the data folder before building, so problems show up early.
if (-not $DataDir) {
    $candidates = @()
    foreach ($key in "HKLM:\SOFTWARE\Jellyfin\Server", "HKLM:\SOFTWARE\WOW6432Node\Jellyfin\Server") {
        $value = (Get-ItemProperty $key -ErrorAction SilentlyContinue).DataFolder
        if ($value) { $candidates += [Environment]::ExpandEnvironmentVariables($value) }
    }
    $candidates += "$env:ProgramData\Jellyfin\Server", "$env:LOCALAPPDATA\jellyfin"
    $DataDir = $candidates | Where-Object { Test-Path (Join-Path $_ "plugins") } | Select-Object -First 1
}
if (-not $DataDir -or -not (Test-Path $DataDir)) {
    throw "Jellyfin data folder not found. Add -DataDir 'C:\path\to\data' (the folder that contains 'plugins')."
}

if (-not $Version) { $Version = (Invoke-RestMethod "$Url/System/Info/Public").Version }
Write-Host "Building for Jellyfin $Version, data folder $DataDir"

dotnet build "$PSScriptRoot\Jellyfin.Plugin.PauseScreen.csproj" -c Release -o "$PSScriptRoot\dist" "-p:JellyfinVersion=$Version" --source https://api.nuget.org/v3/index.json
if ($LASTEXITCODE -ne 0) { throw "Build failed. Copy the errors above and send them back." }

# Jellyfin must be stopped while the DLL is replaced.
$service = Get-Service -Name JellyfinServer -ErrorAction SilentlyContinue
$wasRunning = $service -and $service.Status -eq "Running"

# Jellyfin must be able to write meta.json in the plugin folder, so note which account runs it.
$account = $null
if ($service) { $account = (Get-CimInstance Win32_Service -Filter "Name='JellyfinServer'").StartName }
if (-not $wasRunning) {
    $running = Get-CimInstance Win32_Process -Filter "Name='jellyfin.exe'" | Select-Object -First 1
    if ($running) {
        $owner = Invoke-CimMethod -InputObject $running -MethodName GetOwner
        if ($owner.User) { $account = "$($owner.Domain)\$($owner.User)" }
    }
}
if (-not $account) { $account = "$env:USERDOMAIN\$env:USERNAME" }
if ($account -match "NetworkService|Network Service") { $account = "*S-1-5-20" }
elseif ($account -match "LocalService|Local Service") { $account = "*S-1-5-19" }
elseif ($account -eq "LocalSystem") { $account = "*S-1-5-18" }
$account = $account -replace "^\.\\", "$env:COMPUTERNAME\"

if ($wasRunning) { Stop-Service JellyfinServer }
$process = Get-Process -Name jellyfin -ErrorAction SilentlyContinue
if ($process) { $process | Stop-Process -Force; $process | Wait-Process -ErrorAction SilentlyContinue }

$target = Join-Path $DataDir "plugins\PauseScreen"
New-Item -ItemType Directory -Force $target | Out-Null
Copy-Item "$PSScriptRoot\dist\Jellyfin.Plugin.PauseScreen.dll", "$PSScriptRoot\meta.json", "$PSScriptRoot\images\logo.png" $target -Force
icacls $target /grant "${account}:(OI)(CI)M" | Out-Null
if ($LASTEXITCODE -ne 0) {
    Remove-Item $target -Recurse -Force
    throw "Could not give '$account' access to the plugin folder. The plugin was removed again; start Jellyfin as usual."
}

if ($wasRunning) {
    Start-Service JellyfinServer
    Write-Host "Installed and Jellyfin restarted. Press Ctrl+F5 in the browser."
} else {
    Write-Host "Installed. Start Jellyfin again (tray icon or Start menu), then press Ctrl+F5 in the browser."
}
