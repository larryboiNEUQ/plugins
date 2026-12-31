#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const VALID_TARGETS = new Set(['all', 'agy', 'cursor', 'codex']);
const KNOWN_FLAGS = new Set([
  '-h',
  '--help',
  '--check-only',
  '--target',
  '--agy-plugin-dir',
  '--cursor-root',
  '--codex-root',
]);
const AGENTS_START_MARKER = '<!-- fast-io-lite:start -->';
const AGENTS_END_MARKER = '<!-- fast-io-lite:end -->';

function printUsage() {
  console.log(`Usage: node sync.mjs [options]

Options:
  --check-only                    Run all validations without writing files
  --target <all|agy|cursor|codex> Sync/validate target (default: all)
  --agy-plugin-dir <dir>          AGY plugin destination (default: ~/.gemini/config/plugins/fast-io-lite)
  --cursor-root <dir>             Cursor root destination (default: <parent-of-repo>/.cursor)
  --codex-root <dir>              Codex root destination (default: $CODEX_HOME or ~/.codex)
  -h, --help                      Show this help message`);
}

function expandHome(inputPath) {
  if (inputPath === '~') {
    return os.homedir();
  }
  if (inputPath.startsWith('~/') || inputPath.startsWith('~\\')) {
    return path.join(os.homedir(), inputPath.slice(2));
  }
  return inputPath;
}

function parseArgs(argv) {
  const envCodexHome = (process.env.CODEX_HOME || '').trim();
  const opts = {
    checkOnly: false,
    target: 'all',
    agyPluginDir: path.join(os.homedir(), '.gemini', 'config', 'plugins', 'fast-io-lite'),
    cursorRoot: path.join(path.dirname(path.dirname(rootDir)), '.cursor'),
    codexRoot: envCodexHome || path.join(os.homedir(), '.codex'),
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      opts.help = true;
      continue;
    }
    if (arg === '--check-only') {
      opts.checkOnly = true;
      continue;
    }

    const eqIdx = arg.indexOf('=');
    const flag = eqIdx >= 0 ? arg.slice(0, eqIdx) : arg;
    const readVal = () => {
      if (eqIdx >= 0) return arg.slice(eqIdx + 1);
      if (i + 1 >= argv.length) {
        throw new Error(`Missing value for option: ${flag}`);
      }
      const next = argv[i + 1];
      const nextFlag = next.includes('=') ? next.slice(0, next.indexOf('=')) : next;
      if (KNOWN_FLAGS.has(nextFlag) || next.startsWith('--')) {
        throw new Error(`Missing value for option: ${flag} (got flag '${next}')`);
      }
      i += 1;
      return next;
    };

    if (flag === '--target') {
      opts.target = readVal().toLowerCase();
    } else if (flag === '--agy-plugin-dir') {
      const val = readVal();
      if (!val.trim()) {
        throw new Error('--agy-plugin-dir cannot be empty.');
      }
      opts.agyPluginDir = val;
    } else if (flag === '--cursor-root') {
      const val = readVal();
      if (!val.trim()) {
        throw new Error('--cursor-root cannot be empty.');
      }
      opts.cursorRoot = val;
    } else if (flag === '--codex-root') {
      const val = readVal();
      if (!val.trim()) {
        throw new Error('--codex-root cannot be empty.');
      }
      opts.codexRoot = val;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (!VALID_TARGETS.has(opts.target)) {
    throw new Error(`Invalid --target '${opts.target}'. Expected one of: all, agy, cursor, codex.`);
  }

  return opts;
}

function isFile(filePath) {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function isDir(dirPath) {
  try {
    return fs.statSync(dirPath).isDirectory();
  } catch {
    return false;
  }
}

function isExecutableFile(filePath) {
  try {
    const st = fs.statSync(filePath);
    if (!st.isFile()) return false;
    if (process.platform === 'win32') return true;
    return (st.mode & 0o111) !== 0;
  } catch {
    return false;
  }
}

function sha256BufferHex(buf) {
  const hash = crypto.createHash('sha256');
  hash.update(buf);
  return hash.digest('hex').toUpperCase();
}

function sha256Hex(filePath) {
  return sha256BufferHex(fs.readFileSync(filePath));
}

function normalizePathForCompare(targetPath) {
  const resolved = path.resolve(targetPath);
  return process.platform === 'win32' || process.platform === 'darwin'
    ? resolved.toLowerCase()
    : resolved;
}

function resolveRealishPath(targetPath) {
  const abs = path.resolve(targetPath);
  const tail = [];
  let cur = abs;
  while (!fs.existsSync(cur)) {
    const parent = path.dirname(cur);
    if (parent === cur) break;
    tail.unshift(path.basename(cur));
    cur = parent;
  }
  let base = cur;
  try {
    base = fs.realpathSync(cur);
  } catch {
    base = cur;
  }
  return path.join(base, ...tail);
}

function isInsideDir(candidatePath, baseDir) {
  const normBase = normalizePathForCompare(resolveRealishPath(baseDir));
  const normCandidate = normalizePathForCompare(resolveRealishPath(candidatePath));
  const rel = path.relative(normBase, normCandidate);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function findAllOccurrences(text, needle) {
  const indices = [];
  let idx = text.indexOf(needle);
  while (idx !== -1) {
    indices.push(idx);
    idx = text.indexOf(needle, idx + needle.length);
  }
  return indices;
}

function mergeMarkedBlock(existingContent, srcContent, dstPath) {
  const eol = existingContent !== null
    ? (existingContent.includes('\r\n') ? '\r\n' : '\n')
    : (srcContent.includes('\r\n') ? '\r\n' : '\n');

  const body = srcContent.replace(/(?:\r?\n)+$/, '').replace(/\r?\n/g, eol);
  const managedBlock = `${AGENTS_START_MARKER}${eol}${body}${eol}${AGENTS_END_MARKER}`;

  if (existingContent === null) {
    return `${managedBlock}${eol}`;
  }

  const startHits = findAllOccurrences(existingContent, AGENTS_START_MARKER);
  const endHits = findAllOccurrences(existingContent, AGENTS_END_MARKER);

  if (startHits.length === 0 && endHits.length === 0) {
    if (existingContent.length === 0) {
      return `${managedBlock}${eol}`;
    }
    let sep;
    if (existingContent.endsWith('\r\n\r\n') || existingContent.endsWith('\n\n')) {
      sep = '';
    } else if (existingContent.endsWith('\r\n') || existingContent.endsWith('\n')) {
      sep = eol;
    } else {
      sep = `${eol}${eol}`;
    }
    return `${existingContent}${sep}${managedBlock}${eol}`;
  }

  if (startHits.length !== 1 || endHits.length !== 1) {
    throw new Error(
      `Malformed fast-io-lite marker block in '${dstPath}': found ${startHits.length} start marker(s) and ${endHits.length} end marker(s). Expected 0 (append) or 1 valid pair (replace).`
    );
  }

  const startIdx = startHits[0];
  const endIdx = endHits[0];
  if (startIdx >= endIdx) {
    throw new Error(
      `Malformed fast-io-lite marker block in '${dstPath}': end marker appears before start marker.`
    );
  }

  const before = existingContent.slice(0, startIdx);
  const after = existingContent.slice(endIdx + AGENTS_END_MARKER.length);
  return `${before}${managedBlock}${after}`;
}

function parseStrictJsonObject(raw) {
  const parsed = JSON.parse(raw);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    const kind = parsed === null ? 'null' : Array.isArray(parsed) ? 'array' : typeof parsed;
    throw new Error(`JSON root must be an object (got ${kind})`);
  }
  return parsed;
}

function findCommand(cmd) {
  const rawPath = process.env.PATH || process.env.Path || '';
  const dirs = rawPath
    .split(path.delimiter)
    .map((entry) => entry.trim().replace(/^"(.*)"$/, '$1'))
    .filter(Boolean);

  if (process.platform === 'win32') {
    const rawPathExt = process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD';
    const exts = rawPathExt
      .split(';')
      .map((ext) => ext.trim())
      .filter(Boolean);
    const hasExt = path.extname(cmd).length > 0;

    for (const dir of dirs) {
      if (hasExt) {
        const exact = path.join(dir, cmd);
        if (isExecutableFile(exact)) return exact;
      } else {
        for (const ext of exts) {
          const candidate = path.join(dir, `${cmd}${ext}`);
          if (isExecutableFile(candidate)) return candidate;
        }
      }
    }
    return null;
  }

  for (const dir of dirs) {
    const candidate = path.join(dir, cmd);
    if (isExecutableFile(candidate)) return candidate;
  }
  return null;
}

function runAgyValidate(agyBin, agySrcDir, errors) {
  let res;
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(agyBin)) {
    const comSpec = process.env.ComSpec || 'cmd.exe';
    res = spawnSync(
      comSpec,
      ['/d', '/v:off', '/s', '/c', '""%AGY_SYNC_BIN%" plugin validate "%AGY_SYNC_SRC%" --strict --json"'],
      {
        encoding: 'utf8',
        windowsHide: true,
        windowsVerbatimArguments: true,
        env: {
          ...process.env,
          AGY_SYNC_BIN: agyBin,
          AGY_SYNC_SRC: agySrcDir,
        },
      }
    );
  } else {
    res = spawnSync(agyBin, ['plugin', 'validate', agySrcDir, '--strict', '--json'], {
      encoding: 'utf8',
      windowsHide: true,
    });
  }

  if (res.error) {
    errors.push(`Failed to invoke agy plugin validate: ${res.error.message}`);
    return;
  }

  const exitCode = res.status ?? 1;
  const jsonText = (res.stdout || '').trim();
  const stderrText = (res.stderr || '').trim();

  if (exitCode !== 0) {
    const detail = stderrText || jsonText || '(no output)';
    errors.push(`agy plugin validate exited with code ${exitCode}: ${detail}`);
  }

  if (!jsonText) {
    if (exitCode === 0) {
      errors.push('agy plugin validate returned empty JSON output');
    }
    return;
  }

  let valObj;
  try {
    valObj = parseStrictJsonObject(jsonText);
  } catch (err) {
    errors.push(`Failed to parse agy plugin validate JSON: ${err.message}`);
    return;
  }

  if (!Array.isArray(valObj.findings)) {
    errors.push("agy plugin validate JSON missing required array property 'findings'");
    return;
  }

  for (const f of valObj.findings) {
    if (!f || typeof f !== 'object' || typeof f.severity !== 'string') {
      errors.push('agy plugin validate finding missing severity field');
      continue;
    }
    const sev = f.severity.toLowerCase();
    if (sev === 'error' || sev === 'warning') {
      const fFile = typeof f.file === 'string' && f.file ? f.file : '<unknown>';
      const fMsg = typeof f.message === 'string' && f.message ? f.message : '<no message>';
      errors.push(`agy plugin validate [${f.severity}] ${fFile}: ${fMsg}`);
    }
  }
}

function safeUnlink(filePath) {
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
    // ignore cleanup error
  }
}

function rollbackPublished(published, staged) {
  const retainedBackups = [];
  for (let i = published.length - 1; i >= 0; i -= 1) {
    const item = published[i];
    try {
      if (item.existed && item.bak && fs.existsSync(item.bak)) {
        fs.renameSync(item.bak, item.dst);
      } else {
        safeUnlink(item.dst);
      }
    } catch {
      if (item.bak && fs.existsSync(item.bak)) {
        retainedBackups.push(item.bak);
      }
    }
  }
  const retainedSet = new Set(retainedBackups);
  for (const item of staged) {
    safeUnlink(item.tmp);
    if (item.bak && !retainedSet.has(item.bak)) {
      safeUnlink(item.bak);
    }
  }
  return retainedBackups;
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

  // 1. Required files, boundary checks, and manifest JSON checks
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
    if (!isFile(path.join(rootDir, rel))) {
      errors.push(`Missing required file: ${rel}`);
    }
  }

  const forbiddenExternalCliDirs = [
    'agy/docs/external-cli',
    'agy/external-cli',
    'cursor/docs/external-cli',
    'cursor/external-cli',
    'codex/docs/external-cli',
    'codex/external-cli',
  ];
  for (const rel of forbiddenExternalCliDirs) {
    if (fs.existsSync(path.join(rootDir, rel))) {
      errors.push(
        `Forbidden directory present: ${rel} (external-cli contracts must live only in shared/external-cli/)`
      );
    }
  }

  const codexAgentsPath = path.join(rootDir, 'codex/rules/AGENTS.md');
  if (isFile(codexAgentsPath)) {
    const codexAgentsRaw = fs.readFileSync(codexAgentsPath, 'utf8');
    if (
      codexAgentsRaw.includes(AGENTS_START_MARKER) ||
      codexAgentsRaw.includes(AGENTS_END_MARKER)
    ) {
      errors.push(
        'Source file codex/rules/AGENTS.md must not embed fast-io-lite start/end marker comments (sync.mjs manages them automatically).'
      );
    }
  }

  const manifestFiles = ['agy/plugin.json', 'cursor/.cursor-plugin/plugin.json'];
  for (const rel of manifestFiles) {
    const full = path.join(rootDir, rel);
    if (!isFile(full)) continue;
    try {
      const raw = fs.readFileSync(full, 'utf8');
      parseStrictJsonObject(raw);
    } catch (err) {
      errors.push(`Invalid JSON in ${rel}: ${err.message}`);
    }
  }

  // 2. Anti-rot regex scan
  const sharedExternalCliFiles = new Set([
    'shared/external-cli/agy-cli.md',
    'shared/external-cli/codex-cli.md',
    'shared/external-cli/cursor-cli.md',
  ]);
  const agyHostFiles = new Set([
    'agy/rules/AGENTS.md',
    'agy/docs/dispatch.md',
    'agy/docs/worker-rules.md',
    'agy/skills/orchestrator/SKILL.md',
  ]);
  const cursorHostFiles = new Set([
    'cursor/rules/fast-io-lite.mdc',
    'cursor/docs/dispatch.md',
    'cursor/docs/worker-rules.md',
    'cursor/skills/orchestrator/SKILL.md',
  ]);
  const codexHostFiles = new Set([
    'codex/rules/AGENTS.md',
    'codex/docs/dispatch.md',
    'codex/docs/worker-rules.md',
    'codex/skills/orchestrator/SKILL.md',
  ]);
  const dispatchFiles = new Set([
    'agy/docs/dispatch.md',
    'cursor/docs/dispatch.md',
    'codex/docs/dispatch.md',
  ]);
  const antiRotFiles = [
    ...sharedExternalCliFiles,
    ...agyHostFiles,
    ...cursorHostFiles,
    ...codexHostFiles,
  ];

  const commonPatterns = [
    { name: 'hardcoded-model-name', regex: /\b(neon|hydrogen|astra|sol|opus|terra|fable|helium)\b/i },
    { name: 'forbidden-vendor-shorthand', regex: /A\u793e/ },
    { name: 'hardcoded-drive-path', regex: /C:\\repos/i },
    { name: 'overlay-coupling', regex: /\b(agy-codex|agy-cursor|setup-pstack)\b/i },
    { name: 'stale-pstack-orchestrator', regex: /\/pstack:orchestrator\b/i },
  ];
  const permissionModePattern = { name: 'external-cli-flag-leak', regex: /--permission-mode/i };
  const selfCliPatterns = {
    agy: { name: 'self-cli-prefix', regex: /\bagy-cli:/i },
    cursor: { name: 'self-cli-prefix', regex: /\bcursor-cli:/i },
    codex: { name: 'self-cli-prefix', regex: /\bcodex-cli:/i },
  };
  const nonexistentBoardToolPattern = {
    name: 'nonexistent-board-tool-leak',
    regex: /\b(?:post_message|swarm_wait)\b|@<worker>|@coordinator\b/,
  };
  const brokenAgySourceLinkPattern = {
    name: 'broken-source-relative-link',
    regex: /\]\(\.\.\/\.\.\/docs\/external-cli\//i,
  };
  const dispatchPattern = {
    name: 'tool-arg-cache',
    regex: /action:|TypeName:|run_in_background:|isolation:|readonly:|EnableMCPTools/i,
  };

  for (const rel of antiRotFiles) {
    const full = path.join(rootDir, rel);
    if (!isFile(full)) continue;

    const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/);
    const patterns = [...commonPatterns];
    if (rel !== 'shared/external-cli/cursor-cli.md') {
      patterns.push(permissionModePattern);
    }
    if (agyHostFiles.has(rel)) {
      patterns.push(selfCliPatterns.agy);
    } else if (cursorHostFiles.has(rel)) {
      patterns.push(selfCliPatterns.cursor, nonexistentBoardToolPattern);
    } else if (codexHostFiles.has(rel)) {
      patterns.push(selfCliPatterns.codex, nonexistentBoardToolPattern);
    }
    if (rel === 'agy/skills/orchestrator/SKILL.md') {
      patterns.push(brokenAgySourceLinkPattern);
    }
    if (dispatchFiles.has(rel)) {
      patterns.push(dispatchPattern);
    }

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      for (const pat of patterns) {
        const m = line.match(pat.regex);
        if (m) {
          errors.push(`Anti-rot violation [${pat.name}] in ${rel}:${i + 1} -> '${m[0]}'`);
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
      fix: 'restore the repo-root field in the Step 4 brief template',
    },
    {
      name: 'start-phase-slot',
      regex: /起始阶段：/,
      files: ['agy/docs/dispatch.md', 'cursor/docs/dispatch.md', 'codex/docs/dispatch.md'],
      fix: 'restore the start-phase field in the Step 4 brief template',
    },
    {
      name: 'what-only-brief',
      regex: /只写 What/,
      files: ['agy/docs/dispatch.md', 'cursor/docs/dispatch.md', 'codex/docs/dispatch.md'],
      fix: 'restore the What-only rule above the Step 4 brief template',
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
        /\*\*Worker brief contract\*\*:[^\r\n]*What-only[^\r\n]*verbatim[^\r\n]*target repo root[^\r\n]*start phase/,
      files: [
        'agy/skills/orchestrator/SKILL.md',
        'cursor/skills/orchestrator/SKILL.md',
        'codex/skills/orchestrator/SKILL.md',
      ],
      fix: 'restore What-only, verbatim user request, target repo root, and start phase in Worker brief contract',
    },
    {
      name: 'orchestrator-disable-model-invocation',
      regex: /^disable-model-invocation:\s*true\s*$/m,
      files: [
        'agy/skills/orchestrator/SKILL.md',
        'cursor/skills/orchestrator/SKILL.md',
        'codex/skills/orchestrator/SKILL.md',
      ],
      fix: 'restore disable-model-invocation: true in orchestrator SKILL.md frontmatter',
    },
    {
      name: 'agy-orchestrator-route',
      regex: /\/fast-io-lite:orchestrator/,
      files: ['agy/docs/dispatch.md', 'agy/docs/worker-rules.md', 'agy/skills/orchestrator/SKILL.md'],
      fix: 'route AGY orchestrator to /fast-io-lite:orchestrator',
    },
    {
      name: 'agy-external-cli-route',
      regex: /docs\/external-cli\//,
      files: ['agy/docs/dispatch.md', 'agy/docs/worker-rules.md', 'agy/skills/orchestrator/SKILL.md'],
      fix: 'route AGY external CLI prefixes to docs/external-cli/<prefix>.md',
    },
    {
      name: 'agy-external-cli-prefixes',
      regex: /codex-cli:[\s\S]*cursor-cli:/,
      files: ['agy/docs/dispatch.md', 'agy/skills/orchestrator/SKILL.md'],
      fix: 'document both codex-cli: and cursor-cli: external CLI routes in AGY dispatch/orchestrator',
    },
    {
      name: 'cursor-external-cli-route',
      regex: /fast-io-lite\/external-cli\//,
      files: ['cursor/docs/dispatch.md', 'cursor/docs/worker-rules.md', 'cursor/skills/orchestrator/SKILL.md'],
      fix: 'route Cursor external CLI prefixes to <CursorRoot>/fast-io-lite/external-cli/<prefix>.md',
    },
    {
      name: 'cursor-external-cli-prefixes',
      regex: /agy-cli:[\s\S]*codex-cli:/,
      files: ['cursor/docs/dispatch.md', 'cursor/skills/orchestrator/SKILL.md'],
      fix: 'document both agy-cli: and codex-cli: external CLI routes in Cursor dispatch/orchestrator',
    },
    {
      name: 'codex-external-cli-route',
      regex: /fast-io-lite\/external-cli\//,
      files: ['codex/docs/dispatch.md', 'codex/docs/worker-rules.md', 'codex/skills/orchestrator/SKILL.md'],
      fix: 'route Codex external CLI prefixes to ${CODEX_HOME:-~/.codex}/fast-io-lite/external-cli/<prefix>.md',
    },
    {
      name: 'codex-external-cli-prefixes',
      regex: /agy-cli:[\s\S]*cursor-cli:/,
      files: ['codex/docs/dispatch.md', 'codex/skills/orchestrator/SKILL.md'],
      fix: 'document both agy-cli: and cursor-cli: external CLI routes in Codex dispatch/orchestrator',
    },
    {
      name: 'codex-cross-family-external',
      regex: /跨家族|cross-family/i,
      files: ['codex/docs/dispatch.md', 'codex/skills/orchestrator/SKILL.md'],
      fix: 'note that cross-vendor agy-cli:/cursor-cli: seats satisfy genuine cross-family review',
    },
    {
      name: 'external-cli-tier-threshold',
      regex: /<large>\|<small>/,
      files: [...sharedExternalCliFiles],
      fix: 'restore the deterministic <large>|<small> threshold section',
    },
    {
      name: 'agy-cli-prompt-contract',
      regex: /agy -p[\s\S]*--mode plan[\s\S]*--disable-slash-commands[\s\S]*--mode auto/,
      files: ['shared/external-cli/agy-cli.md'],
      fix: 'restore agy -p string argument rule, --mode plan (--disable-slash-commands ban), and --mode auto in shared/external-cli/agy-cli.md',
    },
    {
      name: 'cross-host-fence-agy',
      regex: /swarm.*invoke_subagent/,
      files: [
        ...sharedExternalCliFiles,
        'agy/docs/worker-rules.md',
        'cursor/docs/worker-rules.md',
        'codex/docs/worker-rules.md',
        'agy/skills/orchestrator/SKILL.md',
        'cursor/skills/orchestrator/SKILL.md',
        'codex/skills/orchestrator/SKILL.md',
      ],
      fix: 'restore the cross-host tool fence covering AGY swarm/invoke_subagent',
    },
    {
      name: 'cross-host-fence-cursor',
      regex: /\bTask\b/,
      files: [
        ...sharedExternalCliFiles,
        'agy/docs/worker-rules.md',
        'cursor/docs/worker-rules.md',
        'codex/docs/worker-rules.md',
        'agy/skills/orchestrator/SKILL.md',
        'cursor/skills/orchestrator/SKILL.md',
        'codex/skills/orchestrator/SKILL.md',
      ],
      fix: 'restore the cross-host tool fence covering Cursor Task',
    },
    {
      name: 'cross-host-fence-codex',
      regex: /collaboration\.spawn_agent/,
      files: [
        ...sharedExternalCliFiles,
        'agy/docs/worker-rules.md',
        'cursor/docs/worker-rules.md',
        'codex/docs/worker-rules.md',
        'agy/skills/orchestrator/SKILL.md',
        'cursor/skills/orchestrator/SKILL.md',
        'codex/skills/orchestrator/SKILL.md',
      ],
      fix: 'restore the cross-host tool fence covering Codex collaboration.spawn_agent',
    },
    {
      name: 'codex-harness-adapter',
      regex: /docs\/harness\/codex\.md/,
      files: [
        'codex/rules/AGENTS.md',
        'codex/docs/dispatch.md',
        'codex/docs/worker-rules.md',
        'codex/skills/orchestrator/SKILL.md',
      ],
      fix: 'reference <pstack>/docs/harness/codex.md in Codex fast-io-lite docs',
    },
    {
      name: 'codex-models-table',
      regex: /pstack-models\.md/,
      files: [
        'codex/rules/AGENTS.md',
        'codex/docs/dispatch.md',
        'codex/docs/worker-rules.md',
        'codex/skills/orchestrator/SKILL.md',
      ],
      fix: 'reference ${CODEX_HOME:-~/.codex}/pstack-models.md in Codex fast-io-lite docs',
    },
    {
      name: 'codex-effort-separation',
      regex: /reasoning_effort/,
      files: ['codex/docs/dispatch.md', 'codex/skills/orchestrator/SKILL.md'],
      fix: 'specify separate model and reasoning_effort parameters',
    },
    {
      name: 'codex-tier-threshold',
      regex: /<large>\|<small>/,
      files: ['codex/docs/dispatch.md', 'codex/skills/orchestrator/SKILL.md'],
      fix: 'restore the deterministic <large>|<small> threshold in Codex dispatch/orchestrator',
    },
    {
      name: 'pstack-receipt-block',
      regex: /\[轮次: 只查\][\s\S]*\[pstack: 未启用\][\s\S]*\[pstack调用模型: 未启用\]/,
      files: ['agy/rules/AGENTS.md', 'cursor/rules/fast-io-lite.mdc', 'codex/rules/AGENTS.md'],
      fix: 'restore the 3-line pstack turn receipt block',
    },
    {
      name: 'sequential-review-openai-anthropic',
      regex: /(?=[\s\S]*\bOpenAI\b)(?=[\s\S]*\bAnthropic\b)/,
      files: [
        'agy/skills/orchestrator/SKILL.md',
        'cursor/skills/orchestrator/SKILL.md',
        'codex/skills/orchestrator/SKILL.md',
        'agy/docs/worker-rules.md',
        'cursor/docs/worker-rules.md',
        'codex/docs/worker-rules.md',
        'agy/docs/dispatch.md',
        'cursor/docs/dispatch.md',
        'codex/docs/dispatch.md',
      ],
      fix: 'preserve both OpenAI and Anthropic review/adjudication guidance in orchestrator, worker-rules, and dispatch docs',
    },
    {
      name: 'sequential-review-adjudication',
      regex: /终裁|最终裁决|adjudicat/i,
      files: [
        'agy/skills/orchestrator/SKILL.md',
        'cursor/skills/orchestrator/SKILL.md',
        'codex/skills/orchestrator/SKILL.md',
        'agy/docs/worker-rules.md',
        'cursor/docs/worker-rules.md',
        'codex/docs/worker-rules.md',
        'agy/docs/dispatch.md',
        'cursor/docs/dispatch.md',
        'codex/docs/dispatch.md',
      ],
      fix: 'preserve the Anthropic final adjudication clause for over-engineering or scale-mismatch findings',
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

  for (const c of contractMarkers) {
    for (const rel of c.files) {
      const full = path.join(rootDir, rel);
      if (!isFile(full)) continue;
      const text = fs.readFileSync(full, 'utf8');
      if (!c.regex.test(text)) {
        errors.push(`Contract marker missing [${c.name}] in ${rel}: ${c.fix}.`);
      }
    }
  }

  // 2c. Versioned model presets validation (not synced into plugin/host install targets)
  const presetFiles = [
    { rel: 'presets/models/README.md', kind: 'readme' },
    { rel: 'presets/models/agy-cursor/agy.models.md', kind: 'line-table' },
    { rel: 'presets/models/agy-cursor/cursor.pstack-models.mdc', kind: 'cursor-mdc' },
    { rel: 'presets/models/agy-codex/agy.models.md', kind: 'line-table' },
    { rel: 'presets/models/agy-codex/codex.pstack-models.md', kind: 'codex-md' },
  ];
  const presetRequiredHeaders = ['defaults', 'budget', 'orchestrator', 'planning'];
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
  const presetDuplicateTierPrefixRegex =
    /(agy-cli|codex-cli|cursor-cli):[^,\s`]+\s*\|\s*(agy-cli|codex-cli|cursor-cli):/i;
  const presetPrivacySecretPatterns = [
    { name: 'personal-unix-path', regex: /(?:\/Users\/|\/home\/)/ },
    { name: 'personal-windows-path', regex: /[A-Za-z]:[\\/]Users[\\/]/i },
    { name: 'hardcoded-drive-path', regex: /[A-Za-z]:[\\/]repos(?=$|[\\/\s"'`),])/i },
    { name: 'secret-sk-prefix', regex: /(?:^|[^A-Za-z0-9])sk-[A-Za-z0-9_-]*/ },
    { name: 'secret-google-api-key', regex: /\bAIza[0-9A-Za-z_-]*/ },
    { name: 'secret-github-token', regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]*/ },
    { name: 'secret-github-pat', regex: /\bgithub_pat_[A-Za-z0-9_]*/ },
    { name: 'secret-aws-key', regex: /\bAKIA[0-9A-Z]{16}\b/ },
    { name: 'secret-private-key', regex: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/ },
  ];

  for (const entry of presetFiles) {
    const full = path.join(rootDir, entry.rel);
    if (!isFile(full)) {
      errors.push(`Missing required preset file: ${entry.rel}`);
      continue;
    }

    const raw = fs.readFileSync(full, 'utf8');
    const lines = raw.split(/\r?\n/);

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      for (const pat of presetPrivacySecretPatterns) {
        const m = line.match(pat.regex);
        if (m) {
          errors.push(`Preset privacy/secret violation [${pat.name}] in ${entry.rel}:${i + 1} -> '${m[0].trim()}'`);
        }
      }
      if (entry.kind !== 'readme') {
        const dup = line.match(presetDuplicateTierPrefixRegex);
        if (dup) {
          errors.push(`Preset duplicate dual-tier prefix in ${entry.rel}:${i + 1} -> '${dup[0]}'`);
        }
      }
    }

    if (entry.kind === 'readme') continue;

    let body = raw;
    if (entry.kind === 'cursor-mdc') {
      const fmMatch = raw.match(/^---\s*\r?\n([\s\S]*?)\r?\n---\s*(?:\r?\n|$)/);
      if (!fmMatch) {
        errors.push(`Preset .mdc missing valid YAML frontmatter in ${entry.rel}`);
      } else {
        const fm = fmMatch[1];
        if (!/^description:\s*\S/m.test(fm)) {
          errors.push(`Preset .mdc frontmatter missing non-empty 'description' in ${entry.rel}`);
        }
        if (!/^alwaysApply:\s*true\s*$/m.test(fm)) {
          errors.push(`Preset .mdc frontmatter missing 'alwaysApply: true' in ${entry.rel}`);
        }
        body = raw.slice(fmMatch[0].length);
      }
    }

    for (const hdr of presetRequiredHeaders) {
      const hdrRegex = new RegExp(`^#\\s*${hdr}:\\s*\\S`, 'm');
      if (!hdrRegex.test(body)) {
        errors.push(`Preset model table missing required header '# ${hdr}:' in ${entry.rel}`);
      }
    }

    for (const role of presetRequiredRoles) {
      const escapedRole = role.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const roleRegex = entry.kind === 'codex-md'
        ? new RegExp(`^-\\s+\`${escapedRole}\`:\\s*\`[^\`\\r\\n]+\``, 'm')
        : new RegExp(`^${escapedRole}:\\s*\\S`, 'm');
      if (!roleRegex.test(body)) {
        errors.push(`Preset model table missing required role '${role}' in ${entry.rel}`);
      }
    }
  }

  // 3. AGY plugin validation (when target includes agy and agy CLI is available)
  if (opts.target === 'all' || opts.target === 'agy') {
    const agySrcDir = path.join(rootDir, 'agy');
    const agyBin = findCommand('agy');
    if (agyBin && isDir(agySrcDir)) {
      runAgyValidate(agyBin, agySrcDir, errors);
    } else if (!agyBin) {
      console.log('[info] agy CLI not found; skipped agy plugin validate.');
    }
  }

  if (errors.length > 0) {
    for (const e of errors) {
      console.error(`[FAIL] ${e}`);
    }
    process.exit(1);
  }

  if (opts.checkOnly) {
    console.log(`[OK] All checks passed (CheckOnly, Target=${opts.target}).`);
    process.exit(0);
  }

  // 4. Two-phase atomic sync (stage & verify all -> publish -> verify live -> remove backups; rollback on any error)
  const syncPairs = [];
  const activeRoots = [];

  if (opts.target === 'all' || opts.target === 'agy') {
    const resolvedAgyDir = path.resolve(expandHome(opts.agyPluginDir));
    activeRoots.push({ flag: '--agy-plugin-dir', dir: resolvedAgyDir });
    const agyMap = [
      { rel: 'agy/plugin.json', dstRel: 'plugin.json' },
      { rel: 'agy/rules/AGENTS.md', dstRel: 'rules/AGENTS.md' },
      { rel: 'agy/docs/dispatch.md', dstRel: 'docs/dispatch.md' },
      { rel: 'agy/docs/worker-rules.md', dstRel: 'docs/worker-rules.md' },
      { rel: 'shared/external-cli/codex-cli.md', dstRel: 'docs/external-cli/codex-cli.md' },
      { rel: 'shared/external-cli/cursor-cli.md', dstRel: 'docs/external-cli/cursor-cli.md' },
      { rel: 'agy/skills/orchestrator/SKILL.md', dstRel: 'skills/orchestrator/SKILL.md' },
    ];
    for (const m of agyMap) {
      syncPairs.push({
        rel: m.rel,
        src: path.join(rootDir, m.rel),
        dst: path.join(resolvedAgyDir, m.dstRel),
        mode: 'copy',
      });
    }
  }

  if (opts.target === 'all' || opts.target === 'cursor') {
    const resolvedCursorRoot = path.resolve(expandHome(opts.cursorRoot));
    activeRoots.push({ flag: '--cursor-root', dir: resolvedCursorRoot });
    const cursorMap = [
      { rel: 'cursor/rules/fast-io-lite.mdc', dstRel: 'rules/fast-io-lite.mdc' },
      { rel: 'cursor/docs/dispatch.md', dstRel: 'fast-io-lite/dispatch.md' },
      { rel: 'cursor/docs/worker-rules.md', dstRel: 'fast-io-lite/worker-rules.md' },
      { rel: 'shared/external-cli/agy-cli.md', dstRel: 'fast-io-lite/external-cli/agy-cli.md' },
      { rel: 'shared/external-cli/codex-cli.md', dstRel: 'fast-io-lite/external-cli/codex-cli.md' },
      { rel: 'cursor/skills/orchestrator/SKILL.md', dstRel: 'skills/orchestrator/SKILL.md' },
    ];
    for (const m of cursorMap) {
      syncPairs.push({
        rel: m.rel,
        src: path.join(rootDir, m.rel),
        dst: path.join(resolvedCursorRoot, m.dstRel),
        mode: 'copy',
      });
    }
  }

  if (opts.target === 'all' || opts.target === 'codex') {
    const resolvedCodexRoot = path.resolve(expandHome(opts.codexRoot));
    activeRoots.push({ flag: '--codex-root', dir: resolvedCodexRoot });
    const codexMap = [
      { rel: 'codex/rules/AGENTS.md', dstRel: 'AGENTS.md', mode: 'marker-merge' },
      { rel: 'codex/docs/dispatch.md', dstRel: 'fast-io-lite/dispatch.md', mode: 'copy' },
      { rel: 'codex/docs/worker-rules.md', dstRel: 'fast-io-lite/worker-rules.md', mode: 'copy' },
      { rel: 'shared/external-cli/agy-cli.md', dstRel: 'fast-io-lite/external-cli/agy-cli.md', mode: 'copy' },
      { rel: 'shared/external-cli/cursor-cli.md', dstRel: 'fast-io-lite/external-cli/cursor-cli.md', mode: 'copy' },
      { rel: 'codex/skills/orchestrator/SKILL.md', dstRel: 'skills/orchestrator/SKILL.md', mode: 'copy' },
    ];
    for (const m of codexMap) {
      syncPairs.push({
        rel: m.rel,
        src: path.join(rootDir, m.rel),
        dst: path.join(resolvedCodexRoot, m.dstRel),
        mode: m.mode,
      });
    }
  }

  // Reject writing back into the fast-io-lite source tree or overlapping target roots
  for (const target of activeRoots) {
    if (isInsideDir(target.dir, rootDir)) {
      console.error(
        `[FAIL] Refusing to sync ${target.flag} ('${target.dir}') inside fast-io-lite source tree ('${rootDir}').`
      );
      process.exit(1);
    }
  }
  for (let i = 0; i < activeRoots.length; i += 1) {
    for (let j = i + 1; j < activeRoots.length; j += 1) {
      const a = activeRoots[i];
      const b = activeRoots[j];
      if (isInsideDir(a.dir, b.dir) || isInsideDir(b.dir, a.dir)) {
        console.error(
          `[FAIL] Overlapping target roots: ${a.flag} ('${a.dir}') and ${b.flag} ('${b.dir}'). Use distinct --agy-plugin-dir, --cursor-root, and --codex-root directories.`
        );
        process.exit(1);
      }
    }
  }

  // Reject duplicate or source-tree destination file paths
  const seenDst = new Map();
  for (const pair of syncPairs) {
    if (isInsideDir(pair.dst, rootDir)) {
      console.error(
        `[FAIL] Refusing to write destination '${pair.dst}' inside fast-io-lite source tree ('${rootDir}').`
      );
      process.exit(1);
    }
    const normDst = normalizePathForCompare(resolveRealishPath(pair.dst));
    if (seenDst.has(normDst)) {
      console.error(
        `[FAIL] Duplicate destination path '${pair.dst}' for '${seenDst.get(normDst)}' and '${pair.rel}'. Use distinct --agy-plugin-dir, --cursor-root, and --codex-root directories.`
      );
      process.exit(1);
    }
    seenDst.set(normDst, pair.rel);
  }

  // Preflight: validate existing destinations and compute merged payloads before creating any dirs/tmp files
  const preparedPairs = [];
  try {
    for (const pair of syncPairs) {
      if (fs.existsSync(pair.dst) && !isFile(pair.dst)) {
        throw new Error(`Destination path exists and is not a regular file: ${pair.dst}`);
      }
      if (pair.mode === 'marker-merge') {
        const srcText = fs.readFileSync(pair.src, 'utf8');
        const existingText = fs.existsSync(pair.dst) ? fs.readFileSync(pair.dst, 'utf8') : null;
        const mergedText = mergeMarkedBlock(existingText, srcText, pair.dst);
        const mergedBuf = Buffer.from(mergedText, 'utf8');
        preparedPairs.push({
          ...pair,
          mergedBuf,
          expectedHash: sha256BufferHex(mergedBuf),
        });
      } else {
        preparedPairs.push({
          ...pair,
          mergedBuf: null,
          expectedHash: sha256Hex(pair.src),
        });
      }
    }
  } catch (err) {
    console.error(`[FAIL] Preflight failed before staging: ${err.message}`);
    process.exit(1);
  }

  const runToken = `${process.pid}.${crypto.randomBytes(4).toString('hex')}`;
  const staged = [];
  let currentTmp = null;

  // Phase 4a: stage and verify every file before touching any live destination
  try {
    for (const pair of preparedPairs) {
      const dstDir = path.dirname(pair.dst);
      fs.mkdirSync(dstDir, { recursive: true });
      const tmp = `${pair.dst}.tmp.${runToken}`;
      currentTmp = tmp;

      if (pair.mode === 'marker-merge') {
        fs.writeFileSync(tmp, pair.mergedBuf);
      } else {
        fs.copyFileSync(pair.src, tmp);
      }

      const tmpHash = sha256Hex(tmp);
      if (tmpHash !== pair.expectedHash) {
        safeUnlink(tmp);
        currentTmp = null;
        throw new Error(`Staged SHA256 mismatch for ${pair.rel}: expected=${pair.expectedHash} tmp=${tmpHash}`);
      }
      staged.push({ ...pair, tmp, bak: null, existed: false });
      currentTmp = null;
    }
  } catch (err) {
    if (currentTmp) safeUnlink(currentTmp);
    for (const item of staged) {
      safeUnlink(item.tmp);
    }
    console.error(`[FAIL] Staging failed before publish: ${err.message}`);
    process.exit(1);
  }

  // Phase 4b: publish all staged files (retain backups until live verification passes)
  const published = [];
  try {
    for (const item of staged) {
      if (fs.existsSync(item.dst)) {
        item.existed = true;
        item.bak = `${item.dst}.bak.${runToken}`;
        fs.copyFileSync(item.dst, item.bak);
      }
      fs.renameSync(item.tmp, item.dst);
      published.push(item);
    }
  } catch (err) {
    const retained = rollbackPublished(published, staged);
    const retainedMsg = retained.length > 0 ? ` Retained backups: ${retained.join(', ')}` : '';
    console.error(`[FAIL] Publish failed (rolled back): ${err.message}.${retainedMsg}`);
    process.exit(1);
  }

  // 5. Post-sync full SHA256 verification (rollback on mismatch before deleting backups)
  const verifyLogs = [];
  try {
    for (const item of staged) {
      if (!isFile(item.dst)) {
        throw new Error(`Target file missing after sync: ${item.dst}`);
      }
      const dstHash = sha256Hex(item.dst);
      if (dstHash !== item.expectedHash) {
        throw new Error(`Post-sync SHA256 mismatch for ${item.dst}: expected=${item.expectedHash} dst=${dstHash}`);
      }
      const modeTag = item.mode === 'marker-merge' ? ', marker-merge' : '';
      verifyLogs.push(`[SYNC] ${item.rel} -> ${item.dst} (SHA256=${dstHash.slice(0, 12)}${modeTag})`);
    }
  } catch (err) {
    const retained = rollbackPublished(published, staged);
    const retainedMsg = retained.length > 0 ? ` Retained backups: ${retained.join(', ')}` : '';
    console.error(`[FAIL] Post-sync verification failed (rolled back): ${err.message}.${retainedMsg}`);
    process.exit(1);
  }

  for (const item of staged) {
    if (item.bak) safeUnlink(item.bak);
  }

  for (const line of verifyLogs) {
    console.log(line);
  }

  console.log(`[OK] Synced ${staged.length} file(s) cleanly (Target=${opts.target}).`);
  process.exit(0);
}

main();
