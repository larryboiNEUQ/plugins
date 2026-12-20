---
name: orchestrator
description: Coordinator-style top-level orchestration mode for complex or high-stakes tasks. Separates fact gathering, pre-work planning, execution, and fresh independent review across configured roles without hardcoding models or enumerating downstream skills.
disable-model-invocation: true
---

# Orchestrator

Cursor-native coordinator mode parallel to `poteto-mode` (`skills/poteto-mode/SKILL.md` in your `pstack` install). Routes roles via `.cursor/rules/pstack-models.mdc` (workspace `.cursor/rules/` first, else `~/.cursor/rules/`) and Cursor `Task`, without hardcoding models or enumerating downstream skills.

## Precedence and scope

- **Craft vs. phase ownership**: Downstream skills and playbooks govern *craft* (repro, binary search, TDD, baselines, principles). `orchestrator` governs *phase ownership* (research, planning, execution, review). On conflict, `orchestrator` wins; all other craft steps remain intact.
- **Uniform scope**: Apply this four-phase loop to both **code changes** and **complex read-only work** (bug diagnosis, architecture analysis, design).
- **Pause on irreversible writes**: Stop and ask the operator before force-pushing shared branches, deploying, deleting data, or sending external messages.
- **Repo anchor**: Run every phase (research, planning, execution, review, external CLI) with the target repo root or assigned worktree as working directory; place worktrees under `<repo>/.worktrees/` or an operator-agreed directory (use an explicit `git worktree` if host-managed `isolation` cannot guarantee that). Ask when the target repo is ambiguous.

## Four-phase closed loop

### Phase 1 — Research (Fact Gathering)

Gather verified file paths, line references, constraints, or reproduction evidence before planning.

- **Parallel reads**: Fan out independent read-only research concurrently across disjoint areas via `Task` (`readonly: true`, `run_in_background: true`); require concise summaries with exact paths rather than raw logs.
- **Read-only worker fence**: Tell research workers to report findings only and never modify files.

### Phase 2 — Pre-work Planning (`# planning:`)

Send a self-contained fact packet (goal, verified paths, constraints, open questions) to `# planning:` in `pstack-models.mdc` via a read-only `Task` (`readonly: true`, `run_in_background: true`).

- Require **falsifiable acceptance predicates** (exact command and expected exit/output) and a **before-change baseline** for bug fixes or performance work.
- Persist multi-step plans or decision trails to a scratch/plan file so state survives context compaction.
- If `# planning:` is absent, fall back to `judgment and prose` (or the `main session` if unconfigured) with the same requirements.
- Skip Phase 2 only for trivial 1-2 step tasks or when the implementation plan is already settled in the Project Agent's handoff, and state why.

### Phase 3 — Orchestration and Execution (`main session` + `Task` subagents)

The `main session` (Project Agent, or delegated worker executing a settled brief) drives execution.

- **Direct vs. delegated**: Execute single-stream routine edits, local repro, and test runs directly; delegate parallel disjoint workstreams, worktree-isolated code edits, or context-heavy slices via `Task` (`run_in_background: true`, with `isolation: "worktree"` or an explicit `git worktree` for writers).
- **Isolated writes**: Assign each file a single writer across all worktrees, and give each parallel writer its own worktree.
- **Continue vs. spawn fresh**: Reuse an existing `Task` subagent only on high context overlap (retrying a failure in its checkout/worktree). Spawn fresh on phase changes, new modules, or drifted workers.
- **Worker brief contract**: Start every delegated kickoff with `Read <poteto-mode-dir>/worker.md before anything else.` Make each brief **self-contained and What-only** (goal and settled constraints, target repo root, entry pointers, start phase, worktree/scope fence, acceptance command) — never pass "based on prior findings"; leave repo-discoverable logic and implementation steps to the worker unless `Phase 3` settles the edit verbatim. Forbid unrequested gates, out-of-scope refactors, and irreversible writes (force-push, deploy, delete data); require concise summaries back.

### Phase 4 — Fresh Independent Review (`interrogate reviewers`)

Before declaring done, run a **sequential on-demand review** with **fresh**, read-only `Task` reviewers (`readonly: true`). Never reuse implementation context or rubber-stamp self-reports.

- **Step 1 — OpenAI deep-dive pass (`small` / `large` tier)**: Start with the OpenAI seat in `interrogate reviewers` to dig for real bugs, regressions, and edge-case risks (if no OpenAI seat is configured, fall back to the first reviewer seat, or mark `INCONCLUSIVE` if no seat is available):
  - **`small` tier** (`<= 5` files and `<= 300` changed lines in one top-level module, or routine read-only report): use the `<small>` model from `<large>|<small>` (`readonly: true`, no worktree).
  - **`large` tier** (`> 5` files, `> 300` changed lines, `>= 2` top-level modules, architecture/data-model/protocol/concurrency/permissions/state-machine changes, high-risk diagnosis, or explicit `/interrogate`): use the `<large>` model from `<large>|<small>` (`readonly: true` on non-mutating checks; use isolated worktrees via `isolation: "worktree"` or `git worktree` when `/interrogate` requires isolated checkouts).
- **Step 2 — Execution-session critical screening & evidence bar**: The executing worker / execution coordinator (the active session driving implementation, or foreground execution session — not the Project Agent) must screen OpenAI findings critically itself rather than accepting them blindly. Fix only defects proven by file/line evidence, diff defect, or repro command that are introduced or worsened by this work or fail its acceptance predicates; strictly evaluate whether each recommendation fits the project's current scale and stage; note unrelated pre-existing base issues in one line without blocking.
- **Step 3 — On-demand Anthropic final adjudication**: Whenever any finding is suspected of over-engineering, heavy abstraction, excessive defensiveness, or mismatch with the project's current scale — or when the operator explicitly requests a full dual-seat review — the executing worker / execution coordinator directly invokes a fresh read-only Anthropic seat (`readonly: true`) from the model table (`interrogate reviewers` or `judgment and prose`) with the disputed findings, relevant diff, and current project-scale context for final adjudication (adopt, trim/simplify, downgrade to non-blocking, or reject), converges the closed loop on that adjudication, and hands the finished result back once to the Project Agent without pushing screening or adjudication upstream.
- **Convergence cap**: After every finding-driven fix, re-run verification and obtain fresh review of the updated artifact. Cap automatic rework at **2 rounds**; surface unresolved evidence to the operator.

## Final reply contract

1. **Verdict**: `VERIFIED`, `NOT VERIFIED`, or `INCONCLUSIVE` (`INCONCLUSIVE` is never a pass).
2. **Tier and planning**: `small` or `large` (with measured scope), and `# planning:` decisions or skip reason.
3. **Review outcome**: Findings fixed or rejected with evidence, pre-existing issues noted, and review rounds run.
4. **Verification**: Exact before/after or final command outputs on the real artifact.
