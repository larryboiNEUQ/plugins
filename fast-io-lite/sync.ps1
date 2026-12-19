#Requires -Version 7.0
[CmdletBinding()]
param(
    [switch]$CheckOnly,
    [ValidateSet('all', 'agy', 'cursor', 'codex')]
    [string]$Target = 'all',
    [string]$AgyPluginDir,
    [string]$CursorRoot,
    [string]$CodexRoot
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if ($null -eq $nodeCmd) {
    [Console]::Error.WriteLine('[FAIL] node is required to run sync.mjs but was not found in PATH.')
    exit 1
}

$syncScript = Join-Path $PSScriptRoot 'sync.mjs'
$nodeArgs = [System.Collections.Generic.List[string]]::new()
$nodeArgs.Add($syncScript)

if ($CheckOnly) {
    $nodeArgs.Add('--check-only')
}

$nodeArgs.Add('--target')
$nodeArgs.Add($Target.ToLowerInvariant())

if ($PSBoundParameters.ContainsKey('AgyPluginDir')) {
    $resolvedAgyDir = if ([string]::IsNullOrWhiteSpace($AgyPluginDir)) {
        $AgyPluginDir
    } else {
        $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($AgyPluginDir)
    }
    $nodeArgs.Add('--agy-plugin-dir')
    $nodeArgs.Add($resolvedAgyDir)
}

if ($PSBoundParameters.ContainsKey('CursorRoot')) {
    $resolvedCursorRoot = if ([string]::IsNullOrWhiteSpace($CursorRoot)) {
        $CursorRoot
    } else {
        $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($CursorRoot)
    }
    $nodeArgs.Add('--cursor-root')
    $nodeArgs.Add($resolvedCursorRoot)
}

if ($PSBoundParameters.ContainsKey('CodexRoot')) {
    $resolvedCodexRoot = if ([string]::IsNullOrWhiteSpace($CodexRoot)) {
        $CodexRoot
    } else {
        $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($CodexRoot)
    }
    $nodeArgs.Add('--codex-root')
    $nodeArgs.Add($resolvedCodexRoot)
}

$hasNativePref = Test-Path Variable:PSNativeCommandUseErrorActionPreference
$prevNativePref = if ($hasNativePref) { $PSNativeCommandUseErrorActionPreference } else { $null }
try {
    if ($hasNativePref) { $PSNativeCommandUseErrorActionPreference = $false }
    & $nodeCmd.Source @nodeArgs
    $exitCode = $LASTEXITCODE
}
finally {
    if ($hasNativePref) { $PSNativeCommandUseErrorActionPreference = $prevNativePref }
}

exit $exitCode
