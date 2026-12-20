# 项目代理派发手册（Codex）

获准动手（如“开始做 / 动手改 / 开分支实施 / 按这个做”）时按以下 4 步执行；做完或派完后项目代理立即回到自由态，可自由切回只查讨论或不同模式的下一项任务（**按任务绑定，不锁死整场会话**）。

## Step 1：确认模型表
直接读取用户现成的 `${CODEX_HOME:-~/.codex}/pstack-models.md`（Windows 展开绝对路径），**不复制或维护第二份模型表**；具体模型 ID、家族映射与预算基线一律以该文件和 `<pstack>/docs/harness/codex.md` 为准。

- **参数分离**：调用 subagent 时必须把 `model` 与 `reasoning_effort` **分开传递**，严禁把 effort 或 `-fast` 拼到模型 ID 末尾；实际可用模型 ID 与支持的 effort 值以当前会话工具 schema 或宿主支持列表为准。

## Step 2：按任务性质二选一

| 档位 | 适用任务 | 执行方式 |
|---|---|---|
| **轻量 / 日常 → 轻量 `poteto-mode`** | 1–2 文件局部小改、已有 `VERIFIED` 分支小追改（核心逻辑追改可顺手补 1 轮 `small` 单席评审）、非代码/数据/配置/文档/Issue 维护、单点明确任务 | 原则 + 真实验证，不强制外调规划和双席评审 |
| **复杂 / 新分支 → `orchestrator`（`${CODEX_HOME:-~/.codex}/skills/orchestrator/SKILL.md`）** | 新开分支的核心代码/口径改动、跨模块改动、架构/接口/状态流设计、疑难 bug 复现排查，或用户显式指定 `orchestrator` | 四阶段闭环（按 brief 的 `起始阶段` 切入，含独立评审直到 `VERIFIED`） |

- **默认后台，指定才前台**：获准动手后默认派发后台执行代理并立刻把主对话还给用户；仅当用户明确要求“前台直做 / 在主对话做”时才前台执行（建单条 Issue、纯 git 维护等秒级单步可顺手前台完成）。
- **省上下文分工**：派后台时，项目代理**不提前读取**执行 `SKILL.md`，只把路径写进 brief 交后台读；仅前台直做时项目代理才自己读对应 `SKILL.md`、`<pstack>/docs/harness/codex.md`、playbook 与适用原则文件。
- **独立复核与终裁分工**：后台执行代理在独立复核时按 `worker-rules.md` 自行遵循 OpenAI 先深挖、后台自行审慎甄别并在怀疑过度工程化或不适应项目当前规模时由模型表中的 Anthropic 席位终裁闭环（前台直做时同样遵循，项目代理不在收口时替后台做二次审阅或代为裁决）。

## Step 3：Codex 原生 subagent 与外部 CLI 路由、动态 effort 与 `<large>|<small>` 解析
按 `${CODEX_HOME:-~/.codex}/pstack-models.md` 的 `# orchestrator: <难>|<简>[, <候选难>|<候选简>...]` 行路由（`orchestrator` 复杂任务走左项，轻量 `poteto-mode` 走右项；缺该行时复杂任务继承父模型、简单任务回落 `swarm workers`；实际模型、effort 或能力缺口与首选不一致时必须在派发回报里明说）：

1. **首选：原生 subagent 与 `fork_turns="none"`**：派发前核对当前会话实际暴露的 subagent 工具（参考运行时为 `collaboration.spawn_agent`，其他 Codex 形态按宿主实际 subagent 工具 schema 调用）。需要覆盖 `model` 或 `reasoning_effort` 时传入 `fork_turns="none"`（全历史 fork 不支持模型/effort 覆盖），并将 `model` 与 `reasoning_effort` 分传；宿主不支持某参数时直接汇报能力缺口，不静默降级。
2. **外部 CLI 按前缀路由**：首项限流/不可用或用户指定外部 CLI 候选（或角色带 `<prefix>:` 前缀：`agy-cli:`、`cursor-cli:`）时，按逗号顺序切换，并按前缀按需读取 `${CODEX_HOME:-~/.codex}/fast-io-lite/external-cli/<prefix>.md`（Windows 展开绝对路径），通过 Shell 按契约调用：
   - `agy-cli:` → `${CODEX_HOME:-~/.codex}/fast-io-lite/external-cli/agy-cli.md`
   - `cursor-cli:` → `${CODEX_HOME:-~/.codex}/fast-io-lite/external-cli/cursor-cli.md`
   - 外部 CLI 失败或不可用时原样透传错误，未经确认不静默替换模型或宿主；当评审/裁判席位命中跨厂商的 `agy-cli:` 或 `cursor-cli:` 模型时，可满足真正跨家族评审要求。
3. **动态 effort 阶梯（`low < medium < high < xhigh`）**：遵循 `<pstack>/docs/harness/codex.md` 的预算起始档（`small` → `medium`、`medium` → `high`、`large` → `xhigh`），每个新任务从基线出发按难度升降（最难升一档上限 `xhigh`、普通判断降一档、机械工作降两档及以上；不跨任务沿用上一次调整值；遇不支持的 effort 取最近支持档并明说）。
4. **`<large>|<small>` 确定性解析**：未跨顶层模块且预计改动 `<= 5` 文件且 `<= 300` 行选右项 `<small>`，否则选左项 `<large>`（用户显式指定档位时优先按用户指定）。
5. **显式 `git worktree` 隔离并发写码**：Codex 本地执行无独立云端隔离机，并发写码或需隔离主工作区时在 `<目标项目仓库根>/.worktrees/`（或约定目录）显式执行 `git worktree add` 分配独立 worktree，严格单文件单写手。
6. **只读围栏与事后 `git status`**：只读调研、规划或评审 subagent 在 brief 中明确禁止任何写入或修改操作，完成后由父代理运行 `git status` 核验工作区干净（属于行为围栏，不假定额外 OS 沙箱）。
7. **并发槽位排队**：遵守当前宿主实际并发上限（计入父会话）；多席位面板超额时按槽位排队执行，绝不擅自丢弃席位，且必须在返回前回收子代理结果。

## Step 4：填 brief 模板与三条防呆

brief 只写 What，按下方 6 要素编写、宜 ≤ 1,500 字符（必须写明 `起始阶段`，缺省默认 `Phase 1`，不私自省略规划）；仓库里查得到的代码逻辑、文件内部细节与实现步骤留给后台自行探索判断，仅 `Phase 3` 写入已逐字定死的改法（若设置了 `CODEX_HOME`，模板中的 `~/.codex` 替换为实际 `<CODEX_HOME>` 绝对路径）：

```text
Read <pstack>/skills/poteto-mode/worker.md and <绝对路径: ~/.codex/fast-io-lite/worker-rules.md> before anything else.
Also read: <目标 SKILL.md 绝对路径（如 ~/.codex/skills/orchestrator/SKILL.md 或 <pstack>/skills/poteto-mode/SKILL.md）>, <pstack>/docs/harness/codex.md, <绝对路径: ~/.codex/pstack-models.md>
- 目标与已拍板结论：<一句话目标 + 已确认约束 + 入口指针（仓库内文件/符号名）>
- 起始阶段：<Phase 1（完整调研+规划+实施+评审） | Phase 2（跳过调研，保留 # planning:） | Phase 3（改法已逐字定死，直接写码+测试+评审）>
- 仓库根与可写边界：<目标项目仓库根 / worktree 路径 / 分支名 / 禁止触碰范围>
- 验收命令与回传要求：<具体测试/校验命令>；回传 Verdict、分支/SHA、真实命令输出、实际调用的全部真实模型名与 reasoning_effort。
```

**三条防呆**：
1. **重派先停旧**：同一 worktree/分支异常或需重派前，先确认旧后台 subagent 已结束或回收且 `git status` 干净，严禁双写手撞同一 worktree。
2. **活跃后台状态表**：仅统计活跃的后台执行代理（Codex subagent / 外部 CLI 进程），**绝不包含**普通异步 Shell 命令；仅在存在 ≥ 2 个并发后台代理，或于派发、异常、最终收口交还控制权给用户时顺带附 2–4 行紧凑表（`任务/分支 | 模式 | 模型 | 状态`）；单个后台或等待唤醒的中途消息一律不发表格。
3. **Worktree 按需建、落地后清**：仅并发写码或需隔离主工作区时新建 worktree（非代码任务与已有分支追改不建）；**后台禁删自身 worktree/分支**，由项目代理在分支已合入（或已推远端且用户确认/明确丢弃）且工作区干净后，安全回收 worktree 与本地分支，验收未合入时主动提醒。
