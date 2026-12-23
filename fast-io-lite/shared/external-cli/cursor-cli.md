# Cursor CLI 执行契约（通用）

当父宿主模型表（如 AGY 的 `${AGY_PSTACK_CONFIG_DIR:-~/.gemini/config/pstack}/models.md` 或 Codex 的 `${CODEX_HOME:-~/.codex}/pstack-models.md`）中命中的角色或 `# orchestrator:` / `# planning:` 条目带有 `cursor-cli:` 前缀时，按本契约通过当前宿主的 Shell / 命令执行工具调用本机 Cursor CLI（`agent`）。

## 1. 模型表前缀语法

- **单模型**：`cursor-cli:<model-id>[@<effort>]`（如 `cursor-cli:<model-id>`、`cursor-cli:<model-id>@<effort>`）。
- **双档规模路由**：`cursor-cli:<large-model>[@<effort>]|<small-model>[@<effort>]`。

## 2. `<large>|<small>` 确定性阈值

派发前先确定档位并说明命中分支与理由：

1. **显式覆盖优先**：若用户明确指定 `large` / `small` 或具体档位模型，直接按用户指定执行。
2. **自动阈值（未显式覆盖时）**：
   - 满足任一条件选 `<large>`：预计改动或目标 diff `> 5` 个文件或 `> 300` 行变更（`git diff --shortstat` 的 `insertions + deletions`）；跨 `>= 2` 个顶层模块/目录；涉及架构、数据模型、协议、并发、权限或状态机逻辑；或执行 `arena` 对比。
   - 其余单模块局部改动（`<= 5` 文件且 `<= 300` 行变更）选 `<small>`。

## 3. 命令与沙箱隔离

先通过 `agent --help` 确认当前本机 CLI 版本支持的参数形式（新版 print-mode 与旧版 `--prompt-file` 择一使用），先把完整 prompt 写入临时 UTF-8 文件避免 shell 引号转义，执行结束后清理临时文件：

- **新版 Cursor CLI（print-mode，经 stdin 传 prompt）**：
  ```sh
  agent -p --output-format text --model <model-id> --workspace <dir> --trust < <prompt-file>
  ```
  - 需要指定推理档位时使用参数化模型格式 `--model '<model-id>[effort=<effort>]'`。
  - **只读角色**（独立复核、预规划、只读分析）：加 `--mode plan`，在 prompt 中明令禁止修改任何文件，执行结束后核对 `git status`。
  - **写码角色**（实现、修复、并发写入）：通过 `--workspace <dir>` 为每个写入者分配独立 worktree 或独立输出目录，仅在隔离目录内加 `--force`（或 `--auto-review`），**严禁直写共享工作树**。
- **旧版 Cursor CLI（`--prompt-file` 形式）**：`--prompt-file` 直接运行单轮 prompt，**严禁与 `-p` / `--single` 同用**：
  ```sh
  agent --prompt-file <prompt-file> -m <model-id> [--reasoning-effort <effort>] --output-format plain --no-subagents --no-memory --cwd <dir>
  ```
  - 未声明 `@<effort>` 时省略 `--reasoning-effort <effort>`。
  - **只读角色**：传 `--permission-mode plan`，在 prompt 中明令禁止修改任何文件，执行结束后核对 `git status`。
  - **写码角色**：通过 `--cwd <dir>` 分配独立 worktree 或独立输出目录，仅在隔离目录内使用 `--permission-mode acceptEdits` 或 `--permission-mode auto`（隔离 worktree 内自主运行测试或 `git` 命令时传 `--permission-mode auto`），**严禁直写共享工作树**。
- **报错透传**：若 `agent` 不可用或执行失败，原样保留错误信息；有后续候选时按模型表顺序切换并明说原因，无可用候选时征得用户同意后再切换替代模型。

## 4. 跨宿主工具围栏

- 外部 `agent` 隔离进程仅在 `--workspace <dir>` / `--cwd <dir>` 指定的仓库根或 worktree 内使用本机命令与 Cursor 单会话原生能力，**严禁调用父宿主或跨宿主专有工具（如 AGY 的 `swarm` / `invoke_subagent`、Cursor 的 `Task`、Codex 的 `collaboration.spawn_agent`）**。
- **严禁再按“默认后台执行”规则递归派发下一层执行代理或其他外部 CLI**，**严禁自行删除 worktree 或本地分支**。
