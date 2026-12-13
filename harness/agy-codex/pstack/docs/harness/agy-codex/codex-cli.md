# Codex CLI Routing (agy-codex overlay)

This overlay enables optional Codex CLI (`codex exec`) model routing for `pstack` in Antigravity (`agy`).

For coordinator-style four-phase orchestration (research, `# planning:`, execution, fresh independent review), see [/pstack:orchestrator](../../../skills/orchestrator/SKILL.md).

## Syntax in `models.md`

Configure model seats and optional planning targets in `${AGY_PSTACK_CONFIG_DIR:-~/.gemini/config/pstack}/models.md`:

- **Single model**: `codex-cli:<model-id>[@<effort>]` (for example `codex-cli:<model-id>`, `codex-cli:<model-id>@<effort>`).
- **Size-tiered pair for a single panel seat**: `codex-cli:<large-model>[@<effort>]|<small-model>[@<effort>]` (for example `codex-cli:<large-model>|<small-model>`).
- **Optional planning header**: `# planning: gemini-4-neon-high` (example AGY slug; or another explicit AGY slug, role key, or `codex-cli:` entry).

## Recommended `models.md` profile

For a personal machine without Cursor CLI (`${AGY_PSTACK_CONFIG_DIR:-~/.gemini/config/pstack}/models.md`):

```text
# defaults: 3
# budget: large (xhigh)
# planning: <planning-model>
feature, refactoring: <agy-fast>
bug-fix: codex-cli:<large-model>
perf-issue: <agy-strong>
hillclimb: <agy-strong>
judgment and prose: <agy-judgment>
arena runners: <agy-strong>, codex-cli:<large-model>|<small-model>
arena cross-judge pool: <agy-strong>, codex-cli:<large-model>|<small-model>
swarm workers: <agy-fast>
interrogate reviewers: <agy-strong>, codex-cli:<large-model>|<small-model>
```

## Deterministic size threshold for `<large>|<small>`

Resolve every `codex-cli:<large-model>[@<effort>]|<small-model>[@<effort>]` seat deterministically before spawning:

1. **Explicit operator override**: If the operator explicitly asks for `large` or `small` (or names the matching model tier), use that choice regardless of diff size.
2. **Automatic threshold (when no explicit override is given)**:
   - Pick `<large>` if ANY holds: scoped diff/target touches `> 5` files or `> 300` total changed lines (`insertions + deletions` from `git diff --shortstat`), OR spans `>= 2` top-level modules/directories, touches architecture/data model/protocol/concurrency/permissions/state machine logic, or runs an `arena` bakeoff.
   - Pick `<small>` otherwise (`<= 5` files and `<= 300` changed lines within a single module/local fix).

Measure scope before spawning and report which branch (`large` or `small`) fired and why.

## Execution contract via `run_command`

- Write the prompt to a temporary UTF-8 file and pipe it to stdin (`- < <prompt-file>`) to avoid shell quoting issues.
- Verified CLI flags from `codex exec --help`:
  ```sh
  codex exec -m <model-id> [-c model_reasoning_effort="<effort>"] -s <sandbox> --ephemeral --color never -C <dir> [-o <out-file>] - < <prompt-file>
  ```
- Omit `-c model_reasoning_effort="<effort>"` when `@<effort>` is not specified so `~/.codex/config.toml` default effort (`high`) applies.
- **Read-only roles** (`interrogate reviewers`, `arena cross-judge pool`, read-only planning, read-only `judgment and prose`): pass `-s read-only`, prohibit edits in the prompt, and verify `git status` afterward.
- **Write-capable roles** (`arena runners`, `bug-fix`, or any coding role explicitly set to `codex-cli:`): assign each runner an isolated worktree or output directory via `-C <dir>` and pass `-s workspace-write` (never write into the shared working tree). External `codex exec` processes must use local commands and Codex-native capabilities only, never AGY native tools (`swarm`/`invoke_subagent`).
- Preserve exact errors if `codex` fails or is unavailable; ask before substituting.

## `setup-pstack` validation

- **First-time initialization** (when `${AGY_PSTACK_CONFIG_DIR:-~/.gemini/config/pstack}/models.md` does not yet exist):
  - Probe live Codex CLI availability via `codex --version` and `${CODEX_HOME:-~/.codex}/models_cache.json`.
  - If both succeed with usable models, default the proposal to the `Recommended models.md profile` role split above filled with verified live AGY slugs and `codex-cli:` models matched to the chosen budget (including `# planning:`), while still offering a pure-AGY option via `ask_question` before writing.
  - If `codex` is unavailable or unconfigured, state that in one line and fall back to native AGY defaults.
- **Validation and updates** (when configuring or updating `codex-cli:` entries, including both halves of `<large>|<small>` pairs):
  - Validate every `codex-cli:` model ID and optional `@<effort>` against `${CODEX_HOME:-~/.codex}/models_cache.json` (`models[].slug` and `supported_reasoning_levels[].effort`) and verify `codex --version` succeeds.
  - Preserve `# planning:` header lines in `${AGY_PSTACK_CONFIG_DIR:-~/.gemini/config/pstack}/models.md` and validate its target (native AGY slug via `swarm(action: "models", all: true)` or `agy models`, valid role key, or valid `codex-cli:` entry).
