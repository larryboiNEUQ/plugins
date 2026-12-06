# Cursor CLI & Planning Routing (agy-cursor overlay)

This overlay enables optional Cursor CLI (`agent`) model routing and planning delegation for `pstack` in Antigravity (`agy`). Keep the base `harness/agy/pstack` package clean; only `harness/agy-cursor/pstack` includes this file.

For coordinator-style four-phase orchestration (research, `# planning:`, execution, fresh independent review), see [/pstack:orchestrator](../../../skills/orchestrator/SKILL.md).

## Syntax in `models.md`

Configure model seats and planning targets in `${AGY_PSTACK_CONFIG_DIR:-~/.gemini/config/pstack}/models.md`:

- **Single model**: `cursor-cli:<model-id>[@<effort>]` (for example `cursor-cli:claude-opus-5-5@medium`, `cursor-cli:gpt-6.2-astra`, `cursor-cli:gpt-6.2-sol`).
- **Size-tiered pair for a single panel seat**: `cursor-cli:<large-model>[@<effort>]|<small-model>[@<effort>]` (for example `cursor-cli:gpt-6.2-astra|gpt-6.2-sol`).
- **Optional planning header**: `# planning: judgment and prose` (or an explicit seat/slug).

## Recommended `models.md` profile

For a workstation with Cursor CLI (`${AGY_PSTACK_CONFIG_DIR:-~/.gemini/config/pstack}/models.md`):

```text
# defaults: 3
# budget: large (xhigh)
# planning: judgment and prose
feature, refactoring: gemini-4-hydrogen-high
bug-fix: cursor-cli:gpt-6.2-astra
perf-issue: gemini-4-neon-high
hillclimb: gemini-4-neon-high
judgment and prose: cursor-cli:claude-opus-5-5@medium
arena runners: gemini-4-neon-high, cursor-cli:gpt-6.2-astra|gpt-6.2-sol
arena cross-judge pool: gemini-4-neon-high, cursor-cli:gpt-6.2-astra|gpt-6.2-sol
swarm workers: gemini-4-hydrogen-high
interrogate reviewers: gemini-4-neon-high, cursor-cli:gpt-6.2-astra|gpt-6.2-sol
```

## Deterministic size threshold for `<large>|<small>`

Resolve every `cursor-cli:<large-model>[@<effort>]|<small-model>[@<effort>]` seat deterministically before spawning:

1. **Explicit operator override**: If the operator explicitly asks for `large` / `astra` or `small` / `sol`, use that choice regardless of diff size.
2. **Automatic threshold (when no explicit override is given)**:
   - Pick `<large>` if ANY holds: scoped diff/target touches `> 5` files or `> 300` total changed lines (`insertions + deletions` from `git diff --shortstat`), OR spans `>= 2` top-level modules/directories, touches architecture/data model/protocol/concurrency/permissions/state machine logic, or runs an `arena` bakeoff.
   - Pick `<small>` otherwise (`<= 5` files and `<= 300` changed lines within a single module/local fix).

Measure scope before spawning and report which branch (`large` or `small`) fired and why.

## Hard problems & planning ("难问题与规划")

- **Hard/subtle problems**: Route via `judgment and prose` when configured with `cursor-cli:claude-opus-5-5@medium`.
- **Non-trivial planning**: When `# planning:` is set in `models.md`, delegate non-trivial planning (`/architect`, `multi-phase-plan`, `/figure-it-out` workflow design, and explicit planning requests) to the `# planning:` target (`judgment and prose`) with `--permission-mode plan`. Skip for trivial 1-2 file tasks.

## Execution contract via `run_command`

- Write the prompt to a temporary UTF-8 file (`--prompt-file <path>`) to avoid shell quoting issues; `--prompt-file` runs a single-turn prompt directly and must **not** be combined with `-p` / `--single`.
- Invoke:
  ```sh
  agent --prompt-file <prompt-file> -m <model-id> [--reasoning-effort <effort>] --output-format plain --no-subagents --no-memory --cwd <dir>
  ```
- **Read-only roles** (`interrogate reviewers`, `arena cross-judge pool`, planning, read-only `judgment and prose`): pass `--permission-mode plan`, prohibit edits in the prompt, and verify `git status` afterward.
- **Write-capable roles** (`arena runners`, `bug-fix`, or any coding role explicitly set to `cursor-cli:`): assign each runner an isolated worktree or output directory via `--cwd` and use `--permission-mode acceptEdits` or `auto` inside that isolated directory only.
- Preserve exact errors if `agent` fails or is unavailable; ask before substituting.

## `setup-pstack` validation

When configuring or validating `cursor-cli:` entries (including both halves of `<large>|<small>` pairs) in `/pstack:setup-pstack`:

- Validate every `cursor-cli:` model ID against `agent models`.
- Preserve `# planning:` header lines in `${AGY_PSTACK_CONFIG_DIR:-~/.gemini/config/pstack}/models.md`.
