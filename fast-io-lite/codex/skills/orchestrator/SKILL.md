---
name: orchestrator
description: Coordinator-style top-level orchestration mode for complex or high-stakes tasks. Separates fact gathering, pre-work planning, execution, and fresh independent review across configured roles without hardcoding models or enumerating downstream skills.
disable-model-invocation: true
---

# Orchestrator

Codex-native coordinator mode parallel to `poteto-mode` (`<pstack>/skills/poteto-mode/SKILL.md` resolved from the active skills catalog, using `<pstack>/docs/harness/codex.md` as the Codex harness adapter). Routes roles via `${CODEX_HOME:-~/.codex}/pstack-models.md` and Codex native subagents (`collaboration.spawn_agent` or the host's actual subagent tool, passing `model` and `reasoning_effort` separately with `fork_turns="none"`), plus prefix-driven external CLI contracts via Shell, without hardcoding models or enumerating downstream skills.

## Prefix-driven external CLI routing

- **Native Codex slugs**: Run via Codex native subagents (`collaboration.spawn_agent` or the host's actual subagent tool, passing `model` and `reasoning_effort` separately with `fork_turns="none"`).
- **External CLI prefixes (`<prefix>:`)**: Read the matching execution contract on demand before spawning via Shell:
  - `agy-cli:` → `${CODEX_HOME:-~/.codex}/fast-io-lite/external-cli/agy-cli.md`
  - `cursor-cli:` → `${CODEX_HOME:-~/.codex}/fast-io-lite/external-cli/cursor-cli.md`
  - Switch comma-separated candidates in order when primary is unavailable; preserve exact errors on failure and ask before substituting another model or host. When a reviewer or judge seat resolves to a cross-vendor `agy-cli:` or `cursor-cli:` model, it satisfies genuine cross-family review/judging.

## Precedence and scope

- **Craft vs. phase ownership**: Downstream `pstack` skills and playbooks govern *craft* (repro, binary search, TDD, baselines, principles). `orchestrator` governs *phase ownership* (research, planning, execution, review). On conflict, `orchestrator` wins; all other craft steps remain intact.
- **Uniform scope**: Apply this four-phase loop to both **code changes** and **complex read-only work** (bug diagnosis, architecture analysis, design).
- **Pause on irreversible writes**: Stop and ask the operator before force-pushing shared branches, deploying, deleting data, or sending external messages.
- **Repo anchor**: Run every phase (research, planning, execution, review, external CLI, local shell commands) with the target repo root or assigned worktree as working directory; place worktrees under `<repo>/.worktrees/` or an operator-agreed directory via explicit `git worktree add`. Ask when the target repo is ambiguous.
- **Cross-host tool fence**: Use only current-host native tools and local shell commands across Phases 1–4 — never call foreign parent-host tools (AGY `swarm` / `invoke_subagent`, Cursor `Task`, or Codex `collaboration.spawn_agent` when hosted outside Codex) or recursively dispatch external CLIs.
- **Dynamic effort and concurrency**: Follow the dynamic `reasoning_effort` ladder (`low < medium < high < xhigh`) from `<pstack>/docs/harness/codex.md` per task (pass `model` and `reasoning_effort` separately; never append effort or `-fast` suffixes to a model ID). Respect the host's concurrency cap (including the parent), queue excess panel seats instead of dropping them, and collect child results before returning.

## Four-phase closed loop

### Phase 1 — Research (Fact Gathering)

Gather verified file paths, line references, constraints, or reproduction evidence before planning.

- **Parallel reads**: Fan out independent read-only research concurrently across disjoint areas via Codex subagents (`fork_turns="none"` when overriding model or `reasoning_effort`, queuing within the host concurrency limit); require concise summaries with exact paths rather than raw logs.
- **Read-only worker fence**: Tell research subagents to report findings only and never modify files, then verify `git status` afterward (behavioral fence, not an extra OS sandbox).

### Phase 2 — Pre-work Planning (`# planning:`)

Send a self-contained fact packet (goal, verified paths, constraints, open questions) to `# planning:` in `${CODEX_HOME:-~/.codex}/pstack-models.md` via a fresh read-only Codex subagent (`fork_turns="none"`, separate `model` and `reasoning_effort`) or, for `<prefix>:` external CLI targets, via Shell in read-only mode per `${CODEX_HOME:-~/.codex}/fast-io-lite/external-cli/<prefix>.md`.

- Require **falsifiable acceptance predicates** (exact command and expected exit/output) and a **before-change baseline** for bug fixes or performance work.
- Persist multi-step plans or decision trails to a scratch/plan file so state survives context compaction.
- Explicitly prohibit writes in the brief and verify `git status` afterward. If `# planning:` is absent, fall back to `judgment and prose` (or the `main session` if unconfigured) with the same requirements.
- Skip Phase 2 only for trivial 1-2 step tasks or when the implementation plan is already settled in the Project Agent's handoff, and state why.

### Phase 3 — Orchestration and Execution (`main session` + on-demand delegates)

The `main session` (Project Agent, or delegated worker executing a settled brief) owns the global goal and drives execution.

- **Direct vs. delegated**: Execute single-stream routine edits, local repro, and test runs directly (Phase 4 guarantees review separation). Delegate parallel disjoint workstreams, worktree-isolated code edits, or context-heavy slices via Codex subagents (`fork_turns="none"` for model/effort overrides, with explicit `git worktree add` under `<repo>/.worktrees/` or operator-agreed directory for concurrent writers) or an external CLI per `${CODEX_HOME:-~/.codex}/fast-io-lite/external-cli/<prefix>.md` in an isolated worktree.
- **Isolated writes**: Assign each file a single writer across all worktrees, and give each parallel writer its own explicit `git worktree`.
- **Continue vs. spawn fresh**: Prefer spawning a fresh subagent on phase changes, new modules, or drifted workers; reuse an idle subagent (`followup_task` / `send_message` when exposed) only on high context overlap (such as retrying a failure in its existing worktree).
- **Worker brief contract**: Start every delegated kickoff with `Read <poteto-mode-dir>/worker.md before anything else.` (and include `${CODEX_HOME:-~/.codex}/fast-io-lite/worker-rules.md` for background execution delegates, plus `<pstack>/docs/harness/codex.md` and `${CODEX_HOME:-~/.codex}/pstack-models.md` when needed). Make each brief **self-contained and What-only** (the user's verbatim request, goal and settled constraints, target repo root, entry pointers, start phase, worktree/scope fence, acceptance command) — never pass "based on prior findings"; do not add deliverables, tests, or gates the user did not ask for (a coordinator summary is not user approval), and leave repo-discoverable logic and implementation steps to the worker unless `Phase 3` settles the edit verbatim. Forbid unrequested gates, out-of-scope refactors, worktree/branch deletion, new worktree creation, PR/MR creation unless explicitly requested by the user, and irreversible writes (force-push, deploy, delete data); require concise summaries back.

### Phase 4 — Fresh Independent Review (`interrogate reviewers`)

Before declaring done, send the final artifact (code diff or read-only report) through a **fresh**, read-only sequential on-demand review (`OpenAI` deep dive → executing session's critical screening → `Anthropic` adjudication on demand, via Codex subagent with `fork_turns="none"` or external CLI in read-only mode per `${CODEX_HOME:-~/.codex}/fast-io-lite/external-cli/<prefix>.md`, write-prohibited brief, verified with `git status` afterward). Never reuse implementation context or rubber-stamp self-reports.

- **Step 1 — `OpenAI` deep dive (`small` / `large` tier)**: Start with the `OpenAI` seat in `interrogate reviewers` (each native seat runs as a fresh subagent queued within the host concurrency limit and each `<prefix>:` seat runs per `${CODEX_HOME:-~/.codex}/fast-io-lite/external-cli/<prefix>.md`; fall back to the first configured reviewer seat if no `OpenAI` seat is listed, or mark `INCONCLUSIVE` if no seat is available) to hunt for real bugs, regressions, and edge-case risks:
  - **`small` tier** (`<= 5` files and `<= 300` changed lines in one top-level module, or routine read-only report): single-seat read-only `<small>` model from `<large>|<small>` (or the seat's configured model if un-tiered; no worktree).
  - **`large` tier** (`> 5` files, `> 300` changed lines, `>= 2` top-level modules, architecture/data-model/protocol/concurrency/permissions/state-machine changes, or high-risk diagnosis): read-only `<large>` model from `<large>|<small>` (or the seat's configured model if un-tiered; use isolated `git worktree` checkouts only when mutating checks or explicit `/interrogate` require it; otherwise read-only fence + `git status`).
- **Step 2 — Executing session critical screening (no rubber-stamping)**: The executing session itself (the background execution worker, or the foreground session only when explicitly running in foreground — never pushing screening back to the Project Agent) must critically evaluate every finding rather than blindly adopting all feedback. Directly fix defects backed by file/line evidence, diff defect, or repro command that are genuinely introduced or worsened by this change (or fail acceptance predicates); note unrelated pre-existing base issues in one line without blocking. Strictly assess whether each suggestion fits the project's current scale and stage.
- **Step 3 — `Anthropic` final adjudication (on demand or explicit `/interrogate`)**: Whenever the executing session suspects any finding of over-engineering, excessive abstraction, over-defensiveness, or mismatch with the project's current scale — or when the operator explicitly requests `/interrogate` full-panel dual review — the executing session itself invokes the `Anthropic` seat in `interrogate reviewers` (or `judgment and prose` if absent from `interrogate reviewers`; resolve `<prefix>:` external CLI seats per `${CODEX_HOME:-~/.codex}/fast-io-lite/external-cli/<prefix>.md`, queuing within the host concurrency limit) with the disputed findings, relevant diff, and current project-scale context for final adjudication (`adopt`, `trim/simplify`, `downgrade to non-blocking`, or `reject`), and closes the loop using that ruling before reporting back to the Project Agent.
- **Cross-family & same-family review honesty**: Multiple model variants from the same vendor/family still belong to one model family (see `<pstack>/docs/harness/codex.md`). When a reviewer or judge seat resolves to a cross-vendor `agy-cli:` or `cursor-cli:` model (a different vendor/family from the parent, such as an `Anthropic` seat via external CLI), it satisfies genuine cross-family review/judging. Otherwise, when the parent and reviewer/judge pool share a single model family, still run separate independent seats for `interrogate`, explicitly label the review as same-family and disclose the reduced cross-family diversity, and never claim a same-family seat satisfies a cross-family judge gate (for `arena`, skip the cross-family judge as permitted and report the skip rather than falling back to an unconfigured vendor).
- **Convergence cap**: After every finding-driven fix, re-run verification and obtain fresh review of the updated artifact. Cap automatic rework at **2 rounds**; surface unresolved evidence to the operator.

## Final reply contract

1. **Verdict**: `VERIFIED`, `NOT VERIFIED`, or `INCONCLUSIVE` (`INCONCLUSIVE` is never a pass).
2. **Tier and planning**: `small` or `large` (with measured scope), and `# planning:` decisions or skip reason.
3. **Review outcome**: Findings fixed, trimmed, or rejected with evidence (including any `Anthropic` adjudication), pre-existing issues noted, same-family diversity disclosures (if applicable), and review rounds run.
4. **Verification**: Exact before/after or final command outputs on the real artifact (including actual `model` and `reasoning_effort` used per role).
