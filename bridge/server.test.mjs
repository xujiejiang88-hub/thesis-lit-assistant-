import { createServer, get } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHandler, DEFAULT_ORIGINS, validateOrigin } from './server.mjs';

const TOKEN = 'unit-test-token';
const ALLOWED = DEFAULT_ORIGINS[0];
const servers = [];

async function fixture(options = {}) {
  const run = options.run ?? vi.fn(async () => 'complete');
  const server = createServer(createHandler({ token: TOKEN, run, ...options }));
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  servers.push(server);
  return { url: `http://127.0.0.1:${server.address().port}`, run };
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  })));
});

function headers(extra = {}) {
  return { Authorization: `Bearer ${TOKEN}`, Origin: ALLOWED, ...extra };
}

function completion(url, origin, payload) {
  return fetch(url + '/v1/chat/completions', {
    method: 'POST',
    headers: headers({ 'Content-Type': 'application/json', Origin: origin }),
    body: JSON.stringify(payload),
  });
}

describe('bridge handler', () => {
  it('requires a valid bearer on health and rejects unknown, null and prefix origins', async () => {
    const { url, run } = await fixture();
    expect((await fetch(url + '/health')).status).toBe(401);
    expect((await fetch(url + '/health', { headers: headers({ Authorization: 'Bearer wrong' }) })).status).toBe(401);
    const invalidHost = await new Promise((resolve, reject) => {
      get(url + '/health', { headers: headers({ Host: 'example.org' }) }, (response) => {
        response.resume();
        resolve(response.statusCode);
      }).on('error', reject);
    });
    expect(invalidHost).toBe(403);
    for (const origin of ['https://evil.example', 'null', ALLOWED + '.evil.example']) {
      const blocked = await fetch(url + '/health', { headers: headers({ Origin: origin }) });
      expect(blocked.status).toBe(403);
      expect(blocked.headers.get('access-control-allow-origin')).toBeNull();
    }
    const response = await fetch(url + '/health', { headers: headers() });
    expect(response.status).toBe(200);
    expect(response.headers.get('access-control-allow-origin')).toBe(ALLOWED);
    expect(await response.json()).toMatchObject({ ok: true, vision: false });
    expect(run).not.toHaveBeenCalled();
  });

  it('allows only supported preflight methods and headers for approved origins', async () => {
    const { url } = await fixture({ origins: ['https://lab.example'] });
    const send = (origin, hdr = 'content-type, authorization', method = 'POST') =>
      fetch(url + '/v1/chat/completions', { method: 'OPTIONS', headers: {
        Origin: origin, 'Access-Control-Request-Method': method, 'Access-Control-Request-Headers': hdr,
        'Access-Control-Request-Private-Network': 'true',
      } });
    expect((await send(ALLOWED)).status).toBe(403);
    expect((await send('https://lab.example', 'x-other')).status).toBe(403);
    expect((await send('https://lab.example', 'authorization', 'GET')).status).toBe(403);
    const allowed = await send('https://lab.example');
    expect(allowed.status).toBe(204);
    expect(allowed.headers.get('access-control-allow-private-network')).toBe('true');
    expect(() => validateOrigin('https://lab.example/path')).toThrow();
  });

  it('flattens the messages and bounds body size without invoking a CLI on invalid input', async () => {
    const { url, run } = await fixture({ maxBytes: 240 });
    expect((await completion(url, ALLOWED, { messages: [{ role: 'user', content: 'x'.repeat(300) }] })).status).toBe(413);
    expect((await completion(url, ALLOWED, {
      messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'x' } }] }],
    })).status).toBe(400);
    const response = await completion(url, ALLOWED, { messages: [{ role: 'user', content: '中文 $("literal")' }] });
    expect(await response.json()).toMatchObject({ choices: [{ message: { content: 'complete' } }] });
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0][0]).toContain('"role":"user"');
    expect(run.mock.calls[0][0]).toContain('中文');
  });

  it('propagates the request deadline and returns a Chinese timeout response', async () => {
    let signal;
    const { url } = await fixture({ timeoutMs: 30, run: (_prompt, value) => {
      signal = value;
      return new Promise(() => {});
    } });
    const response = await completion(url, ALLOWED, { messages: [{ role: 'user', content: 'hi' }] });
    expect(response.status).toBe(504);
    expect(signal.aborted).toBe(true);
    expect(await response.text()).toContain('超时');
  });

  it('dispatches explicit model routes without guessing an executable or invoking the default when unavailable', async () => {
    const agy = vi.fn(async () => 'Antigravity review');
    const { url, run } = await fixture({ engine: 'codex', additionalRunners: new Map([['agy', agy]]) });
    const health = await fetch(url + '/health', { headers: headers() });
    expect(await health.json()).toMatchObject({ engine: 'codex', engines: ['codex', 'agy'] });

    const messages = [{ role: 'user', content: 'Review the supplied draft.' }];
    const invalid = await completion(url, ALLOWED, { model: 'thesis-cli/unknown', messages });
    expect(invalid.status).toBe(400);
    expect(run).not.toHaveBeenCalled();
    expect(agy).not.toHaveBeenCalled();

    const writer = await completion(url, ALLOWED, { model: 'local-cli', messages });
    expect(await writer.json()).toMatchObject({ model: 'codex' });
    const reviewer = await completion(url, ALLOWED, { model: 'thesis-cli/agy', messages });
    expect(await reviewer.json()).toMatchObject({ model: 'agy', choices: [{ message: { content: 'Antigravity review' } }] });
    expect(run).toHaveBeenCalledTimes(1);
    expect(agy).toHaveBeenCalledTimes(1);
  });
});
