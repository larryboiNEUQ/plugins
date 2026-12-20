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
$managedStartMarker = '<!-- fast-io-lite:start -->'
$managedEndMarker = '<!-- fast-io-lite:end -->'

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
        return ([System.BitConverter]::ToString($hashBytes) -replace '-', '').ToUpperInvariant()
    }
    finally {
        $sha.Dispose()
    }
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

function Get-NormalizedFullPath {
    param([string]$Path)
    $resolved = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Path)
    $full = [System.IO.Path]::GetFullPath($resolved)
    $rootPath = [System.IO.Path]::GetPathRoot($full)
    if ($full.Length -gt $rootPath.Length) {
        return $full.TrimEnd([System.IO.Path]::DirectorySeparatorChar, [System.IO.Path]::AltDirectorySeparatorChar)
    }
    return $full
}

function Test-PathEqualOrInside {
    param(
        [string]$CandidatePath,
        [string]$BasePath
    )
    $cmp = if ($IsWindows) {
        [System.StringComparison]::OrdinalIgnoreCase
    }
    else {
        [System.StringComparison]::Ordinal
    }
    if ([string]::Equals($CandidatePath, $BasePath, $cmp)) {
        return $true
    }
    $prefix = $BasePath + [System.IO.Path]::DirectorySeparatorChar
    return $CandidatePath.StartsWith($prefix, $cmp)
}

function Merge-ManagedAgentsBlock {
    param(
        [string]$SourceText,
        [string]$TargetPath
    )

    if (Test-Path -LiteralPath $TargetPath -PathType Container) {
        throw "Target AGENTS.md path is a directory, expected a file: $TargetPath"
    }

    $normalizedBody = $SourceText.Replace("`r`n", "`n").TrimEnd("`r", "`n")
    $utf8NoBom = [System.Text.UTF8Encoding]::new($false)

    if (-not (Test-Path -LiteralPath $TargetPath -PathType Leaf)) {
        $managedBlock = "$managedStartMarker`n$normalizedBody`n$managedEndMarker"
        return $utf8NoBom.GetBytes("$managedBlock`n")
    }

    $existing = [System.IO.File]::ReadAllText($TargetPath, [System.Text.Encoding]::UTF8)
    $nl = if ($existing.Contains("`r`n")) { "`r`n" } else { "`n" }
    $bodyWithNl = $normalizedBody.Replace("`n", $nl)
    $managedBlock = "$managedStartMarker$nl$bodyWithNl$nl$managedEndMarker"

    $startMatches = [System.Text.RegularExpressions.Regex]::Matches($existing, [System.Text.RegularExpressions.Regex]::Escape($managedStartMarker))
    $endMatches = [System.Text.RegularExpressions.Regex]::Matches($existing, [System.Text.RegularExpressions.Regex]::Escape($managedEndMarker))

    if ($startMatches.Count -eq 0 -and $endMatches.Count -eq 0) {
        $trimmedPrefix = $existing.TrimEnd("`r", "`n")
        $merged = if ($trimmedPrefix.Length -eq 0) {
            "$managedBlock$nl"
        }
        else {
            "$trimmedPrefix$nl$nl$managedBlock$nl"
        }
        return $utf8NoBom.GetBytes($merged)
    }

    if ($startMatches.Count -ne 1 -or $endMatches.Count -ne 1) {
        throw "Corrupted fast-io-lite markers in ${TargetPath}: found $($startMatches.Count) start marker(s) and $($endMatches.Count) end marker(s); expected 0 or exactly 1 pair."
    }

    $startIdx = $startMatches[0].Index
    $endIdx = $endMatches[0].Index
    if ($startIdx -ge $endIdx) {
        throw "Corrupted fast-io-lite markers in ${TargetPath}: end marker appears before start marker."
    }

    $before = $existing.Substring(0, $startIdx)
    $after = $existing.Substring($endIdx + $endMatches[0].Length)
    $merged = "$before$managedBlock$after"
    return $utf8NoBom.GetBytes($merged)
}

# 1. Required files, forbidden paths, and manifest JSON checks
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

$forbiddenPaths = @(
    'codex/docs/external-cli'
)

foreach ($rel in $forbiddenPaths) {
    $full = Join-Path $root $rel
    if (Test-Path -LiteralPath $full) {
        Add-CheckError "Forbidden path exists: $rel"
    }
}

$codexAgentsSource = Join-Path $root 'codex/rules/AGENTS.md'
if (Test-Path -LiteralPath $codexAgentsSource -PathType Leaf) {
    $codexAgentsText = [System.IO.File]::ReadAllText($codexAgentsSource, [System.Text.Encoding]::UTF8)
    if ($codexAgentsText.Contains($managedStartMarker) -or $codexAgentsText.Contains($managedEndMarker)) {
        Add-CheckError 'codex/rules/AGENTS.md must not embed raw fast-io-lite sync markers; sync.ps1 manages markers on merge.'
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
    @{ Name = 'hardcoded-model-name'; Regex = '\b(neon|hydrogen|astra|sol|opus|terra|fable)\b|(?:\bgpt-\d|\bclaude-)' }
    @{ Name = 'forbidden-vendor-abbrev'; Regex = 'A\u793e' }
    @{ Name = 'hardcoded-drive-path'; Regex = 'C:\\repos' }
    @{ Name = 'external-cli-coupling'; Regex = 'cursor-cli|agy-cursor|--permission-mode' }
)

$dispatchPatterns = @(
    @{ Name = 'tool-arg-cache'; Regex = 'action:|TypeName:|run_in_background:|isolation:|readonly:|EnableMCPTools|fork_turns:|reasoning_effort:' }
)

$dispatchFiles = @(
    'agy/docs/dispatch.md'
    'cursor/docs/dispatch.md'
    'codex/docs/dispatch.md'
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
    @{ Name = 'repo-root-slot';          Regex = '\u4ed3\u5e93\u6839\u4e0e\u53ef\u5199\u8fb9\u754c\uff1a'; Files = $dispatchFiles; Fix = 'restore the repo-root field in the Step 4 brief template' }
    @{ Name = 'start-phase-slot';        Regex = '\u8d77\u59cb\u9636\u6bb5\uff1a'; Files = $dispatchFiles; Fix = 'restore the start-phase field in the Step 4 brief template' }
    @{ Name = 'what-only-brief';         Regex = '\u53ea\u5199 What'; Files = $dispatchFiles; Fix = 'restore the What-only rule above the Step 4 brief template' }
    @{ Name = 'repo-anchor';             Regex = '\u4ed3\u5e93\u6839'; Files = @('agy/rules/AGENTS.md', 'cursor/rules/fast-io-lite.mdc', 'codex/rules/AGENTS.md', 'agy/docs/worker-rules.md', 'cursor/docs/worker-rules.md', 'codex/docs/worker-rules.md'); Fix = 'restore the repo-root anchor clause (section 0 Project Agent bullet / worker rule 1)' }
    @{ Name = 'repo-anchor-rule';        Regex = '\*\*Repo anchor\*\*:[^\r\n]*target repo root'; Files = @('cursor/skills/orchestrator/SKILL.md', 'codex/skills/orchestrator/SKILL.md'); Fix = 'restore the Repo anchor bullet under Precedence and scope' }
    @{ Name = 'brief-contract';          Regex = '\*\*Worker brief contract\*\*:[^\r\n]*What-only[^\r\n]*target repo root[^\r\n]*start phase'; Files = @('cursor/skills/orchestrator/SKILL.md', 'codex/skills/orchestrator/SKILL.md'); Fix = 'restore What-only, target repo root, and start phase in Worker brief contract' }
    @{ Name = 'disable-model-invocation'; Regex = '(?m)^disable-model-invocation:\s*true\s*$'; Files = @('cursor/skills/orchestrator/SKILL.md', 'codex/skills/orchestrator/SKILL.md'); Fix = 'restore disable-model-invocation: true in orchestrator SKILL.md frontmatter' }
    @{ Name = 'codex-models-ref';        Regex = 'pstack-models\.md'; Files = @('codex/rules/AGENTS.md', 'codex/docs/dispatch.md', 'codex/docs/worker-rules.md', 'codex/skills/orchestrator/SKILL.md'); Fix = 'restore pstack-models.md reference in Codex files' }
    @{ Name = 'codex-harness-ref';       Regex = 'docs/harness/codex\.md'; Files = @('codex/rules/AGENTS.md', 'codex/docs/dispatch.md', 'codex/docs/worker-rules.md', 'codex/skills/orchestrator/SKILL.md'); Fix = 'restore docs/harness/codex.md reference in Codex files' }
    @{ Name = 'review-arbitration-docs'; Regex = 'OpenAI[^\r\n]*Anthropic[^\r\n]*\u7ec8\u88c1'; Files = @('agy/docs/worker-rules.md', 'cursor/docs/worker-rules.md', 'codex/docs/worker-rules.md', 'agy/docs/dispatch.md', 'cursor/docs/dispatch.md', 'codex/docs/dispatch.md'); Fix = 'restore sequential OpenAI review and Anthropic arbitration guidance in worker-rules.md and dispatch.md' }
    @{ Name = 'review-openai-orchestrator'; Regex = 'OpenAI[^\r\n]*interrogate reviewers'; Files = @('cursor/skills/orchestrator/SKILL.md', 'codex/skills/orchestrator/SKILL.md'); Fix = 'restore OpenAI-first review guidance in Phase 4 of orchestrator SKILL.md' }
    @{ Name = 'review-anthropic-orchestrator'; Regex = 'Anthropic[^\r\n]*final arbitration'; Files = @('cursor/skills/orchestrator/SKILL.md', 'codex/skills/orchestrator/SKILL.md'); Fix = 'restore Anthropic final arbitration guidance in Phase 4 of orchestrator SKILL.md' }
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

# 4. Plan and validate all target paths & merges before writing anything
$normalizedSourceRoot = Get-NormalizedFullPath -Path $root
$targetRoots = [System.Collections.Generic.List[hashtable]]::new()
$syncItems = [System.Collections.Generic.List[hashtable]]::new()

if ($Target -in @('all', 'agy')) {
    if ([string]::IsNullOrWhiteSpace($AgyPluginDir)) {
        [Console]::Error.WriteLine('[FAIL] AgyPluginDir cannot be empty.')
        exit 1
    }
    $resolvedAgyDir = Get-NormalizedFullPath -Path $AgyPluginDir
    $targetRoots.Add(@{ Name = 'AgyPluginDir'; Path = $resolvedAgyDir }) | Out-Null
    $agyMap = @(
        @{ Rel = 'agy/plugin.json'; DstRel = 'plugin.json' }
        @{ Rel = 'agy/rules/AGENTS.md'; DstRel = 'rules/AGENTS.md' }
        @{ Rel = 'agy/docs/dispatch.md'; DstRel = 'docs/dispatch.md' }
        @{ Rel = 'agy/docs/worker-rules.md'; DstRel = 'docs/worker-rules.md' }
    )
    foreach ($m in $agyMap) {
        $srcPath = Join-Path $root $m.Rel
        $syncItems.Add(@{
            Rel          = $m.Rel
            Src          = $srcPath
            Dst          = (Join-Path $resolvedAgyDir $m.DstRel)
            Mode         = 'copy'
            Bytes        = $null
            ExpectedHash = (Get-Sha256Hex -Path $srcPath)
        }) | Out-Null
    }
}

if ($Target -in @('all', 'cursor')) {
    if ([string]::IsNullOrWhiteSpace($CursorRoot)) {
        [Console]::Error.WriteLine('[FAIL] CursorRoot cannot be empty.')
        exit 1
    }
    $resolvedCursorRoot = Get-NormalizedFullPath -Path $CursorRoot
    $targetRoots.Add(@{ Name = 'CursorRoot'; Path = $resolvedCursorRoot }) | Out-Null
    $cursorMap = @(
        @{ Rel = 'cursor/rules/fast-io-lite.mdc'; DstRel = 'rules/fast-io-lite.mdc' }
        @{ Rel = 'cursor/docs/dispatch.md'; DstRel = 'fast-io-lite/dispatch.md' }
        @{ Rel = 'cursor/docs/worker-rules.md'; DstRel = 'fast-io-lite/worker-rules.md' }
        @{ Rel = 'cursor/skills/orchestrator/SKILL.md'; DstRel = 'skills/orchestrator/SKILL.md' }
    )
    foreach ($m in $cursorMap) {
        $srcPath = Join-Path $root $m.Rel
        $syncItems.Add(@{
            Rel          = $m.Rel
            Src          = $srcPath
            Dst          = (Join-Path $resolvedCursorRoot $m.DstRel)
            Mode         = 'copy'
            Bytes        = $null
            ExpectedHash = (Get-Sha256Hex -Path $srcPath)
        }) | Out-Null
    }
}

if ($Target -in @('all', 'codex')) {
    if ([string]::IsNullOrWhiteSpace($CodexRoot)) {
        [Console]::Error.WriteLine('[FAIL] CodexRoot cannot be empty.')
        exit 1
    }
    $resolvedCodexRoot = Get-NormalizedFullPath -Path $CodexRoot
    $targetRoots.Add(@{ Name = 'CodexRoot'; Path = $resolvedCodexRoot }) | Out-Null

    $codexAgentsSrc = Join-Path $root 'codex/rules/AGENTS.md'
    $codexAgentsDst = Join-Path $resolvedCodexRoot 'AGENTS.md'
    $codexAgentsRaw = [System.IO.File]::ReadAllText($codexAgentsSrc, [System.Text.Encoding]::UTF8)
    try {
        $mergedBytes = Merge-ManagedAgentsBlock -SourceText $codexAgentsRaw -TargetPath $codexAgentsDst
    }
    catch {
        [Console]::Error.WriteLine("[FAIL] $($_.Exception.Message)")
        exit 1
    }

    $syncItems.Add(@{
        Rel          = 'codex/rules/AGENTS.md'
        Src          = $codexAgentsSrc
        Dst          = $codexAgentsDst
        Mode         = 'merge'
        Bytes        = $mergedBytes
        ExpectedHash = (Get-BytesSha256Hex -Bytes $mergedBytes)
    }) | Out-Null

    $codexCopyMap = @(
        @{ Rel = 'codex/docs/dispatch.md'; DstRel = 'fast-io-lite/dispatch.md' }
        @{ Rel = 'codex/docs/worker-rules.md'; DstRel = 'fast-io-lite/worker-rules.md' }
        @{ Rel = 'codex/skills/orchestrator/SKILL.md'; DstRel = 'skills/orchestrator/SKILL.md' }
    )
    foreach ($m in $codexCopyMap) {
        $srcPath = Join-Path $root $m.Rel
        $syncItems.Add(@{
            Rel          = $m.Rel
            Src          = $srcPath
            Dst          = (Join-Path $resolvedCodexRoot $m.DstRel)
            Mode         = 'copy'
            Bytes        = $null
            ExpectedHash = (Get-Sha256Hex -Path $srcPath)
        }) | Out-Null
    }
}

foreach ($tr in $targetRoots) {
    if (Test-PathEqualOrInside -CandidatePath $tr.Path -BasePath $normalizedSourceRoot) {
        [Console]::Error.WriteLine("[FAIL] $($tr.Name) cannot point inside source directory: $($tr.Path)")
        exit 1
    }
}

for ($i = 0; $i -lt $targetRoots.Count; $i++) {
    for ($j = $i + 1; $j -lt $targetRoots.Count; $j++) {
        $a = $targetRoots[$i]
        $b = $targetRoots[$j]
        if ((Test-PathEqualOrInside -CandidatePath $a.Path -BasePath $b.Path) -or (Test-PathEqualOrInside -CandidatePath $b.Path -BasePath $a.Path)) {
            [Console]::Error.WriteLine("[FAIL] Target directories cannot overlap: $($a.Name)=$($a.Path) vs $($b.Name)=$($b.Path)")
            exit 1
        }
    }
}

# 5. Atomic sync
foreach ($item in $syncItems) {
    $dst = $item.Dst
    $dstDir = Split-Path -Parent $dst
    [System.IO.Directory]::CreateDirectory($dstDir) | Out-Null

    $tmp = "$dst.tmp.$PID"

    try {
        if ($item.Mode -eq 'merge') {
            [System.IO.File]::WriteAllBytes($tmp, $item.Bytes)
        }
        else {
            [System.IO.File]::Copy($item.Src, $tmp, $true)
        }
        $tmpHash = Get-Sha256Hex -Path $tmp
        if ($tmpHash -ne $item.ExpectedHash) {
            throw "Staged SHA256 mismatch for $($item.Rel): expected=$($item.ExpectedHash) tmp=$tmpHash"
        }
        [System.IO.File]::Move($tmp, $dst, $true)
    }
    catch {
        if (Test-Path -LiteralPath $tmp) {
            Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue
        }
        [Console]::Error.WriteLine("[FAIL] Sync failed for $($item.Rel) -> ${dst}: $($_.Exception.Message)")
        exit 1
    }
}

# 6. Post-sync full SHA256 verification
foreach ($item in $syncItems) {
    if (-not (Test-Path -LiteralPath $item.Dst -PathType Leaf)) {
        [Console]::Error.WriteLine("[FAIL] Target file missing after sync: $($item.Dst)")
        exit 1
    }
    $dstHash = Get-Sha256Hex -Path $item.Dst
    if ($dstHash -ne $item.ExpectedHash) {
        [Console]::Error.WriteLine("[FAIL] Post-sync SHA256 mismatch for $($item.Dst): expected=$($item.ExpectedHash) dst=$dstHash")
        exit 1
    }
    $modeSuffix = if ($item.Mode -eq 'merge') { 'merged, ' } else { '' }
    Write-Output "[SYNC] $($item.Rel) -> $($item.Dst) (${modeSuffix}SHA256=$($dstHash.Substring(0, 12)))"
}

Write-Output "[OK] Synced $($syncItems.Count) file(s) cleanly (Target=$Target)."
exit 0
