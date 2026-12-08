#!/usr/bin/env node
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { parseArgs } from 'node:util';
import { createHandler, DEFAULT_ORIGINS } from './server.mjs';
import { createRunner } from './runner.mjs';

try {
  const { values } = parseArgs({
    options: {
      engine: { type: 'string', default: 'codex' }, port: { type: 'string', default: '8765' },
      origin: { type: 'string', multiple: true }, cmd: { type: 'string' },
      arg: { type: 'string', multiple: true }, 'timeout-ms': { type: 'string', default: '175000' },
      help: { type: 'boolean' },
    },
  });
  if (values.help) {
    console.log('thesis-lit-bridge --engine codex|agy|multi|custom [--port 8765] [--origin URL] [--timeout-ms 175000] [--cmd EXECUTABLE] [--arg=VALUE]');
  } else {
    const engine = values.engine;
    if (!['codex', 'agy', 'multi', 'custom'].includes(engine)) throw new Error('未知的 CLI 引擎。');
    if (engine === 'custom' && !values.cmd) throw new Error('custom 引擎需要 --cmd。');
    if (engine !== 'custom' && values.arg) throw new Error('--arg 只用于 custom 引擎。');
    if (engine === 'multi' && values.cmd) throw new Error('multi 同时使用 PATH 上的 codex 和 agy。');
    const port = Number(values.port);
    const timeoutMs = Number(values['timeout-ms']);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('端口必须在 1–65535。');
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 180_000) throw new Error('超时必须在 1000–180000 毫秒。');
    const token = randomBytes(32).toString('base64url');
    const origins = values.origin ?? DEFAULT_ORIGINS;
    const reportError = (error) => console.error(error.message);
    const defaultEngine = engine === 'multi' ? 'codex' : engine;
    const run = createRunner(defaultEngine, values.cmd ?? defaultEngine, values.arg, reportError);
    const additionalRunners = engine === 'multi'
      ? new Map([['agy', createRunner('agy', 'agy', [], reportError)]])
      : undefined;
    const server = createServer({
      headersTimeout: 10_000, requestTimeout: 30_000, connectionsCheckingInterval: 5_000,
      keepAliveTimeout: 5_000, maxHeaderSize: 8_192,
    }, createHandler({
      token, run, engine: defaultEngine, additionalRunners, timeoutMs, origins,
    }));
    server.maxConnections = 32;
    server.on('error', (error) => { console.error(error.message); process.exitCode = 1; });
    server.listen(port, '127.0.0.1', () => {
      console.log(`桥接地址 http://127.0.0.1:${port}/v1 · ${engine}\n令牌 ${token}\n允许来源 ${origins.join(', ')}`);
    });
    const stop = () => {
      server.close();
      server.closeAllConnections();
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
