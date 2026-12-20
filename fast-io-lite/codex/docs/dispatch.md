# 项目代理派发手册（Codex）

获准动手（如“开始做 / 动手改 / 开分支实施 / 按这个做”）时按以下 4 步执行；做完或派完后项目代理立即回到自由态，可自由切回只查讨论或不同模式的下一项任务（**按任务绑定，不锁死整场会话**）。

## Step 1：确认模型表
直读现成 `${CODEX_HOME:-~/.codex}/pstack-models.md`（不复制新表，具体模型名与预算基线一律以该文件为准；`model` 与 `reasoning_effort` 分传，严禁把 effort 或 `-fast` 拼进模型 ID）。

## Step 2：按任务性质二选一

| 档位 | 适用任务 | 执行方式 |
|---|---|---|
| **轻量 / 日常 → 轻量 `poteto-mode`** | 1–2 文件局部小改、已有 `VERIFIED` 分支小追改（核心逻辑追改可顺手补 1 轮 `small` 单席评审）、非代码/数据/配置/文档/Issue 维护、单点明确任务 | 原则 + 真实验证，不强制外调规划和双席评审 |
| **复杂 / 新分支 → `orchestrator`（`${CODEX_HOME:-~/.codex}/skills/orchestrator/SKILL.md`）** | 新开分支的核心代码/口径改动、跨模块改动、架构/接口/状态流设计、疑难 bug 复现排查，或用户显式指定 `/orchestrator` | 四阶段闭环（按 brief 的 `起始阶段` 切入，含独立评审直到 `VERIFIED`） |

- **默认后台，指定才前台**：获准动手后默认派发后台执行代理并立刻把主对话还给用户；仅当用户明确要求“前台直做 / 在主对话做”时才前台执行（建单条 Issue、纯 git 维护等秒级单步可顺手前台完成）。
- **省上下文分工**：派后台时，项目代理**不提前读取**执行 `SKILL.md`，只把路径写进 brief 交后台读；仅前台直做时项目代理才自己读对应 `SKILL.md`、playbook 与适用原则文件。
- **后台自治审阅与终裁**：后台执行代理在独立复核时按 `worker-rules.md` 自行遵循 OpenAI 席位先深挖、后台执行代理自行审慎甄别并在怀疑过度工程化或不适应项目当前规模（或用户显式要求全席双审）时直接调用模型表中的 Anthropic 席位终裁收敛并一次交回（前台直做时当前执行会话同样遵循；项目代理收口时不替后台做二次审阅或甄别）。

## Step 3：工具、模型路由与 `<large>|<small>` 档位解析
按 `${CODEX_HOME:-~/.codex}/pstack-models.md` 的 `# orchestrator: <难>|<简>` 行路由（`orchestrator` 复杂任务走左项，轻量 `poteto-mode` 走右项；缺该行时复杂任务继承父模型、简单任务回落 `swarm workers` 或家族映射；实际模型或 effort 与首选不一致时必须在派发回报里明说，已配置模型失败时保留报错并征询用户，不静默切供应商或改写模型表），并遵循 `<pstack>/docs/harness/codex.md` 机制：

1. **Codex 原生 subagent 派发**：按当前会话实际暴露的 subagent 工具派发（参考运行时为 `collaboration.spawn_agent`，发前先核对工具 schema，不假设不同客户端字段完全一致）；覆写 `model` 或 `reasoning_effort` 时传 `fork_turns="none"`，并将 `model` 与 `reasoning_effort` 分传。
2. **动态 effort 阶梯**：按 `low < medium < high < xhigh` 动态调档（预算基线：`small`→`medium`、`medium`→`high`、`large`→`xhigh`，难题升档封顶 `xhigh`，常规判断降 1 档、机械任务降 2 档以上，并受所选模型实际支持列表约束；显式用户要求优先，不把上一任务调档带入新任务）。
3. **显式 `git worktree` 隔离并发写码**：Codex subagent 不提供宿主托管写隔离；并发写码或需隔离主工作区前，由父代理先在目标仓库 `.worktrees/`（或约定目录）执行显式 `git worktree add`，同一文件仅允许一个写手。
4. **只读围栏 + 事后核查**：纯只读调研、规划与评审 subagent 必须在 brief 中明令禁止修改任何文件，收回结果后用 `git status`（必要时辅以 `git diff`）核对工作区干净。
5. **并发槽位排队**：尊重宿主实际并发上限（含父会话本身）；超出并发槽位的席位按序排队执行，绝不静默丢弃席位，返回前收齐全部子代理结果。
6. **`<large>|<small>` 确定性解析**：未跨顶层模块且预计改动 `<= 5` 文件且 `<= 300` 行选右项 `<small>`，否则选左项 `<large>`。

## Step 4：填 brief 模板与三条防呆

brief 只写 What，按下方 6 要素编写、宜 ≤ 1,500 字符（必须写明 `起始阶段`，缺省默认 `Phase 1`，不私自省略规划；若已设 `CODEX_HOME`，模板中的 `~/.codex` 展开为 `$CODEX_HOME` 绝对路径）；仓库里查得到的代码逻辑、文件内部细节与实现步骤留给后台自行探索判断，仅 `Phase 3` 写入已逐字定死的改法：

```text
Read <pstack>/skills/poteto-mode/worker.md and <绝对路径: ~/.codex/fast-io-lite/worker-rules.md> before anything else.
Also read: <目标 SKILL.md 绝对路径>, <pstack>/docs/harness/codex.md, <绝对路径: ~/.codex/pstack-models.md>
- 目标与已拍板结论：<一句话目标 + 已确认约束 + 入口指针（仓库内文件/符号名）>
- 起始阶段：<Phase 1（完整调研+规划+实施+评审） | Phase 2（跳过调研，保留 # planning:） | Phase 3（改法已逐字定死，直接写码+测试+评审）>
- 仓库根与可写边界：<目标项目仓库根 / worktree 路径 / 分支名 / 禁止触碰范围>
- 验收命令与回传要求：<具体测试/校验命令>；回传 Verdict、分支/SHA、真实命令输出、实际调用的全部真实模型名与 reasoning_effort。
```

**三条防呆**：
1. **重派先停旧**：同一 worktree/分支异常或需重派前，先确认旧后台 subagent 已停止且 `git status` 干净，严禁双写手撞同一 worktree；任务验收完及时回收旧实例。
2. **活跃后台状态表**：仅统计活跃的后台执行代理（Codex subagent），**绝不包含**普通异步 Shell 命令；仅在存在 ≥ 2 个并发后台代理，或于派发、异常、最终收口交还控制权给用户时顺带附 2–4 行紧凑表（`任务/分支 | 模式 | 模型 | 状态`）；单个后台或等待唤醒的中途消息一律不发表格。
3. **Worktree 按需建、落地后清**：仅并发写码或需隔离主工作区时新建 worktree（非代码任务与已有分支追改不建）；**后台禁删自身 worktree/分支**，由项目代理在分支已合入（或已推远端且用户确认/明确丢弃）且工作区干净后，安全回收 worktree 与本地分支，验收未合入时主动提醒。
