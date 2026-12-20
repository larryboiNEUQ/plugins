# Model Configuration Presets (`presets/models/`)

版本化推荐模型配置模板（快照日期：**2026-12-20**），供快速初始化或对照各宿主模型表使用。

> [!IMPORTANT]
> - **`sync.mjs` 不会自动同步或覆盖本机模型表**：`presets/models/` 仅保存在插件源码仓库中作参考模板，执行 `node fast-io-lite/sync.mjs` 时会对其做轻量格式与防泄露校验，但不会把它复制到任何宿主安装目录，也不会覆盖本机已有模型表。
> - **套用前务必核对本机实时可用模型**：模型 ID 与推理档位会随平台更新变化，套用或修改前请先核对实时列表：
>   - **AGY**：运行 `agy models`
>   - **Codex**：查看 `${CODEX_HOME:-~/.codex}/models_cache.json`
>   - **Cursor**：查看 Cursor 设置中的可用模型列表（或 `agent --list-models` / `agent --help`）

## 两套宿主组合套餐

| 套餐目录 | 适用组合 | 模板文件 | 本机目标文件路径 |
| --- | --- | --- | --- |
| `agy-cursor/` | AGY + Cursor 互调 | `agy-cursor/agy.models.md` | `${AGY_PSTACK_CONFIG_DIR:-~/.gemini/config/pstack}/models.md` |
| `agy-cursor/` | AGY + Cursor 互调 | `agy-cursor/cursor.pstack-models.mdc` | 工作区 `.cursor/rules/pstack-models.mdc`（或用户级 `~/.cursor/rules/pstack-models.mdc`） |
| `agy-codex/` | AGY + Codex 互调 | `agy-codex/agy.models.md` | `${AGY_PSTACK_CONFIG_DIR:-~/.gemini/config/pstack}/models.md` |
| `agy-codex/` | AGY + Codex 互调 | `agy-codex/codex.pstack-models.md` | `${CODEX_HOME:-~/.codex}/pstack-models.md` |

## 手动套用方式

按所用宿主组合手动复制对应模板到目标路径，再结合本机实时可用模型与预算偏好按需微调。

```sh
# 示例：套用 agy-codex 套餐（先确认目标文件无需保留旧配置，或先手动备份）
mkdir -p ~/.gemini/config/pstack
cp fast-io-lite/presets/models/agy-codex/agy.models.md ~/.gemini/config/pstack/models.md
cp fast-io-lite/presets/models/agy-codex/codex.pstack-models.md "${CODEX_HOME:-$HOME/.codex}/pstack-models.md"

# 示例：套用 agy-cursor 套餐
mkdir -p ~/.gemini/config/pstack .cursor/rules
cp fast-io-lite/presets/models/agy-cursor/agy.models.md ~/.gemini/config/pstack/models.md
cp fast-io-lite/presets/models/agy-cursor/cursor.pstack-models.mdc .cursor/rules/pstack-models.mdc
```

## 格式约定与防误配说明

- 每份模型表均需包含 `# defaults`、`# budget`、`# orchestrator`、`# planning` 与 9 个角色键（`feature, refactoring`、`bug-fix`、`perf-issue`、`hillclimb`、`judgment and prose`、`arena runners`、`arena cross-judge pool`、`swarm workers`、`interrogate reviewers`）。
- Cursor `.mdc` 模板需保留标准 YAML frontmatter（`description` 与唯一 `alwaysApply: true`）。
- 外部 CLI 前缀（`agy-cli:`、`codex-cli:`、`cursor-cli:`）采用 `<prefix>:<large>|<small>` 双档规模路由时，**仅在首端写一次前缀**（例如 `cursor-cli:gpt-6.3-astra|gpt-6.2-sol`），切勿在 `|` 后重复写前缀。
- 严禁在版本化模板中写入个人绝对路径或任何 API Key / Token 等凭据。
