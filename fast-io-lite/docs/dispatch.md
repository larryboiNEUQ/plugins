# 项目代理派发手册（Cursor）

获准动手（如“开始做 / 动手改 / 开分支实施 / 按这个做”）时按以下 4 步执行；做完或派完后项目代理立即回到自由态，可自由切回只查讨论或不同模式的下一项任务（**按任务绑定，不锁死整场会话**）。

## Step 1：确认模型表
核对 `.cursor/rules/pstack-models.mdc`（优先工作区 `.cursor/rules/`，否则 `~/.cursor/rules/`），具体模型名一律以该文件为准。

## Step 2：按任务性质二选一

| 档位 | 适用任务 | 执行方式 |
|---|---|---|
| **轻量 / 日常 → 轻量 `/poteto-mode`** | 1–2 文件局部小改、已有 `VERIFIED` 分支小追改（核心逻辑追改可顺手补 1 轮 `small` 单席评审）、非代码/数据/配置/文档/Issue 维护、单点明确任务 | 原则 + 真实验证，不强制外调规划和双席评审 |
| **复杂 / 新分支 → `orchestrator`（`.cursor/skills/orchestrator/SKILL.md`）** | 新开分支的核心代码/口径改动、跨模块改动、架构/接口/状态流设计、疑难 bug 复现排查，或用户显式指定 `/orchestrator` | 四阶段闭环（按 brief 的 `起始阶段` 切入，含独立评审直到 `VERIFIED`） |

- **默认后台，指定才前台**：获准动手后默认派发后台执行代理并立刻把主对话还给用户；仅当用户明确要求“前台直做 / 在主对话做”时才前台执行（建单条 Issue、纯 git 维护等秒级单步可顺手前台完成）。
- **省上下文分工**：派后台时，项目代理**不提前读取**执行 `SKILL.md`，只把路径写进 brief 交后台读；仅前台直做时项目代理才自己读对应 `SKILL.md`、playbook 与适用原则文件。

## Step 3：工具、模型路由与 `<large>|<small>` 档位解析
按 `pstack-models.mdc` 的 `# orchestrator: <难>|<简>` 行路由（`orchestrator` 复杂任务走左项，轻量 `/poteto-mode` 走右项；缺该行时复杂任务继承父模型、简单任务回落 `swarm workers`；实际模型与首选不一致时必须在派发回报里明说）：

1. **后台执行派发**：原生 `Task(run_in_background: true, model: "<精确slug>", ...)`，改码配 `isolation: "worktree"` 或事先建干净 `git worktree`。
2. **`<large>|<small>` 确定性解析**：未跨顶层模块且预计改动 `<= 5` 文件且 `<= 300` 行选右项 `<small>`，否则选左项 `<large>`。
3. **纯只读检索**：使用 `Task(readonly: true, run_in_background: true)`。

## Step 4：填 brief 模板与三条防呆

brief 按下方 6 要素精简编写（必须写明 `起始阶段`，缺省默认 `Phase 1`，不私自省略规划）：

```text
Read <pstack>/skills/poteto-mode/worker.md and .cursor/fast-io-lite/worker-rules.md before anything else.
Also read: <目标 SKILL.md 路径>, .cursor/rules/pstack-models.mdc
- 目标与已拍板结论：<一句话目标 + 已确认约束>
- 起始阶段：<Phase 1（完整调研+规划+实施+评审） | Phase 2（跳过调研，保留 # planning:） | Phase 3（改法已逐字定死，直接写码+测试+评审）>
- 唯一可写边界：<worktree 路径 / 分支名 / 禁止触碰范围>
- 验收命令与回传要求：<具体测试/校验命令>；回传 Verdict、分支/SHA、真实命令输出、实际调用的全部真实模型名。
```

**三条防呆**：
1. **重派先杀旧**：同一 worktree/分支异常或需重派前，先确认旧后台任务已停止且 `git status` 干净，严禁双写手撞同一 worktree。
2. **活跃后台状态表**：仅统计活跃的后台执行代理（`Task` 子代理），**绝不包含**普通异步 `Shell` 命令；仅在存在 ≥ 2 个并发后台代理，或于派发、异常、最终收口交还控制权给用户时顺带附 2–4 行紧凑表（`任务/分支 | 模式 | 模型 | 状态`）；单个后台或等待唤醒的中途消息一律不发表格。
3. **Worktree 按需建、落地后清**：仅并发写码或需隔离主工作区时新建 worktree（非代码任务与已有分支追改不建）；**后台禁删自身 worktree/分支**，由项目代理在分支已合入（或已推远端且用户确认/明确丢弃）且工作区干净后，安全回收 worktree 与本地分支，验收未合入时主动提醒。
