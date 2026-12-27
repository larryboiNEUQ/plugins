# 项目代理派发手册（AGY）

获准动手（如“开始做 / 动手改 / 开分支实施 / 按这个做”）时按下方 2 块派发；做完或派完后项目代理立即回到自由态，可自由切回只查讨论或下一项任务（**按任务绑定，不锁死整场会话**）。

## 1. 怎么派：路由与编排原则

- **默认后台，指定才前台**：获准动手后默认派发后台执行代理并立刻把主对话还给用户；仅当用户明确要求“前台直做 / 在主对话做”时才前台执行（建单条 Issue、纯 git 维护等秒级单步可顺手前台完成）。
- **直读现成模型表与自主编排**：核对刚刚读取的 `${AGY_PSTACK_CONFIG_DIR:-~/.gemini/config/pstack}/models.md`（不复制新表），具体模型名一律以该文件为准。按其中的 `# orchestrator: <难>|<简>[, <候选难>|<候选简>...]` 行路由主后台模型（复杂/跨模块/高风险任务走左项，轻量/常规局部改动走右项；缺该行时复杂任务继承主模型、简单任务回落 `swarm workers`）。后台代理直接参考该模型表的角色配置，按任务复杂度自主编排调研、规划、实现、验证与独立复核闭环；仅当用户显式调用 `/fast-io-lite:orchestrator` 时，才在 brief 中附带当前插件自带的 `skills/orchestrator/SKILL.md`（默认 `~/.gemini/config/plugins/fast-io-lite/skills/orchestrator/SKILL.md`，派后台时不提前预读，前台直做时才读）。后台执行代理在独立复核时按 `worker-rules.md` 遵循 OpenAI 先深挖、后台自行审慎甄别并在怀疑过度工程化、防御过度或不适应项目当前规模（或用户显式要求全席双审）时自行调用模型表中 `interrogate reviewers` 或 `judgment and prose` 的 Anthropic 席位终裁并收敛闭环（前台直做时由当前执行会话同样遵循，项目代理不在收口时替后台做甄别或二次审阅）。
- **跨 harness 工具路由**：
  1. **按候选顺序解析执行载体**：从 `# orchestrator:` 当前候选出发——若为原生 AGY 模型名，首选原生 `swarm` 派发（指定精确模型与合适工作区）；若当前候选带外部 CLI 前缀（`codex-cli:` 对应 `docs/external-cli/codex-cli.md`，`cursor-cli:` 对应 `docs/external-cli/cursor-cli.md`，默认 `~/.gemini/config/plugins/fast-io-lite/docs/external-cli/<prefix>.md`，不预读未命中文档，不依赖其他插件文档），按需读取对应契约并通过本机命令执行。
  2. **限流与不可用降级（含失败透传）**：仅当当前候选限流或不可用时，才按逗号顺序切换到下一个候选（切换后同样按其是否带 `<prefix>:` 前缀选择原生 `swarm` 或对应 `docs/external-cli/<prefix>.md`）；外部 CLI 不可用或执行失败时原样保留错误信息，无可用后续候选时征得用户同意再切替代模型。
  3. **透明说明**：实际模型与首选不一致时，必须在派发回报里明说原因与实际模型。
  4. **纯只读检索**：继续用只读 `research` subagent，不占 `swarm` 名册。
  5. **含 MCP 后台任务**：`swarm` 无 MCP 权限，改走开启 MCP 的 subagent 派发；同样按 `# orchestrator:` 路由并映射到 subagent 可选的精确模型，仅当所选为 subagent 不支持的跨厂商模型（如 Claude）时，按既有候选/回退规则降级或继承主模型，派发时说明实际模型。

## 2. 交什么与三条防呆

brief 只写 What，按下方模板编写、宜 ≤ 1,500 字符（把当前插件根与模型表解析为绝对路径，Windows 展开绝对路径）；仓库里查得到的代码逻辑、文件内部细节与实现步骤留给后台自行探索判断，仅在改法已逐字定死时写入具体改法：

```text
Read <绝对路径: <fast-io-lite>/docs/worker-rules.md> before anything else.
Model table: <绝对路径: ${AGY_PSTACK_CONFIG_DIR:-~/.gemini/config/pstack}/models.md>
- 目标与已拍板约束：<一句话目标 + 已确认约束 + 入口指针（仓库内文件/符号名）>
- 仓库根与可写边界：<目标项目仓库根 / worktree 路径 / 分支名 / 禁止触碰范围>
- 验收命令与回传要求：<具体测试/校验命令>；回传结论、分支与 commit SHA、真实命令输出、实际调用的模型（如有）。
```

**三条防呆**：
1. **重派先杀旧**：同一 worktree/分支异常或需重派前，先查当前活跃 `swarm` / subagent 状态，停掉旧实例并确认 `git status` 干净，严禁双写手撞同一 worktree；任务验收完及时 `kill` 回收。
2. **活跃后台状态表**：仅统计活跃的后台执行代理（`swarm` / 子代理 / 外部 CLI 进程），**绝不包含**普通 `run_command` 异步命令（`task-xxxx`）；仅在存在 ≥ 2 个并发后台代理，或于派发、异常、最终收口交还控制权给用户时顺带附 2–4 行紧凑表（`任务/分支 | 模型 | 状态`）；单个后台或等待唤醒的中途消息一律不发表格。
3. **Worktree 按需建、落地后清**：仅并发写码或需隔离主工作区时新建 worktree（非代码任务与已有分支追改不建）；**后台禁删自身 worktree/分支**，由项目代理在分支已合入（或已推远端且用户确认/明确丢弃）且工作区干净后，安全回收 worktree 与本地分支，验收未合入时主动提醒。
