import { afterEach, expect, it, vi } from 'vitest';
import { askJson } from './llm';
import { backendUrl, PROVIDERS } from './providers';

afterEach(() => vi.unstubAllGlobals());

it('pins named provider URLs and rejects non-loopback bridges and unsafe custom credential URLs', () => {
  expect(backendUrl('grok', 'https://example.org').origin).toBe('https://api.x.ai');
  expect(backendUrl('bridge', 'http://127.0.0.1:8765').pathname).toBe('/v1');
  expect(() => backendUrl('bridge', 'https://example.org')).toThrow('本机');
  expect(() => backendUrl('custom', 'http://example.org/v1')).toThrow('HTTPS');
  expect(() => backendUrl('custom', 'https://user:pass@example.org/v1')).toThrow('凭据');
});

it('retries rate limits and retries without JSON mode for older compatible providers', async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(new Response('', { status: 429, headers: { 'Retry-After': '0' } }))
    .mockResolvedValueOnce(new Response('unsupported response_format', { status: 400 }))
    .mockResolvedValueOnce(Response.json({ choices: [{ message: { content: 'output {"ok":true}' } }] }));
  vi.stubGlobal('fetch', fetch);
  const config = { ...PROVIDERS.custom, provider: 'custom' as const, baseUrl: 'https://api.example.org/v1/', model: 'test', apiKey: 'test-key' };
  await expect(askJson(config, 'use JSON', { test: true }, 100)).resolves.toEqual({ ok: true });
  expect(fetch).toHaveBeenCalledTimes(3);
  const call = fetch.mock.calls[2] as [string, RequestInit];
  expect(call[0]).toBe('https://api.example.org/v1/chat/completions');
  expect(call[1].redirect).toBe('error');
  expect(JSON.parse(String(call[1].body))).not.toHaveProperty('response_format');
});
