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

- **共享约定**：先把完整 prompt 写入**无 BOM 的 UTF-8** 临时文件，再按原始字节通过 stdin 传给 `codex exec … -`（避免 shell 引号转义和文本管道改写）；保留可选 `effort`、`-o <out-file>`、`-s <sandbox>`、`-C <dir>`、stderr 与非零退出码，并在 `trap` / `finally` 中清理临时 prompt 文件。
- **POSIX（`sh` / `bash` / `zsh`）**：
  ```sh
  prompt_file="$(mktemp)"
  trap 'rm -f "$prompt_file"' EXIT HUP INT TERM
  printf '%s' "$prompt" > "$prompt_file"
  set -- exec -m "$model"
  if [ -n "${effort:-}" ]; then set -- "$@" -c "model_reasoning_effort=\"$effort\""; fi
  set -- "$@" -s "$sandbox" --ephemeral --color never -C "$dir"
  if [ -n "${out_file:-}" ]; then set -- "$@" -o "$out_file"; fi
  set -- "$@" -
  if codex "$@" < "$prompt_file"; then status=0; else status=$?; fi
  rm -f "$prompt_file"
  trap - EXIT HUP INT TERM
  ```
- **PowerShell 5.1 / 7（Windows 走 `cmd.exe` 原始字节重定向，兼容 npm `codex.cmd`；非 Windows 走 `sh`）**：勿用 `Get-Content | codex` 文本管道（PS 5.1 默认编码与换行处理会破坏字节）。Windows 用 `cmd /d /v:off /c` 配合固定命令串和带双引号的环境变量路径，避免动态拼接注入与 `%`/`!` 二次展开：
  ```powershell
  $promptFile = [IO.Path]::GetTempFileName()
  $prevEnv = @{}
  $vars = [ordered]@{
    CODEX_MODEL   = $model
    CODEX_EFFORT  = $effort
    CODEX_SANDBOX = $sandbox
    CODEX_DIR     = $dir
    CODEX_OUT     = $outFile
    CODEX_PROMPT  = $promptFile
  }
  try {
    [IO.File]::WriteAllText($promptFile, $prompt, [Text.UTF8Encoding]::new($false))
    if ($PSVersionTable.PSVersion.Major -lt 6 -or $IsWindows) {
      $vars.CODEX_BIN = (Get-Command codex -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
      foreach ($k in $vars.Keys) { $prevEnv[$k] = [Environment]::GetEnvironmentVariable($k, 'Process'); [Environment]::SetEnvironmentVariable($k, $vars[$k], 'Process') }
      $cmdLine = '""%CODEX_BIN%" exec -m "%CODEX_MODEL%"'
      if ($effort) { $cmdLine += ' -c "model_reasoning_effort=%CODEX_EFFORT%"' }
      $cmdLine += ' -s "%CODEX_SANDBOX%" --ephemeral --color never -C "%CODEX_DIR%"'
      if ($outFile) { $cmdLine += ' -o "%CODEX_OUT%"' }
      $cmdLine += ' - < "%CODEX_PROMPT%""'
      & cmd.exe /d /v:off /c $cmdLine
    } else {
      foreach ($k in $vars.Keys) { $prevEnv[$k] = [Environment]::GetEnvironmentVariable($k, 'Process'); [Environment]::SetEnvironmentVariable($k, $vars[$k], 'Process') }
      & sh -c 'set -- exec -m "$CODEX_MODEL"; if [ -n "${CODEX_EFFORT:-}" ]; then set -- "$@" -c "model_reasoning_effort=\"$CODEX_EFFORT\""; fi; set -- "$@" -s "$CODEX_SANDBOX" --ephemeral --color never -C "$CODEX_DIR"; if [ -n "${CODEX_OUT:-}" ]; then set -- "$@" -o "$CODEX_OUT"; fi; set -- "$@" -; exec codex "$@" < "$CODEX_PROMPT"'
    }
    $exitCode = $LASTEXITCODE
  } finally {
    foreach ($k in $prevEnv.Keys) { if ($null -eq $prevEnv[$k]) { Remove-Item -LiteralPath "Env:$k" -ErrorAction SilentlyContinue } else { [Environment]::SetEnvironmentVariable($k, $prevEnv[$k], 'Process') } }
    Remove-Item -LiteralPath $promptFile -Force -ErrorAction SilentlyContinue
  }
  ```
- **可选参数**：未声明 `@<effort>` 时将 `effort` 留空以省略 `-c model_reasoning_effort=...`，沿用 `~/.codex/config.toml` 默认值；无需落盘最终回复时将 `out_file` / `$outFile` 留空以省略 `-o`。Windows 示例使用 `-c "model_reasoning_effort=%CODEX_EFFORT%"`（`codex exec -c` 在 TOML 解析失败时按原始字符串处理），避免 `cmd.exe` 内嵌引号转义风险。
- **只读角色**（独立复核、预规划、只读分析）：传 `-s read-only`，在 prompt 中明令禁止修改任何文件，执行结束后核对 `git status`。
- **写码角色**（实现、修复、并发写入）：通过 `-C <dir>` 为每个写入者分配独立 worktree 或独立输出目录并传 `-s workspace-write`，**严禁直写共享工作树**。
- **报错透传**：原样保留 `stderr` 与非零退出码（`status` / `$exitCode`）；`codex` 不可用或执行失败时，有后续候选按模型表顺序切换并明说原因，无可用候选时征得用户同意后再切换替代模型。
- **验收说明**：在临时目录用假 `codex` / `codex.cmd` 直接执行文档示例（不调真实模型），核对无 BOM UTF-8 多行中文/特殊字符/尾换行字节一致、带空格及 `&`、`()`、`^`、`!`、`%` 路径与可选参数 `argv` 准确、`stderr` 与非零退出码透传、临时文件与环境变量已清理，且 `git diff --check` 通过。

## 4. 跨宿主工具围栏

- 外部 `codex exec` 隔离进程仅在 `-C <dir>` 指定的仓库根或 worktree 内使用本机命令与 Codex 单会话原生能力，**严禁调用父宿主或跨宿主专有工具（如 AGY 的 `swarm` / `invoke_subagent`、Cursor 的 `Task`、Codex 的 `collaboration.spawn_agent`）**。
- **严禁再按“默认后台执行”规则递归派发下一层执行代理或其他外部 CLI**，**严禁自行删除 worktree 或本地分支**。
