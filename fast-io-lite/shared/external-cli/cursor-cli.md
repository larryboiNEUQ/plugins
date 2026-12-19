# Cursor CLI Execution Contract (`cursor-cli:`)

Host-agnostic execution contract for invoking Cursor CLI (`agent`) from another parent host (such as Antigravity `agy` or Codex) when a role or header entry in the parent host's model table (AGY: `${AGY_PSTACK_CONFIG_DIR:-~/.gemini/config/pstack}/models.md`; Codex: `${CODEX_HOME:-~/.codex}/pstack-models.md`) uses the `cursor-cli:` prefix.

## Syntax in the parent host's model table

- **Single model**: `cursor-cli:<model-id>[@<effort>]`
- **Size-tiered pair for a single seat**: `cursor-cli:<large-model>[@<effort>]|<small-model>[@<effort>]`
- **Applicable entries**: Any role line (for example `bug-fix:`, `judgment and prose:`, `arena runners:`, `arena cross-judge pool:`, `interrogate reviewers:`) or optional header (`# orchestrator:`, `# planning:`).

## Deterministic size threshold for `<large>|<small>`

Resolve every `cursor-cli:<large-model>[@<effort>]|<small-model>[@<effort>]` seat deterministically before spawning:

1. **Explicit operator override**: If the operator explicitly asks for `large` or `small` (or names the matching model tier), use that choice regardless of diff size.
2. **Automatic threshold (when no explicit override is given)**:
   - Pick `<large>` if ANY holds: scoped diff/target touches `> 5` files or `> 300` total changed lines (`insertions + deletions` from `git diff --shortstat`), OR spans `>= 2` top-level modules/directories, touches architecture/data model/protocol/concurrency/permissions/state machine logic, or runs an `arena` bakeoff.
   - Pick `<small>` otherwise (`<= 5` files and `<= 300` changed lines within a single module/local fix).

Measure scope before spawning and report which branch (`large` or `small`) fired and why.

## Execution contract via host shell

Always write the prompt to a temporary UTF-8 file (`<prompt-file>`) to avoid shell quoting issues, and remove the temporary file after execution. Cursor CLI (`agent`) flags vary by installed release; verify `agent --help` on the target host and pick the matching shape:

- **Cursor `agent` 2026+ print-mode CLI** (verified against `agent --help`, supports stdin piping `< <prompt-file>`):
  ```sh
  agent -p --output-format text --model <model-id> --workspace <dir> <mode-flags> < <prompt-file>
  ```
  - Pass effort via Cursor's parameterized model syntax when `@<effort>` is configured (check `agent models` / `agent --help`).
  - **Read-only roles** (`interrogate reviewers`, `arena cross-judge pool`, read-only planning, read-only `judgment and prose`): pass `--mode plan`, prohibit edits in the prompt, and verify `git status` afterward.
  - **Write-capable roles** (`arena runners`, `bug-fix`, or any coding role set to `cursor-cli:`): assign each runner an isolated worktree or output directory via `--workspace <dir>` (anchored under `<repo>/.worktrees/` or operator-agreed directory) and pass `-f --trust` (with `--sandbox enabled` unless host requires otherwise) inside that isolated directory only; never write into the shared working tree.
- **Legacy `--prompt-file` / `--permission-mode` CLI** (for hosts exposing `--prompt-file` in `agent --help`; must **not** combine `--prompt-file` with `-p` / `--single`):
  ```sh
  agent --prompt-file <prompt-file> -m <model-id> [--reasoning-effort <effort>] --output-format plain --no-subagents --no-memory --cwd <dir>
  ```
  - **Read-only roles**: pass `--permission-mode plan`, prohibit edits in the prompt, and verify `git status` afterward.
  - **Write-capable roles**: assign an isolated worktree via `--cwd <dir>` and pass `--permission-mode acceptEdits` or `--permission-mode auto` inside that isolated worktree only (`--permission-mode auto` when the external process owns autonomous coding, tests, `git`, or nested `agent` planning/review).
- **Cross-host tool fence**: External `agent` processes must use local shell commands and Cursor-side tools only within the assigned directory/worktree — **never** call parent-host-only tools (AGY `swarm` / `invoke_subagent`, Codex `collaboration.spawn_agent`), **never** recursively dispatch Cursor `Task` or external CLIs, and **never** delete worktrees or local branches.
- **Errors**: Preserve exact errors if `agent` fails or is unavailable; ask before substituting another model or host.
