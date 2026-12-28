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

- **参数模板**（先把完整 prompt 写入**无 BOM 的 UTF-8** 临时文件，按原始字节走 stdin 传给 `- < <prompt-file>`；执行前将 `<model-id>` 替换为受信模型 slug，勿含引号或 shell 元字符）：
  ```sh
  codex exec -m <model-id> [-c model_reasoning_effort="<effort>"] -s <sandbox> --ephemeral --color never -C <dir> [-o <out-file>] - < <prompt-file>
  ```
- **POSIX（`sh` / `bash` / `zsh`，含非 Windows `pwsh`）**：用独立子 shell 隔离 `set --` 与 `trap`，不污染调用方参数与信号处理器；用 `exit_code` 规避 `zsh` 只读变量 `status`；`mktemp` 或写入失败立即停止，退出码原样透传：
  ```sh
  # 先将 "<model-id>" 替换为受信模型 slug
  if (
    prompt_file="$(mktemp)" || exit $?
    trap 'rc=$?; rm -f "$prompt_file"; exit "$rc"' EXIT
    trap 'exit 129' HUP
    trap 'exit 130' INT
    trap 'exit 143' TERM
    printf '%s' "$prompt" > "$prompt_file" || exit $?
    set -- exec -m "<model-id>"
    if [ -n "${effort:-}" ]; then set -- "$@" -c "model_reasoning_effort=\"$effort\""; fi
    set -- "$@" -s "$sandbox" --ephemeral --color never -C "$dir"
    if [ -n "${out_file:-}" ]; then set -- "$@" -o "$out_file"; fi
    codex "$@" - < "$prompt_file"
  ); then exit_code=0; else exit_code=$?; fi
  ```
- **Windows PowerShell 5.1 / 7**：勿用 `Get-Content | codex` 文本管道（PS 5.1 会改写编码与换行）。走 `cmd.exe /d /v:off /c` 固定模板与环境变量路径（兼容 npm `codex.cmd` 及含空格、`&`、`()`、`^`、`!`、`%` 路径），写入失败即停并清理临时文件与环境变量；非 Windows `pwsh` 直接使用上方 POSIX 版：
  ```powershell
  # 先将 "<model-id>" 替换为受信模型 slug
  $promptFile = [IO.Path]::GetTempFileName()
  $prevEnv = @{}
  try {
    [IO.File]::WriteAllText($promptFile, $prompt, [Text.UTF8Encoding]::new($false))
    $vars = [ordered]@{
      CODEX_BIN     = (Get-Command codex -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
      CODEX_EFFORT  = $effort
      CODEX_SANDBOX = $sandbox
      CODEX_DIR     = $dir
      CODEX_OUT     = $outFile
      CODEX_PROMPT  = $promptFile
    }
    foreach ($k in $vars.Keys) {
      $prevEnv[$k] = [Environment]::GetEnvironmentVariable($k, 'Process')
      [Environment]::SetEnvironmentVariable($k, $vars[$k], 'Process')
    }
    $cmdLine = '""%CODEX_BIN%" exec -m "<model-id>" '
    if ($effort)  { $cmdLine += '-c "model_reasoning_effort=%CODEX_EFFORT%" ' }
    $cmdLine += '-s "%CODEX_SANDBOX%" --ephemeral --color never -C "%CODEX_DIR%"'
    if ($outFile) { $cmdLine += ' -o "%CODEX_OUT%"' }
    $cmdLine += ' - < "%CODEX_PROMPT%""'
    & cmd.exe /d /v:off /c $cmdLine
    $exitCode = $LASTEXITCODE
  } finally {
    foreach ($k in $prevEnv.Keys) {
      if ($null -eq $prevEnv[$k]) { Remove-Item -LiteralPath "Env:$k" -ErrorAction SilentlyContinue }
      else { [Environment]::SetEnvironmentVariable($k, $prevEnv[$k], 'Process') }
    }
    Remove-Item -LiteralPath $promptFile -Force -ErrorAction SilentlyContinue
  }
  ```
- **可选参数**：未声明 `@<effort>` 时留空 `effort`（沿用 `~/.codex/config.toml` 默认值）；无需落盘回复时留空 `out_file` / `$outFile`。Windows 用 `-c "model_reasoning_effort=%CODEX_EFFORT%"`（`codex exec -c` 对非 TOML 字面量按原始字符串处理），避免 `cmd.exe` 内嵌引号转义。
- **只读角色**（独立复核、预规划、只读分析）：传 `-s read-only`，在 prompt 中明令禁止修改任何文件，执行结束后核对 `git status`。
- **写码角色**（实现、修复、并发写入）：通过 `-C <dir>` 为每个写入者分配独立 worktree 或独立输出目录并传 `-s workspace-write`，**严禁直写共享工作树**。
- **报错透传**：原样保留 `stderr` 与非零退出码（`exit_code` / `$exitCode`）；`codex` 不可用或执行失败时，有后续候选按模型表顺序切换并明说原因，无可用候选时征得用户同意后再切换替代模型。

## 4. 跨宿主工具围栏

- 外部 `codex exec` 隔离进程仅在 `-C <dir>` 指定的仓库根或 worktree 内使用本机命令与 Codex 单会话原生能力，**严禁调用父宿主或跨宿主专有工具（如 AGY 的 `swarm` / `invoke_subagent`、Cursor 的 `Task`、Codex 的 `collaboration.spawn_agent`）**。
- **严禁再按“默认后台执行”规则递归派发下一层执行代理或其他外部 CLI**，**严禁自行删除 worktree 或本地分支**。
