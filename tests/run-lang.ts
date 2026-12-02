// Helpers that compile & run generated code with the toolchains present on this machine.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function have(cmd: string): boolean { return spawnSync('which', [cmd]).status === 0; }

export function runFiles(lang: string, files: { path: string; content: string }[], opts: { tests?: boolean } = {}): { out: string; testOut?: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-'));
  for (const f of files) fs.writeFileSync(path.join(dir, f.path), f.content);
  const ex = (cmd: string, args: string[]) => execFileSync(cmd, args, { cwd: dir, encoding: 'utf8', timeout: 60000, stdio: ['pipe', 'pipe', 'pipe'] });
  switch (lang) {
    case 'python': return { out: ex('python3', ['main.py']), testOut: opts.tests ? spawnSync('python3', ['-m', 'unittest', 'test_main'], { cwd: dir, encoding: 'utf8' }).stderr : undefined };
    case 'javascript': return { out: ex('node', ['main.js']), testOut: opts.tests ? ex('node', ['main.test.js']) : undefined };
    case 'typescript': fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}'); return { out: ex('node', ['--experimental-strip-types', '--no-warnings', 'main.ts']), testOut: opts.tests ? ex('node', ['--experimental-strip-types', '--no-warnings', 'main.test.ts']) : undefined };
    case 'java': ex('javac', ['Main.java']); return { out: ex('java', ['-cp', '.', 'Main']) };
    case 'cpp': ex('g++', ['-std=c++17', '-o', 'app', 'main.cpp']); { const r = { out: ex('./app', []) } as { out: string; testOut?: string }; if (opts.tests && fs.existsSync(path.join(dir, 'test_main.cpp'))) { ex('g++', ['-std=c++17', '-o', 'tst', 'test_main.cpp']); r.testOut = ex('./tst', []); } return r; }
    case 'go': fs.writeFileSync(path.join(dir, 'go.mod'), 'module app\n\ngo 1.21\n'); { const r = { out: ex('go', ['run', '.']) } as { out: string; testOut?: string }; if (opts.tests) r.testOut = ex('go', ['test', './...']); return r; }
  }
  throw new Error('no runner for ' + lang);
}
