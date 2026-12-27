# 项目代理派发手册（AGY）

获准动手（如“开始做 / 动手改 / 开分支实施 / 按这个做”）时按以下 4 步执行；做完或派完后项目代理立即回到自由态，可自由切回只查讨论或不同模式的下一项任务（**按任务绑定，不锁死整场会话**）。

## Step 1：确认模型表
核对刚刚读取的 `models.md`（默认 `~/.gemini/config/pstack/models.md`，若设置了 `AGY_PSTACK_CONFIG_DIR` 则取 `<AGY_PSTACK_CONFIG_DIR>/models.md`），具体模型名一律以该文件为准。

## Step 2：按任务性质二选一

| 档位 | 适用任务 | 执行方式 |
|---|---|---|
| **轻量 / 日常 → `/pstack:poteto-mode`** | 1–2 文件局部小改、已有 `VERIFIED` 分支小追改（核心逻辑追改可顺手补 1 轮 `small` 单席评审）、非代码/数据/配置/文档/Issue 维护、单点明确任务 | 原则 + 真实验证，不强制外调规划和双席评审 |
| **复杂 / 新分支 → `/fast-io-lite:orchestrator`（本插件 `skills/orchestrator/SKILL.md`）** | 新开分支的核心代码/口径改动、跨模块改动、架构/接口/状态流设计、疑难 bug 复现排查，或用户显式指定 `/orchestrator` | 四阶段闭环（按 brief 的 `起始阶段` 切入，含独立评审直到 `VERIFIED`） |

- **默认后台，指定才前台**：获准动手后默认派发后台执行代理并立刻把主对话还给用户；仅当用户明确要求“前台直做 / 在主对话做”时才前台执行（建单条 Issue、纯 git 维护等秒级单步可顺手前台完成）。
- **省上下文分工**：派后台时，项目代理**不提前读取**执行 `SKILL.md`，只把路径写进 brief 交后台读；仅前台直做时项目代理才自己读对应 `SKILL.md`、playbook 与适用原则文件。
- **独立复核与终裁分工**：后台执行代理在独立复核时按 `worker-rules.md` 自行遵循 OpenAI 先深挖、后台自行审慎甄别并在怀疑过度工程化或不适应项目当前规模时由模型表中的 Anthropic 席位终裁闭环（前台直做时同样遵循，项目代理不在收口时替后台做二次审阅或代为裁决）。

## Step 3：工具与模型路由
按 `models.md` 的 `# orchestrator: <难>|<简>[, <候选难>|<候选简>...]` 行路由（`/fast-io-lite:orchestrator` 走左项，`/pstack:poteto-mode` 走右项；缺该行时复杂任务继承主模型、简单任务回落 `swarm workers`）：

1. **首选**：原生 `swarm` 派发（指定精确模型与合适工作区）。
2. **外部 CLI 按前缀路由**：首项限流/不可用或用户指定外部 CLI 候选（或角色带 `<prefix>:` 前缀，如 `codex-cli:`、`cursor-cli:`）时，按逗号顺序切换，并按前缀按需读取当前已加载插件目录 `<fast-io-lite>`（默认 `~/.gemini/config/plugins/fast-io-lite`，若通过 `--agy-plugin-dir` 安装至自定义目录则取实际安装根；Windows 展开绝对路径）自带的 `docs/external-cli/<prefix>.md`（`codex-cli:` → `<fast-io-lite>/docs/external-cli/codex-cli.md`、`cursor-cli:` → `<fast-io-lite>/docs/external-cli/cursor-cli.md`）执行；外部 CLI 失败或不可用时原样透传错误，未经确认不静默替换模型或宿主；原生 `pstack` 能力（`poteto-mode`、`interrogate`、`worker.md` 等）仍按需参考单宿主 `<pstack>/docs/harness/agy.md`。
3. **透明说明**：实际模型与首选不一致时，必须在派发回报里明说原因与实际模型。
4. **纯只读检索**：继续用只读 `research` subagent，不占 `swarm` 名册。
5. **含 MCP 后台任务**：`swarm` 无 MCP 权限，改走开启 MCP 的 subagent 派发；同样按 `# orchestrator:` 路由并映射到 subagent 可选的精确模型，仅当所选为 subagent 不支持的跨厂商模型（如 Claude）时，按既有候选/回退规则降级或继承主模型，派发时说明实际模型。

## Step 4：填 brief 模板与三条防呆

brief 只写 What，按下方 6 要素编写、宜 ≤ 1,500 字符（必须写明 `起始阶段`，缺省默认 `Phase 1`，不私自省略规划）；仓库里查得到的代码逻辑、文件内部细节与实现步骤留给后台自行探索判断，仅 `Phase 3` 写入已逐字定死的改法：

```text
Read <pstack>/skills/poteto-mode/worker.md and <fast-io-lite>/docs/worker-rules.md before anything else.
Also read: <目标 SKILL.md 绝对路径（如 <fast-io-lite>/skills/orchestrator/SKILL.md 或 <pstack>/skills/poteto-mode/SKILL.md）>, <pstack>/docs/harness/agy.md, <已解析的 models.md 绝对路径>
- 目标与已拍板结论：<一句话目标 + 已确认约束 + 入口指针（仓库内文件/符号名）>
- 起始阶段：<Phase 1（完整调研+规划+实施+评审） | Phase 2（跳过调研，保留 # planning:） | Phase 3（改法已逐字定死，直接写码+测试+评审）>
- 仓库根与可写边界：<目标项目仓库根 / worktree 路径 / 分支名 / 禁止触碰范围>
- 验收命令与回传要求：<具体测试/校验命令>；回传 Verdict、分支/SHA、真实命令输出、实际调用的全部真实模型名。
```

**三条防呆**：
1. **重派先杀旧**：同一 worktree/分支异常或需重派前，先查当前活跃 `swarm` / subagent 状态，停掉旧实例并确认 `git status` 干净，严禁双写手撞同一 worktree；任务验收完及时 `kill` 回收。
2. **活跃后台状态表**：仅统计活跃的后台执行代理（`swarm` / 子代理 / 外部 CLI 进程），**绝不包含**普通 `run_command` 异步命令（`task-xxxx`）；仅在存在 ≥ 2 个并发后台代理，或于派发、异常、最终收口交还控制权给用户时顺带附 2–4 行紧凑表（`任务/分支 | 模式 | 模型 | 状态`）；单个后台或等待唤醒的中途消息一律不发表格。
3. **Worktree 按需建、落地后清**：仅并发写码或需隔离主工作区时新建 worktree（非代码任务与已有分支追改不建）；**后台禁删自身 worktree/分支**，由项目代理在分支已合入（或已推远端且用户确认/明确丢弃）且工作区干净后，安全回收 worktree 与本地分支，验收未合入时主动提醒。
