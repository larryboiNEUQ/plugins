# Antigravity CLI Execution Contract (`agy-cli:`)

Host-agnostic execution contract for invoking Antigravity CLI (`agy -p`, verified against `agy 1.6.0+`) from another parent host (such as Cursor or Codex) when a role or header entry in the parent host's model table (Cursor: `.cursor/rules/pstack-models.mdc` or `~/.cursor/rules/pstack-models.mdc`; Codex: `${CODEX_HOME:-~/.codex}/pstack-models.md`) uses the `agy-cli:` prefix.

## Syntax in the parent host's model table

- **Single model**: `agy-cli:<model-id>[@<effort>]`
- **Size-tiered pair for a single seat**: `agy-cli:<large-model>[@<effort>]|<small-model>[@<effort>]`
- **Model slug**: Prefer exact slugs reported by `agy models` on the target host.
- **Applicable entries**: Any role line (for example `bug-fix:`, `judgment and prose:`, `arena runners:`, `arena cross-judge pool:`, `interrogate reviewers:`) or optional header (`# orchestrator:`, `# planning:`).

## Deterministic size threshold for `<large>|<small>`

Resolve every `agy-cli:<large-model>[@<effort>]|<small-model>[@<effort>]` seat deterministically before spawning:

1. **Explicit operator override**: If the operator explicitly asks for `large` or `small` (or names the matching model tier), use that choice regardless of diff size.
2. **Automatic threshold (when no explicit override is given)**:
   - Pick `<large>` if ANY holds: scoped diff/target touches `> 5` files or `> 300` total changed lines (`insertions + deletions` from `git diff --shortstat`), OR spans `>= 2` top-level modules/directories, touches architecture/data model/protocol/concurrency/permissions/state machine logic, or runs an `arena` bakeoff.
   - Pick `<small>` otherwise (`<= 5` files and `<= 300` changed lines within a single module/local fix).

Measure scope before spawning and report which branch (`large` or `small`) fired and why.

## Execution contract via host shell

- **Prompt delivery (string argument — ironclad rule)**: `agy -p` MUST receive a prompt string argument. **Never** pass `agy -p - < <prompt-file>` (in practice `-` is treated as a literal message instead of reading stdin). Always write the prompt to a temporary UTF-8 file (`<prompt-file>`) first, pass its contents as the `-p` string argument, and delete the temporary file after execution:
  - **POSIX (`sh` / `bash` / `zsh`)**:
    ```sh
    (cd <dir> && agy -p "$(cat <prompt-file>)" --output-format text --model <model-id> [--effort <effort>] --mode <mode>)
    ```
  - **Windows PowerShell (`pwsh` / `powershell`)**:
    ```powershell
    Push-Location <dir>; try { agy -p (Get-Content -Raw -Encoding utf8 <prompt-file>) --output-format text --model <model-id> [--effort <effort>] --mode <mode> } finally { Pop-Location }
    ```
- **Effort handling**: Omit `--effort <effort>` when `@<effort>` is not specified so `agy`'s default effort for that model applies.
- **Read-only roles** (`interrogate reviewers`, `arena cross-judge pool`, read-only planning, read-only `judgment and prose`):
  - Pass `--mode plan` (**strictly forbidden** to combine with `--disable-slash-commands`, which disables `--mode plan` in `agy`).
  - Explicitly prohibit edits in the prompt, and verify `git status` afterward.
- **Write-capable roles** (`arena runners`, `bug-fix`, or any coding role set to `agy-cli:`):
  - Assign each runner an isolated worktree (anchored under `<repo>/.worktrees/` or an operator-agreed directory), `cd <dir>` into that worktree, and pass `--mode auto` (or `--mode accept-edits`, optionally with `--sandbox` as required).
  - **Never** write directly into the shared working tree, and **never** pass `--dangerously-skip-permissions` in the shared working tree.
- **Cross-host tool fence**: An external `agy -p` process must use only AGY local tools and shell commands within the assigned directory/worktree — **never** call parent-host-only tools (Cursor `Task`, Codex `collaboration.spawn_agent`), **never** recursively dispatch AGY `swarm` / `invoke_subagent` or external CLIs, and **never** delete worktrees or local branches.
- **Errors**: Preserve exact errors if `agy` fails or is unavailable; ask before substituting another model or host.
