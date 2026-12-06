---
name: orchestrator
description: Coordinator-style top-level orchestration mode for complex or high-stakes tasks. Separates fact gathering, pre-work planning, execution, and fresh independent review across configured roles without hardcoding models or enumerating downstream skills.
disable-model-invocation: true
---

# Orchestrator

In Antigravity (AGY), read [the AGY adapter](../../docs/harness/agy.md) before following this skill. It maps Cursor tools, paths, two-tier subagent/swarm delegation, and unsupported features to this host.

Use `/pstack:orchestrator` as a standalone top-level orchestration mode parallel to [poteto-mode](../poteto-mode/SKILL.md) for complex or high-stakes tasks. It routes role execution using `${AGY_PSTACK_CONFIG_DIR:-~/.gemini/config/pstack}/models.md` and [Cursor CLI routing](../../docs/harness/agy-cursor/cursor-cli.md) without hardcoding specific models or enumerating downstream skills.

## Separation of concerns and precedence

- **Craft vs. phase ownership**: Downstream skills and playbooks govern *how to do the craft* (reproduction, binary search, TDD, characterization tests, baselines, engineering principles). `/pstack:orchestrator` governs *who owns each phase* (fact gathering, pre-work planning, execution, and fresh independent review).
- **General precedence rule**: Whenever any existing or future downstream skill or playbook conflicts with this four-phase ownership (such as requiring the main session to own planning and review alone, forcing a redundant single-stream coding subagent, or limiting review to contested designs only), `/pstack:orchestrator` takes precedence. All other craft steps of the downstream skill or playbook remain intact.
- **Uniform scope**: Apply the same four-phase closed loop to both **code changes** and **complex read-only work** (bug reproduction and diagnosis, architecture analysis, multi-phase design).

## Four-phase closed loop

### Phase 1 — Research (Fact Gathering)

Before planning, the `main session` (or a read-only `research` subagent) gathers concrete file paths, line references, constraints, existing patterns, or reproduction evidence. Never ask the planner to speculate without verified facts.

### Phase 2 — Pre-work Planning (`# planning:`)

Feed a self-contained fact packet (goal, verified file paths, constraints, open questions) to the `# planning:` role configured in `models.md` to produce the plan, decomposition, and acceptance criteria.

- When `# planning:` resolves to a native AGY target, run it read-only via native AGY `swarm` or `invoke_subagent` (prohibit edits in the brief and verify `git status` afterward).
- When `# planning:` resolves to a `cursor-cli:` entry, invoke `agent --permission-mode plan` per [Cursor CLI routing](../../docs/harness/agy-cursor/cursor-cli.md).
- Skip Phase 2 only for truly trivial 1-2 step tasks and state the explicit reason.

### Phase 3 — Orchestration and Execution (`main session` + on-demand subagents)

The `main session` owns the global goal and drives execution.

- Single-stream routine implementation, local reproduction, and test runs may execute directly in the `main session`; review separation is guaranteed by Phase 4.
- Delegate to subagents for parallel disjoint workstreams, worktree isolation, or context-heavy slices.
- Every delegated brief must be **self-contained** (goal, exact file paths, scope fence, acceptance command). Never pass vague handoffs such as "based on prior findings".

### Phase 4 — Fresh Independent Review (`interrogate reviewers`)

Before declaring done, send the final artifact (code diff or read-only diagnosis/design report) to a **fresh**, read-only reviewer. Never reuse implementation context and never rubber-stamp self-reports.

- **`small` tier** (`<= 5` files and `<= 300` total changed lines within a single top-level module, or a routine read-only report): run a single-seat read-only `<small>` model resolved from the `cursor-cli:` `<large>|<small>` entry in `interrogate reviewers` (no worktree).
- **`large` tier** (`> 5` files, `> 300` total changed lines, `>= 2` top-level modules, architecture/data-model/protocol/concurrency/permissions/state-machine changes, high-risk complex diagnosis, or explicit `/interrogate`): run the full `interrogate reviewers` multi-model panel (using isolated worktrees for explicit `/interrogate`).
- **Evidence bar and convergence cap**: Act only on findings backed by concrete evidence (file and line reference, diff defect, or reproduction command). Fix valid findings, re-verify, and re-review if substantive logic changed. Cap automatic rework at **2 rounds**; if unresolved after 2 rounds, surface the evidence to the operator.

## Final reply contract

Include in the final reply:

1. **Tier selected**: `small` or `large` (and the measured scope or trigger that selected it).
2. **Planning summary**: Key decisions from `# planning:` (or the explicit reason Phase 2 was skipped).
3. **Review findings and resolution**: Findings from Phase 4, which were fixed or rejected with evidence, and how many review rounds ran.
4. **Verification**: Exact test and command outputs verifying the final state.
