# fast-io-lite

Adapted from `oil-oil/agy-fast-io` for Antigravity CLI (`agy`) and Cursor workspaces:

- **独立自包含、保留完整 `pstack` 流程与回执**：统一双宿主目录结构（`agy/` 与 `cursor/`），保留身份分流、只查 2 档、`pstack` 统一入口、合并/删分支门禁、末尾 3 行轮次回执、窄搜精读与精简回复。
- **彻底解耦 `pstack` 外部 CLI overlay**：AGY 侧自带前缀驱动的 `/fast-io-lite:orchestrator`（`skills/orchestrator/SKILL.md`）与纯执行契约 `docs/external-cli/{codex,cursor}-cli.md`，可配合纯单宿主 `pstack`（`docs/harness/agy.md`）使用；Cursor 侧保持对称的 `skills/orchestrator/SKILL.md`（不放 `external-cli/`）。
- **跨平台零依赖校验与原子同步**：提供 Node ESM 脚本 `sync.mjs`（以及 Windows 参数兼容薄壳 `sync.ps1`）。

## Directory Layout

```text
fast-io-lite/
├── README.md
├── sync.mjs                                # 跨平台零依赖 Node ESM 校验 + 原子同步脚本
├── sync.ps1                                # Windows PowerShell 参数兼容薄壳（调用 node sync.mjs）
├── agy/                                    # Antigravity (agy) 插件包
│   ├── plugin.json
│   ├── rules/AGENTS.md
│   ├── docs/
│   │   ├── dispatch.md
│   │   ├── worker-rules.md
│   │   └── external-cli/
│   │       ├── codex-cli.md
│   │       └── cursor-cli.md
│   └── skills/
│       └── orchestrator/SKILL.md
└── cursor/                                 # Cursor 规则、手册与 orchestrator 技能
    ├── .cursor-plugin/plugin.json
    ├── rules/fast-io-lite.mdc
    ├── docs/
    │   ├── dispatch.md
    │   └── worker-rules.md
    └── skills/
        └── orchestrator/SKILL.md
```

## Sync & Validate (`sync.mjs` / `sync.ps1`)

`sync.mjs` 在任何写入前执行 fail-closed 校验（必填文件与双 `plugin.json` 解析、禁止 `cursor/docs/external-cli/`、反腐化正则扫描、契约标记检查；当 `--target` 包含 `agy` 且本机有 `agy` CLI 时执行 `agy plugin validate --strict --json`），通过后按 SHA256 原子同步到目标目录：

- **`agy` 同步目标**（默认 `~/.gemini/config/plugins/fast-io-lite`）：`plugin.json`、`rules/AGENTS.md`、`docs/dispatch.md`、`docs/worker-rules.md`、`docs/external-cli/codex-cli.md`、`docs/external-cli/cursor-cli.md`、`skills/orchestrator/SKILL.md`。
- **`cursor` 同步目标**（默认上级工作区 `.cursor/`）：`rules/fast-io-lite.mdc`、`fast-io-lite/dispatch.md`、`fast-io-lite/worker-rules.md`、`skills/orchestrator/SKILL.md`（不触碰 `.cursor` 下其他规则文件）。

```sh
# 仅校验，不写入任何文件
node fast-io-lite/sync.mjs --check-only

# 同步 AGY 与 Cursor（默认 --target all）
node fast-io-lite/sync.mjs

# 仅同步单个宿主，或自定义目标目录
node fast-io-lite/sync.mjs --target agy --agy-plugin-dir <path-to-agy-plugin>
node fast-io-lite/sync.mjs --target cursor --cursor-root <path-to-.cursor>
```

Windows PowerShell 兼容薄壳（参数与原版一致，内部转发给 `node sync.mjs`）：

```powershell
pwsh -NoProfile -File .\fast-io-lite\sync.ps1 -CheckOnly
pwsh -NoProfile -File .\fast-io-lite\sync.ps1 -Target all
pwsh -NoProfile -File .\fast-io-lite\sync.ps1 -Target cursor -CursorRoot <path-to-.cursor>
```
