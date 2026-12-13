# Cursor CLI Routing (agy-cursor overlay)

This overlay enables optional Cursor CLI (`agent`) model routing for `pstack` in Antigravity (`agy`).

For coordinator-style four-phase orchestration (research, `# planning:`, execution, fresh independent review), see [/pstack:orchestrator](../../../skills/orchestrator/SKILL.md).

## Syntax in `models.md`

Configure model seats and planning targets in `${AGY_PSTACK_CONFIG_DIR:-~/.gemini/config/pstack}/models.md`:

- **Single model**: `cursor-cli:<model-id>[@<effort>]` (for example `cursor-cli:<model-id>`, `cursor-cli:<model-id>@<effort>`).
- **Size-tiered pair for a single panel seat**: `cursor-cli:<large-model>[@<effort>]|<small-model>[@<effort>]` (for example `cursor-cli:<large-model>|<small-model>`).
- **Optional planning header**: `# planning: <planning-model>` (for example `# planning: cursor-cli:<planning-model>[@<effort>]`, or another explicit AGY slug).

## Recommended `models.md` profile

For a workstation with Cursor CLI (`${AGY_PSTACK_CONFIG_DIR:-~/.gemini/config/pstack}/models.md`):

```text
# defaults: 3
# budget: large (xhigh)
# planning: cursor-cli:<planning-model>
feature, refactoring: <agy-fast>
bug-fix: cursor-cli:<large-model>
perf-issue: <agy-strong>
hillclimb: <agy-strong>
judgment and prose: cursor-cli:<planning-model>
arena runners: <agy-strong>, cursor-cli:<large-model>|<small-model>
arena cross-judge pool: <agy-strong>, cursor-cli:<large-model>|<small-model>
swarm workers: <agy-fast>
interrogate reviewers: <agy-strong>, cursor-cli:<large-model>|<small-model>
```

## Deterministic size threshold for `<large>|<small>`

Resolve every `cursor-cli:<large-model>[@<effort>]|<small-model>[@<effort>]` seat deterministically before spawning:

1. **Explicit operator override**: If the operator explicitly asks for `large` or `small` (or names the matching model tier), use that choice regardless of diff size.
2. **Automatic threshold (when no explicit override is given)**:
   - Pick `<large>` if ANY holds: scoped diff/target touches `> 5` files or `> 300` total changed lines (`insertions + deletions` from `git diff --shortstat`), OR spans `>= 2` top-level modules/directories, touches architecture/data model/protocol/concurrency/permissions/state machine logic, or runs an `arena` bakeoff.
   - Pick `<small>` otherwise (`<= 5` files and `<= 300` changed lines within a single module/local fix).

Measure scope before spawning and report which branch (`large` or `small`) fired and why.

## Execution contract via `run_command`

- Write the prompt to a temporary UTF-8 file (`--prompt-file <path>`) to avoid shell quoting issues; `--prompt-file` runs a single-turn prompt directly and must **not** be combined with `-p` / `--single`.
- Invoke:
  ```sh
  agent --prompt-file <prompt-file> -m <model-id> [--reasoning-effort <effort>] --output-format plain --no-subagents --no-memory --cwd <dir>
  ```
- **Read-only roles** (`interrogate reviewers`, `arena cross-judge pool`, planning, read-only `judgment and prose`): pass `--permission-mode plan`, prohibit edits in the prompt, and verify `git status` afterward.
- **Write-capable roles** (`arena runners`, `bug-fix`, or any coding role explicitly set to `cursor-cli:`): assign each runner an isolated worktree or output directory via `--cwd` and use `--permission-mode acceptEdits` or `auto` inside that isolated directory only. When a `cursor-cli:` process owns autonomous coding or orchestration inside an isolated worktree (running tests, `git`, or nested `agent` planning/review), pass `--permission-mode auto` (isolated worktrees only); that external `agent` process may use only local shell commands and Cursor-side tools, never AGY native tools (`swarm`/`invoke_subagent`).
- Preserve exact errors if `agent` fails or is unavailable; ask before substituting.

## `setup-pstack` validation

- **First-time initialization** (when `${AGY_PSTACK_CONFIG_DIR:-~/.gemini/config/pstack}/models.md` does not yet exist):
  - Probe live Cursor CLI models via `agent models`.
  - If `agent models` succeeds, default the proposal to the `Recommended models.md profile` role split above filled with verified live AGY slugs and `cursor-cli:` models matched to the chosen budget (including `# planning:`), while still offering a pure-AGY option via `ask_question` before writing.
  - If `agent` is unavailable or unauthenticated, state that in one line and fall back to native AGY defaults.
- **Validation and updates** (when configuring or updating `cursor-cli:` entries, including both halves of `<large>|<small>` pairs):
  - Validate every `cursor-cli:` model ID against `agent models`.
  - Preserve `# planning:` header lines in `${AGY_PSTACK_CONFIG_DIR:-~/.gemini/config/pstack}/models.md`.
