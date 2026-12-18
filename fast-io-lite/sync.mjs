#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const VALID_TARGETS = new Set(['all', 'agy', 'cursor']);
const KNOWN_FLAGS = new Set([
  '-h',
  '--help',
  '--check-only',
  '--target',
  '--agy-plugin-dir',
  '--cursor-root',
]);

function printUsage() {
  console.log(`Usage: node sync.mjs [options]

Options:
  --check-only              Run all validations without writing files
  --target <all|agy|cursor> Sync/validate target (default: all)
  --agy-plugin-dir <dir>    AGY plugin destination (default: ~/.gemini/config/plugins/fast-io-lite)
  --cursor-root <dir>       Cursor root destination (default: <parent-of-repo>/.cursor)
  -h, --help                Show this help message`);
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
  const opts = {
    checkOnly: false,
    target: 'all',
    agyPluginDir: path.join(os.homedir(), '.gemini', 'config', 'plugins', 'fast-io-lite'),
    cursorRoot: path.join(path.dirname(path.dirname(rootDir)), '.cursor'),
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
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (!VALID_TARGETS.has(opts.target)) {
    throw new Error(`Invalid --target '${opts.target}'. Expected one of: all, agy, cursor.`);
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

function sha256Hex(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex').toUpperCase();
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
    'agy/plugin.json',
    'agy/rules/AGENTS.md',
    'agy/docs/dispatch.md',
    'agy/docs/worker-rules.md',
    'agy/docs/external-cli/codex-cli.md',
    'agy/docs/external-cli/cursor-cli.md',
    'agy/skills/orchestrator/SKILL.md',
    'cursor/.cursor-plugin/plugin.json',
    'cursor/rules/fast-io-lite.mdc',
    'cursor/docs/dispatch.md',
    'cursor/docs/worker-rules.md',
    'cursor/skills/orchestrator/SKILL.md',
  ];

  for (const rel of requiredFiles) {
    if (!isFile(path.join(rootDir, rel))) {
      errors.push(`Missing required file: ${rel}`);
    }
  }

  if (fs.existsSync(path.join(rootDir, 'cursor/docs/external-cli'))) {
    errors.push('Forbidden directory present: cursor/docs/external-cli (Cursor side must not contain external-cli/)');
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
  const agyExternalCliFiles = new Set([
    'agy/docs/external-cli/codex-cli.md',
    'agy/docs/external-cli/cursor-cli.md',
  ]);
  const cursorTextFiles = new Set([
    'cursor/rules/fast-io-lite.mdc',
    'cursor/docs/dispatch.md',
    'cursor/docs/worker-rules.md',
    'cursor/skills/orchestrator/SKILL.md',
  ]);
  const dispatchFiles = new Set([
    'agy/docs/dispatch.md',
    'cursor/docs/dispatch.md',
  ]);
  const antiRotFiles = [
    'agy/rules/AGENTS.md',
    'agy/docs/dispatch.md',
    'agy/docs/worker-rules.md',
    'agy/docs/external-cli/codex-cli.md',
    'agy/docs/external-cli/cursor-cli.md',
    'agy/skills/orchestrator/SKILL.md',
    'cursor/rules/fast-io-lite.mdc',
    'cursor/docs/dispatch.md',
    'cursor/docs/worker-rules.md',
    'cursor/skills/orchestrator/SKILL.md',
  ];

  const commonPatterns = [
    { name: 'hardcoded-model-name', regex: /\b(neon|hydrogen|astra|sol|opus)\b/i },
    { name: 'hardcoded-drive-path', regex: /C:\\repos/i },
    { name: 'overlay-coupling', regex: /\b(agy-codex|agy-cursor|setup-pstack)\b/i },
    { name: 'stale-pstack-orchestrator', regex: /\/pstack:orchestrator\b/i },
  ];
  const permissionModePattern = { name: 'external-cli-flag-leak', regex: /--permission-mode/i };
  const cursorExternalCliPattern = { name: 'cursor-external-cli-coupling', regex: /cursor-cli|codex-cli/i };
  const dispatchPattern = {
    name: 'tool-arg-cache',
    regex: /action:|TypeName:|run_in_background:|isolation:|readonly:|EnableMCPTools/i,
  };

  for (const rel of antiRotFiles) {
    const full = path.join(rootDir, rel);
    if (!isFile(full)) continue;

    const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/);
    const patterns = [...commonPatterns];
    if (rel !== 'agy/docs/external-cli/cursor-cli.md') {
      patterns.push(permissionModePattern);
    }
    if (cursorTextFiles.has(rel)) {
      patterns.push(cursorExternalCliPattern);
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
      files: ['agy/docs/dispatch.md', 'cursor/docs/dispatch.md'],
      fix: 'restore the repo-root field in the Step 4 brief template',
    },
    {
      name: 'start-phase-slot',
      regex: /起始阶段：/,
      files: ['agy/docs/dispatch.md', 'cursor/docs/dispatch.md'],
      fix: 'restore the start-phase field in the Step 4 brief template',
    },
    {
      name: 'what-only-brief',
      regex: /只写 What/,
      files: ['agy/docs/dispatch.md', 'cursor/docs/dispatch.md'],
      fix: 'restore the What-only rule above the Step 4 brief template',
    },
    {
      name: 'repo-anchor',
      regex: /仓库根/,
      files: [
        'agy/rules/AGENTS.md',
        'cursor/rules/fast-io-lite.mdc',
        'agy/docs/worker-rules.md',
        'cursor/docs/worker-rules.md',
      ],
      fix: 'restore the repo-root anchor clause (section 0 Project Agent bullet / worker rule 1)',
    },
    {
      name: 'repo-anchor-rule',
      regex: /\*\*Repo anchor\*\*:[^\r\n]*target repo root/,
      files: ['agy/skills/orchestrator/SKILL.md', 'cursor/skills/orchestrator/SKILL.md'],
      fix: 'restore the Repo anchor bullet under Precedence and scope',
    },
    {
      name: 'brief-contract',
      regex: /\*\*Worker brief contract\*\*:[^\r\n]*What-only[^\r\n]*target repo root[^\r\n]*start phase/,
      files: ['agy/skills/orchestrator/SKILL.md', 'cursor/skills/orchestrator/SKILL.md'],
      fix: 'restore What-only, target repo root, and start phase in Worker brief contract',
    },
    {
      name: 'orchestrator-disable-model-invocation',
      regex: /^disable-model-invocation:\s*true\s*$/m,
      files: ['agy/skills/orchestrator/SKILL.md', 'cursor/skills/orchestrator/SKILL.md'],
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
      name: 'external-cli-tier-threshold',
      regex: /<large>\|<small>/,
      files: [...agyExternalCliFiles],
      fix: 'restore the deterministic <large>|<small> threshold section',
    },
    {
      name: 'external-cli-cross-host-fence',
      regex: /swarm.*invoke_subagent/,
      files: [...agyExternalCliFiles],
      fix: 'restore the cross-host tool fence forbidding AGY native tools',
    },
    {
      name: 'pstack-receipt-block',
      regex: /\[轮次: 只查\][\s\S]*\[pstack: 未启用\][\s\S]*\[pstack调用模型: 未启用\]/,
      files: ['agy/rules/AGENTS.md', 'cursor/rules/fast-io-lite.mdc'],
      fix: 'restore the 3-line pstack turn receipt block',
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

  if (opts.target === 'all' || opts.target === 'agy') {
    const resolvedAgyDir = path.resolve(expandHome(opts.agyPluginDir));
    const agyMap = [
      { rel: 'agy/plugin.json', dstRel: 'plugin.json' },
      { rel: 'agy/rules/AGENTS.md', dstRel: 'rules/AGENTS.md' },
      { rel: 'agy/docs/dispatch.md', dstRel: 'docs/dispatch.md' },
      { rel: 'agy/docs/worker-rules.md', dstRel: 'docs/worker-rules.md' },
      { rel: 'agy/docs/external-cli/codex-cli.md', dstRel: 'docs/external-cli/codex-cli.md' },
      { rel: 'agy/docs/external-cli/cursor-cli.md', dstRel: 'docs/external-cli/cursor-cli.md' },
      { rel: 'agy/skills/orchestrator/SKILL.md', dstRel: 'skills/orchestrator/SKILL.md' },
    ];
    for (const m of agyMap) {
      syncPairs.push({
        rel: m.rel,
        src: path.join(rootDir, m.rel),
        dst: path.join(resolvedAgyDir, m.dstRel),
      });
    }
  }

  if (opts.target === 'all' || opts.target === 'cursor') {
    const resolvedCursorRoot = path.resolve(expandHome(opts.cursorRoot));
    const cursorMap = [
      { rel: 'cursor/rules/fast-io-lite.mdc', dstRel: 'rules/fast-io-lite.mdc' },
      { rel: 'cursor/docs/dispatch.md', dstRel: 'fast-io-lite/dispatch.md' },
      { rel: 'cursor/docs/worker-rules.md', dstRel: 'fast-io-lite/worker-rules.md' },
      { rel: 'cursor/skills/orchestrator/SKILL.md', dstRel: 'skills/orchestrator/SKILL.md' },
    ];
    for (const m of cursorMap) {
      syncPairs.push({
        rel: m.rel,
        src: path.join(rootDir, m.rel),
        dst: path.join(resolvedCursorRoot, m.dstRel),
      });
    }
  }

  // Reject overlapping destinations (e.g. same root passed for --agy-plugin-dir and --cursor-root)
  const seenDst = new Map();
  for (const pair of syncPairs) {
    const normDst = process.platform === 'win32' || process.platform === 'darwin'
      ? pair.dst.toLowerCase()
      : pair.dst;
    if (seenDst.has(normDst)) {
      console.error(
        `[FAIL] Duplicate destination path '${pair.dst}' for '${seenDst.get(normDst)}' and '${pair.rel}'. Use distinct --agy-plugin-dir and --cursor-root directories.`
      );
      process.exit(1);
    }
    seenDst.set(normDst, pair.rel);
  }

  const runToken = `${process.pid}.${crypto.randomBytes(4).toString('hex')}`;
  const staged = [];
  let currentTmp = null;

  // Phase 4a: stage and verify every file before touching any live destination
  try {
    for (const pair of syncPairs) {
      const dstDir = path.dirname(pair.dst);
      fs.mkdirSync(dstDir, { recursive: true });
      const srcHash = sha256Hex(pair.src);
      const tmp = `${pair.dst}.tmp.${runToken}`;
      currentTmp = tmp;
      fs.copyFileSync(pair.src, tmp);
      const tmpHash = sha256Hex(tmp);
      if (tmpHash !== srcHash) {
        safeUnlink(tmp);
        currentTmp = null;
        throw new Error(`Staged SHA256 mismatch for ${pair.rel}: src=${srcHash} tmp=${tmpHash}`);
      }
      staged.push({ ...pair, srcHash, tmp, bak: null, existed: false });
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
      if (dstHash !== item.srcHash) {
        throw new Error(`Post-sync SHA256 mismatch for ${item.dst}: src=${item.srcHash} dst=${dstHash}`);
      }
      verifyLogs.push(`[SYNC] ${item.rel} -> ${item.dst} (SHA256=${dstHash.slice(0, 12)})`);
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
