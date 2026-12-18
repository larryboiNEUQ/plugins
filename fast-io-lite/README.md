# fast-io-lite

Adapted from `oil-oil/agy-fast-io` for Antigravity CLI (`agy`) and Cursor workspaces — **standalone & self-contained (no automatic `pstack` workflow binding)**:

- 统一双宿主目录结构（`agy/` 与 `cursor/`），保留身份分流、只查门禁、分支门禁、仓库根锚点、1–6 节纯 IO、两块式自主编排派发手册与后台守则，不绑定 `pstack` 自动入口、重只查路由或 3 行轮次回执。
- 直读现有模型表（AGY 读 `~/.gemini/config/pstack/models.md`，Cursor 读 `.cursor/rules/pstack-models.mdc`），不复制模型表；AGY 自带外部 CLI 执行契约（`docs/external-cli/{codex-cli,cursor-cli}.md`），按模型前缀按需加载，不依赖 `pstack/docs/harness/agy.md`。
- 双端对称提供手动触发的四阶段编排技能 `skills/orchestrator/SKILL.md`（`disable-model-invocation: true`），自包含、不自动触发。
- 提供零依赖跨平台 Node ESM 校验与原子同步脚本 `sync.mjs`（macOS / Linux / Windows 通用），并保留参数兼容薄壳 `sync.ps1`。

## Directory Layout

```text
fast-io-lite/
├── README.md
├── sync.mjs                                # 跨平台零依赖校验 + SHA256 原子同步脚本
├── sync.ps1                                # PowerShell 参数兼容薄壳（调用 node sync.mjs）
├── agy/                                    # Antigravity (agy) 插件包
│   ├── plugin.json
│   ├── rules/AGENTS.md
│   ├── docs/
│   │   ├── dispatch.md
│   │   ├── worker-rules.md
│   │   └── external-cli/
│   │       ├── codex-cli.md
│   │       └── cursor-cli.md
│   └── skills/orchestrator/SKILL.md
└── cursor/                                 # Cursor 规则、手册与手动 orchestrator 技能
    ├── .cursor-plugin/plugin.json
    ├── rules/fast-io-lite.mdc
    ├── docs/
    │   ├── dispatch.md
    │   └── worker-rules.md
    └── skills/orchestrator/SKILL.md
```

## Sync & Validate (`sync.mjs` / `sync.ps1`)

`sync.mjs` 在任何写入前执行 fail-closed 校验（全部必填文件与双 `plugin.json` 解析、Cursor 侧禁止 `external-cli/` 检查、反腐化正则扫描、契约标记检查；当 `--target` 包含 `agy` 且本机有 `agy` CLI 时执行 `agy plugin validate --strict --json` 要求零 error/warning），通过后按 SHA256 原子同步并做全量回读校验：

- **`agy` 同步目标**（默认 `~/.gemini/config/plugins/fast-io-lite`）：`plugin.json`、`rules/AGENTS.md`、`docs/dispatch.md`、`docs/worker-rules.md`、`docs/external-cli/codex-cli.md`、`docs/external-cli/cursor-cli.md`、`skills/orchestrator/SKILL.md`。
- **`cursor` 同步目标**（默认上级工作区 `.cursor/`）：`rules/fast-io-lite.mdc`、`fast-io-lite/dispatch.md`、`fast-io-lite/worker-rules.md`、`skills/orchestrator/SKILL.md`（不触碰 `.cursor` 下其他规则文件）。

```sh
# 仅校验，不写入任何文件（macOS / Linux / Windows）
node fast-io-lite/sync.mjs --check-only

# 同步 AGY 与 Cursor（默认 --target all）
node fast-io-lite/sync.mjs

# 仅同步单个宿主，或自定义目标目录
node fast-io-lite/sync.mjs --target agy --agy-plugin-dir <path-to-agy-plugin>
node fast-io-lite/sync.mjs --target cursor --cursor-root <path-to-.cursor>
```

PowerShell 薄壳保持原有参数兼容：

```powershell
pwsh -NoProfile -File .\fast-io-lite\sync.ps1 -CheckOnly
pwsh -NoProfile -File .\fast-io-lite\sync.ps1 -Target all -AgyPluginDir <path> -CursorRoot <path>
```
