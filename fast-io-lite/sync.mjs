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
const VALID_TARGETS = new Set(['all', 'agy', 'cursor']);

function printUsage() {
  console.log(`Usage: node fast-io-lite/sync.mjs [options]

Options:
  --check-only               Run all validations without writing any files
  --target <all|agy|cursor>  Target host(s) to validate/sync (default: all)
  --agy-plugin-dir <path>    AGY plugin destination (default: ~/.gemini/config/plugins/fast-io-lite)
  --cursor-root <path>       Cursor .cursor destination (default: <parent-workspace>/.cursor)
  -h, --help                 Show this help message`);
}

function expandTilde(inputPath) {
  if (inputPath === '~') return os.homedir();
  if (inputPath.startsWith('~/') || inputPath.startsWith('~\\')) {
    return path.join(os.homedir(), inputPath.slice(2));
  }
  return inputPath;
}

const KNOWN_OPTIONS = new Set([
  '--check-only',
  '--target',
  '--agy-plugin-dir',
  '--cursor-root',
  '-h',
  '--help',
]);

function parseArgs(argv) {
  const opts = {
    checkOnly: false,
    target: 'all',
    agyPluginDir: DEFAULT_AGY_PLUGIN_DIR,
    cursorRoot: DEFAULT_CURSOR_ROOT,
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
        throw new Error(`Invalid --target '${val}'. Expected one of: all, agy, cursor.`);
      }
      opts.target = val;
    } else if (flag === '--agy-plugin-dir') {
      opts.agyPluginDir = readValue();
    } else if (flag === '--cursor-root') {
      opts.cursorRoot = readValue();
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

function isInsideOrEqualPath(candidatePath, baseDir) {
  const base = canonicalPath(baseDir);
  const check = (p) => {
    const cand = canonicalPath(p);
    if (cand === base) return true;
    const rel = path.relative(base, cand);
    return (
      rel !== '' &&
      rel !== '..' &&
      !rel.startsWith(`..${path.sep}`) &&
      !path.isAbsolute(rel)
    );
  };
  return check(candidatePath) || check(path.dirname(path.resolve(candidatePath)));
}

function sha256Hex(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex').toUpperCase();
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

function hasUniqueFrontmatterTrue(markdownText, keyName) {
  const match = markdownText.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) return false;
  const fmLines = match[1].split(/\r?\n/);
  const keyRx = new RegExp(`^${keyName}:\\s*(.*?)\\s*$`);
  const matches = [];
  for (const line of fmLines) {
    const m = line.match(keyRx);
    if (m) matches.push(m[1]);
  }
  return matches.length === 1 && matches[0] === 'true';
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
    const full = path.join(rootDir, rel);
    if (!isRegularFile(full)) {
      addError(`Missing required file: ${rel}`);
    }
  }

  const forbiddenPaths = ['cursor/docs/external-cli', 'cursor/external-cli'];
  for (const rel of forbiddenPaths) {
    if (pathExists(path.join(rootDir, rel))) {
      addError(`Forbidden path exists on Cursor side: ${rel}`);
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

  const dispatchFiles = new Set(['agy/docs/dispatch.md', 'cursor/docs/dispatch.md']);
  const cursorDocFiles = new Set([
    'cursor/rules/fast-io-lite.mdc',
    'cursor/docs/dispatch.md',
    'cursor/docs/worker-rules.md',
    'cursor/skills/orchestrator/SKILL.md',
  ]);
  const externalCliFiles = new Set([
    'agy/docs/external-cli/codex-cli.md',
    'agy/docs/external-cli/cursor-cli.md',
  ]);
  const agyCoreFiles = new Set(['agy/rules/AGENTS.md', 'agy/docs/worker-rules.md']);

  const commonPatterns = [
    {
      name: 'hardcoded-model-name',
      regex:
        /\b(neon|hydrogen|astra|sol|opus|gpt-[a-z0-9][\w.-]*|claude-[a-z0-9][\w.-]*|gemini-[a-z0-9][\w.-]*|o[134](?:-[a-z0-9][\w.-]*)?)\b/i,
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
  ];

  const dispatchPatterns = [
    {
      name: 'tool-arg-cache',
      regex: /action:|TypeName:|run_in_background:|isolation:|readonly:|EnableMCPTools/i,
    },
    {
      name: 'dispatch-cli-flag-leak',
      regex: /--permission-mode|codex\s+exec|--prompt-file/i,
    },
  ];

  const cursorOnlyPatterns = [
    {
      name: 'cursor-external-cli-leak',
      regex: /external-cli|cursor-cli|codex-cli|--permission-mode/i,
    },
  ];

  const externalCliPatterns = [{ name: 'overlay-wording', regex: /\boverlay\b/i }];

  const agyCorePatterns = [
    {
      name: 'core-cli-flag-leak',
      regex: /--permission-mode|codex\s+exec|--prompt-file/i,
    },
  ];

  for (const rel of allDocFiles) {
    const full = path.join(rootDir, rel);
    if (!isRegularFile(full)) continue;

    const patterns = [...commonPatterns];
    if (dispatchFiles.has(rel)) patterns.push(...dispatchPatterns);
    if (cursorDocFiles.has(rel)) patterns.push(...cursorOnlyPatterns);
    if (externalCliFiles.has(rel)) patterns.push(...externalCliPatterns);
    if (agyCoreFiles.has(rel)) patterns.push(...agyCorePatterns);
    if (rel === 'agy/docs/external-cli/codex-cli.md') {
      patterns.push({
        name: 'cross-cli-leak',
        regex: /cursor-cli|--permission-mode|--prompt-file/i,
      });
    }
    if (rel === 'agy/docs/external-cli/cursor-cli.md') {
      patterns.push({
        name: 'cross-cli-leak',
        regex: /codex-cli|codex\s+exec|-s\s+read-only|-s\s+workspace-write/i,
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
      files: ['agy/docs/dispatch.md', 'cursor/docs/dispatch.md'],
      fix: 'restore the repo-root field in the Block 2 brief template',
    },
    {
      name: 'what-only-brief',
      regex: /只写 What/,
      files: ['agy/docs/dispatch.md', 'cursor/docs/dispatch.md'],
      fix: 'restore the What-only rule above the Block 2 brief template',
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
      name: 'agy-external-cli-dispatch',
      regex: /docs\/external-cli\//,
      files: [
        'agy/docs/dispatch.md',
        'agy/docs/worker-rules.md',
        'agy/skills/orchestrator/SKILL.md',
      ],
      fix: 'restore the bundled docs/external-cli/ on-demand reference',
    },
    {
      name: 'orchestrator-manual-only',
      regex: /^disable-model-invocation:\s*true\s*$/m,
      files: ['agy/skills/orchestrator/SKILL.md', 'cursor/skills/orchestrator/SKILL.md'],
      fix: 'restore disable-model-invocation: true in SKILL.md frontmatter',
    },
    {
      name: 'repo-anchor-rule',
      regex: /\*\*Repo anchor\*\*:[^\r\n]*target repo root/,
      files: ['agy/skills/orchestrator/SKILL.md', 'cursor/skills/orchestrator/SKILL.md'],
      fix: 'restore the Repo anchor bullet under Precedence and scope',
    },
    {
      name: 'brief-contract',
      regex: /\*\*Worker brief contract\*\*:[^\r\n]*What-only[^\r\n]*target repo root/,
      files: ['agy/skills/orchestrator/SKILL.md', 'cursor/skills/orchestrator/SKILL.md'],
      fix: 'restore What-only and target repo root in Worker brief contract',
    },
    {
      name: 'worker-rules-ref',
      regex: /worker-rules\.md/,
      files: [
        'agy/docs/dispatch.md',
        'cursor/docs/dispatch.md',
        'agy/skills/orchestrator/SKILL.md',
        'cursor/skills/orchestrator/SKILL.md',
      ],
      fix: 'restore the worker-rules.md kickoff reference',
    },
    {
      name: 'codex-cli-syntax',
      regex: /codex-cli:<large-model>\[@<effort>\]\|<small-model>\[@<effort>\]/,
      files: ['agy/docs/external-cli/codex-cli.md'],
      fix: 'restore codex-cli prefix and <large>|<small> syntax',
    },
    {
      name: 'codex-cli-exec-sandbox',
      regex: /codex exec -m <model-id>[\s\S]*-s read-only[\s\S]*-s workspace-write/,
      files: ['agy/docs/external-cli/codex-cli.md'],
      fix: 'restore codex exec -m <model-id> placeholder and read-only/workspace-write sandbox rules',
    },
    {
      name: 'codex-cli-stdin-prompt',
      regex: /- < <prompt-file>/,
      files: ['agy/docs/external-cli/codex-cli.md'],
      fix: 'restore UTF-8 stdin prompt piping (- < <prompt-file>)',
    },
    {
      name: 'cursor-cli-syntax',
      regex: /cursor-cli:<large-model>\[@<effort>\]\|<small-model>\[@<effort>\]/,
      files: ['agy/docs/external-cli/cursor-cli.md'],
      fix: 'restore cursor-cli prefix and <large>|<small> syntax',
    },
    {
      name: 'cursor-cli-exec-sandbox',
      regex:
        /agent -p --output-format text[\s\S]*--mode plan[\s\S]*agent --prompt-file <prompt-file> -m <model-id>[\s\S]*--permission-mode plan[\s\S]*--permission-mode acceptEdits/,
      files: ['agy/docs/external-cli/cursor-cli.md'],
      fix: 'restore both modern print-mode (agent -p --output-format text / --mode plan) and legacy (--prompt-file / --permission-mode) contracts',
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

  for (const rel of ['agy/docs/external-cli/codex-cli.md', 'agy/docs/external-cli/cursor-cli.md']) {
    const full = path.join(rootDir, rel);
    if (!isRegularFile(full)) continue;
    const text = fs.readFileSync(full, 'utf8');
    if (!allCliModelArgsArePlaceholders(text)) {
      addError(
        `Contract violation [cli-model-placeholder] in ${rel}: every -m/--model argument must use <model-id> placeholder.`,
      );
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

  if (opts.target === 'all' || opts.target === 'agy') {
    if (!opts.agyPluginDir || opts.agyPluginDir.trim() === '') {
      addError('--agy-plugin-dir cannot be empty.');
    } else {
      const resolvedAgyDir = path.resolve(expandTilde(opts.agyPluginDir));
      const agyMap = [
        { rel: 'agy/plugin.json', dstRel: 'plugin.json' },
        { rel: 'agy/rules/AGENTS.md', dstRel: 'rules/AGENTS.md' },
        { rel: 'agy/docs/dispatch.md', dstRel: 'docs/dispatch.md' },
        { rel: 'agy/docs/worker-rules.md', dstRel: 'docs/worker-rules.md' },
        { rel: 'agy/docs/external-cli/codex-cli.md', dstRel: 'docs/external-cli/codex-cli.md' },
        { rel: 'agy/docs/external-cli/cursor-cli.md', dstRel: 'docs/external-cli/cursor-cli.md' },
        { rel: 'agy/skills/orchestrator/SKILL.md', dstRel: 'skills/orchestrator/SKILL.md' },
      ];
      for (const item of agyMap) {
        syncPairs.push({
          rel: item.rel,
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
      const cursorMap = [
        { rel: 'cursor/rules/fast-io-lite.mdc', dstRel: 'rules/fast-io-lite.mdc' },
        { rel: 'cursor/docs/dispatch.md', dstRel: 'fast-io-lite/dispatch.md' },
        { rel: 'cursor/docs/worker-rules.md', dstRel: 'fast-io-lite/worker-rules.md' },
        { rel: 'cursor/skills/orchestrator/SKILL.md', dstRel: 'skills/orchestrator/SKILL.md' },
      ];
      for (const item of cursorMap) {
        syncPairs.push({
          rel: item.rel,
          src: path.resolve(rootDir, item.rel),
          dst: path.resolve(resolvedCursorRoot, item.dstRel),
        });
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

  // 4. Atomic sync

  for (const pair of syncPairs) {
    const dstDir = path.dirname(pair.dst);
    fs.mkdirSync(dstDir, { recursive: true });

    const srcHash = sha256Hex(pair.src);
    const nonce = crypto.randomBytes(4).toString('hex');
    const tmp = `${pair.dst}.tmp.${process.pid}.${nonce}`;

    try {
      fs.copyFileSync(pair.src, tmp);
      const tmpHash = sha256Hex(tmp);
      if (tmpHash !== srcHash) {
        throw new Error(`Staged SHA256 mismatch for ${pair.rel}: src=${srcHash} tmp=${tmpHash}`);
      }
      fs.renameSync(tmp, pair.dst);
    } catch (err) {
      if (pathExists(tmp)) {
        try {
          fs.rmSync(tmp, { force: true });
        } catch {
          // ignore cleanup failure
        }
      }
      console.error(`[FAIL] Sync failed for ${pair.rel} -> ${pair.dst}: ${err.message}`);
      process.exit(1);
    }
  }

  // 5. Post-sync full SHA256 verification
  for (const pair of syncPairs) {
    const srcHash = sha256Hex(pair.src);
    if (!isRegularFile(pair.dst)) {
      console.error(`[FAIL] Target file missing after sync: ${pair.dst}`);
      process.exit(1);
    }
    const dstHash = sha256Hex(pair.dst);
    if (dstHash !== srcHash) {
      console.error(
        `[FAIL] Post-sync SHA256 mismatch for ${pair.dst}: src=${srcHash} dst=${dstHash}`,
      );
      process.exit(1);
    }
    console.log(`[SYNC] ${pair.rel} -> ${pair.dst} (SHA256=${dstHash.slice(0, 12)})`);
  }

  console.log(`[OK] Synced ${syncPairs.length} file(s) cleanly (Target=${opts.target}).`);
  process.exit(0);
}

main();
