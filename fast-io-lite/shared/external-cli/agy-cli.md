# AGY CLI 执行契约（通用）

当父宿主模型表（如 Cursor 的 `.cursor/rules/pstack-models.mdc` 或 Codex 的 `${CODEX_HOME:-~/.codex}/pstack-models.md`）中命中的角色或 `# orchestrator:` / `# planning:` 条目带有 `agy-cli:` 前缀时，按本契约通过当前宿主的 Shell / 命令执行工具调用本机 Antigravity CLI（`agy`）。

## 1. 模型表前缀语法

- **单模型**：`agy-cli:<model-id>[@<effort>]`（如 `agy-cli:<model-id>`、`agy-cli:<model-id>@<effort>`）。
- **双档规模路由**：`agy-cli:<large-model>[@<effort>]|<small-model>[@<effort>]`。
- 模型 ID 优先使用本机 `agy models` 输出的精确 slug。

## 2. `<large>|<small>` 确定性阈值

派发前先确定档位并说明命中分支与理由：

1. **显式覆盖优先**：若用户明确指定 `large` / `small` 或具体档位模型，直接按用户指定执行。
2. **自动阈值（未显式覆盖时）**：
   - 满足任一条件选 `<large>`：预计改动或目标 diff `> 5` 个文件或 `> 300` 行变更（`git diff --shortstat` 的 `insertions + deletions`）；跨 `>= 2` 个顶层模块/目录；涉及架构、数据模型、协议、并发、权限或状态机逻辑；或执行 `arena` 对比。
   - 其余单模块局部改动（`<= 5` 文件且 `<= 300` 行变更）选 `<small>`。

## 3. 命令与沙箱隔离

- **字符串传参铁律**：`agy -p` 必须直接接收字符串参数，**严禁**写 `agy -p - < <prompt-file>`（实测 `-` 会被当作字面消息而非 stdin）。先把完整 prompt 写入临时 UTF-8 文件避免 shell 引号转义，按平台读入字符串传参，执行结束后清理临时 prompt 文件：
  - **POSIX（macOS / Linux）**：
    ```sh
    (cd <dir> && agy -p "$(cat <prompt-file>)" --output-format text --model <model-id> [--effort <effort>] --mode <mode>)
    ```
  - **PowerShell（Windows）**：
    ```powershell
    Push-Location -LiteralPath <dir> -ErrorAction Stop
    try {
      agy -p (Get-Content -Raw -Encoding utf8 <prompt-file>) --output-format text --model <model-id> [--effort <effort>] --mode <mode>
    } finally {
      Pop-Location
    }
    ```
- 未声明 `@<effort>` 时省略 `--effort <effort>`，沿用本机 `agy` 默认配置。
- **只读角色**（独立复核、预规划、只读分析）：传 `--mode plan`（**严禁**同时传 `--disable-slash-commands`，实测会让 `--mode plan` 失效），在 prompt 中明令禁止修改任何文件，执行结束后核对 `git status`。
- **写码角色**（实现、修复、并发写入）：为每个写入者分配独立 worktree 并在其中 `cd <dir>` 后传 `--mode auto`（或 `--mode accept-edits`，可按需加 `--sandbox`），**严禁直写共享工作树，严禁在共享工作树使用 `--dangerously-skip-permissions`**。
- **报错透传**：若 `agy` 不可用、未登录或执行失败，原样保留错误信息；有后续候选时按模型表顺序切换并明说原因，无可用候选时征得用户同意后再切换替代模型。

## 4. 跨宿主工具围栏

- 外部 `agy` 隔离进程仅在 `<dir>` 指定的仓库根或 worktree 内使用本机命令与 AGY 单会话原生能力，**严禁调用父宿主专有工具（如 Cursor 的 `Task`、Codex 的 `collaboration.spawn_agent`）**。
- **严禁再按“默认后台执行”规则递归外派 `swarm` / `invoke_subagent` 或其他外部 CLI**，**严禁自行删除 worktree 或本地分支**。
