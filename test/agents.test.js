import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { resolveCmdShim } from '../src/agents.js';

function shimDir(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'instructor-shim-'));
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), content);
  }
  return dir;
}

test('resolveCmdShim: shim wrapping an .exe', () => {
  const dir = shimDir({
    'tool.cmd': '@ECHO off\r\nCALL :find_dp0\r\n"%dp0%\\node_modules\\tool\\bin\\tool.exe"   %*\r\n',
    'node_modules/tool/bin/tool.exe': '',
  });
  assert.deepEqual(resolveCmdShim(path.join(dir, 'tool.cmd')), {
    command: path.join(dir, 'node_modules', 'tool', 'bin', 'tool.exe'),
    prefix: [],
  });
});

test('resolveCmdShim: shim wrapping a node script', () => {
  const dir = shimDir({
    'tool.cmd': 'SET "_prog=node"\r\nendLocal & "%_prog%"  "%dp0%\\node_modules\\tool\\cli.js" %*\r\n',
    'node_modules/tool/cli.js': '',
  });
  assert.deepEqual(resolveCmdShim(path.join(dir, 'tool.cmd')), {
    command: process.execPath,
    prefix: [path.join(dir, 'node_modules', 'tool', 'cli.js')],
  });
});

test('resolveCmdShim: unknown shape or missing target', () => {
  const dir = shimDir({ 'a.cmd': 'echo hi\r\n', 'b.cmd': '"%dp0%\\missing.js" %*\r\n' });
  assert.equal(resolveCmdShim(path.join(dir, 'a.cmd')), null);
  assert.equal(resolveCmdShim(path.join(dir, 'b.cmd')), null);
  assert.equal(resolveCmdShim(path.join(dir, 'nope.cmd')), null);
});
