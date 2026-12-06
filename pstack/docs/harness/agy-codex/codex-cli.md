# Codex CLI & Planning Routing (agy-codex overlay)

This overlay enables optional Codex CLI (`codex exec`) model routing and planning delegation for `pstack` in Antigravity (`agy`). Keep the base `harness/agy/pstack` package clean; only `harness/agy-codex/pstack` includes this file.

## Syntax in `models.md`

Configure model seats and planning targets in `${AGY_PSTACK_CONFIG_DIR:-~/.gemini/config/pstack}/models.md`:

- **Single model**: `codex-cli:<model-id>[@<effort>]` (for example `codex-cli:gpt-6.2-astra`, `codex-cli:gpt-6.2-sol`, `codex-cli:gpt-6.2-astra@high`).
- **Size-tiered pair for a single panel seat**: `codex-cli:<large-model>[@<effort>]|<small-model>[@<effort>]` (for example `codex-cli:gpt-6.2-astra|gpt-6.2-sol`).
- **Optional planning header**: `# planning: gemini-4-neon-high` (or another explicit AGY slug, role key, or `codex-cli:` entry).

## Recommended `models.md` profile

For a personal machine without Cursor CLI:

- **Multi-model review & bakeoff panels** (`interrogate reviewers`, `arena runners`, `arena cross-judge pool`): `gemini-4-neon-high, codex-cli:gpt-6.2-astra|gpt-6.2-sol` (large tasks → `gpt-6.2-astra`, small tasks → `gpt-6.2-sol`).
- **Planning (`# planning:`)**: `gemini-4-neon-high` (retaining dedicated `# planning:` routing via native AGY instead of Cursor CLI).
- **`judgment and prose`**: stays on native AGY (for example `claude-opus-5-5-high` or your configured native AGY model).

## Deterministic size threshold for `<large>|<small>`

Resolve every `codex-cli:<large-model>[@<effort>]|<small-model>[@<effort>]` seat deterministically before spawning:

1. **Explicit operator override**: If the operator explicitly asks for `large` / `astra` or `small` / `sol`, use that choice regardless of diff size.
2. **Automatic threshold (when no explicit override is given)**:
   - Pick `<large>` if ANY holds: scoped diff/target touches `> 5` files or `> 300` total changed lines (`insertions + deletions` from `git diff --shortstat`), OR spans `>= 2` top-level modules/directories, touches architecture/data model/protocol/concurrency/permissions/state machine logic, or runs an `arena` bakeoff.
   - Pick `<small>` otherwise (`<= 5` files and `<= 300` changed lines within a single module/local fix).

Measure scope before spawning and report which branch (`large` or `small`) fired and why.

## Hard problems & planning ("难问题与规划")

- **Non-trivial planning**: When `# planning:` is set in `models.md`, delegate non-trivial planning (`/architect`, `multi-phase-plan`, `/figure-it-out` workflow design, and explicit planning requests) to the `# planning:` target. Skip for trivial 1-2 file tasks.
  - When `# planning:` resolves to a native AGY slug (recommended default `gemini-4-neon-high`) or native role key, run it read-only via AGY native `swarm` or `invoke_subagent` (prohibit edits in the brief and verify `git status` afterward).
  - When `# planning:` resolves to a `codex-cli:` entry, invoke `codex exec` with `-s read-only`.
- **Hard/subtle problems**: Route via `judgment and prose` (native AGY by default, or `codex-cli:` if explicitly configured).

## Execution contract via `run_command`

- Write the prompt to a temporary UTF-8 file and pipe it to stdin (`- < <prompt-file>`) to avoid shell quoting issues.
- Verified CLI flags from `codex exec --help` (`codex-cli 0.167.2`):
  ```sh
  codex exec -m <model-id> [-c model_reasoning_effort="<effort>"] -s <sandbox> --ephemeral --color never -C <dir> [-o <out-file>] - < <prompt-file>
  ```
- **Read-only roles** (`interrogate reviewers`, `arena cross-judge pool`, read-only planning, read-only `judgment and prose`): pass `-s read-only`, prohibit edits in the prompt, and verify `git status` afterward.
- **Write-capable roles** (`arena runners`): assign each runner an isolated worktree or output directory via `-C <dir>` and pass `-s workspace-write` (never write into the shared working tree).
- Preserve exact errors if `codex` fails or is unavailable; ask before substituting.

## `setup-pstack` validation

When configuring or validating `codex-cli:` entries (including both halves of `<large>|<small>` pairs) in `/pstack:setup-pstack`:

- Validate every `codex-cli:` model ID and optional `@<effort>` against `${CODEX_HOME:-~/.codex}/models_cache.json` (`models[].slug` and `supported_reasoning_levels[].effort`) and verify `codex --version` succeeds.
- Preserve `# planning:` header lines in `${AGY_PSTACK_CONFIG_DIR:-~/.gemini/config/pstack}/models.md` and validate its target (native AGY slug via `swarm(action: "models", all: true)` or `agy models`, valid role key, or valid `codex-cli:` entry).
