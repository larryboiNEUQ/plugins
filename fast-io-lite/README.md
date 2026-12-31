# fast-io-lite

Adapted from `oil-oil/agy-fast-io` for Antigravity CLI (`agy`), Cursor, and Codex workspaces:

- **独立自包含、保留完整 `pstack` 流程与回执**：统一三宿主目录结构（`agy/`、`cursor/` 与 `codex/`），保留身份分流、快查前台/深查与重只查后台并复用的只查 2 档门禁、`pstack` 统一入口、合并/删分支门禁、4 步派发手册（含用户原话的 What-only brief 与三条防呆、唤醒自救/3 类收口过滤/多后台合批）、后台守则（含 PR/MR 盯完 CI，AGY 独有 `swarm` 显式 `post_message` 收尾与依赖直通）、末尾 3 行轮次回执、窄搜精读与精简回复。
- **单一事实源（SSOT）与三端外部 CLI 全互通**：外部 CLI 纯执行契约统一维护于 `shared/external-cli/{agy-cli,codex-cli,cursor-cli}.md`（三宿主源目录均不重复存放 `external-cli/`）；AGY、Cursor、Codex 三端 `dispatch.md`、`worker-rules.md` 与 `skills/orchestrator/SKILL.md` 均支持按前缀互调另外两端的外部 CLI，并可配合纯单宿主 `pstack` 使用。
- **跨平台零依赖校验与原子同步**：提供 Node ESM 脚本 `sync.mjs`（以及 Windows 参数兼容薄壳 `sync.ps1`）。

## Directory Layout

```text
fast-io-lite/
├── README.md
├── sync.mjs                                # 跨平台零依赖 Node ESM 校验 + 原子同步脚本
├── sync.ps1                                # Windows PowerShell 参数兼容薄壳（调用 node sync.mjs）
├── shared/
│   └── external-cli/                       # 三端共享外部 CLI 执行契约（单一事实源 SSOT）
│       ├── agy-cli.md
│       ├── codex-cli.md
│       └── cursor-cli.md
├── presets/
│   └── models/                             # 版本化推荐 pstack 模型表快照（不自动同步/不覆盖本机）
│       ├── README.md
│       ├── agy-cursor/
│       │   ├── agy.models.md
│       │   └── cursor.pstack-models.mdc
│       └── agy-codex/
│           ├── agy.models.md
│           └── codex.pstack-models.md
├── agy/                                    # Antigravity (agy) 插件包
│   ├── plugin.json
│   ├── rules/AGENTS.md
│   ├── docs/
│   │   ├── dispatch.md
│   │   └── worker-rules.md
│   └── skills/
│       └── orchestrator/SKILL.md
├── cursor/                                 # Cursor 规则、手册与 orchestrator 技能
│   ├── .cursor-plugin/plugin.json
│   ├── rules/fast-io-lite.mdc
│   ├── docs/
│   │   ├── dispatch.md
│   │   └── worker-rules.md
│   └── skills/
│       └── orchestrator/SKILL.md
└── codex/                                  # Codex 规则、手册与 orchestrator 技能
    ├── rules/AGENTS.md
    ├── docs/
    │   ├── dispatch.md
    │   └── worker-rules.md
    └── skills/
        └── orchestrator/SKILL.md
```

## Recommended Model Presets (`presets/models/`)

`presets/models/` 存放版本化的推荐 `pstack` 跨宿主模型配置快照（当前含 `agy-cursor/` 与 `agy-codex/` 两套套餐，详见 [`presets/models/README.md`](presets/models/README.md)）：

- **`sync.mjs` 不同步该目录、默认不覆盖本机模型表**：核心同步矩阵保持 `all=19`（`agy=7`、`cursor=6`、`codex=6`）不变，且核心插件文件继续执行严格的 `hardcoded-model-name` 反腐化扫描。
- **`sync.mjs` 对 `presets/models/` 单独做轻量格式校验**：检查 5 份文件齐全、4 份模型表均含 `# defaults`/`# budget`/`# orchestrator`/`# planning` 与 9 个角色键、`.mdc` 含合法 `alwaysApply: true` frontmatter、拦截双档重复前缀笔误与私密路径/凭据泄露。
- 套用前请按 [`presets/models/README.md`](presets/models/README.md) 核对本机实时可用模型列表，再手动复制到目标路径。

## Sync & Validate (`sync.mjs` / `sync.ps1`)

`sync.mjs` 在任何写入前执行 fail-closed 校验（必填文件含 `shared/external-cli/{agy-cli,codex-cli,cursor-cli}.md` 与双 `plugin.json` 解析、禁止三端源目录下残留 `external-cli/`、反腐化与自调前缀正则扫描、跨宿主围栏与契约标记检查、`presets/models/` 独立轻量格式校验；当 `--target` 包含 `agy` 且本机有 `agy` CLI 时执行 `agy plugin validate --strict --json`），通过后按矩阵与两阶段 SHA256 原子同步到目标目录（不把宿主自己的 CLI 契约拷给自己，也不把 `presets/` 同步进目标目录；任意阶段失败自动回滚；`--target all` 共 19 文件）：

- **`agy` 同步目标（7 文件）**（默认 `~/.gemini/config/plugins/fast-io-lite`）：`plugin.json`、`rules/AGENTS.md`、`docs/dispatch.md`、`docs/worker-rules.md`、`docs/external-cli/codex-cli.md`、`docs/external-cli/cursor-cli.md`、`skills/orchestrator/SKILL.md`。
- **`cursor` 同步目标（6 文件）**（默认上级工作区 `.cursor/`）：`rules/fast-io-lite.mdc`、`fast-io-lite/dispatch.md`、`fast-io-lite/worker-rules.md`、`fast-io-lite/external-cli/agy-cli.md`、`fast-io-lite/external-cli/codex-cli.md`、`skills/orchestrator/SKILL.md`（不触碰 `.cursor` 下其他规则文件）。
- **`codex` 同步目标（6 文件）**（默认 `$CODEX_HOME` 或 `~/.codex/`）：
  - `codex/rules/AGENTS.md` → `<CodexRoot>/AGENTS.md`（采用 `<!-- fast-io-lite:start --> ... <!-- fast-io-lite:end -->` 标记块幂等原子合并：新建、保留既有内容追加、单对合法标记原地替换并保留区块外用户内容；单边/倒序/多对损坏标记 fail-closed 报错并中止）。
  - `codex/docs/dispatch.md` → `<CodexRoot>/fast-io-lite/dispatch.md`
  - `codex/docs/worker-rules.md` → `<CodexRoot>/fast-io-lite/worker-rules.md`
  - `shared/external-cli/agy-cli.md` → `<CodexRoot>/fast-io-lite/external-cli/agy-cli.md`
  - `shared/external-cli/cursor-cli.md` → `<CodexRoot>/fast-io-lite/external-cli/cursor-cli.md`
  - `codex/skills/orchestrator/SKILL.md` → `<CodexRoot>/skills/orchestrator/SKILL.md`

```sh
# 仅校验，不写入任何文件
node fast-io-lite/sync.mjs --check-only

# 同步 AGY、Cursor 与 Codex（默认 --target all）
node fast-io-lite/sync.mjs

# 仅同步单个宿主，或自定义目标目录
node fast-io-lite/sync.mjs --target agy --agy-plugin-dir <path-to-agy-plugin>
node fast-io-lite/sync.mjs --target cursor --cursor-root <path-to-.cursor>
node fast-io-lite/sync.mjs --target codex --codex-root <path-to-.codex>
```

Windows PowerShell 兼容薄壳（参数与原版一致，内部转发给 `node sync.mjs`）：

```powershell
pwsh -NoProfile -File .\fast-io-lite\sync.ps1 -CheckOnly
pwsh -NoProfile -File .\fast-io-lite\sync.ps1 -Target all
pwsh -NoProfile -File .\fast-io-lite\sync.ps1 -Target cursor -CursorRoot <path-to-.cursor>
pwsh -NoProfile -File .\fast-io-lite\sync.ps1 -Target codex -CodexRoot <path-to-.codex>
```
