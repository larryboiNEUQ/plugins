# pstack model configuration for Antigravity (AGY). One line per role.
# `inherit-parent` or `auto` as a value: the role runs on the parent chat model. Alias entries in a panel list still count toward its fan-out.
# defaults: 3
# budget: medium (high)
# orchestrator: gemini-4-neon-high|gemini-helium-high, codex-cli:gpt-6.3-astra|gpt-6.2-sol
# planning: gemini-4-neon-high
feature, refactoring: gemini-helium-high
bug-fix: codex-cli:gpt-6.3-astra
perf-issue: gemini-4-neon-high
hillclimb: gemini-4-neon-high
judgment and prose: claude-opus-5-5-medium
arena runners: claude-opus-5-5-medium, codex-cli:gpt-6.3-astra|gpt-6.2-sol
arena cross-judge pool: claude-opus-5-5-medium, codex-cli:gpt-6.3-astra|gpt-6.2-sol
swarm workers: gemini-helium-high
interrogate reviewers: claude-opus-5-5-medium, codex-cli:gpt-6.3-astra|gpt-6.2-sol
