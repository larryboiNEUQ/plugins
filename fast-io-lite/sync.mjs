#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const rootDir = path.dirname(__filename);

const DEFAULT_AGY_PLUGIN_DIR = path.join(os.homedir(), '.gemini', 'config', 'plugins', 'fast-io-lite');
const DEFAULT_CURSOR_ROOT = path.join(path.dirname(path.dirname(rootDir)), '.cursor');
const VALID_TARGETS = new Set(['all', 'agy', 'cursor', 'codex']);

const CODEX_MARKER_START = '<!-- fast-io-lite:start -->';
const CODEX_MARKER_END = '<!-- fast-io-lite:end -->';

function getDefaultCodexRoot() {
  const envHome = process.env.CODEX_HOME;
  if (typeof envHome === 'string' && envHome.trim() !== '') {
    return envHome.trim();
  }
  return path.join(os.homedir(), '.codex');
}

function printUsage() {
  console.log(`Usage: node fast-io-lite/sync.mjs [options]

Options:
  --check-only                     Run all validations without writing any files
  --target <all|agy|cursor|codex>  Target host(s) to validate/sync (default: all)
  --agy-plugin-dir <path>          AGY plugin destination (default: ~/.gemini/config/plugins/fast-io-lite)
  --cursor-root <path>             Cursor .cursor destination (default: <parent-workspace>/.cursor)
  --codex-root <path>              Codex config destination (default: $CODEX_HOME or ~/.codex)
  -h, --help                       Show this help message`);
}

function expandTilde(inputPath) {
  if (inputPath === '~') return os.homedir();
  if (inputPath.startsWith('~/') || inputPath.startsWith('~\\')) {
    return path.join(os.homedir(), inputPath.slice(2));
  }
  return inputPath;
}

function renderGlobalCursorFile(source, cursorRoot) {
  const root = cursorRoot.split(path.sep).join('/');
  return source
    .replace('（优先工作区 `.cursor/rules/`，否则 `~/.cursor/rules/`，不复制新表）', '（不复制新表）')
    .replace(' (workspace `.cursor/rules/` first, else `~/.cursor/rules/`)', '')
    .replaceAll('，默认 `.cursor/fast-io-lite/external-cli/<prefix>.md`', '')
    .replace(' (default `.cursor/fast-io-lite/external-cli/agy-cli.md` for `agy-cli:`, `.cursor/fast-io-lite/external-cli/codex-cli.md` for `codex-cli:`)', '')
    .replace('对应 `fast-io-lite/external-cli/', '对应 `.cursor/fast-io-lite/external-cli/')
    .replace('Model table: <绝对路径: pstack-models.mdc>', 'Model table: <绝对路径: .cursor/rules/pstack-models.mdc>')
    .replace(/<CursorRoot>|\.cursor(?=\/)/g, () => root);
}

const KNOWN_OPTIONS = new Set([
  '--check-only',
  '--target',
  '--agy-plugin-dir',
  '--cursor-root',
  '--codex-root',
  '-h',
  '--help',
]);

function parseArgs(argv) {
  const opts = {
    checkOnly: false,
    target: 'all',
    agyPluginDir: DEFAULT_AGY_PLUGIN_DIR,
    cursorRoot: DEFAULT_CURSOR_ROOT,
    codexRoot: getDefaultCodexRoot(),
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--check-only') {
      opts.checkOnly = true;
      continue;
    }
    if (arg === '-h' || arg === '--help') {
      opts.help = true;
      continue;
    }

    const eqIdx = arg.indexOf('=');
    const flag = eqIdx >= 0 ? arg.slice(0, eqIdx) : arg;
    const hasInlineValue = eqIdx >= 0;

    const readValue = () => {
      if (hasInlineValue) return arg.slice(eqIdx + 1);
      if (i + 1 >= argv.length) {
        throw new Error(`Missing value for option: ${flag}`);
      }
      const next = argv[i + 1];
      const nextFlag = next.includes('=') ? next.slice(0, next.indexOf('=')) : next;
      if (KNOWN_OPTIONS.has(nextFlag)) {
        throw new Error(`Missing value for option: ${flag} (got option '${next}')`);
      }
      i += 1;
      return next;
    };

    if (flag === '--target') {
      const val = readValue().toLowerCase();
      if (!VALID_TARGETS.has(val)) {
        throw new Error(`Invalid --target '${val}'. Expected one of: all, agy, cursor, codex.`);
      }
      opts.target = val;
    } else if (flag === '--agy-plugin-dir') {
      opts.agyPluginDir = readValue();
    } else if (flag === '--cursor-root') {
      opts.cursorRoot = readValue();
    } else if (flag === '--codex-root') {
      opts.codexRoot = readValue();
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  return opts;
}

function isRegularFile(fullPath) {
  try {
    return fs.statSync(fullPath).isFile();
  } catch {
    return false;
  }
}

function pathExists(fullPath) {
  try {
    fs.lstatSync(fullPath);
    return true;
  } catch {
    return false;
  }
}

function findNestedNamedEntries(baseDir, targetName) {
  const hits = [];
  if (!pathExists(baseDir)) return hits;
  const walk = (currentDir) => {
    let entries;
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(currentDir, entry.name);
      if (entry.name.toLowerCase() === targetName.toLowerCase()) {
        hits.push(full);
      }
      if (entry.isDirectory()) {
        walk(full);
      }
    }
  };
  walk(baseDir);
  return hits;
}

function canonicalPath(targetPath) {
  const resolved = path.resolve(targetPath);
  const trailing = [];
  let cursor = resolved;
  while (!pathExists(cursor)) {
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    trailing.unshift(path.basename(cursor));
    cursor = parent;
  }
  let base = cursor;
  try {
    base = fs.realpathSync(cursor);
  } catch {
    // keep unresolved path
  }
  const joined = trailing.length > 0 ? path.join(base, ...trailing) : base;
  return process.platform === 'win32' || process.platform === 'darwin'
    ? joined.toLowerCase()
    : joined;
}

function isSameOrSubpath(candidatePath, baseDir) {
  const base = canonicalPath(baseDir);
  const cand = canonicalPath(candidatePath);
  if (cand === base) return true;
  const rel = path.relative(base, cand);
  return (
    rel !== '' &&
    rel !== '..' &&
    !rel.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(rel)
  );
}

function isInsideOrEqualPath(candidatePath, baseDir) {
  return (
    isSameOrSubpath(candidatePath, baseDir) ||
    isSameOrSubpath(path.dirname(path.resolve(candidatePath)), baseDir)
  );
}

function sha256HexBuffer(buf) {
  const hash = crypto.createHash('sha256');
  hash.update(buf);
  return hash.digest('hex').toUpperCase();
}

function sha256Hex(filePath) {
  return sha256HexBuffer(fs.readFileSync(filePath));
}

function findAllIndices(haystack, needle) {
  const indices = [];
  let offset = 0;
  while (offset <= haystack.length) {
    const found = haystack.indexOf(needle, offset);
    if (found === -1) break;
    indices.push(found);
    offset = found + needle.length;
  }
  return indices;
}

function mergeCodexAgentsContent(sourceText, existingText) {
  if (sourceText.includes(CODEX_MARKER_START) || sourceText.includes(CODEX_MARKER_END)) {
    throw new Error('Source codex/rules/AGENTS.md must not contain fast-io-lite marker tags.');
  }

  const eol = existingText !== null && /\r\n/.test(existingText) ? '\r\n' : '\n';
  const normalizedSource = sourceText.replace(/\r\n/g, '\n').replace(/\n+$/, '');
  const body = eol === '\r\n' ? normalizedSource.replace(/\n/g, '\r\n') : normalizedSource;
  const block = `${CODEX_MARKER_START}${eol}${body}${eol}${CODEX_MARKER_END}`;

  if (existingText === null) {
    return `${block}${eol}`;
  }

  const starts = findAllIndices(existingText, CODEX_MARKER_START);
  const ends = findAllIndices(existingText, CODEX_MARKER_END);

  if (starts.length === 0 && ends.length === 0) {
    if (existingText.length === 0) {
      return `${block}${eol}`;
    }
    if (existingText.endsWith('\r\n\r\n') || existingText.endsWith('\n\n')) {
      return `${existingText}${block}${eol}`;
    }
    if (existingText.endsWith('\r\n') || existingText.endsWith('\n')) {
      return `${existingText}${eol}${block}${eol}`;
    }
    return `${existingText}${eol}${eol}${block}${eol}`;
  }

  if (starts.length === 1 && ends.length === 1) {
    if (starts[0] > ends[0]) {
      throw new Error(
        `Corrupted fast-io-lite markers in AGENTS.md: '${CODEX_MARKER_END}' appears before '${CODEX_MARKER_START}'.`,
      );
    }
    const prefix = existingText.slice(0, starts[0]);
    const suffix = existingText.slice(ends[0] + CODEX_MARKER_END.length);
    return `${prefix}${block}${suffix}`;
  }

  throw new Error(
    `Corrupted fast-io-lite markers in AGENTS.md: expected 0 or 1 valid pair, found ${starts.length} start marker(s) and ${ends.length} end marker(s).`,
  );
}

function parseStrictJsonObject(rawText) {
  const parsed = JSON.parse(rawText);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    const kind = parsed === null ? 'null' : Array.isArray(parsed) ? 'array' : typeof parsed;
    throw new Error(`JSON root must be an object (got ${kind})`);
  }
  return parsed;
}

function resolveExecutableOnWin32(cmdName) {
  const pathEnv = process.env.PATH || process.env.Path || '';
  const dirs = pathEnv.split(path.delimiter).filter(Boolean);
  const exts = ['.exe', '.cmd', '.bat'];
  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = path.join(dir, `${cmdName}${ext}`);
      if (isRegularFile(candidate)) {
        return candidate;
      }
    }
  }
  return null;
}

function assertSafeWin32Arg(arg) {
  if (/[\r\n"]/.test(arg)) {
    throw new Error(`Unsupported control or quote character in Windows command argument: ${arg}`);
  }
}

function runAgyPluginValidate(agySrcDir) {
  const args = ['plugin', 'validate', agySrcDir, '--strict', '--json'];
  let res = spawnSync('agy', args, { encoding: 'utf8', windowsHide: true });

  if (res.error && res.error.code === 'ENOENT' && process.platform === 'win32') {
    const resolved = resolveExecutableOnWin32('agy');
    if (resolved) {
      if (/\.(cmd|bat)$/i.test(resolved)) {
        assertSafeWin32Arg(resolved);
        assertSafeWin32Arg(agySrcDir);
        const comspec = process.env.ComSpec || 'cmd.exe';
        const cmdLine = '""%__AGY_BIN%" plugin validate "%__AGY_DIR%" --strict --json"';
        res = spawnSync(comspec, ['/d', '/s', '/c', cmdLine], {
          encoding: 'utf8',
          windowsHide: true,
          windowsVerbatimArguments: true,
          env: {
            ...process.env,
            __AGY_BIN: resolved,
            __AGY_DIR: agySrcDir,
          },
        });
      } else {
        res = spawnSync(resolved, args, { encoding: 'utf8', windowsHide: true });
      }
    }
  }

  return res;
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function stripYamlFrontmatter(markdownText) {
  const match = markdownText.match(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/);
  return match ? markdownText.slice(match[0].length) : markdownText;
}

function hasUniqueFrontmatterTrue(markdownText, keyName) {
  const match = markdownText.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) return false;
  const fmLines = match[1].split(/\r?\n/);
  const keyRx = new RegExp(`^${escapeRegExp(keyName)}:[ \\t]+(.*?)[ \\t]*$`);
  const matches = [];
  for (const line of fmLines) {
    const m = line.match(keyRx);
    if (m) matches.push(m[1]);
  }
  return matches.length === 1 && matches[0] === 'true';
}

function hasNonEmptyFrontmatterKey(markdownText, keyName) {
  const match = markdownText.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) return false;
  const fmLines = match[1].split(/\r?\n/);
  const keyRx = new RegExp(`^${escapeRegExp(keyName)}:[ \\t]+(.*?)[ \\t]*$`);
  const matches = [];
  for (const line of fmLines) {
    const m = line.match(keyRx);
    if (m) matches.push(m[1]);
  }
  return matches.length === 1 && matches[0].length > 0;
}

function allCliModelArgsArePlaceholders(markdownText) {
  const modelFlagRx = /(?:^|[\s`])(?:-m|--model)\s+([^\s`]+)/g;
  let found = 0;
  let match;
  while ((match = modelFlagRx.exec(markdownText)) !== null) {
    found += 1;
    const rawVal = match[1].replace(/^['"]|['"]$/g, '');
    if (!/^<model-id>(?:\[[^\]]+\])?$/.test(rawVal)) {
      return false;
    }
  }
  return found > 0;
}

function cleanupTempFiles(stagedItems) {
  for (const item of stagedItems) {
    if (item.tmpPath && pathExists(item.tmpPath)) {
      try {
        fs.rmSync(item.tmpPath, { force: true });
      } catch {
        // ignore cleanup failure
      }
    }
  }
}

function rollbackCommitted(committedItems) {
  const rollbackErrors = [];
  for (let i = committedItems.length - 1; i >= 0; i -= 1) {
    const item = committedItems[i];
    let restoreTmp = null;
    try {
      if (item.existed) {
        const nonce = crypto.randomBytes(4).toString('hex');
        restoreTmp = `${item.pair.dst}.rollback.${process.pid}.${nonce}`;
        fs.writeFileSync(restoreTmp, item.origBytes);
        if (typeof item.origMode === 'number') {
          try {
            fs.chmodSync(restoreTmp, item.origMode);
          } catch {
            // best-effort mode restore
          }
        }
        fs.renameSync(restoreTmp, item.pair.dst);
        restoreTmp = null;
      } else if (pathExists(item.pair.dst)) {
        fs.rmSync(item.pair.dst, { force: true });
      }
    } catch (err) {
      if (restoreTmp && pathExists(restoreTmp)) {
        try {
          fs.rmSync(restoreTmp, { force: true });
        } catch {
          // ignore cleanup failure
        }
      }
      rollbackErrors.push(`${item.pair.dst}: ${err.message}`);
    }
  }
  return rollbackErrors;
}

function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`[FAIL] ${err.message}`);
    process.exit(1);
  }

  if (opts.help) {
    printUsage();
    process.exit(0);
  }

  const errors = [];
  const addError = (msg) => errors.push(msg);

  // 1. Required files, forbidden paths, and manifest JSON checks
  const requiredFiles = [
    'shared/external-cli/agy-cli.md',
    'shared/external-cli/codex-cli.md',
    'shared/external-cli/cursor-cli.md',
    'agy/plugin.json',
    'agy/rules/AGENTS.md',
    'agy/docs/dispatch.md',
    'agy/docs/worker-rules.md',
    'agy/skills/orchestrator/SKILL.md',
    'cursor/.cursor-plugin/plugin.json',
    'cursor/rules/fast-io-lite.mdc',
    'cursor/docs/dispatch.md',
    'cursor/docs/worker-rules.md',
    'cursor/skills/orchestrator/SKILL.md',
    'codex/rules/AGENTS.md',
    'codex/docs/dispatch.md',
    'codex/docs/worker-rules.md',
    'codex/skills/orchestrator/SKILL.md',
  ];

  for (const rel of requiredFiles) {
    const full = path.join(rootDir, rel);
    if (!isRegularFile(full)) {
      addError(`Missing required file: ${rel}`);
    }
  }

  const forbiddenPaths = [
    'agy/docs/external-cli',
    'agy/external-cli',
    'cursor/docs/external-cli',
    'cursor/external-cli',
    'codex/docs/external-cli',
    'codex/external-cli',
  ];
  const reportedForbidden = new Set();
  for (const rel of forbiddenPaths) {
    if (pathExists(path.join(rootDir, rel))) {
      reportedForbidden.add(rel);
      addError(`Forbidden path exists: ${rel}`);
    }
  }
  for (const hostDir of ['agy', 'cursor', 'codex']) {
    for (const hit of findNestedNamedEntries(path.join(rootDir, hostDir), 'external-cli')) {
      const rel = path.relative(rootDir, hit).split(path.sep).join('/');
      if (!reportedForbidden.has(rel)) {
        reportedForbidden.add(rel);
        addError(`Forbidden nested external-cli path exists under host source tree: ${rel}`);
      }
    }
  }

  const manifestFiles = ['agy/plugin.json', 'cursor/.cursor-plugin/plugin.json'];
  for (const rel of manifestFiles) {
    const full = path.join(rootDir, rel);
    if (!isRegularFile(full)) continue;
    try {
      const raw = fs.readFileSync(full, 'utf8');
      const obj = parseStrictJsonObject(raw);
      if (typeof obj.name !== 'string' || obj.name.trim() === '') {
        addError(`Manifest ${rel} missing non-empty string 'name'`);
      }
      if (typeof obj.version !== 'string' || obj.version.trim() === '') {
        addError(`Manifest ${rel} missing non-empty string 'version'`);
      }
    } catch (err) {
      addError(`Invalid JSON in ${rel}: ${err.message}`);
    }
  }

  // 2. Anti-rot regex scan
  const allDocFiles = [
    'shared/external-cli/agy-cli.md',
    'shared/external-cli/codex-cli.md',
    'shared/external-cli/cursor-cli.md',
    'agy/rules/AGENTS.md',
    'agy/docs/dispatch.md',
    'agy/docs/worker-rules.md',
    'agy/skills/orchestrator/SKILL.md',
    'cursor/rules/fast-io-lite.mdc',
    'cursor/docs/dispatch.md',
    'cursor/docs/worker-rules.md',
    'cursor/skills/orchestrator/SKILL.md',
    'codex/rules/AGENTS.md',
    'codex/docs/dispatch.md',
    'codex/docs/worker-rules.md',
    'codex/skills/orchestrator/SKILL.md',
  ];

  const dispatchFiles = new Set([
    'agy/docs/dispatch.md',
    'cursor/docs/dispatch.md',
    'codex/docs/dispatch.md',
  ]);
  const agyDocFiles = new Set([
    'agy/rules/AGENTS.md',
    'agy/docs/dispatch.md',
    'agy/docs/worker-rules.md',
    'agy/skills/orchestrator/SKILL.md',
  ]);
  const cursorDocFiles = new Set([
    'cursor/rules/fast-io-lite.mdc',
    'cursor/docs/dispatch.md',
    'cursor/docs/worker-rules.md',
    'cursor/skills/orchestrator/SKILL.md',
  ]);
  const codexDocFiles = new Set([
    'codex/rules/AGENTS.md',
    'codex/docs/dispatch.md',
    'codex/docs/worker-rules.md',
    'codex/skills/orchestrator/SKILL.md',
  ]);
  const externalCliFiles = new Set([
    'shared/external-cli/agy-cli.md',
    'shared/external-cli/codex-cli.md',
    'shared/external-cli/cursor-cli.md',
  ]);
  const coreRuleAndWorkerFiles = new Set([
    'agy/rules/AGENTS.md',
    'agy/docs/worker-rules.md',
    'cursor/rules/fast-io-lite.mdc',
    'cursor/docs/worker-rules.md',
    'codex/rules/AGENTS.md',
    'codex/docs/worker-rules.md',
  ]);

  const commonPatterns = [
    {
      name: 'hardcoded-model-name',
      regex:
        /\b(neon|hydrogen|helium|terra|astra|sol|opus|fable|gpt-[a-z0-9][\w.-]*|claude-[a-z0-9][\w.-]*|gemini-[a-z0-9][\w.-]*|o[134](?:-[a-z0-9][\w.-]*)?)\b/i,
    },
    { name: 'hardcoded-drive-path', regex: /C:\\repos/i },
    {
      name: 'pstack-harness-coupling',
      regex: /pstack\/docs\/harness\/agy\.md|agy-(?:codex|cursor)\b|setup-pstack/i,
    },
    {
      name: 'removed-pstack-binding',
      regex:
        /poteto-mode|poteto-help|\/pstack:|worker\.md|\[轮次:|\[pstack(?::|调用模型:)|pstack`?\s*统一入口|轮次回执|起始阶段|4 步清单/i,
    },
    {
      name: 'anthropic-vendor-shorthand',
      regex: /(?<![A-Za-z0-9_])[Aa\uff21\uff41]\s*\u793e(?!\u533a)/,
    },
  ];

  const dispatchPatterns = [
    {
      name: 'tool-arg-cache',
      regex: /action:|TypeName:|run_in_background:|isolation:|readonly:|EnableMCPTools/i,
    },
    {
      name: 'dispatch-cli-flag-leak',
      regex:
        /--permission-mode|codex\s+exec|--prompt-file|--disable-slash-commands|--dangerously-skip-permissions|\bagy\s+-p\b|\bagent\s+-p\b/i,
    },
  ];

  const agyOnlyPatterns = [
    {
      name: 'agy-self-cli-leak',
      regex: /\bagy-cli\b/i,
    },
  ];

  const cursorOnlyPatterns = [
    {
      name: 'cursor-self-cli-leak',
      regex: /\bcursor-cli\b/i,
    },
    {
      name: 'nonexistent-board-tool-leak',
      regex: /\b(?:post_message|swarm_wait)\b|@<worker>|@coordinator\b/,
    },
  ];

  const codexOnlyPatterns = [
    {
      name: 'codex-self-cli-leak',
      regex: /\bcodex-cli\b/i,
    },
    {
      name: 'nonexistent-board-tool-leak',
      regex: /\b(?:post_message|swarm_wait)\b|@<worker>|@coordinator\b/,
    },
  ];

  const externalCliPatterns = [{ name: 'overlay-wording', regex: /\boverlay\b/i }];

  const coreRuleAndWorkerPatterns = [
    {
      name: 'core-cli-flag-leak',
      regex:
        /--permission-mode|codex\s+exec|--prompt-file|--disable-slash-commands|--dangerously-skip-permissions|\bagy\s+-p\b|\bagent\s+-p\b/i,
    },
  ];

  for (const rel of allDocFiles) {
    const full = path.join(rootDir, rel);
    if (!isRegularFile(full)) continue;

    const patterns = [...commonPatterns];
    if (dispatchFiles.has(rel)) patterns.push(...dispatchPatterns);
    if (agyDocFiles.has(rel)) patterns.push(...agyOnlyPatterns);
    if (cursorDocFiles.has(rel)) patterns.push(...cursorOnlyPatterns);
    if (codexDocFiles.has(rel)) patterns.push(...codexOnlyPatterns);
    if (externalCliFiles.has(rel)) patterns.push(...externalCliPatterns);
    if (coreRuleAndWorkerFiles.has(rel)) patterns.push(...coreRuleAndWorkerPatterns);
    if (rel === 'agy/skills/orchestrator/SKILL.md') {
      patterns.push({
        name: 'agy-broken-relative-external-cli-link',
        regex: /\.\.\/\.\.\/docs\/external-cli\//,
      });
    }
    if (rel === 'shared/external-cli/agy-cli.md') {
      patterns.push({
        name: 'cross-cli-leak',
        regex:
          /\b(?:codex-cli|cursor-cli)\b|codex\s+exec|-s\s+read-only|-s\s+workspace-write|--permission-mode|--prompt-file|\bagent\s+-p\b/i,
      });
    }
    if (rel === 'shared/external-cli/codex-cli.md') {
      patterns.push({
        name: 'cross-cli-leak',
        regex:
          /\b(?:cursor-cli|agy-cli)\b|--permission-mode|--prompt-file|--disable-slash-commands|--dangerously-skip-permissions|\bagy\s+-p\b|\bagent\s+-p\b/i,
      });
    }
    if (rel === 'shared/external-cli/cursor-cli.md') {
      patterns.push({
        name: 'cross-cli-leak',
        regex:
          /\b(?:codex-cli|agy-cli)\b|codex\s+exec|-s\s+read-only|-s\s+workspace-write|--disable-slash-commands|--dangerously-skip-permissions|\bagy\s+-p\b/i,
      });
    }

    const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      for (const pat of patterns) {
        const match = line.match(pat.regex);
        if (match) {
          addError(`Anti-rot violation [${pat.name}] in ${rel}:${i + 1} -> '${match[0]}'`);
        }
      }
    }
  }

  // 2b. Contract marker scan
  const contractMarkers = [
    {
      name: 'repo-root-slot',
      regex: /仓库根与可写边界：/,
      files: ['agy/docs/dispatch.md', 'cursor/docs/dispatch.md', 'codex/docs/dispatch.md'],
      fix: 'restore the repo-root field in the Block 2 brief template',
    },
    {
      name: 'what-only-brief',
      regex: /只写 What/,
      files: ['agy/docs/dispatch.md', 'cursor/docs/dispatch.md', 'codex/docs/dispatch.md'],
      fix: 'restore the What-only rule above the Block 2 brief template',
    },
    {
      name: 'repo-anchor',
      regex: /仓库根/,
      files: [
        'agy/rules/AGENTS.md',
        'cursor/rules/fast-io-lite.mdc',
        'codex/rules/AGENTS.md',
        'agy/docs/worker-rules.md',
        'cursor/docs/worker-rules.md',
        'codex/docs/worker-rules.md',
      ],
      fix: 'restore the repo-root anchor clause (section 0 Project Agent bullet / worker rule 1)',
    },
    {
      name: 'agy-external-cli-dispatch',
      regex: /docs\/external-cli\//,
      files: [
        'agy/docs/dispatch.md',
        'agy/docs/worker-rules.md',
        'agy/skills/orchestrator/SKILL.md',
      ],
      fix: 'restore the installed docs/external-cli/ on-demand reference',
    },
    {
      name: 'agy-external-cli-prefixes',
      regex:
        /(?=[\s\S]*(?:codex-cli:(?:(?!(?:agy|codex|cursor)-cli:|external-cli\/)[^,\r\n，;；])*docs\/external-cli\/codex-cli\.md|docs\/external-cli\/codex-cli\.md(?:(?!(?:agy|codex|cursor)-cli:|external-cli\/)[^,\r\n，;；])*codex-cli:))(?=[\s\S]*(?:cursor-cli:(?:(?!(?:agy|codex|cursor)-cli:|external-cli\/)[^,\r\n，;；])*docs\/external-cli\/cursor-cli\.md|docs\/external-cli\/cursor-cli\.md(?:(?!(?:agy|codex|cursor)-cli:|external-cli\/)[^,\r\n，;；])*cursor-cli:))/,
      files: ['agy/docs/dispatch.md', 'agy/skills/orchestrator/SKILL.md'],
      fix: 'restore paired codex-cli: -> docs/external-cli/codex-cli.md and cursor-cli: -> docs/external-cli/cursor-cli.md routing in AGY',
    },
    {
      name: 'cursor-external-cli-dispatch',
      regex: /fast-io-lite\/external-cli\//,
      files: [
        'cursor/docs/dispatch.md',
        'cursor/docs/worker-rules.md',
        'cursor/skills/orchestrator/SKILL.md',
      ],
      fix: 'restore the installed fast-io-lite/external-cli/ on-demand reference in Cursor',
    },
    {
      name: 'cursor-external-cli-prefixes',
      regex:
        /(?=[\s\S]*(?:agy-cli:(?:(?!(?:agy|codex|cursor)-cli:|external-cli\/)[^,\r\n，;；])*fast-io-lite\/external-cli\/agy-cli\.md|fast-io-lite\/external-cli\/agy-cli\.md(?:(?!(?:agy|codex|cursor)-cli:|external-cli\/)[^,\r\n，;；])*agy-cli:))(?=[\s\S]*(?:codex-cli:(?:(?!(?:agy|codex|cursor)-cli:|external-cli\/)[^,\r\n，;；])*fast-io-lite\/external-cli\/codex-cli\.md|fast-io-lite\/external-cli\/codex-cli\.md(?:(?!(?:agy|codex|cursor)-cli:|external-cli\/)[^,\r\n，;；])*codex-cli:))/,
      files: ['cursor/docs/dispatch.md', 'cursor/skills/orchestrator/SKILL.md'],
      fix: 'restore paired agy-cli: -> fast-io-lite/external-cli/agy-cli.md and codex-cli: -> fast-io-lite/external-cli/codex-cli.md routing in Cursor',
    },
    {
      name: 'codex-external-cli-dispatch',
      regex: /fast-io-lite\/external-cli\//,
      files: [
        'codex/docs/dispatch.md',
        'codex/docs/worker-rules.md',
        'codex/skills/orchestrator/SKILL.md',
      ],
      fix: 'restore the installed fast-io-lite/external-cli/ on-demand reference in Codex',
    },
    {
      name: 'codex-external-cli-prefixes',
      regex:
        /(?=[\s\S]*(?:agy-cli:(?:(?!(?:agy|codex|cursor)-cli:|external-cli\/)[^,\r\n，;；])*fast-io-lite\/external-cli\/agy-cli\.md|fast-io-lite\/external-cli\/agy-cli\.md(?:(?!(?:agy|codex|cursor)-cli:|external-cli\/)[^,\r\n，;；])*agy-cli:))(?=[\s\S]*(?:cursor-cli:(?:(?!(?:agy|codex|cursor)-cli:|external-cli\/)[^,\r\n，;；])*fast-io-lite\/external-cli\/cursor-cli\.md|fast-io-lite\/external-cli\/cursor-cli\.md(?:(?!(?:agy|codex|cursor)-cli:|external-cli\/)[^,\r\n，;；])*cursor-cli:))/,
      files: ['codex/docs/dispatch.md', 'codex/skills/orchestrator/SKILL.md'],
      fix: 'restore paired agy-cli: -> fast-io-lite/external-cli/agy-cli.md and cursor-cli: -> fast-io-lite/external-cli/cursor-cli.md routing in Codex',
    },
    {
      name: 'worker-rules-cross-host-fence',
      regex:
        /(?=[\s\S]*\bswarm\b)(?=[\s\S]*\binvoke_subagent\b)(?=[\s\S]*\bTask\b)(?=[\s\S]*collaboration\.spawn_agent)/,
      files: [
        'agy/docs/worker-rules.md',
        'cursor/docs/worker-rules.md',
        'codex/docs/worker-rules.md',
      ],
      fix: 'restore cross-host tool fence covering AGY swarm/invoke_subagent, Cursor Task, and Codex collaboration.spawn_agent',
    },
    {
      name: 'shared-external-cli-cross-host-fence',
      regex:
        /(?=[\s\S]*\bswarm\b)(?=[\s\S]*\binvoke_subagent\b)(?=[\s\S]*\bTask\b)(?=[\s\S]*collaboration\.spawn_agent)/,
      files: [
        'shared/external-cli/agy-cli.md',
        'shared/external-cli/codex-cli.md',
        'shared/external-cli/cursor-cli.md',
      ],
      fix: 'restore cross-host tool fence covering AGY swarm/invoke_subagent, Cursor Task, and Codex collaboration.spawn_agent in shared/external-cli/',
    },
    {
      name: 'orchestrator-manual-only',
      regex: /^disable-model-invocation:\s*true\s*$/m,
      files: [
        'agy/skills/orchestrator/SKILL.md',
        'cursor/skills/orchestrator/SKILL.md',
        'codex/skills/orchestrator/SKILL.md',
      ],
      fix: 'restore unique disable-model-invocation: true in SKILL.md YAML frontmatter',
    },
    {
      name: 'repo-anchor-rule',
      regex: /\*\*Repo anchor\*\*:[^\r\n]*target repo root/,
      files: [
        'agy/skills/orchestrator/SKILL.md',
        'cursor/skills/orchestrator/SKILL.md',
        'codex/skills/orchestrator/SKILL.md',
      ],
      fix: 'restore the Repo anchor bullet under Precedence and scope',
    },
    {
      name: 'brief-contract',
      regex:
        /\*\*Worker brief contract\*\*:[^\r\n]*What-only[^\r\n]*verbatim[^\r\n]*target repo root/,
      files: [
        'agy/skills/orchestrator/SKILL.md',
        'cursor/skills/orchestrator/SKILL.md',
        'codex/skills/orchestrator/SKILL.md',
      ],
      fix: 'restore What-only, verbatim user request, and target repo root in Worker brief contract',
    },
    {
      name: 'worker-rules-ref',
      regex: /worker-rules\.md/,
      files: [
        'agy/docs/dispatch.md',
        'cursor/docs/dispatch.md',
        'codex/docs/dispatch.md',
        'agy/skills/orchestrator/SKILL.md',
        'cursor/skills/orchestrator/SKILL.md',
        'codex/skills/orchestrator/SKILL.md',
      ],
      fix: 'restore the worker-rules.md kickoff reference',
    },
    {
      name: 'codex-model-table-ref',
      regex: /pstack-models\.md/,
      files: [
        'codex/rules/AGENTS.md',
        'codex/docs/dispatch.md',
        'codex/docs/worker-rules.md',
        'codex/skills/orchestrator/SKILL.md',
      ],
      fix: 'restore direct reference to ${CODEX_HOME:-~/.codex}/pstack-models.md',
    },
    {
      name: 'codex-dispatch-ref',
      regex: /fast-io-lite\/dispatch\.md/,
      files: ['codex/rules/AGENTS.md'],
      fix: 'restore fast-io-lite/dispatch.md reference in codex/rules/AGENTS.md',
    },
    {
      name: 'codex-pr-archive-gate',
      regex: /PR\/MR[\s\S]*archive\//,
      files: ['codex/rules/AGENTS.md'],
      fix: 'restore default PR/MR merge and archive/<branch> tag gate',
    },
    {
      name: 'codex-spawn-contract',
      regex: /collaboration\.spawn_agent[\s\S]*reasoning_effort[\s\S]*fork_turns="none"/,
      files: ['codex/docs/dispatch.md', 'codex/skills/orchestrator/SKILL.md'],
      fix: 'restore Codex native subagent dispatch contract (collaboration.spawn_agent, reasoning_effort, fork_turns="none")',
    },
    {
      name: 'codex-effort-ladder',
      regex: /low\s*<\s*medium\s*<\s*high\s*<\s*xhigh/,
      files: ['codex/docs/dispatch.md', 'codex/skills/orchestrator/SKILL.md'],
      fix: 'restore dynamic effort ladder (low < medium < high < xhigh)',
    },
    {
      name: 'codex-same-family-review',
      regex: /same-family/i,
      files: ['codex/skills/orchestrator/SKILL.md'],
      fix: 'restore honest same-family independent review disclosure in Phase 4',
    },
    {
      name: 'codex-cross-family-dispatch',
      regex: /跨家族/,
      files: ['codex/docs/dispatch.md'],
      fix: 'restore cross-family review note for agy-cli:/cursor-cli: in codex/docs/dispatch.md',
    },
    {
      name: 'codex-cross-family-review',
      regex: /cross-family/i,
      files: ['codex/skills/orchestrator/SKILL.md'],
      fix: 'restore cross-family independent review note for agy-cli:/cursor-cli: in Phase 4',
    },
    {
      name: 'agy-cli-syntax',
      regex: /agy-cli:<large-model>\[@<effort>\]\|<small-model>\[@<effort>\]/,
      files: ['shared/external-cli/agy-cli.md'],
      fix: 'restore agy-cli prefix and <large>|<small> syntax',
    },
    {
      name: 'agy-cli-exec-contract',
      regex:
        /agy -p "\$\(cat <prompt-file>\)"[\s\S]*Push-Location -LiteralPath <dir> -ErrorAction Stop[\s\S]*Get-Content -Raw -Encoding utf8 <prompt-file>[\s\S]*--mode plan[^\r\n]*严禁[^,\r\n，;；]*--disable-slash-commands[\s\S]*--mode auto[^\r\n]*--mode accept-edits[^\r\n]*严禁[^,\r\n，;；]*--dangerously-skip-permissions/,
      files: ['shared/external-cli/agy-cli.md'],
      fix: 'restore POSIX/PowerShell string-arg invocation (with Push-Location -ErrorAction Stop), --mode plan / --disable-slash-commands ban, and --mode auto / --mode accept-edits / --dangerously-skip-permissions ban',
    },
    {
      name: 'agy-cli-no-stdin-dash',
      regex: /严禁[^,\r\n，;；]*agy -p - < <prompt-file>/,
      files: ['shared/external-cli/agy-cli.md'],
      fix: 'restore explicit ban (严禁) on agy -p - < <prompt-file>',
    },
    {
      name: 'codex-cli-syntax',
      regex: /codex-cli:<large-model>\[@<effort>\]\|<small-model>\[@<effort>\]/,
      files: ['shared/external-cli/codex-cli.md'],
      fix: 'restore codex-cli prefix and <large>|<small> syntax',
    },
    {
      name: 'codex-cli-exec-sandbox',
      regex: /codex exec -m <model-id>[\s\S]*-s read-only[\s\S]*-s workspace-write/,
      files: ['shared/external-cli/codex-cli.md'],
      fix: 'restore codex exec -m <model-id> placeholder and read-only/workspace-write sandbox rules',
    },
    {
      name: 'codex-cli-stdin-prompt',
      regex: /- < <prompt-file>/,
      files: ['shared/external-cli/codex-cli.md'],
      fix: 'restore UTF-8 stdin prompt piping (- < <prompt-file>)',
    },
    {
      name: 'cursor-cli-syntax',
      regex: /cursor-cli:<large-model>\[@<effort>\]\|<small-model>\[@<effort>\]/,
      files: ['shared/external-cli/cursor-cli.md'],
      fix: 'restore cursor-cli prefix and <large>|<small> syntax',
    },
    {
      name: 'cursor-cli-exec-sandbox',
      regex:
        /agent -p --output-format text[\s\S]*--mode plan[\s\S]*agent --prompt-file <prompt-file> -m <model-id>[\s\S]*--permission-mode plan[\s\S]*--permission-mode acceptEdits/,
      files: ['shared/external-cli/cursor-cli.md'],
      fix: 'restore both modern print-mode (agent -p --output-format text / --mode plan) and legacy (--prompt-file / --permission-mode) contracts',
    },
    {
      name: 'sequential-review-arbitration',
      regex:
        /(?=[\s\S]*\bOpenAI\b)(?=[\s\S]*\bAnthropic\b)(?=[\s\S]*(?:终裁|裁决|final arbitration|final ruling))(?=[\s\S]*(?:过度工程化|over-engineering))/,
      files: [
        'agy/docs/worker-rules.md',
        'cursor/docs/worker-rules.md',
        'codex/docs/worker-rules.md',
        'agy/docs/dispatch.md',
        'cursor/docs/dispatch.md',
        'codex/docs/dispatch.md',
        'agy/skills/orchestrator/SKILL.md',
        'cursor/skills/orchestrator/SKILL.md',
        'codex/skills/orchestrator/SKILL.md',
      ],
      fix: 'restore Scheme A sequential review guidance (OpenAI primary review, execution-session triage, Anthropic on-demand final arbitration for suspected over-engineering)',
    },
    {
      name: 'brief-user-verbatim',
      regex: /(?=[\s\S]*用户原话：)(?=[\s\S]*不擅自加码)/,
      files: ['agy/docs/dispatch.md', 'cursor/docs/dispatch.md', 'codex/docs/dispatch.md'],
      fix: 'restore verbatim user-request slot (用户原话：) and no-unrequested-add-ons clause (不擅自加码) in dispatch.md',
    },
    {
      name: 'wake-self-unblock-and-filter',
      regex:
        /(?=[\s\S]*等待即停滞)(?=[\s\S]*仅以下\s*3\s*类)(?=[\s\S]*不复述)(?=[\s\S]*混合消息)(?=[\s\S]*无需操作)/,
      files: ['agy/docs/dispatch.md', 'cursor/docs/dispatch.md', 'codex/docs/dispatch.md'],
      fix: 'restore wake self-unblock (等待即停滞) and 3-category report filter (仅以下 3 类, 不复述, 混合消息, 无需操作) in dispatch.md',
    },
    {
      name: 'worker-pr-ci-watch',
      regex: /(?=[\s\S]*PR\/MR)(?=[\s\S]*CI)(?=[\s\S]*实修)(?=[\s\S]*空提交)/,
      files: [
        'agy/docs/worker-rules.md',
        'cursor/docs/worker-rules.md',
        'codex/docs/worker-rules.md',
      ],
      fix: 'restore PR/MR CI follow-through and anti-cheat rule (实修, 禁空提交/跳测) in worker-rules.md',
    },
    {
      name: 'multi-bg-batch-reporting',
      regex:
        /^\s*- \*\*已完成\*\*[\s\S]*^\s*- \*\*失败\*\*[\s\S]*^\s*- \*\*仍在运行\*\*[\s\S]*^\s*- \*\*需你拍板\*\*/m,
      files: ['agy/docs/dispatch.md', 'cursor/docs/dispatch.md', 'codex/docs/dispatch.md'],
      fix: 'restore grouped multi-background batch summary (- **已完成** / - **失败** / - **仍在运行** / - **需你拍板**) in dispatch.md',
    },
    {
      name: 'agy-batch-and-swarm-closure',
      regex: /(?=[\s\S]*\bswarm_wait\b)(?=[\s\S]*\bpost_message\b)(?=[\s\S]*@<worker>)/,
      files: ['agy/docs/dispatch.md'],
      fix: 'restore AGY swarm_wait batching, post_message closure, and dependency @<worker> slot in agy/docs/dispatch.md',
    },
    {
      name: 'agy-worker-swarm-closure',
      regex: /(?=[\s\S]*\bpost_message\b)(?=[\s\S]*@<worker>)/,
      files: ['agy/docs/worker-rules.md'],
      fix: 'restore AGY swarm explicit post_message closure and dependency-only @<worker> peer notification in agy/docs/worker-rules.md',
    },
    {
      name: 'cursor-batch-placeholder',
      regex: /(?=[\s\S]*同轮合批)(?=[\s\S]*1\s*行)/,
      files: ['cursor/docs/dispatch.md'],
      fix: 'restore Cursor same-turn batching and 1-line minimal early-wake placeholder in cursor/docs/dispatch.md',
    },
    {
      name: 'codex-batch-collect',
      regex: /\*\*多后台合批汇报\*\*[^\r\n]*wait_agent/,
      files: ['codex/docs/dispatch.md'],
      fix: 'restore Codex wait_agent batch collection under **多后台合批汇报** in codex/docs/dispatch.md',
    },
    {
      name: 'readonly-split-and-reuse',
      regex: /(?=[\s\S]*1–2\s*次读取)(?=[\s\S]*立即释放主窗口)(?=[\s\S]*追问时，优先复用)/,
      files: [
        'agy/rules/AGENTS.md',
        'cursor/rules/fast-io-lite.mdc',
        'codex/rules/AGENTS.md',
      ],
      fix: 'restore 1-2 reads foreground / heavy read-only background auto-dispatch + follow-up reuse split in section 0',
    },
  ];

  for (const marker of contractMarkers) {
    for (const rel of marker.files) {
      const full = path.join(rootDir, rel);
      if (!isRegularFile(full)) continue;
      const text = fs.readFileSync(full, 'utf8');
      if (marker.name === 'orchestrator-manual-only') {
        if (!hasUniqueFrontmatterTrue(text, 'disable-model-invocation')) {
          addError(`Contract marker missing [${marker.name}] in ${rel}: ${marker.fix}.`);
        }
      } else if (!marker.regex.test(text)) {
        addError(`Contract marker missing [${marker.name}] in ${rel}: ${marker.fix}.`);
      }
    }
  }

  for (const rel of [
    'shared/external-cli/agy-cli.md',
    'shared/external-cli/codex-cli.md',
    'shared/external-cli/cursor-cli.md',
  ]) {
    const full = path.join(rootDir, rel);
    if (!isRegularFile(full)) continue;
    const text = fs.readFileSync(full, 'utf8');
    if (!allCliModelArgsArePlaceholders(text)) {
      addError(
        `Contract violation [cli-model-placeholder] in ${rel}: every -m/--model argument must use <model-id> placeholder.`,
      );
    }
  }

  const codexAgentsSrc = path.join(rootDir, 'codex/rules/AGENTS.md');
  if (isRegularFile(codexAgentsSrc)) {
    const codexAgentsText = fs.readFileSync(codexAgentsSrc, 'utf8');
    if (
      codexAgentsText.includes(CODEX_MARKER_START) ||
      codexAgentsText.includes(CODEX_MARKER_END)
    ) {
      addError(
        `Contract violation [codex-source-markers] in codex/rules/AGENTS.md: source must not embed '${CODEX_MARKER_START}' or '${CODEX_MARKER_END}'.`,
      );
    }
  }

  // 2c. Versioned model presets validation (presets/models/ is never synced into host install dirs)
  const presetFiles = [
    'presets/models/README.md',
    'presets/models/agy-cursor/agy.models.md',
    'presets/models/agy-cursor/cursor.pstack-models.mdc',
    'presets/models/agy-codex/agy.models.md',
    'presets/models/agy-codex/codex.pstack-models.md',
  ];
  const presetModelTables = new Set([
    'presets/models/agy-cursor/agy.models.md',
    'presets/models/agy-cursor/cursor.pstack-models.mdc',
    'presets/models/agy-codex/agy.models.md',
    'presets/models/agy-codex/codex.pstack-models.md',
  ]);
  const presetRequiredHeaders = ['# defaults', '# budget', '# orchestrator', '# planning'];
  const presetRequiredRoles = [
    'feature, refactoring',
    'bug-fix',
    'perf-issue',
    'hillclimb',
    'judgment and prose',
    'arena runners',
    'arena cross-judge pool',
    'swarm workers',
    'interrogate reviewers',
  ];
  const presetDuplicatePrefixRegex =
    /(?:agy-cli|codex-cli|cursor-cli):[^,\s|`]+[ \t]*\|[ \t]*(?:agy-cli|codex-cli|cursor-cli):/i;
  const presetSensitivePatterns = [
    { name: 'preset-private-path-macos', regex: /\/Users\//, redact: false },
    { name: 'preset-private-path-linux', regex: /\/home\/[A-Za-z0-9._-]+\//, redact: false },
    { name: 'preset-private-path-windows', regex: /[A-Za-z]:\\{1,2}Users\\{1,2}/i, redact: false },
    { name: 'preset-private-path-repos', regex: /[A-Za-z]:\\{1,2}repos\b/i, redact: false },
    { name: 'preset-secret-sk', regex: /(?<![A-Za-z0-9_-])sk-[A-Za-z0-9_-]+/, redact: true },
    { name: 'preset-secret-aiza', regex: /(?<![A-Za-z0-9_-])AIza[0-9A-Za-z_-]*/, redact: true },
    {
      name: 'preset-secret-github',
      regex: /(?<![A-Za-z0-9_-])(?:ghp_|gho_|ghu_|ghs_|ghr_|github_pat_)[A-Za-z0-9_]*/,
      redact: true,
    },
    { name: 'preset-secret-aws', regex: /(?<![A-Za-z0-9_-])AKIA[0-9A-Z]{16}\b/, redact: true },
    {
      name: 'preset-secret-pem',
      regex: /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/,
      redact: true,
    },
    { name: 'preset-secret-bearer', regex: /\bBearer\s+[A-Za-z0-9._-]{16,}/, redact: true },
  ];

  for (const rel of presetFiles) {
    const full = path.join(rootDir, rel);
    if (!isRegularFile(full)) {
      addError(`Missing required preset file: ${rel}`);
      continue;
    }

    const text = fs.readFileSync(full, 'utf8');
    const lines = text.split(/\r?\n/);

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      for (const pat of presetSensitivePatterns) {
        const match = line.match(pat.regex);
        if (match) {
          const detail = pat.redact ? '<redacted>' : `'${match[0]}'`;
          addError(`Preset violation [${pat.name}] in ${rel}:${i + 1} -> ${detail}`);
        }
      }
    }

    if (!presetModelTables.has(rel)) continue;

    for (let i = 0; i < lines.length; i += 1) {
      const dupMatch = lines[i].match(presetDuplicatePrefixRegex);
      if (dupMatch) {
        addError(
          `Preset violation [preset-duplicate-cli-prefix] in ${rel}:${i + 1} -> '${dupMatch[0]}'`,
        );
      }
    }

    if (rel.endsWith('.mdc')) {
      if (!hasUniqueFrontmatterTrue(text, 'alwaysApply')) {
        addError(
          `Preset violation [preset-mdc-frontmatter] in ${rel}: must contain valid YAML frontmatter with unique 'alwaysApply: true'.`,
        );
      }
      if (!hasNonEmptyFrontmatterKey(text, 'description')) {
        addError(
          `Preset violation [preset-mdc-frontmatter] in ${rel}: must contain unique non-empty 'description' in YAML frontmatter.`,
        );
      }
    }

    const body = rel.endsWith('.mdc') ? stripYamlFrontmatter(text) : text;

    for (const header of presetRequiredHeaders) {
      const headerKey = header.slice(2);
      const headerRx = new RegExp(`^#[ \\t]*${escapeRegExp(headerKey)}:[ \\t]*[^\\s\\r\\n]+`, 'm');
      if (!headerRx.test(body)) {
        addError(
          `Preset violation [preset-missing-header] in ${rel}: missing '${header}: <value>'.`,
        );
      }
    }

    for (const role of presetRequiredRoles) {
      const escapedRole = escapeRegExp(role);
      const roleRx = new RegExp(
        `^(?:${escapedRole}:[ \\t]*[^\\s\`\\r\\n]+|-[ \\t]+\`${escapedRole}\`:[ \\t]*\`[^\`\\r\\n]*[^\\s\`\\r\\n][^\`\\r\\n]*\`)`,
        'm',
      );
      if (!roleRx.test(body)) {
        addError(`Preset violation [preset-missing-role] in ${rel}: missing role key '${role}'.`);
      }
    }
  }

  // 3. AGY plugin validation (when Target includes agy and agy CLI is available)
  if (opts.target === 'all' || opts.target === 'agy') {
    const agySrcDir = path.join(rootDir, 'agy');
    if (fs.existsSync(agySrcDir) && fs.statSync(agySrcDir).isDirectory()) {
      const res = runAgyPluginValidate(agySrcDir);
      if (res.error && res.error.code === 'ENOENT') {
        console.log('[info] agy CLI not found; skipped agy plugin validate.');
      } else if (res.error) {
        addError(`Failed to run agy plugin validate: ${res.error.message}`);
      } else {
        const stdout = (res.stdout || '').trim();
        const stderr = (res.stderr || '').trim();
        if (res.status !== 0) {
          const detail = stderr || stdout || '<no output>';
          addError(`agy plugin validate exited with code ${res.status}: ${detail}`);
        }
        if (!stdout) {
          if (res.status === 0) {
            addError('agy plugin validate returned empty JSON output');
          }
        } else {
          try {
            const valObj = parseStrictJsonObject(stdout);
            if (!Array.isArray(valObj.findings)) {
              addError("agy plugin validate JSON missing required array property 'findings'");
            } else {
              for (const f of valObj.findings) {
                if (!f || typeof f !== 'object' || typeof f.severity !== 'string') {
                  addError('agy plugin validate finding missing severity field');
                  continue;
                }
                const sev = f.severity.toLowerCase();
                if (sev === 'error' || sev === 'warning') {
                  const fFile = typeof f.file === 'string' ? f.file : '<unknown>';
                  const fMsg = typeof f.message === 'string' ? f.message : '<no message>';
                  addError(`agy plugin validate [${f.severity}] ${fFile}: ${fMsg}`);
                }
              }
            }
          } catch (err) {
            addError(`Failed to parse agy plugin validate JSON: ${err.message}`);
          }
        }
      }
    }
  }

  // 3b. Preflight destination paths (even in --check-only so bad targets fail closed)
  const syncPairs = [];
  const activeRoots = [];

  if (opts.target === 'all' || opts.target === 'agy') {
    if (!opts.agyPluginDir || opts.agyPluginDir.trim() === '') {
      addError('--agy-plugin-dir cannot be empty.');
    } else {
      const resolvedAgyDir = path.resolve(expandTilde(opts.agyPluginDir));
      activeRoots.push({ flag: '--agy-plugin-dir', dir: resolvedAgyDir });
      const agyMap = [
        { rel: 'agy/plugin.json', dstRel: 'plugin.json', mode: 'copy' },
        { rel: 'agy/rules/AGENTS.md', dstRel: 'rules/AGENTS.md', mode: 'copy' },
        { rel: 'agy/docs/dispatch.md', dstRel: 'docs/dispatch.md', mode: 'copy' },
        { rel: 'agy/docs/worker-rules.md', dstRel: 'docs/worker-rules.md', mode: 'copy' },
        {
          rel: 'shared/external-cli/codex-cli.md',
          dstRel: 'docs/external-cli/codex-cli.md',
          mode: 'copy',
        },
        {
          rel: 'shared/external-cli/cursor-cli.md',
          dstRel: 'docs/external-cli/cursor-cli.md',
          mode: 'copy',
        },
        {
          rel: 'agy/skills/orchestrator/SKILL.md',
          dstRel: 'skills/orchestrator/SKILL.md',
          mode: 'copy',
        },
      ];
      for (const item of agyMap) {
        syncPairs.push({
          rel: item.rel,
          mode: item.mode,
          src: path.resolve(rootDir, item.rel),
          dst: path.resolve(resolvedAgyDir, item.dstRel),
        });
      }
    }
  }

  if (opts.target === 'all' || opts.target === 'cursor') {
    if (!opts.cursorRoot || opts.cursorRoot.trim() === '') {
      addError('--cursor-root cannot be empty.');
    } else {
      const resolvedCursorRoot = path.resolve(expandTilde(opts.cursorRoot));
      const globalInstall = canonicalPath(resolvedCursorRoot) === canonicalPath(path.join(os.homedir(), '.cursor'));
      activeRoots.push({ flag: '--cursor-root', dir: resolvedCursorRoot });
      const cursorMap = [
        { rel: 'cursor/rules/fast-io-lite.mdc', dstRel: 'rules/fast-io-lite.mdc', mode: 'copy' },
        { rel: 'cursor/docs/dispatch.md', dstRel: 'fast-io-lite/dispatch.md', mode: 'copy' },
        {
          rel: 'cursor/docs/worker-rules.md',
          dstRel: 'fast-io-lite/worker-rules.md',
          mode: 'copy',
        },
        {
          rel: 'shared/external-cli/agy-cli.md',
          dstRel: 'fast-io-lite/external-cli/agy-cli.md',
          mode: 'copy',
        },
        {
          rel: 'shared/external-cli/codex-cli.md',
          dstRel: 'fast-io-lite/external-cli/codex-cli.md',
          mode: 'copy',
        },
        {
          rel: 'cursor/skills/orchestrator/SKILL.md',
          dstRel: 'skills/orchestrator/SKILL.md',
          mode: 'copy',
        },
      ];
      for (const item of cursorMap) {
        syncPairs.push({
          rel: item.rel,
          mode: item.mode,
          src: path.resolve(rootDir, item.rel),
          dst: path.resolve(resolvedCursorRoot, item.dstRel),
          globalCursorRoot: globalInstall ? resolvedCursorRoot : null,
        });
      }
    }
  }

  if (opts.target === 'all' || opts.target === 'codex') {
    if (!opts.codexRoot || opts.codexRoot.trim() === '') {
      addError('--codex-root cannot be empty.');
    } else {
      const resolvedCodexRoot = path.resolve(expandTilde(opts.codexRoot));
      activeRoots.push({ flag: '--codex-root', dir: resolvedCodexRoot });
      const codexMap = [
        { rel: 'codex/rules/AGENTS.md', dstRel: 'AGENTS.md', mode: 'merge-marker-block' },
        { rel: 'codex/docs/dispatch.md', dstRel: 'fast-io-lite/dispatch.md', mode: 'copy' },
        {
          rel: 'codex/docs/worker-rules.md',
          dstRel: 'fast-io-lite/worker-rules.md',
          mode: 'copy',
        },
        {
          rel: 'shared/external-cli/agy-cli.md',
          dstRel: 'fast-io-lite/external-cli/agy-cli.md',
          mode: 'copy',
        },
        {
          rel: 'shared/external-cli/cursor-cli.md',
          dstRel: 'fast-io-lite/external-cli/cursor-cli.md',
          mode: 'copy',
        },
        {
          rel: 'codex/skills/orchestrator/SKILL.md',
          dstRel: 'skills/orchestrator/SKILL.md',
          mode: 'copy',
        },
      ];
      for (const item of codexMap) {
        syncPairs.push({
          rel: item.rel,
          mode: item.mode,
          src: path.resolve(rootDir, item.rel),
          dst: path.resolve(resolvedCodexRoot, item.dstRel),
        });
      }
    }
  }

  for (const active of activeRoots) {
    if (isInsideOrEqualPath(active.dir, rootDir)) {
      addError(`Refusing to sync into source package tree (${active.flag}): ${active.dir}`);
    }
  }

  for (let i = 0; i < activeRoots.length; i += 1) {
    for (let j = i + 1; j < activeRoots.length; j += 1) {
      const a = activeRoots[i];
      const b = activeRoots[j];
      if (isSameOrSubpath(a.dir, b.dir) || isSameOrSubpath(b.dir, a.dir)) {
        addError(
          `Overlapping sync targets: ${a.flag} (${a.dir}) and ${b.flag} (${b.dir}) must be disjoint.`,
        );
      }
    }
  }

  const seenDestinations = new Map();
  for (const pair of syncPairs) {
    if (isInsideOrEqualPath(pair.dst, rootDir)) {
      addError(`Refusing to sync into source package tree: ${pair.dst}`);
      continue;
    }
    const canonDst = canonicalPath(pair.dst);
    if (seenDestinations.has(canonDst)) {
      addError(
        `Duplicate sync destination '${pair.dst}' for '${seenDestinations.get(canonDst)}' and '${pair.rel}'`,
      );
      continue;
    }
    seenDestinations.set(canonDst, pair.rel);

    if (pathExists(pair.dst) && !isRegularFile(pair.dst)) {
      addError(`Destination path exists and is not a regular file: ${pair.dst}`);
      continue;
    }

    if (pair.mode === 'merge-marker-block' && isRegularFile(pair.src)) {
      try {
        const srcText = fs.readFileSync(pair.src, 'utf8');
        const existingText = isRegularFile(pair.dst) ? fs.readFileSync(pair.dst, 'utf8') : null;
        mergeCodexAgentsContent(srcText, existingText);
      } catch (err) {
        addError(`Failed preflight marker merge for ${pair.dst}: ${err.message}`);
      }
    }
  }

  if (errors.length > 0) {
    for (const err of errors) {
      console.error(`[FAIL] ${err}`);
    }
    process.exit(1);
  }

  if (opts.checkOnly) {
    console.log(`[OK] All checks passed (CheckOnly, Target=${opts.target}).`);
    process.exit(0);
  }

  // 4. Two-phase SHA256 atomic sync with rollback
  // Phase 1: stage every target file (including marker-merged AGENTS.md) and verify staged SHA256 before any commit
  const staged = [];
  try {
    for (const pair of syncPairs) {
      const dstDir = path.dirname(pair.dst);
      fs.mkdirSync(dstDir, { recursive: true });

      const existed = pathExists(pair.dst);
      let origBytes = null;
      let origMode = null;
      if (existed) {
        if (!isRegularFile(pair.dst)) {
          throw new Error(`Destination path exists and is not a regular file: ${pair.dst}`);
        }
        origBytes = fs.readFileSync(pair.dst);
        origMode = fs.statSync(pair.dst).mode;
      }

      let expectedBytes;
      if (pair.mode === 'merge-marker-block') {
        const srcText = fs.readFileSync(pair.src, 'utf8');
        const existingText = existed ? origBytes.toString('utf8') : null;
        const mergedText = mergeCodexAgentsContent(srcText, existingText);
        expectedBytes = Buffer.from(mergedText, 'utf8');
      } else if (pair.globalCursorRoot) {
        const srcText = fs.readFileSync(pair.src, 'utf8');
        expectedBytes = Buffer.from(renderGlobalCursorFile(srcText, pair.globalCursorRoot), 'utf8');
      } else {
        expectedBytes = fs.readFileSync(pair.src);
      }

      const expectedHash = sha256HexBuffer(expectedBytes);
      const nonce = crypto.randomBytes(4).toString('hex');
      const tmpPath = `${pair.dst}.tmp.${process.pid}.${nonce}`;

      const entry = {
        pair,
        existed,
        origBytes,
        origMode,
        expectedHash,
        tmpPath,
      };
      staged.push(entry);

      fs.writeFileSync(tmpPath, expectedBytes);
      if (existed && typeof origMode === 'number') {
        try {
          fs.chmodSync(tmpPath, origMode);
        } catch {
          // best-effort preserve permissions on existing destination
        }
      }

      const tmpHash = sha256Hex(tmpPath);
      if (tmpHash !== expectedHash) {
        throw new Error(
          `Staged SHA256 mismatch for ${pair.rel}: expected=${expectedHash} tmp=${tmpHash}`,
        );
      }
    }
  } catch (err) {
    cleanupTempFiles(staged);
    console.error(`[FAIL] Phase 1 staging failed (no destination files modified): ${err.message}`);
    process.exit(1);
  }

  // Phase 2: commit all staged files atomically and verify full post-sync SHA256; rollback on any error
  const committed = [];
  try {
    for (const entry of staged) {
      fs.renameSync(entry.tmpPath, entry.pair.dst);
      entry.tmpPath = null;
      committed.push(entry);
    }

    // 5. Post-sync full SHA256 verification
    for (const entry of staged) {
      if (!isRegularFile(entry.pair.dst)) {
        throw new Error(`Target file missing after sync: ${entry.pair.dst}`);
      }
      const dstHash = sha256Hex(entry.pair.dst);
      if (dstHash !== entry.expectedHash) {
        throw new Error(
          `Post-sync SHA256 mismatch for ${entry.pair.dst}: expected=${entry.expectedHash} dst=${dstHash}`,
        );
      }
    }
  } catch (err) {
    cleanupTempFiles(staged);
    const rollbackErrors = rollbackCommitted(committed);
    console.error(`[FAIL] Phase 2 sync failed: ${err.message}`);
    if (rollbackErrors.length > 0) {
      for (const rbErr of rollbackErrors) {
        console.error(`[FAIL] Rollback error: ${rbErr}`);
      }
    } else {
      console.error(`[INFO] Rolled back ${committed.length} committed file(s) to pre-sync state.`);
    }
    process.exit(1);
  }

  for (const entry of staged) {
    const modeNote = entry.pair.mode === 'merge-marker-block' ? 'merged marker block, ' : '';
    console.log(
      `[SYNC] ${entry.pair.rel} -> ${entry.pair.dst} (${modeNote}SHA256=${entry.expectedHash.slice(0, 12)})`,
    );
  }

  console.log(`[OK] Synced ${staged.length} file(s) cleanly (Target=${opts.target}).`);
  process.exit(0);
}

main();
