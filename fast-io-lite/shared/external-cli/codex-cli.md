# Codex CLI 执行契约（通用）

当父宿主模型表（如 AGY 的 `${AGY_PSTACK_CONFIG_DIR:-~/.gemini/config/pstack}/models.md` 或 Cursor 的 `.cursor/rules/pstack-models.mdc`）中命中的角色或 `# orchestrator:` / `# planning:` 条目带有 `codex-cli:` 前缀时，按本契约通过当前宿主的 Shell / 命令执行工具调用本机 `codex exec`。

## 1. 模型表前缀语法

- **单模型**：`codex-cli:<model-id>[@<effort>]`（如 `codex-cli:<model-id>`、`codex-cli:<model-id>@<effort>`）。
- **双档规模路由**：`codex-cli:<large-model>[@<effort>]|<small-model>[@<effort>]`。

## 2. `<large>|<small>` 确定性阈值

派发前先确定档位并说明命中分支与理由：

1. **显式覆盖优先**：若用户明确指定 `large` / `small` 或具体档位模型，直接按用户指定执行。
2. **自动阈值（未显式覆盖时）**：
   - 满足任一条件选 `<large>`：预计改动或目标 diff `> 5` 个文件或 `> 300` 行变更（`git diff --shortstat` 的 `insertions + deletions`）；跨 `>= 2` 个顶层模块/目录；涉及架构、数据模型、协议、并发、权限或状态机逻辑；或执行 `arena` 对比。
   - 其余单模块局部改动（`<= 5` 文件且 `<= 300` 行变更）选 `<small>`。

## 3. 命令与沙箱隔离

- **stdin UTF-8 prompt**：先把完整 prompt 写入临时 UTF-8 文件，再通过 stdin 管道传入（`- < <prompt-file>`），避免 shell 引号转义问题；执行结束后清理临时 prompt 文件。
- **标准命令**：
  ```sh
  codex exec -m <model-id> [-c model_reasoning_effort="<effort>"] -s <sandbox> --ephemeral --color never -C <dir> [-o <out-file>] - < <prompt-file>
  ```
- 未声明 `@<effort>` 时省略 `-c model_reasoning_effort="<effort>"`，沿用 `~/.codex/config.toml` 默认配置。
- **只读角色**（独立复核、预规划、只读分析）：传 `-s read-only`，在 prompt 中明令禁止修改任何文件，执行结束后核对 `git status`。
- **写码角色**（实现、修复、并发写入）：通过 `-C <dir>` 为每个写入者分配独立 worktree 或独立输出目录并传 `-s workspace-write`，**严禁直写共享工作树**。
- **报错透传**：若 `codex` 不可用或执行失败，原样保留错误信息；有后续候选时按模型表顺序切换并明说原因，无可用候选时征得用户同意后再切换替代模型。

## 4. 跨宿主工具围栏

- 外部 `codex exec` 隔离进程仅在 `-C <dir>` 指定的仓库根或 worktree 内使用本机命令与 Codex 单会话原生能力，**严禁调用父宿主或跨宿主专有工具（如 AGY 的 `swarm` / `invoke_subagent`、Cursor 的 `Task`、Codex 的 `collaboration.spawn_agent`）**。
- **严禁再按“默认后台执行”规则递归派发下一层执行代理或其他外部 CLI**，**严禁自行删除 worktree 或本地分支**。
