import { timingSafeEqual } from 'node:crypto';

export const DEFAULT_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
  'https://xujiejiang88-hub.github.io',
];

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function validateOrigin(value) {
  const url = URL.canParse(value) ? new URL(value) : null;
  if (!url || url.origin !== value || !['http:', 'https:'].includes(url.protocol)) {
    throw new Error('--origin 必须是完整网站来源，不带路径或末尾斜杠。');
  }
  return url.origin;
}

function matchesToken(header, token) {
  const received = Buffer.from(typeof header === 'string' ? header : '');
  const expected = Buffer.from(`Bearer ${token}`);
  return received.length === expected.length && timingSafeEqual(received, expected);
}

async function readBody(req, maxBytes, signal) {
  if (Number(req.headers['content-length']) > maxBytes) throw new RequestError(413, '请求内容过大。');
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? '')) {
    throw new RequestError(415, '请求必须使用 application/json。');
  }
  const encoding = req.headers['content-encoding'];
  if (encoding && encoding.toLowerCase() !== 'identity') throw new RequestError(415, '请求体必须使用未压缩的 JSON。');
  const body = await new Promise((resolve, reject) => {
    const parts = [];
    let size = 0;
    const cleanup = () => {
      req.off('data', onData);
      req.off('end', onEnd);
      signal.removeEventListener('abort', onAbort);
    };
    const onAbort = () => {
      req.pause();
      cleanup();
      reject(signal.reason);
    };
    const onEnd = () => {
      cleanup();
      resolve(Buffer.concat(parts, size));
    };
    const onData = (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        req.pause();
        cleanup();
        reject(new RequestError(413, '请求内容过大。'));
        return;
      }
      parts.push(chunk);
    };
    signal.throwIfAborted();
    signal.addEventListener('abort', onAbort, { once: true });
    req.on('data', onData);
    req.once('end', onEnd);
  });
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body));
  } catch {
    throw new RequestError(400, 'JSON 请求无法解析。');
  }
}

function flatten(payload) {
  if (!payload || payload.stream || payload.tools || !Array.isArray(payload.messages) ||
      !payload.messages.length || payload.messages.length > 40) {
    throw new RequestError(400, '仅支持非流式、无工具调用的 Chat Completions 文本请求。');
  }
  const messages = payload.messages.map((message) => {
    if (!['system', 'user', 'assistant'].includes(message?.role)) {
      throw new RequestError(400, '消息角色无效。');
    }
    const content = message.content;
    if (typeof content === 'string') return { role: message.role, content };
    if (!Array.isArray(content) || !content.every((part) => part?.type === 'text' && typeof part.text === 'string')) {
      throw new RequestError(400, '本地桥接只接收文字，请为图片提供说明。');
    }
    return { role: message.role, content: content.map((part) => part.text).join('\n') };
  });
  return '按下列应用消息生成答案。只返回答案文本。不要使用工具、访问文件或运行命令。消息以 JSON 表示。\n' +
    JSON.stringify(messages);
}

export function createHandler({
  token, run, engine = 'custom', origins = DEFAULT_ORIGINS, timeoutMs = 175_000, maxBytes = 512_000,
  maxConcurrent = 2, additionalRunners = new Map(),
}) {
  if (!token || typeof run !== 'function') throw new Error('需要令牌和 CLI 执行器。');
  if (![timeoutMs, maxBytes, maxConcurrent].every((value) => Number.isSafeInteger(value) && value > 0)) {
    throw new Error('桥接超时、请求大小与并发上限必须是正整数。');
  }
  const allow = new Set(origins.map(validateOrigin));
  const runners = new Map([[engine, run], ...additionalRunners]);
  const engines = [...runners.keys()];
  let active = 0;
  return async (req, res) => {
    const reply = (status, body) => {
      if (res.destroyed || res.writableEnded) return;
      if (status >= 400) res.setHeader('Connection', 'close');
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(body == null ? undefined : JSON.stringify(body));
    };
    const fail = (status, message) => reply(status, { error: { message } });
    res.setHeader('Vary', 'Origin, Access-Control-Request-Method, Access-Control-Request-Headers, Access-Control-Request-Private-Network');
    const host = req.headers.host ?? '';
    if (req.socket.localAddress !== '127.0.0.1' || req.socket.remoteAddress !== '127.0.0.1') {
      return fail(403, '桥接只接受 127.0.0.1 上的连接。');
    }
    if (!/^(127\.0\.0\.1|localhost)(?::\d+)?$/i.test(host)) return fail(403, '拒绝非回环 Host。');
    const origin = req.headers.origin;
    if (origin !== undefined && !allow.has(origin)) return fail(403, '此网站来源不在允许列表中。');
    if (origin) res.setHeader('Access-Control-Allow-Origin', origin);
    const pathMethod = req.url === '/health' ? 'GET' : req.url === '/v1/chat/completions' ? 'POST' : null;
    if (req.method === 'OPTIONS' && origin) {
      const headers = (req.headers['access-control-request-headers'] ?? '').split(',').map((item) => item.trim().toLowerCase()).filter(Boolean);
      if (!pathMethod || req.headers['access-control-request-method'] !== pathMethod ||
          headers.some((header) => !['authorization', 'content-type'].includes(header))) return fail(403, '拒绝此预检。');
      res.setHeader('Access-Control-Allow-Methods', pathMethod);
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      if (req.headers['access-control-request-private-network'] === 'true') {
        res.setHeader('Access-Control-Allow-Private-Network', 'true');
      }
      return reply(204);
    }
    if (!matchesToken(req.headers.authorization, token)) return fail(401, '需要正确的桥接令牌。');
    if (!pathMethod) return fail(404, '找不到接口。');
    if (req.method !== pathMethod) return fail(405, '请求方法不支持。');
    if (pathMethod === 'GET') return reply(200, { ok: true, engine, engines, vision: false });
    if (active >= maxConcurrent) {
      res.setHeader('Retry-After', '3');
      return fail(429, '本地 CLI 正忙，请稍后重试。');
    }
    active += 1;
    const controller = new AbortController();
    const deadline = AbortSignal.timeout(timeoutMs);
    const signal = AbortSignal.any([controller.signal, deadline]);
    const disconnect = () => controller.abort();
    const requestClosed = () => { if (!req.complete) disconnect(); };
    res.once('close', disconnect);
    req.once('close', requestClosed);
    req.once('error', disconnect);
    let launched = false;
    let selectedEngine = engine;
    const bodyDeadline = AbortSignal.timeout(15_000);
    try {
      const payload = await readBody(req, maxBytes, AbortSignal.any([signal, bodyDeadline]));
      const prompt = flatten(payload);
      const route = typeof payload.model === 'string' && payload.model.startsWith('thesis-cli/');
      const requestedEngine = route ? payload.model.slice('thesis-cli/'.length) : engine;
      const selectedRunner = runners.get(requestedEngine);
      if (!selectedRunner) throw new RequestError(400, '当前桥接未启用所选 CLI，请检查 --engine 或改用默认 AI。');
      selectedEngine = requestedEngine;
      // Keep the request deadline independent of a supplied runner's cancellation behavior.
      let onAbort;
      const aborted = new Promise((_, reject) => {
        onAbort = () => reject(signal.reason);
        signal.addEventListener('abort', onAbort, { once: true });
      });
      let content;
      try {
        signal.throwIfAborted();
        launched = true;
        const job = Promise.resolve().then(() => selectedRunner(prompt, signal)).finally(() => { active -= 1; });
        content = await Promise.race([job, aborted]);
      } finally {
        signal.removeEventListener('abort', onAbort);
      }
      if (typeof content !== 'string' || !content.trim()) return fail(502, 'CLI 未返回内容。');
      if (Buffer.byteLength(content) > 2_000_000) return fail(502, 'CLI 输出过大。');
      return reply(200, {
        object: 'chat.completion', model: selectedEngine,
        choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: content.trim() } }],
      });
    } catch (error) {
      if (controller.signal.aborted) return;
      if (deadline.aborted) return fail(504, '本地 CLI 执行超时。');
      if (!launched && bodyDeadline.aborted) return fail(408, '读取请求超时，请缩减材料后重试。');
      if (error instanceof RequestError) return fail(error.status, error.message);
      return fail(502, `本地 CLI 执行失败（${selectedEngine}）。请检查安装、登录状态及启动终端中的提示。`);
    } finally {
      res.off('close', disconnect);
      req.off('close', requestClosed);
      // A timed-out request keeps its slot until the runner has exited.
      if (!launched) active -= 1;
    }
  };
}
