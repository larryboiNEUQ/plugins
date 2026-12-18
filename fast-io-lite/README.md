# fast-io-lite

Adapted from `oil-oil/agy-fast-io` for Antigravity CLI (`agy`) and Cursor workspaces:

- 统一双宿主目录结构（`agy/` 与 `cursor/`），保留窄搜精读、先查后改、精简回复、派发手册与后台守则。
- 去除桌面端命令白名单限制，提供幂等校验与原子同步脚本 `sync.ps1`。

## Directory Layout

```text
fast-io-lite/
├── README.md
├── sync.ps1                                # 校验 + 原子同步脚本
├── agy/                                    # Antigravity (agy) 插件包
│   ├── plugin.json
│   ├── rules/AGENTS.md
│   └── docs/
│       ├── dispatch.md
│       └── worker-rules.md
└── cursor/                                 # Cursor 规则、手册与 orchestrator 技能
    ├── .cursor-plugin/plugin.json
    ├── rules/fast-io-lite.mdc
    ├── docs/
    │   ├── dispatch.md
    │   └── worker-rules.md
    └── skills/orchestrator/SKILL.md
```

## Sync & Validate (`sync.ps1`)

`sync.ps1` 在任何写入前执行 fail-closed 校验（必填文件与双 `plugin.json` 解析、反腐化正则扫描、契约标记检查（brief 模板的仓库根/只写 What 栏位、各层仓库根锚点以及 `cursor/skills/orchestrator/SKILL.md` 契约仍在）；当 `-Target` 包含 `agy` 且本机有 `agy` CLI 时执行 `agy plugin validate --strict --json`），通过后按 SHA256 原子同步到目标目录：

- **`agy` 同步目标**（默认 `~/.gemini/config/plugins/fast-io-lite`）：`plugin.json`、`rules/AGENTS.md`、`docs/dispatch.md`、`docs/worker-rules.md`。
- **`cursor` 同步目标**（默认上级工作区 `.cursor/`）：`rules/fast-io-lite.mdc`、`fast-io-lite/dispatch.md`、`fast-io-lite/worker-rules.md`、`skills/orchestrator/SKILL.md`（不触碰 `.cursor` 下其他规则文件）。

```powershell
# 仅校验，不写入任何文件
pwsh -NoProfile -File .\fast-io-lite\sync.ps1 -CheckOnly

# 同步 AGY 与 Cursor（默认 -Target all）
pwsh -NoProfile -File .\fast-io-lite\sync.ps1

# 仅同步单个宿主，或自定义目标目录
pwsh -NoProfile -File .\fast-io-lite\sync.ps1 -Target agy
pwsh -NoProfile -File .\fast-io-lite\sync.ps1 -Target cursor -CursorRoot <path-to-.cursor>
```
