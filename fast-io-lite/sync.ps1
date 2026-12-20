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

function Get-BytesSha256Hex {
    param([byte[]]$Bytes)
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try {
        $hashBytes = $sha.ComputeHash($Bytes)
        return [System.BitConverter]::ToString($hashBytes).Replace('-', '')
    }
    finally {
        $sha.Dispose()
    }
}

$agentsStartMarker = '<!-- fast-io-lite:start -->'
$agentsEndMarker = '<!-- fast-io-lite:end -->'

function Merge-MarkedBlock {
    param(
        [string]$SourceText,
        [string]$ExistingText,
        [bool]$TargetExists,
        [string]$StartMarker,
        [string]$EndMarker,
        [string]$TargetLabel
    )

    if ($SourceText.Contains($StartMarker) -or $SourceText.Contains($EndMarker)) {
        throw "Source content for ${TargetLabel} must not contain sync markers."
    }

    $nl = if ($TargetExists -and $ExistingText.Contains("`r`n")) { "`r`n" } else { "`n" }
    $normalizedSource = ($SourceText -replace "`r`n", "`n").TrimEnd("`n")
    if ($nl -eq "`r`n") {
        $normalizedSource = $normalizedSource -replace "`n", "`r`n"
    }
    $block = "$StartMarker$nl$normalizedSource$nl$EndMarker"

    if (-not $TargetExists) {
        return "$block$nl"
    }

    $startMatches = [System.Text.RegularExpressions.Regex]::Matches($ExistingText, [System.Text.RegularExpressions.Regex]::Escape($StartMarker))
    $endMatches = [System.Text.RegularExpressions.Regex]::Matches($ExistingText, [System.Text.RegularExpressions.Regex]::Escape($EndMarker))

    if ($startMatches.Count -eq 0 -and $endMatches.Count -eq 0) {
        if ($ExistingText.Length -eq 0) {
            return "$block$nl"
        }
        $sep = if ($ExistingText.EndsWith("`r`n`r`n") -or $ExistingText.EndsWith("`n`n")) {
            ''
        }
        elseif ($ExistingText.EndsWith("`r`n") -or $ExistingText.EndsWith("`n")) {
            $nl
        }
        else {
            "$nl$nl"
        }
        return "$ExistingText$sep$block$nl"
    }

    if ($startMatches.Count -ne 1 -or $endMatches.Count -ne 1) {
        throw "Corrupted fast-io-lite markers in ${TargetLabel}: found $($startMatches.Count) start marker(s) and $($endMatches.Count) end marker(s)."
    }

    $startIdx = $startMatches[0].Index
    $endIdx = $endMatches[0].Index
    if ($startIdx -ge $endIdx) {
        throw "Reversed fast-io-lite markers in ${TargetLabel}: start marker appears at index $startIdx after end marker at index $endIdx."
    }

    $afterEndIdx = $endIdx + $endMatches[0].Length
    return $ExistingText.Substring(0, $startIdx) + $block + $ExistingText.Substring($afterEndIdx)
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
    'codex/rules/AGENTS.md'
    'codex/docs/dispatch.md'
    'codex/docs/worker-rules.md'
    'codex/skills/orchestrator/SKILL.md'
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
    'codex/rules/AGENTS.md'
    'codex/docs/dispatch.md'
    'codex/docs/worker-rules.md'
    'codex/skills/orchestrator/SKILL.md'
)

$commonPatterns = @(
    @{ Name = 'hardcoded-model-name'; Regex = '\b(neon|hydrogen|terra|astra|sol|opus)\b' }
    @{ Name = 'hardcoded-drive-path'; Regex = 'C:\\repos' }
    @{ Name = 'external-cli-coupling'; Regex = 'cursor-cli|agy-cursor|--permission-mode' }
    @{ Name = 'anthropic-shorthand'; Regex = 'A\s*\u793e' }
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
    'codex/docs/dispatch.md'
)

$workerRulesFiles = @(
    'agy/docs/worker-rules.md'
    'cursor/docs/worker-rules.md'
    'codex/docs/worker-rules.md'
)

$coreNoPstackFiles = @(
    'agy/rules/AGENTS.md'
    'agy/docs/dispatch.md'
    'agy/docs/worker-rules.md'
    'cursor/rules/fast-io-lite.mdc'
    'cursor/docs/dispatch.md'
    'cursor/docs/worker-rules.md'
    'codex/rules/AGENTS.md'
    'codex/docs/dispatch.md'
    'codex/docs/worker-rules.md'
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
    @{ Name = 'repo-anchor';      Regex = '\u4ed3\u5e93\u6839'; Files = @('agy/rules/AGENTS.md', 'cursor/rules/fast-io-lite.mdc', 'codex/rules/AGENTS.md', 'agy/docs/worker-rules.md', 'cursor/docs/worker-rules.md', 'codex/docs/worker-rules.md'); Fix = 'restore the repo-root anchor clause (section 0 Project Agent bullet / worker rule 1)' }
    @{ Name = 'repo-anchor-rule'; Regex = '\*\*Repo anchor\*\*:[^\r\n]*target repo root'; Files = @('cursor/skills/orchestrator/SKILL.md', 'codex/skills/orchestrator/SKILL.md'); Fix = 'restore the Repo anchor bullet under Precedence and scope' }
    @{ Name = 'brief-contract';   Regex = '\*\*Worker brief contract\*\*:[^\r\n]*What-only[^\r\n]*target repo root[^\r\n]*start phase'; Files = @('cursor/skills/orchestrator/SKILL.md', 'codex/skills/orchestrator/SKILL.md'); Fix = 'restore What-only, target repo root, and start phase in Worker brief contract' }
    @{ Name = 'review-adjudication-worker';       Regex = 'interrogate reviewers[^\r\n]*OpenAI[^\r\n]*Anthropic[^\r\n]*(?:\u7ec8\u88c1|\u6700\u7ec8\u88c1\u51b3)'; Files = $workerRulesFiles; Fix = 'restore the sequential OpenAI -> Anthropic review adjudication guidance in worker-rules.md' }
    @{ Name = 'review-adjudication-dispatch';     Regex = 'OpenAI[^\r\n]*Anthropic[^\r\n]*(?:\u7ec8\u88c1|\u6700\u7ec8\u88c1\u51b3)'; Files = $dispatchFiles; Fix = 'restore the OpenAI -> Anthropic review adjudication guidance in dispatch.md' }
    @{ Name = 'review-adjudication-orchestrator'; Regex = '### Phase 4[^\r\n]*interrogate reviewers[^\r\n]*[\s\S]*OpenAI[\s\S]*Anthropic[^\r\n]*final adjudication'; Files = @('cursor/skills/orchestrator/SKILL.md', 'codex/skills/orchestrator/SKILL.md'); Fix = 'restore the sequential OpenAI -> Anthropic final adjudication guidance in Phase 4' }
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

$codexAgentsSrcCheck = Join-Path $root 'codex/rules/AGENTS.md'
if (Test-Path -LiteralPath $codexAgentsSrcCheck -PathType Leaf) {
    $codexAgentsRaw = [System.IO.File]::ReadAllText($codexAgentsSrcCheck, [System.Text.Encoding]::UTF8)
    if ($codexAgentsRaw.Contains($agentsStartMarker) -or $codexAgentsRaw.Contains($agentsEndMarker)) {
        Add-CheckError "Source codex/rules/AGENTS.md must not contain fast-io-lite sync markers."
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
$utf8NoBom = [System.Text.UTF8Encoding]::new($false)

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
            Mode = 'copy'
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
            Mode = 'copy'
            Rel = $m.Rel
            Src = (Join-Path $root $m.Rel)
            Dst = (Join-Path $resolvedCursorRoot $m.DstRel)
        }) | Out-Null
    }
}

if ($Target -in @('all', 'codex')) {
    if ([string]::IsNullOrWhiteSpace($CodexRoot)) {
        [Console]::Error.WriteLine('[FAIL] CodexRoot cannot be empty.')
        exit 1
    }
    $resolvedCodexRoot = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($CodexRoot)

    $agentsSrc = Join-Path $root 'codex/rules/AGENTS.md'
    $agentsDst = Join-Path $resolvedCodexRoot 'AGENTS.md'
    if (Test-Path -LiteralPath $agentsDst -PathType Container) {
        [Console]::Error.WriteLine("[FAIL] Target path is a directory, expected file: $agentsDst")
        exit 1
    }
    $agentsExists = Test-Path -LiteralPath $agentsDst -PathType Leaf
    $existingAgentsText = if ($agentsExists) {
        [System.IO.File]::ReadAllText($agentsDst, [System.Text.Encoding]::UTF8)
    }
    else {
        ''
    }
    $sourceAgentsText = [System.IO.File]::ReadAllText($agentsSrc, [System.Text.Encoding]::UTF8)
    try {
        $mergedAgentsText = Merge-MarkedBlock -SourceText $sourceAgentsText -ExistingText $existingAgentsText -TargetExists $agentsExists -StartMarker $agentsStartMarker -EndMarker $agentsEndMarker -TargetLabel $agentsDst
    }
    catch {
        [Console]::Error.WriteLine("[FAIL] $($_.Exception.Message)")
        exit 1
    }
    $mergedAgentsBytes = $utf8NoBom.GetBytes($mergedAgentsText)
    $mergedAgentsHash = Get-BytesSha256Hex -Bytes $mergedAgentsBytes

    $syncPairs.Add(@{
        Mode = 'merge-block'
        Rel = 'codex/rules/AGENTS.md'
        Src = $agentsSrc
        Dst = $agentsDst
        ExpectedBytes = $mergedAgentsBytes
        ExpectedHash = $mergedAgentsHash
    }) | Out-Null

    $codexCopyMap = @(
        @{ Rel = 'codex/docs/dispatch.md'; DstRel = 'fast-io-lite/dispatch.md' }
        @{ Rel = 'codex/docs/worker-rules.md'; DstRel = 'fast-io-lite/worker-rules.md' }
        @{ Rel = 'codex/skills/orchestrator/SKILL.md'; DstRel = 'skills/orchestrator/SKILL.md' }
    )
    foreach ($m in $codexCopyMap) {
        $syncPairs.Add(@{
            Mode = 'copy'
            Rel = $m.Rel
            Src = (Join-Path $root $m.Rel)
            Dst = (Join-Path $resolvedCodexRoot $m.DstRel)
        }) | Out-Null
    }
}

foreach ($pair in $syncPairs) {
    $dst = $pair.Dst
    $dstDir = Split-Path -Parent $dst
    [System.IO.Directory]::CreateDirectory($dstDir) | Out-Null

    $expectedHash = if ($pair.Mode -eq 'merge-block') { $pair.ExpectedHash } else { Get-Sha256Hex -Path $pair.Src }
    $pair['ExpectedHash'] = $expectedHash
    $tmp = "$dst.tmp.$PID"

    try {
        if ($pair.Mode -eq 'merge-block') {
            [System.IO.File]::WriteAllBytes($tmp, $pair.ExpectedBytes)
        }
        else {
            [System.IO.File]::Copy($pair.Src, $tmp, $true)
        }
        $tmpHash = Get-Sha256Hex -Path $tmp
        if ($tmpHash -ne $expectedHash) {
            throw "Staged SHA256 mismatch for $($pair.Rel): expected=$expectedHash tmp=$tmpHash"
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
    $expectedHash = if ($pair.Mode -eq 'merge-block') { $pair.ExpectedHash } else { Get-Sha256Hex -Path $pair.Src }
    if (-not (Test-Path -LiteralPath $pair.Dst -PathType Leaf)) {
        [Console]::Error.WriteLine("[FAIL] Target file missing after sync: $($pair.Dst)")
        exit 1
    }
    $dstHash = Get-Sha256Hex -Path $pair.Dst
    if ($dstHash -ne $expectedHash) {
        [Console]::Error.WriteLine("[FAIL] Post-sync SHA256 mismatch for $($pair.Dst): expected=$expectedHash dst=$dstHash")
        exit 1
    }
    $modeTag = if ($pair.Mode -eq 'merge-block') { 'merged, ' } else { '' }
    Write-Output "[SYNC] $($pair.Rel) -> $($pair.Dst) (${modeTag}SHA256=$($dstHash.Substring(0, 12)))"
}

Write-Output "[OK] Synced $($syncPairs.Count) file(s) cleanly (Target=$Target)."
exit 0
