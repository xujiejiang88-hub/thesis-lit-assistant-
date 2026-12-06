import { spawn } from 'node:child_process';
import { accessSync, constants, readFileSync, statSync } from 'node:fs';
import { mkdir, mkdtemp, open, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, delimiter, dirname, extname, isAbsolute, join, resolve } from 'node:path';

function exists(path, mode = constants.F_OK) {
  try {
    accessSync(path, mode);
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

export function resolveExecutable(command, { platform = process.platform, path = process.env.PATH ?? '' } = {}) {
  const windows = platform === 'win32';
  const dirs = isAbsolute(command) || /[/\\]/.test(command) ? [process.cwd()] : path.split(delimiter).filter(Boolean);
  const extensions = windows && !extname(command) ? ['.exe', '.com', '.cmd', '.bat', ''] : [''];
  for (const dir of dirs) {
    for (const extension of extensions) {
      const file = resolve(dir.replace(/^"|"$/g, ''), command + extension);
      // JS modules are launched via Node, so they need not be +x on Unix CI runners.
      const mode = windows || /\.[cm]?js$/i.test(file) ? constants.F_OK : constants.X_OK;
      if (!exists(file, mode)) continue;
      if (windows && /\.(?:cmd|bat)$/i.test(file)) {
        // npm's generated batch shims locate a Node entry point relative to the shim.
        // Read that target and run Node directly so no prompt ever enters cmd.exe.
        const shim = readFileSync(file, 'utf8');
        const entry = shim.match(/"%_prog%"\s+"%(?:dp0|~dp0)%?[/\\]?([^"\r\n]+)"\s+%\*/i)?.[1];
        const script = entry && resolve(dirname(file), entry);
        if (script && /\.[cm]?js$/i.test(script) && exists(script)) {
          const adjacentNode = join(dirname(file), 'node.exe');
          return { file: exists(adjacentNode) ? adjacentNode : process.execPath, args: [script] };
        }
        continue;
      }
      if (/\.[cm]?js$/i.test(file)) return { file: process.execPath, args: [file] };
      return { file, args: [] };
    }
  }
  throw new Error(`找不到可直接执行的 ${command}。请使用可执行文件、Node 脚本（.js/.mjs/.csl）或标准 npm 包装器。`);
}

const OUTPUT_LIMIT = 2_000_000;

async function invoke(executable, args, cwd, input, signal, replyPath) {
  const folder = dirname(cwd);
  const inputPath = join(folder, 'prompt.txt');
  const outputPath = join(folder, 'stdout.txt');
  await writeFile(inputPath, input, { mode: 0o600, flag: 'wx' });
  const stdin = await open(inputPath, 'r');
  try {
    const stdout = await open(outputPath, 'wx', 0o600);
    try {
      await new Promise((resolve, reject) => {
        signal.throwIfAborted();
        const child = spawn(executable.file, [...executable.args, ...args], {
          cwd, shell: false, stdio: [stdin.fd, stdout.fd, 'ignore'], windowsHide: true, signal, killSignal: 'SIGKILL',
        });
        let failure;
        const monitor = setInterval(() => {
          if (statSync(outputPath, { throwIfNoEntry: false })?.size <= OUTPUT_LIMIT &&
              (!replyPath || (statSync(replyPath, { throwIfNoEntry: false })?.size ?? 0) <= OUTPUT_LIMIT)) return;
          failure = new Error('CLI 输出过大。');
          child.kill('SIGKILL');
        }, 100);
        child.on('error', (error) => { failure = error; });
        child.once('close', (code) => {
          clearInterval(monitor);
          if (failure || code !== 0) reject(failure ?? new Error(`CLI exit ${code}`));
          else resolve();
        });
      });
    } finally {
      await stdout.close();
    }
  } finally {
    await stdin.close();
  }
  if ((await stat(outputPath)).size > OUTPUT_LIMIT) throw new Error('CLI 输出过大。');
  return readFile(outputPath, 'utf8');
}

export function createRunner(engine, command, customArgs = [], reportError = () => {}) {
  if (engine === 'custom' && /^(?:cmd|powershell|pwsh|sh|bash|zsh|fish|dash|ksh)(?:\.exe)?$/i.test(basename(command))) {
    throw new Error('请指定读取 stdin 的 CLI 或 Node 包装器。');
  }
  const executable = resolveExecutable(command);
  return async (prompt, signal) => {
    const folder = await mkdtemp(join(tmpdir(), 'thesis-lit-bridge-'));
    const cwd = join(folder, 'work');
    try {
      await mkdir(cwd);
      if (engine === 'codex') {
        const output = join(folder, 'reply.txt');
        await invoke(executable, ['-a', 'never', 'exec', '--skip-git-repo-check', '-s', 'read-only',
          '--ephemeral', '--ignore-user-config', '-o', output, '-'], cwd, prompt, signal, output);
        if ((await stat(output)).size > OUTPUT_LIMIT) throw new Error('CLI 输出过大。');
        return await readFile(output, 'utf8');
      }
      if (engine === 'agy') {
        const settings = JSON.stringify({ permissions: {
          deny: ['command(*)', 'unsandboxed(*)', 'read_file(*)', 'write_file(*)', 'read_url(*)', 'execute_url(*)', 'mcp(*)'],
        } });
        const stdout = await invoke(executable, ['--mode', 'plan', '--settings', settings,
          '--disable-slash-commands', '--input-format', 'stream-json',
          '--output-format', 'stream-json'], cwd, JSON.stringify({ event: 'user', message: { content: prompt } }) + '\n', signal);
        for (const line of stdout.split(/\r?\n/)) {
          if (!line.startsWith('{')) continue;
          const event = JSON.parse(line);
          if (event.event === 'result' && event.result?.status === 'SUCCESS') return event.result.response;
        }
        throw new Error('Antigravity 没有返回成功结果。请检查版本与登录状态。');
      }
      return await invoke(executable, customArgs, cwd, prompt, signal);
    } catch (error) {
      if (!signal.aborted) reportError(error);
      throw error;
    } finally {
      await rm(folder, { recursive: true, force: true, maxRetries: 3 });
    }
  };
}
