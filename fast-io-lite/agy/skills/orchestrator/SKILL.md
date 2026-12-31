---
name: orchestrator
description: Coordinator-style top-level orchestration mode for complex or high-stakes tasks. Separates fact gathering, pre-work planning, execution, and fresh independent review across configured roles without hardcoding models or enumerating downstream skills.
disable-model-invocation: true
---

# Orchestrator

Antigravity-native coordinator mode (`/fast-io-lite:orchestrator`) parallel to `poteto-mode` (`<pstack>/skills/poteto-mode/SKILL.md` in your single-harness `pstack` install, using `<pstack>/docs/harness/agy.md` for native `pstack` capabilities). Routes roles via `${AGY_PSTACK_CONFIG_DIR:-~/.gemini/config/pstack}/models.md` without hardcoding models or enumerating downstream skills.

## Prefix-driven external CLI routing

- **Native AGY slugs**: Run via native AGY `swarm` or `invoke_subagent` per `<pstack>/docs/harness/agy.md`.
- **External CLI prefixes (`<prefix>:`)**: Read the matching execution contract on demand from the active plugin root `<fast-io-lite>` (default `~/.gemini/config/plugins/fast-io-lite`, or custom `--agy-plugin-dir` install root) before spawning:
  - `codex-cli:` → `<fast-io-lite>/docs/external-cli/codex-cli.md`
  - `cursor-cli:` → `<fast-io-lite>/docs/external-cli/cursor-cli.md`
  - Switch comma-separated candidates in order when primary is unavailable; preserve exact errors on failure and ask before substituting another model or host.

## Precedence and scope

- **Craft vs. phase ownership**: Downstream `pstack` skills and playbooks govern *craft* (repro, binary search, TDD, baselines, principles). `/fast-io-lite:orchestrator` governs *phase ownership* (research, planning, execution, review). On conflict, `/fast-io-lite:orchestrator` wins; all other craft steps remain intact.
- **Uniform scope**: Apply this four-phase loop to both **code changes** and **complex read-only work** (bug diagnosis, architecture analysis, design).
- **Pause on irreversible writes**: Stop and ask the operator before force-pushing shared branches, deploying, deleting data, or sending external messages.
- **Repo anchor**: Run every phase (research, planning, execution, review, external CLI) with the target repo root or assigned worktree as working directory; place worktrees under `<repo>/.worktrees/` or an operator-agreed directory (use explicit `git worktree add` if workspace sharing cannot guarantee that). Ask when the target repo is ambiguous.
- **Cross-host tool fence**: When this orchestrator runs inside an external CLI process rather than AGY, use only current-host native tools and local shell commands across Phases 1–4 — never call foreign parent-host tools (AGY `swarm` / `invoke_subagent`, Cursor `Task`, Codex `collaboration.spawn_agent`) or recursively dispatch external CLIs.

## Four-phase closed loop

### Phase 1 — Research (Fact Gathering)

Gather verified file paths, line references, constraints, or reproduction evidence before planning.

- **Parallel reads**: When hosted in AGY, fan out independent read-only research concurrently across disjoint areas via read-only `invoke_subagent` (`research`) or read-only `swarm` (when hosted in an external CLI, use host-native read-only tools/commands); require concise summaries with exact paths rather than raw logs.
- **Read-only worker fence**: Tell research workers to report findings only and never modify files (verify `git status` afterward).

### Phase 2 — Pre-work Planning (`# planning:`)

Send a self-contained fact packet (goal, verified paths, constraints, open questions) to `# planning:` in `models.md`.

- Require **falsifiable acceptance predicates** (exact command and expected exit/output) and a **before-change baseline** for bug fixes or performance work.
- Persist multi-step plans or decision trails to a scratch/plan file so state survives context compaction.
- Run native AGY targets read-only via `swarm` or `invoke_subagent` (verify `git status` afterward); run `<prefix>:` external CLI targets in read-only mode per `<fast-io-lite>/docs/external-cli/<prefix>.md`. If `# planning:` is absent, fall back to `judgment and prose` (or the `main session` if unconfigured) with the same requirements.
- Skip Phase 2 only for trivial 1-2 step tasks or when the implementation plan is already settled in the Project Agent's handoff, and state why.

### Phase 3 — Orchestration and Execution (`main session` + on-demand delegates)

The `main session` (Project Agent, or delegated worker executing a settled brief) owns the global goal and drives execution.

- **Direct vs. delegated**: Execute single-stream routine edits, local repro, and test runs directly (Phase 4 guarantees review separation). Delegate parallel disjoint workstreams, worktree-isolated code edits, or context-heavy slices via native `swarm` / `invoke_subagent` or an external CLI per `<fast-io-lite>/docs/external-cli/<prefix>.md` in an isolated worktree.
- **Isolated writes**: Assign each file a single writer across all worktrees, and give each parallel writer its own worktree.
- **Continue vs. spawn fresh**: Reuse an existing worker via `send_message` (or board `@mention` on `swarm`) only on high context overlap (retrying a failure in its checkout/worktree). Spawn fresh on phase changes, new modules, or drifted workers.
- **Worker brief contract**: Start every delegated kickoff with `Read <poteto-mode-dir>/worker.md before anything else.` (and include `<fast-io-lite>/docs/worker-rules.md` for background execution delegates). Make each brief **self-contained and What-only** (the user's verbatim request, goal and settled constraints, target repo root, entry pointers, start phase, worktree/scope fence, acceptance command) — never pass "based on prior findings"; do not add deliverables, tests, or gates the user did not ask for (a coordinator summary is not user approval), and leave repo-discoverable logic and implementation steps to the worker unless `Phase 3` settles the edit verbatim. Forbid unrequested gates, out-of-scope refactors, and irreversible writes (force-push, deploy, delete data); require concise summaries back.

### Phase 4 — Fresh Independent Review (`interrogate reviewers`)

Before declaring done, send the final artifact (code diff or read-only report) through a **fresh**, read-only sequential on-demand review (`OpenAI` deep dive → executing session's critical screening → `Anthropic` adjudication on demand). Never reuse implementation context or rubber-stamp self-reports.

- **Step 1 — `OpenAI` deep dive (`small` / `large` tier)**: Start with the `OpenAI` seat in `interrogate reviewers` (resolve `<prefix>:` external CLI seats per `<fast-io-lite>/docs/external-cli/<prefix>.md`; fall back to the first configured reviewer seat if no `OpenAI` seat is listed, or mark `INCONCLUSIVE` if no seat is available) to hunt for real bugs, regressions, and edge-case risks:
  - **`small` tier** (`<= 5` files and `<= 300` changed lines in one top-level module, or routine read-only report): single-seat read-only `<small>` model from `<large>|<small>` (or the seat's configured model if un-tiered; no worktree).
  - **`large` tier** (`> 5` files, `> 300` changed lines, `>= 2` top-level modules, architecture/data-model/protocol/concurrency/permissions/state-machine changes, or high-risk diagnosis): read-only `<large>` model from `<large>|<small>` (or the seat's configured model if un-tiered; use isolated worktrees only when mutating checks or explicit `/interrogate` require it).
- **Step 2 — Executing session critical screening (no rubber-stamping)**: The executing session itself (the background execution worker, or the foreground session only when explicitly running in foreground — never pushing screening back to the Project Agent) must critically evaluate every finding rather than blindly adopting all feedback. Directly fix defects backed by file/line evidence, diff defect, or repro command that are genuinely introduced or worsened by this change (or fail acceptance predicates); note unrelated pre-existing base issues in one line without blocking. Strictly assess whether each suggestion fits the project's current scale and stage.
- **Step 3 — `Anthropic` final adjudication (on demand or explicit `/interrogate`)**: Whenever the executing session suspects any finding of over-engineering, excessive abstraction, over-defensiveness, or mismatch with the project's current scale — or when the operator explicitly requests `/interrogate` full-panel dual review — the executing session itself invokes the `Anthropic` seat in `interrogate reviewers` (or `judgment and prose` if absent from `interrogate reviewers`; resolve `<prefix>:` external CLI seats per `<fast-io-lite>/docs/external-cli/<prefix>.md`) with the disputed findings, relevant diff, and current project-scale context for final adjudication (`adopt`, `trim/simplify`, `downgrade to non-blocking`, or `reject`), and closes the loop using that ruling before reporting back to the Project Agent.
- **Convergence cap**: After every finding-driven fix, re-run verification and obtain fresh review of the updated artifact. Cap automatic rework at **2 rounds**; surface unresolved evidence to the operator.

## Final reply contract

1. **Verdict**: `VERIFIED`, `NOT VERIFIED`, or `INCONCLUSIVE` (`INCONCLUSIVE` is never a pass).
2. **Tier and planning**: `small` or `large` (with measured scope), and `# planning:` decisions or skip reason.
3. **Review outcome**: Findings fixed, trimmed, or rejected with evidence (including any `Anthropic` adjudication), pre-existing issues noted, and review rounds run.
4. **Verification**: Exact before/after or final command outputs on the real artifact.
