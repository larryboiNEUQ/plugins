---
name: orchestrator
description: Manual coordinator-style four-phase orchestration mode for complex or high-stakes tasks. Separates fact gathering, pre-work planning, execution, and fresh independent review across configured roles without hardcoding models.
disable-model-invocation: true
---

# Orchestrator

Standalone Cursor coordinator mode invoked manually when complex or high-stakes work needs a strict four-phase closed loop. Routes roles via `.cursor/rules/pstack-models.mdc` (workspace `.cursor/rules/` first, else `~/.cursor/rules/`) across Cursor `Task` and on-demand external CLI contracts, without hardcoding model names.

## Precedence and scope

- **Prefix-driven execution**: When coordinating inside Cursor, run native Cursor models via `Task`; when a resolved role seat carries an external CLI prefix, read only the matching installed contract under `<CursorRoot>/fast-io-lite/external-cli/` on demand (default `.cursor/fast-io-lite/external-cli/agy-cli.md` for `agy-cli:`, `.cursor/fast-io-lite/external-cli/codex-cli.md` for `codex-cli:`) and execute via `Shell` per contract. Fall back along comma-separated candidates only when the active seat is rate-limited or unavailable; preserve external CLI errors verbatim and state any fallback model and reason (ask the operator before substituting an unlisted model). If this skill runs inside an isolated external CLI process, execute all phases using host-native capabilities and local commands only (never call AGY `swarm`/`invoke_subagent`, Cursor `Task`, or Codex `collaboration.spawn_agent`).
- **Uniform scope**: Apply this four-phase loop to both **code changes** and **complex read-only work** (bug diagnosis, architecture analysis, design).
- **Pause on irreversible writes**: Stop and ask the operator before force-pushing shared branches, deploying, deleting data, or sending external messages.
- **Repo anchor**: Run every phase (research, planning, execution, review, external CLI) with the target repo root or assigned worktree as working directory; place worktrees under `<repo>/.worktrees/` or an operator-agreed directory (use an explicit `git worktree` if host-managed `isolation` cannot guarantee that). Ask when the target repo is ambiguous.

## Four-phase closed loop

### Phase 1 — Research (Fact Gathering)

Gather verified file paths, line references, constraints, or reproduction evidence before planning.

- **Parallel reads**: Fan out independent read-only research concurrently across disjoint areas via `Task` (`readonly: true`, `run_in_background: true`); require concise summaries with exact paths rather than raw logs.
- **Read-only worker fence**: Tell research workers to report findings only and never modify files.

### Phase 2 — Pre-work Planning (`# planning:`)

Send a self-contained fact packet (goal, verified paths, constraints, open questions) to `# planning:` in `pstack-models.mdc`.

- Require **falsifiable acceptance predicates** (exact command and expected exit/output) and a **before-change baseline** for bug fixes or performance work.
- For write tasks, persist multi-step plans or decision trails to a scratch/plan file so state survives context compaction; for strictly read-only tasks, keep the plan in the conversation without writing repository files.
- When coordinating inside Cursor, run native `# planning:` targets via a read-only `Task` (`readonly: true`, `run_in_background: true`), and run prefixed external CLI targets (`agy-cli:` / `codex-cli:`) in read-only mode via `Shell` per their matching `<CursorRoot>/fast-io-lite/external-cli/<prefix>.md` contract (verifying `git status` afterward). If `# planning:` is absent, fall back to `judgment and prose` (or the `main session` if unconfigured) with the same requirements.
- Skip Phase 2 only for trivial 1-2 step tasks or when the implementation plan is already settled verbatim in the handoff, and state why.

### Phase 3 — Orchestration and Execution (`main session` + on-demand workers)

The `main session` (Project Agent, or delegated worker executing a settled brief) drives execution.

- **Direct vs. delegated**: Execute single-stream routine edits, local repro, and test runs directly (Phase 4 guarantees review separation); delegate parallel disjoint workstreams, worktree-isolated code edits, or context-heavy slices via `Task` (`run_in_background: true`, with `isolation: "worktree"` or an explicit `git worktree` for writers) or via `Shell` for prefixed external CLI targets (`agy-cli:` / `codex-cli:`) inside their own explicit `git worktree`. When running inside an isolated external CLI process, execute directly inside the assigned worktree using host-native tools and local commands only.
- **Isolated writes**: Assign each file a single writer across all worktrees, and give each parallel writer its own worktree.
- **Continue vs. spawn fresh**: Reuse an existing `Task` subagent only on high context overlap (retrying a failure in its checkout/worktree). Spawn fresh on phase changes, new modules, or drifted workers.
- **Worker brief contract**: Start every delegated kickoff with `Read <absolute path to .cursor/fast-io-lite/worker-rules.md> before anything else.` Make each brief **self-contained and What-only** (goal and settled constraints, target repo root, entry pointers, worktree/scope fence, acceptance command) — never pass "based on prior findings"; leave repo-discoverable logic and implementation steps to the worker unless already settled verbatim. Forbid unrequested gates, out-of-scope refactors, worktree/branch deletion, and irreversible writes; require concise summaries back.

### Phase 4 — Fresh Independent Review (`interrogate reviewers`)

Before declaring done, send the final artifact (code diff or read-only report) to a **fresh**, read-only reviewer: use `Task` (`readonly: true`) for native Cursor seats, or run prefixed external CLI seats (`agy-cli:` / `codex-cli:`) in read-only mode via `Shell` per `<CursorRoot>/fast-io-lite/external-cli/<prefix>.md` (verifying `git status` afterward). Never reuse implementation context or rubber-stamp self-reports. If running inside an isolated external CLI process where no fresh read-only review invocation is available, report `INCONCLUSIVE` rather than self-approving.

- **`small` tier** (`<= 5` files and `<= 300` changed lines in one top-level module, or routine read-only report): single-seat read-only `<small>` model from `<large>|<small>` in `interrogate reviewers` (no worktree). If no tiered pair is configured, use the first reviewer seat as a fresh read-only check, or mark `INCONCLUSIVE` if no seat is available.
- **`large` tier** (`> 5` files, `> 300` changed lines, `>= 2` top-level modules, architecture/data-model/protocol/concurrency/permissions/state-machine changes, high-risk diagnosis, or explicit full review): full `interrogate reviewers` panel (read-only checks on the target repo/worktree; isolated worktrees via `isolation: "worktree"` or explicit `git worktree` only if verification commands mutate state).
- **Evidence bar and blocking boundary**: Act only on findings proven by file/line evidence, diff defect, or repro command. Block only on defects introduced or worsened by this work or failures against its acceptance predicates; note unrelated pre-existing base issues in one line without blocking.
- **Convergence cap**: After every finding-driven fix, re-run verification and obtain fresh review of the updated artifact. Cap automatic rework at **2 rounds**; surface unresolved evidence to the operator.

## Final reply contract

1. **Verdict**: `VERIFIED`, `NOT VERIFIED`, or `INCONCLUSIVE` (`INCONCLUSIVE` is never a pass).
2. **Tier and planning**: `small` or `large` (with measured scope), and `# planning:` decisions or skip reason.
3. **Review outcome**: Findings fixed or rejected with evidence, pre-existing issues noted, and review rounds run.
4. **Verification**: Exact before/after or final command outputs on the real artifact.
