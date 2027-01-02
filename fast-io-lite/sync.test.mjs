import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const sourceDir = path.dirname(fileURLToPath(import.meta.url));
const files = {
  'rules/fast-io-lite.mdc': 'cursor/rules/fast-io-lite.mdc',
  'fast-io-lite/dispatch.md': 'cursor/docs/dispatch.md',
  'fast-io-lite/worker-rules.md': 'cursor/docs/worker-rules.md',
  'fast-io-lite/external-cli/agy-cli.md': 'shared/external-cli/agy-cli.md',
  'fast-io-lite/external-cli/codex-cli.md': 'shared/external-cli/codex-cli.md',
  'skills/orchestrator/SKILL.md': 'cursor/skills/orchestrator/SKILL.md',
};

function fixture(t) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'fast-io-cursor-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const home = path.join(temp, 'home with spaces $&');
  fs.mkdirSync(home);
  const sync = (target, ...flags) => execFileSync(process.execPath, [
    path.join(sourceDir, 'sync.mjs'), '--target', 'cursor', '--cursor-root', target, ...flags,
  ], {
    env: { ...process.env, HOME: home, USERPROFILE: home },
    encoding: 'utf8',
  });
  return { home, sync, workspaceRoot: path.join(temp, 'workspace', '.cursor') };
}

test('workspace Cursor sync copies the original six files byte for byte', (t) => {
  const { sync, workspaceRoot } = fixture(t);
  assert.match(sync(workspaceRoot), /Synced 6 file\(s\) cleanly/);
  for (const [destination, source] of Object.entries(files)) {
    assert.deepEqual(fs.readFileSync(path.join(workspaceRoot, destination)), fs.readFileSync(path.join(sourceDir, source)));
  }
  assert.equal(fs.existsSync(path.join(workspaceRoot, 'rules/pstack-models.mdc')), false);
});

test('user Cursor sync renders direct paths, preserves the model table, and is idempotent', (t) => {
  const { home, sync } = fixture(t);
  const userRoot = path.join(home, '.cursor');
  const root = userRoot.split(path.sep).join('/');
  const modelTable = path.join(userRoot, 'rules/pstack-models.mdc');
  assert.match(sync('~/.cursor', '--check-only'), /All checks passed/);
  assert.equal(fs.existsSync(userRoot), false);

  assert.match(sync('~/.cursor'), /Synced 6 file\(s\) cleanly/);
  assert.equal(fs.existsSync(modelTable), false);
  const installed = Object.keys(files).map((file) => fs.readFileSync(path.join(userRoot, file), 'utf8'));
  for (const contents of installed) {
    assert.doesNotMatch(contents.replaceAll(root, ''), /\.cursor\/|<CursorRoot>|优先工作区|workspace .* first, else/i);
    assert.equal(contents.includes(`~${root}`), false);
    assert.equal(contents.includes(`~/${root}`), false);
  }

  const [rule, dispatch, worker, agyContract, codexContract, skill] = installed;
  assert.ok(rule.includes(`${root}/fast-io-lite/dispatch.md`));
  assert.ok(rule.includes(`${root}/rules/pstack-models.mdc`));
  assert.ok(dispatch.includes(`Read <绝对路径: ${root}/fast-io-lite/worker-rules.md>`));
  assert.ok(dispatch.includes(`Model table: <绝对路径: ${root}/rules/pstack-models.mdc>`));
  assert.ok(dispatch.includes(`${root}/skills/orchestrator/SKILL.md`));
  assert.ok(dispatch.includes(`${root}/fast-io-lite/external-cli/agy-cli.md`));
  assert.ok(dispatch.includes(`${root}/fast-io-lite/external-cli/codex-cli.md`));
  assert.ok(worker.includes(`${root}/fast-io-lite/external-cli/<prefix>.md`));
  assert.ok(agyContract.includes(`${root}/rules/pstack-models.mdc`));
  assert.ok(codexContract.includes(`${root}/rules/pstack-models.mdc`));
  assert.ok(skill.includes(`${root}/rules/pstack-models.mdc`));
  assert.ok(skill.includes(`${root}/fast-io-lite/worker-rules.md`));
  assert.ok(skill.includes(`${root}/fast-io-lite/external-cli/<prefix>.md`));

  fs.writeFileSync(modelTable, 'existing model table\n');
  assert.match(sync(userRoot), /Synced 6 file\(s\) cleanly/);
  assert.equal(fs.readFileSync(modelTable, 'utf8'), 'existing model table\n');
  assert.deepEqual(Object.keys(files).map((file) => fs.readFileSync(path.join(userRoot, file), 'utf8')), installed);
});
