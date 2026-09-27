param(
  [switch]$RequireCardPool
)

$ErrorActionPreference = "Stop"
$repoRoot = [IO.Path]::GetFullPath((Split-Path -Parent $PSScriptRoot))
if (-not (Test-Path -LiteralPath (Join-Path $repoRoot ".git"))) { throw "V2 门禁只能在 Hero-Rush 仓库执行。" }
Set-Location -LiteralPath $repoRoot

function Invoke-GateStep([string]$name, [scriptblock]$command) {
  Write-Host "[V2 gate] $name" -ForegroundColor Cyan
  & $command
  if ($LASTEXITCODE -ne 0) { throw "V2 门禁失败：$name" }
}

if ($RequireCardPool) {
  Invoke-GateStep "Unified Release verification" { npm run verify:release }
} else {
  Invoke-GateStep "Unified Batch verification" { npm run verify:batch }
  Invoke-GateStep "Production build" { npm run build }
  Invoke-GateStep "Storage budget" { pwsh -NoProfile -ExecutionPolicy Bypass -File scripts/audit_storage.ps1 -Strict -AllowBuildOutput }
}
if ($RequireCardPool) {
  Write-Host "V2 production release gate passed." -ForegroundColor Green
} else {
  Write-Host "V2 framework gate passed; production card-pool release was not authorized by this gate." -ForegroundColor Green
}
