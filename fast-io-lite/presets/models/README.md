# Recommended `pstack` Model Presets

版本化推荐模型配置快照（快照日期：**`2026-12-20`**），按宿主组合提供开箱即用的双端协同角色表，不含任何本机绝对路径或凭据。

> **重要提醒**
> 1. **`sync.mjs` 默认不会同步本目录，也不会覆盖本机已有的模型表**：安装或升级 `fast-io-lite` 插件后，本目录文件仅保留在源码仓库中，需按下方目标路径手动复制/合并套用。
> 2. **套用前务必核对当前宿主的实时可用模型**，确认模型 slug 与推理档位（effort）仍被当前账号与 CLI 版本支持；如有变动请按实际可用清单调整：
>    - **Antigravity (`agy`)**：运行 `agy models`（或查看本机可用模型列表）。
>    - **Codex (`codex`)**：查看 `${CODEX_HOME:-~/.codex}/models_cache.json` 或 Codex CLI 模型列表。
>    - **Cursor**：查看 Cursor 客户端模型列表或运行 `agent models`。

## 套餐一览与目标路径

### 1. `agy-cursor/`（Antigravity + Cursor 协同）

适用于同时使用 Antigravity (`agy`) 与 Cursor，并通过 `cursor-cli:` / `agy-cli:` 互调跨家族席位的环境：

| Preset 文件 | 目标文件路径 |
|---|---|
| `agy-cursor/agy.models.md` | `${AGY_PSTACK_CONFIG_DIR:-~/.gemini/config/pstack}/models.md`（默认 `~/.gemini/config/pstack/models.md`） |
| `agy-cursor/cursor.pstack-models.mdc` | `<workspace>/.cursor/rules/pstack-models.mdc`（工作区级）或 `~/.cursor/rules/pstack-models.mdc`（用户级） |

手动套用示例（macOS / Linux）：

```sh
mkdir -p "${AGY_PSTACK_CONFIG_DIR:-$HOME/.gemini/config/pstack}"
cp fast-io-lite/presets/models/agy-cursor/agy.models.md \
   "${AGY_PSTACK_CONFIG_DIR:-$HOME/.gemini/config/pstack}/models.md"

mkdir -p ~/.cursor/rules
cp fast-io-lite/presets/models/agy-cursor/cursor.pstack-models.mdc \
   ~/.cursor/rules/pstack-models.mdc
```

### 2. `agy-codex/`（Antigravity + Codex 协同）

适用于同时使用 Antigravity (`agy`) 与 Codex，并通过 `codex-cli:` / `agy-cli:` 互调跨家族席位的环境：

| Preset 文件 | 目标文件路径 |
|---|---|
| `agy-codex/agy.models.md` | `${AGY_PSTACK_CONFIG_DIR:-~/.gemini/config/pstack}/models.md`（默认 `~/.gemini/config/pstack/models.md`） |
| `agy-codex/codex.pstack-models.md` | `${CODEX_HOME:-~/.codex}/pstack-models.md`（默认 `~/.codex/pstack-models.md`） |

手动套用示例（macOS / Linux）：

```sh
mkdir -p "${AGY_PSTACK_CONFIG_DIR:-$HOME/.gemini/config/pstack}"
cp fast-io-lite/presets/models/agy-codex/agy.models.md \
   "${AGY_PSTACK_CONFIG_DIR:-$HOME/.gemini/config/pstack}/models.md"

mkdir -p "${CODEX_HOME:-$HOME/.codex}"
cp fast-io-lite/presets/models/agy-codex/codex.pstack-models.md \
   "${CODEX_HOME:-$HOME/.codex}/pstack-models.md"
```

## 格式约定

- 4 份模型表均包含 `# defaults`、`# budget`、`# orchestrator`、`# planning` 及 9 个活跃角色键；Cursor `.mdc` 含 `alwaysApply: true` YAML frontmatter。
- 带外部 CLI 前缀的双档条目写法为 `<prefix>:<large>|<small>`（仅在左侧写一次 `<prefix>:`，竖线右侧不重复前缀）。
- `node fast-io-lite/sync.mjs --check-only` 会自动校验本目录文件完整性、必需键位、`.mdc` frontmatter、双档前缀写法以及私密路径/凭据零泄露。
