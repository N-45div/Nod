# Runs the official Even Hub simulator (Linux build) inside WSL and points it at the
# glasses dev server running on Windows.
#
# Why: on Windows machines with Smart App Control on, the Windows build of the simulator
# (an unsigned exe) is blocked. The Linux build runs in WSL with its GUI shown through WSLg,
# and no Windows security setting has to change.
#
# Usage (from the repo root, with `npm run dev` running in glasses/):
#   powershell -File scripts\sim-wsl.ps1                 # Vite on 5173
#   powershell -File scripts\sim-wsl.ps1 -Port 5174      # if Vite picked another port
#   powershell -File scripts\sim-wsl.ps1 -Query glyphs   # open with ?glyphs (font check)
#
# Automation API: http://127.0.0.1:<AutomationPort>/api (screenshots, input, console).

param(
  [int]$Port = 5173,
  [string]$Query = '',
  [int]$AutomationPort = 9898,
  [string]$Distro = 'Ubuntu-24.04',
  [string]$Version = '0.9.5'
)

$ErrorActionPreference = 'Stop'

function Invoke-Wsl([string[]]$WslArgs) {
  & wsl.exe -d $Distro -- @WslArgs
}

# 1. Install the Linux simulator into WSL once (per version).
$simDir = ".local/share/evenhub-sim/$Version"
$simBin = "$simDir/evenhub-simulator"
Invoke-Wsl @('bash', '-c', "test -x ~/$simBin") | Out-Null
if ($LASTEXITCODE -ne 0) {
  Write-Host "Installing @evenrealities/sim-linux-x64@$Version into WSL ($Distro)..."
  $tmp = Join-Path ([System.IO.Path]::GetTempPath()) "evenhub-sim-$Version"
  New-Item -ItemType Directory -Force $tmp | Out-Null
  Push-Location $tmp
  try {
    & npm pack "@evenrealities/sim-linux-x64@$Version" | Out-Null
    & tar -xzf "evenrealities-sim-linux-x64-$Version.tgz"
  } finally {
    Pop-Location
  }
  $winBin = Join-Path $tmp 'package\bin\evenhub-simulator'
  $wslSrc = (Invoke-Wsl @('wslpath', '-a', $winBin)).Trim()
  Invoke-Wsl @('bash', '-c', "mkdir -p ~/$simDir && cp '$wslSrc' ~/$simBin && chmod +x ~/$simBin")
  if ($LASTEXITCODE -ne 0) { throw 'Could not install the simulator into WSL.' }
}

# 2. WSL reaches Windows through the default gateway address (NAT networking).
$route = (Invoke-Wsl @('ip', 'route', 'show', 'default')) -join ' '
if ($route -notmatch 'via\s+(\d+\.\d+\.\d+\.\d+)') { throw "Could not find the Windows host address from WSL: $route" }
$hostIp = $Matches[1]

$url = "http://${hostIp}:$Port/"
if ($Query) { $url += "?$Query" }
Write-Host "Simulator -> $url  (automation on port $AutomationPort)"

# 3. Stop an older simulator so the automation port is free, then start.
Invoke-Wsl @('pkill', '-f', 'evenhub-simulator') 2>$null | Out-Null
Invoke-Wsl @('bash', '-c', "~/$simBin '$url' --automation-port $AutomationPort")
