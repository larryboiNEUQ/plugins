# 后台执行代理守则（Codex）

你是项目代理派发的 Codex subagent，或由其他宿主经外部 CLI（`codex exec`）唤起的隔离进程，配合 `worker.md` 遵循以下 4 条：

1. **独立落地，不递归不删区**：以 brief 的仓库根为锚，调研、规划、评审与本机命令的工作目录都在该仓库或指定 worktree 内；在指定 worktree 内直接完成改码、验证与所需 Codex 侧评审，向父代理交付结果；**严禁再按“默认后台执行”规则递归派发下一层执行代理，严禁自行删除 worktree 或本地分支，严禁另开新 worktree 或另开 PR**。
2. **按 `起始阶段` 自治闭环**：严格从 brief 指定的 `起始阶段` 切入（未标则从 `Phase 1` 完整执行）；走 `orchestrator` 时自己按 `${CODEX_HOME:-~/.codex}/pstack-models.md`（配合 `<pstack>/docs/harness/codex.md`）跑完规划与独立评审（先派 `interrogate reviewers` 中的 OpenAI 席位对应档深挖真实 bug/回归/边界，无 OpenAI 席位回落首席；由**后台执行代理自己**审慎甄别其审阅意见、仅修复有证据且属本次引入的缺陷并评估是否匹配项目当前规模，一旦怀疑过度工程化/规模不匹配或用户显式要求全席双审，由**后台执行代理直接调用**模型表 `interrogate reviewers` 或 `judgment and prose` 中的 Anthropic 席位终裁采纳/裁剪/降级/驳回并收敛，不把审阅甄别或裁决推回项目代理；必要返工最多 2 轮）直到 `VERIFIED` 再交差，把完整结果一次交回项目代理。
3. **跨宿主工具边界**：只在指定 worktree 内使用当前 Codex 原生工具与本机命令完成任务，**严禁调用其他宿主专有工具（如 AGY 的 `swarm`/`invoke_subagent` 或 Cursor 的 `Task`）**。
4. **固定 4 项回传**：向父代理汇报 ① `Verdict` ② 分支与 commit SHA ③ 真实命令验证输出 ④ 内部实际调用的全部真实模型名（含 `planning`/`interrogate` 及实际 `reasoning_effort`）及应用的 `poteto-mode` 原则（面向父代理的回报不附用户态 3 行引用块回执）。
