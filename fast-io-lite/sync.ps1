#Requires -Version 7.0
[CmdletBinding()]
param(
    [switch]$CheckOnly,
    [ValidateSet('all', 'agy', 'cursor')]
    [string]$Target = 'all',
    [string]$AgyPluginDir = (Join-Path $HOME '.gemini\config\plugins\fast-io-lite'),
    [string]$CursorRoot = (Join-Path (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) '.cursor')
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$root = $PSScriptRoot
$errors = [System.Collections.Generic.List[string]]::new()

function Add-CheckError {
    param([string]$Message)
    $script:errors.Add($Message) | Out-Null
}

function Get-Sha256Hex {
    param([string]$Path)
    return (Get-FileHash -Algorithm SHA256 -LiteralPath $Path).Hash
}

function ConvertFrom-StrictJsonObject {
    param([string]$Json)
    $doc = [System.Text.Json.JsonDocument]::Parse($Json)
    try {
        if ($doc.RootElement.ValueKind -ne [System.Text.Json.JsonValueKind]::Object) {
            throw "JSON root must be an object (got $($doc.RootElement.ValueKind))"
        }
    }
    finally {
        $doc.Dispose()
    }
    return ($Json | ConvertFrom-Json -NoEnumerate -ErrorAction Stop)
}

# 1. Required files and manifest JSON checks
$requiredFiles = @(
    'agy/plugin.json'
    'agy/rules/AGENTS.md'
    'agy/docs/dispatch.md'
    'agy/docs/worker-rules.md'
    'cursor/.cursor-plugin/plugin.json'
    'cursor/rules/fast-io-lite.mdc'
    'cursor/docs/dispatch.md'
    'cursor/docs/worker-rules.md'
    'cursor/skills/orchestrator/SKILL.md'
)

foreach ($rel in $requiredFiles) {
    $full = Join-Path $root $rel
    if (-not (Test-Path -LiteralPath $full -PathType Leaf)) {
        Add-CheckError "Missing required file: $rel"
    }
}

$manifestFiles = @(
    'agy/plugin.json'
    'cursor/.cursor-plugin/plugin.json'
)

foreach ($rel in $manifestFiles) {
    $full = Join-Path $root $rel
    if (-not (Test-Path -LiteralPath $full -PathType Leaf)) { continue }
    try {
        $raw = Get-Content -LiteralPath $full -Raw -Encoding utf8
        $null = ConvertFrom-StrictJsonObject -Json $raw
    }
    catch {
        Add-CheckError "Invalid JSON in ${rel}: $($_.Exception.Message)"
    }
}

# 2. Anti-rot regex scan
$antiRotFiles = @(
    'agy/rules/AGENTS.md'
    'agy/docs/dispatch.md'
    'agy/docs/worker-rules.md'
    'cursor/rules/fast-io-lite.mdc'
    'cursor/docs/dispatch.md'
    'cursor/docs/worker-rules.md'
    'cursor/skills/orchestrator/SKILL.md'
)

$commonPatterns = @(
    @{ Name = 'hardcoded-model-name'; Regex = '\b(neon|hydrogen|astra|sol|opus)\b' }
    @{ Name = 'hardcoded-drive-path'; Regex = 'C:\\repos' }
    @{ Name = 'external-cli-coupling'; Regex = 'cursor-cli|agy-cursor|--permission-mode' }
)

$dispatchPatterns = @(
    @{ Name = 'tool-arg-cache'; Regex = 'action:|TypeName:|run_in_background:|isolation:|readonly:|EnableMCPTools' }
)

$coreNoPstackPatterns = @(
    @{ Name = 'removed-pstack-binding'; Regex = 'poteto-mode|poteto-help|/pstack:|worker\.md|\[\u8f6e\u6b21:|\[pstack(?::|\u8c03\u7528\u6a21\u578b:)|pstack\x60?\s*\u7edf\u4e00\u5165\u53e3|\u8f6e\u6b21\u56de\u6267|\u8d77\u59cb\u9636\u6bb5|4 \u6b65\u6e05\u5355' }
)

$dispatchFiles = @(
    'agy/docs/dispatch.md'
    'cursor/docs/dispatch.md'
)

$coreNoPstackFiles = @(
    'agy/rules/AGENTS.md'
    'agy/docs/dispatch.md'
    'agy/docs/worker-rules.md'
    'cursor/rules/fast-io-lite.mdc'
    'cursor/docs/dispatch.md'
    'cursor/docs/worker-rules.md'
)

$rxOptions = [System.Text.RegularExpressions.RegexOptions]::IgnoreCase

foreach ($rel in $antiRotFiles) {
    $full = Join-Path $root $rel
    if (-not (Test-Path -LiteralPath $full -PathType Leaf)) { continue }

    $lines = [System.IO.File]::ReadAllLines($full, [System.Text.Encoding]::UTF8)
    $patterns = @($commonPatterns)
    if ($rel -in $dispatchFiles) {
        $patterns += $dispatchPatterns
    }
    if ($rel -in $coreNoPstackFiles) {
        $patterns += $coreNoPstackPatterns
    }

    for ($i = 0; $i -lt $lines.Length; $i++) {
        $line = $lines[$i]
        foreach ($pat in $patterns) {
            $m = [System.Text.RegularExpressions.Regex]::Match($line, $pat.Regex, $rxOptions)
            if ($m.Success) {
                Add-CheckError "Anti-rot violation [$($pat.Name)] in ${rel}:$($i + 1) -> '$($m.Value)'"
            }
        }
    }
}

# 2b. Contract marker scan
$contractMarkers = @(
    @{ Name = 'repo-root-slot';   Regex = '\u4ed3\u5e93\u6839\u4e0e\u53ef\u5199\u8fb9\u754c\uff1a'; Files = $dispatchFiles; Fix = 'restore the repo-root field in the Block 2 brief template' }
    @{ Name = 'what-only-brief';  Regex = '\u53ea\u5199 What'; Files = $dispatchFiles; Fix = 'restore the What-only rule above the Block 2 brief template' }
    @{ Name = 'repo-anchor';      Regex = '\u4ed3\u5e93\u6839'; Files = @('agy/rules/AGENTS.md', 'cursor/rules/fast-io-lite.mdc', 'agy/docs/worker-rules.md', 'cursor/docs/worker-rules.md'); Fix = 'restore the repo-root anchor clause (section 0 Project Agent bullet / worker rule 1)' }
    @{ Name = 'repo-anchor-rule'; Regex = '\*\*Repo anchor\*\*:[^\r\n]*target repo root'; Files = @('cursor/skills/orchestrator/SKILL.md'); Fix = 'restore the Repo anchor bullet under Precedence and scope' }
    @{ Name = 'brief-contract';   Regex = '\*\*Worker brief contract\*\*:[^\r\n]*What-only[^\r\n]*target repo root[^\r\n]*start phase'; Files = @('cursor/skills/orchestrator/SKILL.md'); Fix = 'restore What-only, target repo root, and start phase in Worker brief contract' }
)

foreach ($c in $contractMarkers) {
    foreach ($rel in $c.Files) {
        $full = Join-Path $root $rel
        if (-not (Test-Path -LiteralPath $full -PathType Leaf)) { continue }
        $text = [System.IO.File]::ReadAllText($full, [System.Text.Encoding]::UTF8)
        if (-not [System.Text.RegularExpressions.Regex]::IsMatch($text, $c.Regex)) {
            Add-CheckError "Contract marker missing [$($c.Name)] in ${rel}: $($c.Fix)."
        }
    }
}

# 3. AGY plugin validation (when Target includes agy and agy CLI is available)
if ($Target -in @('all', 'agy')) {
    $agySrcDir = Join-Path $root 'agy'
    $agyCmd = Get-Command agy -ErrorAction SilentlyContinue
    if ($null -ne $agyCmd -and (Test-Path -LiteralPath $agySrcDir -PathType Container)) {
        $hasNativePref = Test-Path Variable:PSNativeCommandUseErrorActionPreference
        $prevNativePref = if ($hasNativePref) { $PSNativeCommandUseErrorActionPreference } else { $null }
        try {
            if ($hasNativePref) { $PSNativeCommandUseErrorActionPreference = $false }
            $rawOut = & $agyCmd.Source plugin validate $agySrcDir --strict --json 2>&1
            $validateExit = $LASTEXITCODE
        }
        finally {
            if ($hasNativePref) { $PSNativeCommandUseErrorActionPreference = $prevNativePref }
        }

        $stdoutLines = @($rawOut | Where-Object { $_ -isnot [System.Management.Automation.ErrorRecord] })
        $stderrLines = @($rawOut | Where-Object { $_ -is [System.Management.Automation.ErrorRecord] } | ForEach-Object { $_.ToString() })
        $jsonText = ($stdoutLines -join "`n").Trim()

        if ($validateExit -ne 0) {
            $detail = if ($stderrLines.Count -gt 0) { $stderrLines -join ' | ' } else { $jsonText }
            Add-CheckError "agy plugin validate exited with code ${validateExit}: $detail"
        }

        if ([string]::IsNullOrWhiteSpace($jsonText)) {
            if ($validateExit -eq 0) {
                Add-CheckError 'agy plugin validate returned empty JSON output'
            }
        }
        else {
            try {
                $valObj = ConvertFrom-StrictJsonObject -Json $jsonText
                if ($null -eq $valObj.PSObject.Properties['findings'] -or $valObj.findings -isnot [System.Array]) {
                    Add-CheckError "agy plugin validate JSON missing required array property 'findings'"
                }
                else {
                    foreach ($f in $valObj.findings) {
                        if ($null -eq $f -or $null -eq $f.PSObject.Properties['severity']) {
                            Add-CheckError 'agy plugin validate finding missing severity field'
                            continue
                        }
                        $sev = [string]$f.severity
                        if ($sev -ieq 'error' -or $sev -ieq 'warning') {
                            $fFile = if ($null -ne $f.PSObject.Properties['file']) { [string]$f.file } else { '<unknown>' }
                            $fMsg = if ($null -ne $f.PSObject.Properties['message']) { [string]$f.message } else { '<no message>' }
                            Add-CheckError "agy plugin validate [$sev] ${fFile}: $fMsg"
                        }
                    }
                }
            }
            catch {
                Add-CheckError "Failed to parse agy plugin validate JSON: $($_.Exception.Message)"
            }
        }
    }
    elseif ($null -eq $agyCmd) {
        Write-Output '[info] agy CLI not found; skipped agy plugin validate.'
    }
}

if ($errors.Count -gt 0) {
    foreach ($e in $errors) {
        [Console]::Error.WriteLine("[FAIL] $e")
    }
    exit 1
}

if ($CheckOnly) {
    Write-Output "[OK] All checks passed (CheckOnly, Target=$Target)."
    exit 0
}

# 4. Atomic sync
$syncPairs = [System.Collections.Generic.List[hashtable]]::new()

if ($Target -in @('all', 'agy')) {
    if ([string]::IsNullOrWhiteSpace($AgyPluginDir)) {
        [Console]::Error.WriteLine('[FAIL] AgyPluginDir cannot be empty.')
        exit 1
    }
    $resolvedAgyDir = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($AgyPluginDir)
    $agyMap = @(
        @{ Rel = 'agy/plugin.json'; DstRel = 'plugin.json' }
        @{ Rel = 'agy/rules/AGENTS.md'; DstRel = 'rules/AGENTS.md' }
        @{ Rel = 'agy/docs/dispatch.md'; DstRel = 'docs/dispatch.md' }
        @{ Rel = 'agy/docs/worker-rules.md'; DstRel = 'docs/worker-rules.md' }
    )
    foreach ($m in $agyMap) {
        $syncPairs.Add(@{
            Rel = $m.Rel
            Src = (Join-Path $root $m.Rel)
            Dst = (Join-Path $resolvedAgyDir $m.DstRel)
        }) | Out-Null
    }
}

if ($Target -in @('all', 'cursor')) {
    if ([string]::IsNullOrWhiteSpace($CursorRoot)) {
        [Console]::Error.WriteLine('[FAIL] CursorRoot cannot be empty.')
        exit 1
    }
    $resolvedCursorRoot = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($CursorRoot)
    $cursorMap = @(
        @{ Rel = 'cursor/rules/fast-io-lite.mdc'; DstRel = 'rules/fast-io-lite.mdc' }
        @{ Rel = 'cursor/docs/dispatch.md'; DstRel = 'fast-io-lite/dispatch.md' }
        @{ Rel = 'cursor/docs/worker-rules.md'; DstRel = 'fast-io-lite/worker-rules.md' }
        @{ Rel = 'cursor/skills/orchestrator/SKILL.md'; DstRel = 'skills/orchestrator/SKILL.md' }
    )
    foreach ($m in $cursorMap) {
        $syncPairs.Add(@{
            Rel = $m.Rel
            Src = (Join-Path $root $m.Rel)
            Dst = (Join-Path $resolvedCursorRoot $m.DstRel)
        }) | Out-Null
    }
}

foreach ($pair in $syncPairs) {
    $src = $pair.Src
    $dst = $pair.Dst
    $dstDir = Split-Path -Parent $dst
    [System.IO.Directory]::CreateDirectory($dstDir) | Out-Null

    $srcHash = Get-Sha256Hex -Path $src
    $tmp = "$dst.tmp.$PID"

    try {
        [System.IO.File]::Copy($src, $tmp, $true)
        $tmpHash = Get-Sha256Hex -Path $tmp
        if ($tmpHash -ne $srcHash) {
            throw "Staged SHA256 mismatch for $($pair.Rel): src=$srcHash tmp=$tmpHash"
        }
        [System.IO.File]::Move($tmp, $dst, $true)
    }
    catch {
        if (Test-Path -LiteralPath $tmp) {
            Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue
        }
        [Console]::Error.WriteLine("[FAIL] Sync failed for $($pair.Rel) -> ${dst}: $($_.Exception.Message)")
        exit 1
    }
}

# 5. Post-sync full SHA256 verification
foreach ($pair in $syncPairs) {
    $srcHash = Get-Sha256Hex -Path $pair.Src
    if (-not (Test-Path -LiteralPath $pair.Dst -PathType Leaf)) {
        [Console]::Error.WriteLine("[FAIL] Target file missing after sync: $($pair.Dst)")
        exit 1
    }
    $dstHash = Get-Sha256Hex -Path $pair.Dst
    if ($dstHash -ne $srcHash) {
        [Console]::Error.WriteLine("[FAIL] Post-sync SHA256 mismatch for $($pair.Dst): src=$srcHash dst=$dstHash")
        exit 1
    }
    Write-Output "[SYNC] $($pair.Rel) -> $($pair.Dst) (SHA256=$($dstHash.Substring(0, 12)))"
}

Write-Output "[OK] Synced $($syncPairs.Count) file(s) cleanly (Target=$Target)."
exit 0
