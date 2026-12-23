#Requires -Version 7.0
[CmdletBinding()]
param(
    [switch]$CheckOnly,
    [ValidateSet('all', 'agy', 'cursor', 'codex')]
    [string]$Target = 'all',
    [string]$AgyPluginDir = (Join-Path $HOME '.gemini\config\plugins\fast-io-lite'),
    [string]$CursorRoot = (Join-Path (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) '.cursor'),
    [string]$CodexRoot = $(if (-not [string]::IsNullOrWhiteSpace($env:CODEX_HOME)) { $env:CODEX_HOME } else { Join-Path $HOME '.codex' })
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if ($null -eq $nodeCmd) {
    [Console]::Error.WriteLine('[FAIL] node CLI not found in PATH; install Node.js to run sync.mjs.')
    exit 1
}

$scriptPath = Join-Path $PSScriptRoot 'sync.mjs'
$nodeArgs = [System.Collections.Generic.List[string]]::new()
$nodeArgs.Add($scriptPath) | Out-Null

if ($CheckOnly) {
    $nodeArgs.Add('--check-only') | Out-Null
}
$nodeArgs.Add('--target') | Out-Null
$nodeArgs.Add($Target.ToLowerInvariant()) | Out-Null

if ($PSBoundParameters.ContainsKey('AgyPluginDir')) {
    $resolvedAgy = if ([string]::IsNullOrWhiteSpace($AgyPluginDir)) {
        $AgyPluginDir
    } else {
        $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($AgyPluginDir)
    }
    $nodeArgs.Add('--agy-plugin-dir') | Out-Null
    $nodeArgs.Add($resolvedAgy) | Out-Null
}
if ($PSBoundParameters.ContainsKey('CursorRoot')) {
    $resolvedCursor = if ([string]::IsNullOrWhiteSpace($CursorRoot)) {
        $CursorRoot
    } else {
        $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($CursorRoot)
    }
    $nodeArgs.Add('--cursor-root') | Out-Null
    $nodeArgs.Add($resolvedCursor) | Out-Null
}
if ($PSBoundParameters.ContainsKey('CodexRoot')) {
    $resolvedCodex = if ([string]::IsNullOrWhiteSpace($CodexRoot)) {
        $CodexRoot
    } else {
        $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($CodexRoot)
    }
    $nodeArgs.Add('--codex-root') | Out-Null
    $nodeArgs.Add($resolvedCodex) | Out-Null
}

& $nodeCmd.Source @nodeArgs
exit $LASTEXITCODE
