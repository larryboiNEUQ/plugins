# pstack configuration for Codex

User-selected budget: medium. The starting reasoning_effort is "high" for every configured role; it is a baseline, not a fixed level or a ceiling. Apply the task-based adjustments below before each spawn. Model IDs and reasoning effort are separate parameters; never append effort or speed to a model ID. This configuration applies only to pstack workflows, not the parent chat's model or global reasoning setting.

This user configuration overrides Cursor paths, model defaults, and tool spellings in pstack skills. Read the actual invoked skill and its referenced instructions; preserve its workflow except for the explicit mappings below.

## Role models

# defaults: 3
# budget: medium (high starting level; dynamic)
# orchestrator: gpt-6.3-astra|gpt-6.2-sol, agy-cli:gemini-4-neon-high|gemini-helium-high
# planning: gpt-6.3-astra

- `feature, refactoring`: `agy-cli:gemini-helium-high`
- `bug-fix`: `gpt-6.3-astra`
- `perf-issue`: `agy-cli:gemini-4-neon-high`
- `hillclimb`: `agy-cli:gemini-4-neon-high`
- `judgment and prose`: `agy-cli:claude-opus-5-5-medium`
- `arena runners`: `agy-cli:claude-opus-5-5-medium, gpt-6.3-astra|gpt-6.2-sol`
- `arena cross-judge pool`: `agy-cli:claude-opus-5-5-medium, gpt-6.3-astra|gpt-6.2-sol`
- `swarm workers`: `agy-cli:gemini-helium-high`
- `interrogate reviewers`: `agy-cli:claude-opus-5-5-medium, gpt-6.3-astra|gpt-6.2-sol`

## Dynamic reasoning effort

Preserve poteto-mode's task-based effort selection. Keep each role's configured GPT model; adjust only the separate reasoning_effort parameter.

- Budget-to-baseline mapping: small -> medium; medium -> high; large -> xhigh (legacy unlimited coerces to large / xhigh). Re-running setup updates both the selected budget and baseline consistently.
- Use the pstack ladder low < medium < high < xhigh (no role runs above xhigh in v0.15.46). Do not automatically select max or ultra merely because a Codex model exposes it.
- Start from the budget baseline for each fresh task, not from the previous agent's adjusted level. Raise one step, capped at xhigh, for the hardest or subtlest work; lower one step for ordinary judgment; lower two or more steps for routine mechanical work, bounded by the model's lowest supported level. Explicit task-specific user choices take precedence over these defaults.
- With the current medium/high baseline: ordinary implementation uses high; difficult algorithms or subtle concurrency use xhigh; ordinary judgment uses medium; routine mechanical work uses low. These examples do not override an explicit user request.
- Check the selected model's current tool-advertised effort levels before spawning. If the target is unsupported, choose the nearest supported level on this ladder for the same model (prefer lower on a tie) and disclose the adjustment. If an adjusted effort is rejected at runtime, do not retry that rejected setting; retry once at the supported role baseline and disclose it. If the baseline is also unavailable or rejected, report it and ask before substituting a model or provider.
- Preserve the configured swarm workers model for verification. Model routing and reasoning effort are independent. Do not append -fast or effort text to a model ID, or invent a speed parameter that the Codex tool does not expose.
- Pass the selected effort in the actual spawn call and state its reason in the delegate brief. This is a per-subagent choice; it does not change the main chat's model or reasoning setting.

## Scope and precedence

Apply this adapter only when a pstack skill or workflow is invoked, including setup-pstack and nested skill calls. It is a user-authorized Codex override, not an upstream pstack feature. Re-running setup-pstack on Codex must update this file, preserve this adapter, and leave ~/.cursor/rules/pstack-models.mdc untouched. The 9 active role labels above correspond to v0.15.46 setup-pstack's role table (# defaults: 3); retired roles (`how explorer`, `how explainer`, `why investigators`, `why synthesizer`, `hardest tasks`, `reflect tooling`, `reflect judgment, divergent, synthesizer`, `architect runners`) were dropped.

## Codex runtime adapter

- Use collaboration.spawn_agent instead of Cursor Task. For an explicit model or reasoning override use fork_turns="none" and a self-contained prompt with the goal, scope, file ownership, constraints, expected evidence, the relevant skill's absolute path, and this configuration file's absolute path. Ask delegates to read this file before executing pstack steps.
- Use the model and reasoning_effort parameters separately for native Codex seats (`collaboration.spawn_agent`). For entries prefixed with `agy-cli:` (Gemini / Claude routed via local Antigravity CLI), read `${CODEX_HOME:-~/.codex}/fast-io-lite/external-cli/agy-cli.md` and execute via host Shell instead of passing `agy-cli:` IDs to `collaboration.spawn_agent`. Check current tool/CLI availability before each run; if a configured model or external CLI is unavailable, preserve the exact error and follow fallback rules or ask before substituting.
- generalPurpose maps to an ordinary Codex subagent. For poteto-agent or comment-sicko, locate the corresponding agents/<name>.md in the active installed pstack package and instruct the delegate to read and follow it. Supply the active poteto-mode/SKILL.md absolute path when required. Do not assume ~/.cursor/plugins exists or hard-code a package version.
- Spawns are asynchronous. Use collaboration.send_message for steering, followup_task for idle agents, and wait_agent for results. Do not pass unsupported Task fields such as subagent_type, readonly, run_in_background, or environment.
- A readonly role receives an explicit no-write task boundary. This is a behavioral instruction, not an OS sandbox or a claim that MCP access is removed. Preserve the actual host permissions.
- Respect available concurrency slots including the parent. Queue excess panel members without silently dropping them. Each panel list entry still represents one independent run.
- Cross-family review and Arena judging: native GPT seats (`gpt-6.3-astra`, `gpt-6.2-sol`, `gpt-6.1-terra`) all belong to the GPT family. Entries routed through `agy-cli:gemini-*` (Gemini family) or `agy-cli:claude-*` (Claude family) satisfy true cross-family independent review and Arena cross-judge diversity against a GPT parent. If an `agy-cli:` seat is unavailable and a review falls back to GPT-only seats, explicitly disclose the reduced cross-family diversity.
- swarm uses local Codex agents only in this runtime. Disclose the absence of cloud isolation before running it; use disjoint file ownership or separate worktrees for concurrent writes. Do not claim local agents have separate machines.
- Cursor Custom Modes, /loop, Bugbot, and Automations are not provided by this adapter. Report any unavailable required step explicitly; do not invent a successful execution.
- Treat this document as a user-level pstack configuration, not a registered native Codex agent type or a change to plugin source. Keep plugin cache files unmodified.

## Skill and host integration

- Resolve pstack from the current session's skills catalog; read the selected SKILL.md and referenced files locally. A request to run another pstack skill means read and follow that file, not call an imaginary slash-command API. Keep version discovery separate from this configuration.
- Use the available Codex file, shell, search, and patch tools for Cursor Read/Write/Shell operations. AskQuestion maps to the current user-input tool when available, otherwise ask in ordinary chat. If a todo tool is unavailable, maintain a short Markdown checklist and update it at phase boundaries; preserve explicit skipped steps.
- collaboration is the adapter's tested backend. If another Codex host exposes different subagent tools, inspect its actual schema and map the same model/effort, lifecycle, ownership, and concurrency requirements. If those cannot be preserved, report the missing capability rather than claiming this adapter ran unchanged. Never invent tool names or unsupported fields.
- Do not treat a configured role as authorization to write files, send messages, publish, merge, or change permissions. Follow the user's task scope and actual host approval rules. Unavailable proof-producing steps remain unverified; skipping one does not satisfy its downstream gate.
- Cursor transcript paths and Custom Mode persistence are not mapped here. For recall/history tasks use only a verified Codex history source scoped to the requested workspace/session; report unavailable history coverage rather than searching unrelated sessions or fabricating continuity.
- Respect existing user browser preferences. This adapter does not install browser automation, project verification harnesses, TLA+ tooling, or rendering dependencies. Check these when the invoked skill actually needs them.

## Verified model availability at setup

On 2026-12-20:
- Native Codex (`models_cache.json`, `codex-cli 0.179.0`): `gpt-6.3-astra`, `gpt-6.2-astra`, `gpt-6.2-sol`, and `gpt-6.1-terra` (all supporting `low`, `medium`, `high`, and `xhigh` reasoning).
- External AGY CLI (`agy 1.6.x`, via `agy-cli:` per `~/.codex/fast-io-lite/external-cli/agy-cli.md`): `gemini-4-neon-high`, `gemini-helium-high`, `claude-opus-5-5-medium`, and `claude-opus-5-5-high`.

Check live tool/CLI availability before spawning. All 9 active roles plus `# orchestrator:` and `# planning:` have explicit native or `agy-cli:` mappings. Ask before substituting on failure when no configured fallback candidate remains.
