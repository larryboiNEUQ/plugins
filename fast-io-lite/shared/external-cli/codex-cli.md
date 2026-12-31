# Codex CLI Execution Contract (`codex-cli:`)

Host-agnostic execution contract for invoking Codex CLI (`codex exec`) from another parent host (such as Antigravity `agy` or Cursor) when a role or header entry in the parent host's model table (AGY: `${AGY_PSTACK_CONFIG_DIR:-~/.gemini/config/pstack}/models.md`; Cursor: `.cursor/rules/pstack-models.mdc` or `~/.cursor/rules/pstack-models.mdc`) uses the `codex-cli:` prefix.

## Syntax in the parent host's model table

- **Single model**: `codex-cli:<model-id>[@<effort>]`
- **Size-tiered pair for a single seat**: `codex-cli:<large-model>[@<effort>]|<small-model>[@<effort>]`
- **Applicable entries**: Any role line (for example `bug-fix:`, `arena runners:`, `arena cross-judge pool:`, `interrogate reviewers:`) or optional header (`# orchestrator:`, `# planning:`).

## Deterministic size threshold for `<large>|<small>`

Resolve every `codex-cli:<large-model>[@<effort>]|<small-model>[@<effort>]` seat deterministically before spawning:

1. **Explicit operator override**: If the operator explicitly asks for `large` or `small` (or names the matching model tier), use that choice regardless of diff size.
2. **Automatic threshold (when no explicit override is given)**:
   - Pick `<large>` if ANY holds: scoped diff/target touches `> 5` files or `> 300` total changed lines (`insertions + deletions` from `git diff --shortstat`), OR spans `>= 2` top-level modules/directories, touches architecture/data model/protocol/concurrency/permissions/state machine logic, or runs an `arena` bakeoff.
   - Pick `<small>` otherwise (`<= 5` files and `<= 300` changed lines within a single module/local fix).

Measure scope before spawning and report which branch (`large` or `small`) fired and why.

## Execution contract via host shell

- **Prompt delivery (stdin, UTF-8 without BOM)**: Write the full prompt to a temporary UTF-8 (no BOM) file and feed raw bytes over stdin (`- < <prompt-file>`) to avoid shell quoting issues and text-pipeline rewriting; replace `<model-id>` with a trusted model slug (no quotes or shell metacharacters) before execution, and always remove the temp file in `trap` / `finally`.
- **Command shape** (verified from `codex exec --help`):
  ```sh
  codex exec -m <model-id> [-c model_reasoning_effort="<effort>"] -s <sandbox> --ephemeral --color never -C <dir> [-o <out-file>] - < <prompt-file>
  ```
- **POSIX (`sh` / `bash` / `zsh`, including non-Windows `pwsh`)**: Isolate `set --` and `trap` in a subshell so caller args and traps are untouched; use `exit_code` (avoiding `zsh`'s read-only `status`); stop immediately if `mktemp` or writing fails and preserve the exact exit code:
  ```sh
  # Replace "<model-id>" with the trusted model slug
  if (
    prompt_file="$(mktemp)" || exit $?
    trap 'rc=$?; rm -f "$prompt_file"; exit "$rc"' EXIT
    trap 'exit 129' HUP
    trap 'exit 130' INT
    trap 'exit 143' TERM
    printf '%s' "$prompt" > "$prompt_file" || exit $?
    set -- exec -m "<model-id>"
    if [ -n "${effort:-}" ]; then set -- "$@" -c "model_reasoning_effort=\"$effort\""; fi
    set -- "$@" -s "$sandbox" --ephemeral --color never -C "$dir"
    if [ -n "${out_file:-}" ]; then set -- "$@" -o "$out_file"; fi
    codex "$@" - < "$prompt_file"
  ); then exit_code=0; else exit_code=$?; fi
  ```
- **Windows PowerShell 5.1 / 7**: Never pipe text via `Get-Content | codex` (PS 5.1 rewrites encoding and line endings). Use `cmd.exe /d /v:off /c` with a fixed command template and environment-variable paths (compatible with npm `codex.cmd` and paths containing spaces, `&`, `()`, `^`, `!`, `%`), aborting on write errors and cleaning up the temp file and env vars in `finally` (on non-Windows `pwsh`, use the POSIX form above):
  ```powershell
  # Replace "<model-id>" with the trusted model slug
  $promptFile = [IO.Path]::GetTempFileName()
  $prevEnv = @{}
  try {
    [IO.File]::WriteAllText($promptFile, $prompt, [Text.UTF8Encoding]::new($false))
    $vars = [ordered]@{
      CODEX_BIN     = (Get-Command codex -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
      CODEX_EFFORT  = $effort
      CODEX_SANDBOX = $sandbox
      CODEX_DIR     = $dir
      CODEX_OUT     = $outFile
      CODEX_PROMPT  = $promptFile
    }
    foreach ($k in $vars.Keys) {
      $prevEnv[$k] = [Environment]::GetEnvironmentVariable($k, 'Process')
      [Environment]::SetEnvironmentVariable($k, $vars[$k], 'Process')
    }
    $cmdLine = '""%CODEX_BIN%" exec -m "<model-id>" '
    if ($effort)  { $cmdLine += '-c "model_reasoning_effort=%CODEX_EFFORT%" ' }
    $cmdLine += '-s "%CODEX_SANDBOX%" --ephemeral --color never -C "%CODEX_DIR%"'
    if ($outFile) { $cmdLine += ' -o "%CODEX_OUT%"' }
    $cmdLine += ' - < "%CODEX_PROMPT%""'
    & cmd.exe /d /v:off /c $cmdLine
    $exitCode = $LASTEXITCODE
  } finally {
    foreach ($k in $prevEnv.Keys) {
      if ($null -eq $prevEnv[$k]) { Remove-Item -LiteralPath "Env:$k" -ErrorAction SilentlyContinue }
      else { [Environment]::SetEnvironmentVariable($k, $prevEnv[$k], 'Process') }
    }
    Remove-Item -LiteralPath $promptFile -Force -ErrorAction SilentlyContinue
  }
  ```
- **Optional flags**: Leave `effort` empty when `@<effort>` is omitted so `~/.codex/config.toml` default effort applies; leave `out_file` / `$outFile` empty when `-o` output capture is not needed. On Windows, `-c "model_reasoning_effort=%CODEX_EFFORT%"` avoids nested `cmd.exe` quote escaping (`codex exec -c` falls back to raw string for unquoted literals).
- **Read-only roles** (`interrogate reviewers`, `arena cross-judge pool`, read-only planning, read-only `judgment and prose`): pass `-s read-only`, prohibit edits in the prompt, and verify `git status` afterward.
- **Write-capable roles** (`arena runners`, `bug-fix`, or any coding role set to `codex-cli:`): assign each runner an isolated worktree or output directory via `-C <dir>` (anchored under `<repo>/.worktrees/` or operator-agreed directory) and pass `-s workspace-write`; never write into the shared working tree.
- **Cross-host tool fence**: External `codex exec` processes must use local shell commands and Codex-native capabilities only within the assigned directory/worktree — **never** call parent-host-only tools (AGY `swarm` / `invoke_subagent`, Cursor `Task`), **never** recursively dispatch Codex `collaboration.spawn_agent` or external CLIs, and **never** delete worktrees or local branches.
- **Errors**: Preserve exact `stderr` and non-zero exit codes (`exit_code` / `$exitCode`) if `codex` fails or is unavailable; ask before substituting another model or host.
