export function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const abort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', abort, { once: true });
  });
}

function retryDelay(response: Response | undefined, attempt: number): number {
  const header = response?.headers.get('Retry-After');
  const wait = header ? (/^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now()) : NaN;
  return Number.isFinite(wait) ? Math.max(0, wait) : 700 * 2 ** attempt;
}

export async function requestText(
  url: string,
  options: RequestInit & { timeout?: number; retries?: number; retryStatuses?: readonly number[] } = {},
): Promise<{ response: Response; body: string }> {
  const { timeout = 25_000, retries = 2, retryStatuses = [408, 429, 500, 502, 503, 504], signal: callerSignal, ...init } = options;
  const caller = callerSignal ?? undefined;
  for (let attempt = 0; ; attempt += 1) {
    caller?.throwIfAborted();
    const deadline = AbortSignal.timeout(timeout);
    const signal = caller ? AbortSignal.any([caller, deadline]) : deadline;
    let response: Response | undefined;
    try {
      response = await fetch(url, { ...init, signal, redirect: 'error', credentials: 'omit' });
      const body = await response.text();
      signal.throwIfAborted();
      if (attempt >= retries || !retryStatuses.includes(response.status)) {
        return { response, body };
      }
      if (retryDelay(response, attempt) > 20_000) return { response, body };
    } catch (error) {
      caller?.throwIfAborted();
      if (attempt >= retries || init.method?.toUpperCase() === 'POST') {
        const message = deadline.aborted ? '请求超时，请稍后重试。' : '连接失败，请检查网络、服务地址或浏览器跨域限制。';
        throw new Error(message, { cause: error });
      }
    }
    await delay(retryDelay(response, attempt), caller);
  }
}

export function batches<T>(items: readonly T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size),
  );
}
