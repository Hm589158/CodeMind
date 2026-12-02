// Helpers that compile & run generated code with the toolchains present on this machine.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function have(cmd: string): boolean { return spawnSync('which', [cmd]).status === 0; }

export function runFiles(lang: string, files: { path: string; content: string }[], opts: { tests?: boolean } = {}): { out: string; testOut?: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-'));
  for (const f of files) fs.writeFileSync(path.join(dir, f.path), f.content);
  const ex = (cmd: string, args: string[]) => execFileSync(cmd, args, { cwd: dir, encoding: 'utf8', timeout: 110000, stdio: ['pipe', 'pipe', 'pipe'] });
  switch (lang) {
    case 'python': return { out: ex('python3', ['main.py']), testOut: opts.tests ? spawnSync('python3', ['-m', 'unittest', 'test_main'], { cwd: dir, encoding: 'utf8' }).stderr : undefined };
    case 'javascript': return { out: ex('node', ['main.js']), testOut: opts.tests ? ex('node', ['main.test.js']) : undefined };
    case 'java': ex('javac', ['Main.java']); return { out: ex('java', ['-cp', '.', 'Main']) };
    case 'cpp': ex('g++', ['-std=c++17', '-o', 'app', 'main.cpp']); { const r = { out: ex('./app', []) } as { out: string; testOut?: string }; if (opts.tests && fs.existsSync(path.join(dir, 'test_main.cpp'))) { ex('g++', ['-std=c++17', '-o', 'tst', 'test_main.cpp']); r.testOut = ex('./tst', []); } return r; }
    case 'kotlin': ex('kotlinc', ['Main.kt', '-include-runtime', '-d', 'app.jar']); return { out: ex('java', ['-jar', 'app.jar']) };
    case 'csharp': {
      // a minimal console project for the installed .NET SDK (the xUnit test file needs packages: left out)
      const major = ex('dotnet', ['--version']).trim().split('.')[0];
      fs.writeFileSync(path.join(dir, 'App.csproj'), `<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net${major}.0</TargetFramework><ImplicitUsings>disable</ImplicitUsings><Nullable>disable</Nullable><NoWarn>CS8981;CS0168;CS0219</NoWarn></PropertyGroup><ItemGroup><Compile Remove="ProgramTests.cs" /></ItemGroup></Project>`);
      ex('dotnet', ['build', '-o', 'out', '--nologo', '-v', 'q']);
      return { out: ex('dotnet', ['out/App.dll']) };
    }
  }
  throw new Error('no runner for ' + lang);
}
