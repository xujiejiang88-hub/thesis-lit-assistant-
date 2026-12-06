import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createRunner, resolveExecutable } from './runner.mjs';

describe('CLI runner', () => {
  it('sends literal UTF-8 to stdin and runs in an empty working directory', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'tla-test-'));
    try {
      const program = join(fixture, 'echo.mjs');
      await writeFile(program, [
        "import { readdirSync, readFileSync } from 'node:fs';",
        "process.stdout.write(JSON.stringify({ entries: readdirSync('.'), prompt: readFileSync(0, 'utf8'), args: process.argv.slice(2) }));",
      ].join('\n'));
      const run = createRunner('custom', program, ['--literal', 'a,b']);
      const prompt = '中文 & \nexample \x60text\x60 $(ignore)';
      const output = await run(prompt, new AbortController().signal);
      expect(JSON.parse(output)).toEqual({ entries: [], prompt, args: ['--literal', 'a,b'] });
    } finally {
      await rm(fixture, { recursive: true, force: true });
    }
  });

  it('resolves an npm Windows command shim to a Node entry without a shell', async () => {
    const fixture = await mkdtemp(join(tmpdir(), 'tla-shim-test-'));
    try {
      await mkdir(join(fixture, 'node_modules', 'example', 'bin'), { recursive: true });
      const entry = join(fixture, 'node_modules', 'example', 'bin', 'cli.js');
      await writeFile(entry, '');
      await writeFile(join(fixture, 'example.cmd'), '"%_prog%" "%dp0%/node_modules/example/bin/cli.js" %*\r\n');
      expect(resolveExecutable('example', { platform: 'win32', path: fixture })).toEqual({ file: process.execPath, args: [entry] });
    } finally {
      await rm(fixture, { recursive: true, force: true });
    }
  });
});
