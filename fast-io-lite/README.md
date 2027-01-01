# fast-io-lite

Adapted from `oil-oil/agy-fast-io` for Antigravity CLI (`agy`), Cursor, and Codex workspaces — **standalone & self-contained (no automatic `pstack` workflow binding)**:

- 统一三宿主目录结构（`agy/`、`cursor/`、`codex/`）与外部 CLI 单一事实源（`shared/external-cli/`），保留身份分流、快查前台/重查后台并复用的只查门禁、分支门禁、仓库根锚点、1–6 节纯 IO、三块式自主编排派发手册（路由编排、含用户原话的 What-only brief 与三条防呆、唤醒自救/3 类收口过滤/多后台合批）与后台守则（含 PR/MR 盯完 CI，AGY 独有 `swarm` 显式 `post_message` 收尾与依赖直通），不绑定 `pstack` 自动入口、`pstack` 重只查路由或 3 行轮次回执。
- 直读现有模型表（AGY 读 `~/.gemini/config/pstack/models.md`，Cursor 优先读工作区 `.cursor/rules/pstack-models.mdc`，缺失时读 `~/.cursor/rules/pstack-models.mdc`，Codex 读 `${CODEX_HOME:-~/.codex}/pstack-models.md`），不复制模型表；三端全互通共享 `shared/external-cli/{agy-cli,codex-cli,cursor-cli}.md` 单一事实源，同步时按矩阵仅分发“另外两家”的外部 CLI 执行契约（不把宿主自己的 CLI 契约拷给自己，三端源目录下均禁止重复建 `external-cli/`），按模型前缀按需加载，不依赖 `pstack/docs/harness/agy.md`。
- 三端对称提供手动触发的四阶段编排技能 `skills/orchestrator/SKILL.md`（`disable-model-invocation: true`），自包含、不自动触发（均支持按前缀路由到外部 CLI；Codex 侧含动态 effort 阶梯，命中跨厂商 `agy-cli:`/`cursor-cli:` 可满足真正跨家族评审，同家族时诚实标注）。
- 提供零依赖跨平台 Node ESM 校验与两阶段 SHA256 原子同步脚本 `sync.mjs`（macOS / Linux / Windows 通用，支持失败回滚与 Codex `AGENTS.md` 标记块幂等合并），并保留参数兼容薄壳 `sync.ps1`。

## Directory Layout

```text
fast-io-lite/
├── README.md
├── sync.mjs                                # 跨平台零依赖校验 + 两阶段 SHA256 原子同步脚本
├── sync.ps1                                # PowerShell 参数兼容薄壳（调用 node sync.mjs）
├── shared/
│   └── external-cli/                       # 三端互通外部 CLI 单一事实源（SSOT）
│       ├── agy-cli.md
│       ├── codex-cli.md
│       └── cursor-cli.md
├── presets/
│   └── models/                             # 版本化推荐模型配置模板（仅参考与校验，sync.mjs 不自动同步）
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
│   └── skills/orchestrator/SKILL.md
├── cursor/                                 # Cursor 规则、手册与手动 orchestrator 技能
│   ├── .cursor-plugin/plugin.json
│   ├── rules/fast-io-lite.mdc
│   ├── docs/
│   │   ├── dispatch.md
│   │   └── worker-rules.md
│   └── skills/orchestrator/SKILL.md
└── codex/                                  # Codex 规则、手册与手动 orchestrator 技能
    ├── rules/AGENTS.md
    ├── docs/
    │   ├── dispatch.md
    │   └── worker-rules.md
    └── skills/orchestrator/SKILL.md
```

## Model Presets (`presets/models/`)

仓库内提供两套版本化推荐模型配置套餐（`agy-cursor` 与 `agy-codex`，详见 [`presets/models/README.md`](presets/models/README.md)）：

- 仅作参考模板保存在仓库中；`sync.mjs` 对 `presets/models/` 执行轻量格式、双档重复前缀与私密路径/凭据校验，但**绝不将其同步进宿主安装目录，也不会覆盖本机已有模型表**。
- 手动套用前请按 [`presets/models/README.md`](presets/models/README.md) 核对本机实时可用模型（`agy models` / `models_cache.json` / Cursor 模型列表）。

## Sync & Validate (`sync.mjs` / `sync.ps1`)

`sync.mjs` 在任何写入前执行 fail-closed 校验（全部必填文件与双 `plugin.json` 解析、三端源目录禁止重复 `external-cli/` 检查、核心插件反腐化正则与自指前缀扫描、契约标记与唯一 `disable-model-invocation: true` 校验、`presets/models/` 轻量格式与防泄露校验、目标目录重叠与防写回源树检查、`AGENTS.md` 标记块预检；当 `--target` 包含 `agy` 且本机有 `agy` CLI 时执行 `agy plugin validate --strict --json` 要求零 error/warning），通过后按矩阵执行两阶段 SHA256 原子同步（`--target all` 共 19 文件，不含 `presets/`，含全量回读校验与失败回滚）：

- **`agy` 同步目标**（默认 `~/.gemini/config/plugins/fast-io-lite`，共 7 文件）：`plugin.json`、`rules/AGENTS.md`、`docs/dispatch.md`、`docs/worker-rules.md`、`docs/external-cli/codex-cli.md`、`docs/external-cli/cursor-cli.md`、`skills/orchestrator/SKILL.md`。
- **`cursor` 同步目标**（默认上级工作区 `.cursor/`，共 6 文件）：`rules/fast-io-lite.mdc`、`fast-io-lite/dispatch.md`、`fast-io-lite/worker-rules.md`、`fast-io-lite/external-cli/agy-cli.md`、`fast-io-lite/external-cli/codex-cli.md`、`skills/orchestrator/SKILL.md`（不触碰 `.cursor` 下其他规则文件）。
- **`codex` 同步目标**（默认 `$CODEX_HOME` 或 `~/.codex`，共 6 文件）：`AGENTS.md`（以 `<!-- fast-io-lite:start -->` ... `<!-- fast-io-lite:end -->` 标记块幂等原子合并，保留区块外用户内容，遇单边/倒序/多对损坏标记 fail-closed 报错）、`fast-io-lite/dispatch.md`、`fast-io-lite/worker-rules.md`、`fast-io-lite/external-cli/agy-cli.md`、`fast-io-lite/external-cli/cursor-cli.md`、`skills/orchestrator/SKILL.md`。

```sh
# 仅校验，不写入任何文件（macOS / Linux / Windows）
node fast-io-lite/sync.mjs --check-only

# 同步 AGY、Cursor 与 Codex（默认 --target all）
node fast-io-lite/sync.mjs

# 仅同步单个宿主，或自定义目标目录
node fast-io-lite/sync.mjs --target agy --agy-plugin-dir <path-to-agy-plugin>
node fast-io-lite/sync.mjs --target cursor --cursor-root <path-to-.cursor>
node fast-io-lite/sync.mjs --target codex --codex-root <path-to-.codex>

# 安装到 Cursor 用户目录
node fast-io-lite/sync.mjs --target cursor --cursor-root ~/.cursor
```

Cursor 会优先使用目标工作区 `.cursor/` 中的文件，缺少对应文件时回退到 `~/.cursor/`。`pstack-models.mdc` 由用户单独配置，同步命令不创建或更新模型表。

PowerShell 薄壳保持参数兼容：

```powershell
pwsh -NoProfile -File .\fast-io-lite\sync.ps1 -CheckOnly
pwsh -NoProfile -File .\fast-io-lite\sync.ps1 -Target all -AgyPluginDir <path> -CursorRoot <path> -CodexRoot <path>
```
