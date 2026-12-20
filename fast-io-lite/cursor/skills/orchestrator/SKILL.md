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

Before declaring done, run a **sequential, on-demand fresh independent review** via read-only `Task` reviewers (`readonly: true`). Never reuse implementation context or rubber-stamp self-reports.

- **Step 1 — OpenAI deep-dive first (`small` / `large` tier)**:
  - **`small` tier** (`<= 5` files and `<= 300` changed lines in one top-level module, or routine read-only report): send the final artifact (code diff or read-only report) to a single fresh `readonly: true` `Task` using the **OpenAI** seat's `<small>` model from `<large>|<small>` in `interrogate reviewers` (no worktree) to dig for real bugs, regressions, and edge-case risks. If no tiered pair or no OpenAI seat is configured, fall back to the first `interrogate reviewers` seat, or mark `INCONCLUSIVE` if no seat is available.
  - **`large` tier** (`> 5` files, `> 300` changed lines, `>= 2` top-level modules, architecture/data-model/protocol/concurrency/permissions/state-machine changes, or high-risk diagnosis): send the final artifact to a fresh `readonly: true` `Task` (or isolated worktree via `isolation: "worktree"` / `git worktree` if mutating checks are needed) using the **OpenAI** seat's `<large>` model from `interrogate reviewers` to deep-dive real bugs, regressions, and edge-case risks (fall back to the first `interrogate reviewers` seat if no OpenAI seat is configured, or mark `INCONCLUSIVE` if none).
- **Step 2 — Executing session critical screening and blocking boundary**: The executing session (the delegated background worker, or the foreground execution session when explicitly running directly — never deferring vetting back to the Project Agent) must itself critically vet every OpenAI finding rather than accepting suggestions blindly. Fix findings backed by concrete file/line evidence, diff defect, or repro command that are introduced or worsened by this work or fail its acceptance predicates; strictly evaluate whether each recommendation fits the project's current scale and stage. Note unrelated pre-existing base issues in one line without blocking.
- **Step 3 — On-demand Anthropic final arbitration (or explicit `/interrogate` full-panel review)**: Whenever any OpenAI finding is suspected of over-engineering, heavy abstraction, excessive defensiveness, or mismatch with the project's current scale — or when the user explicitly requests a full-panel dual review / `/interrogate` — the executing session directly sends the disputed findings, relevant diff, and current project-scale context to a fresh `readonly: true` `Task` using the **Anthropic** seat configured in `interrogate reviewers` (or `judgment and prose` if `interrogate reviewers` has no Anthropic seat) for final arbitration (**adopt, trim/simplify, downgrade to non-blocking, or reject**), converges on its ruling within the execution loop, and only then returns the final result once to the Project Agent. For explicit `/interrogate` full-panel review, run all configured `interrogate reviewers` seats (using isolated worktrees via `isolation: "worktree"` or `git worktree` for mutating checks, `readonly: true` for non-mutating checks) and let the Anthropic seat arbitrate any over-engineering or scale-fit disputes.
- **Convergence cap**: After every finding-driven fix, re-run verification and obtain fresh review of the updated artifact. Cap automatic rework at **2 rounds**; surface unresolved evidence to the operator.

## Final reply contract

1. **Verdict**: `VERIFIED`, `NOT VERIFIED`, or `INCONCLUSIVE` (`INCONCLUSIVE` is never a pass).
2. **Tier and planning**: `small` or `large` (with measured scope), and `# planning:` decisions or skip reason.
3. **Review outcome**: Findings fixed, trimmed, downgraded, or rejected with evidence (including any Anthropic arbitration rulings), pre-existing issues noted, and review rounds run.
4. **Verification**: Exact before/after or final command outputs on the real artifact.
