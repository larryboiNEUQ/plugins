# Codex CLI Execution Contract (`codex-cli:`)

Pure execution contract for invoking Codex CLI (`codex exec`) from Antigravity (`agy`) when a role or header entry in `${AGY_PSTACK_CONFIG_DIR:-~/.gemini/config/pstack}/models.md` uses the `codex-cli:` prefix.

## Syntax in `models.md`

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

## Execution contract via `run_command`

- **Prompt delivery (stdin)**: Write the prompt to a temporary UTF-8 file and pipe it to stdin (`- < <prompt-file>`) to avoid shell quoting issues.
- **Command shape** (verified from `codex exec --help`):
  ```sh
  codex exec -m <model-id> [-c model_reasoning_effort="<effort>"] -s <sandbox> --ephemeral --color never -C <dir> [-o <out-file>] - < <prompt-file>
  ```
- Omit `-c model_reasoning_effort="<effort>"` when `@<effort>` is not specified so `~/.codex/config.toml` default effort applies.
- **Read-only roles** (`interrogate reviewers`, `arena cross-judge pool`, read-only planning, read-only `judgment and prose`): pass `-s read-only`, prohibit edits in the prompt, and verify `git status` afterward.
- **Write-capable roles** (`arena runners`, `bug-fix`, or any coding role set to `codex-cli:`): assign each runner an isolated worktree or output directory via `-C <dir>` (anchored under `<repo>/.worktrees/` or operator-agreed directory) and pass `-s workspace-write`; never write into the shared working tree.
- **Cross-host tool fence**: External `codex exec` processes must use local shell commands and Codex-native capabilities only, never AGY native tools (`swarm` / `invoke_subagent`).
- **Errors**: Preserve exact errors if `codex` fails or is unavailable; ask before substituting another model or host.
