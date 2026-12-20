# pstack model configuration for Antigravity (AGY) paired with Cursor (`agy-cursor` preset, snapshot 2026-12-20). One line per role.
# `inherit-parent` or `auto` as a value: the role runs on the parent chat model. Alias entries in a panel list still count toward its fan-out.
# defaults: 3
# budget: medium (high)
# orchestrator: gemini-4-neon-high|gemini-helium-high, cursor-cli:gemini-4-neon@high|gemini-helium@high
# planning: cursor-cli:claude-opus-5-5@medium
feature, refactoring: gemini-helium-high
bug-fix: cursor-cli:gpt-6.3-astra
perf-issue: gemini-4-neon-high
hillclimb: gemini-4-neon-high
judgment and prose: cursor-cli:claude-opus-5-5@medium
arena runners: cursor-cli:claude-opus-5-5@medium, cursor-cli:gpt-6.3-astra|gpt-6.2-sol
arena cross-judge pool: cursor-cli:claude-opus-5-5@medium, cursor-cli:gpt-6.3-astra|gpt-6.2-sol
swarm workers: gemini-helium-high
interrogate reviewers: cursor-cli:claude-opus-5-5@medium, cursor-cli:gpt-6.3-astra|gpt-6.2-sol
