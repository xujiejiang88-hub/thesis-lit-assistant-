export function objectOf(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function clip(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

export function jsonNumber(value: unknown): number {
  if (typeof value === 'number') return value;
  return typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value.trim()) ? Number(value) : NaN;
}

export function stringList(value: unknown, count: number, length = 80): string[] {
  return Array.isArray(value) ? value.map((item) => clip(item, length)).filter(Boolean).slice(0, count) : [];
}

function balancedEnd(text: string, start: number): number {
  const stack: string[] = [];
  let quoted = false;
  let escaped = false;
  for (let i = start; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && !escaped) quoted = false;
      escaped = char === '\\' && !escaped;
    } else if (char === '"') quoted = true;
    else if (char === '{' || char === '[') stack.push(char);
    else if (char === '}' || char === ']') {
      if (stack.pop() !== (char === '}' ? '{' : '[')) return -1;
      if (!stack.length) return i + 1;
    }
  }
  return -1;
}

export function extractJson(text: string): unknown {
  const source = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  try {
    return JSON.parse(source) as unknown;
  } catch {
    for (const candidate of [ ...Array.from(source.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi), (match) => match[1] ?? ''), source ]) {
      for (const match of candidate.matchAll(/[[{]/g)) {
        const start = match.index;
        const end = balancedEnd(candidate, start);
        if (end < 0) continue;
        try {
          return JSON.parse(candidate.slice(start, end)) as unknown;
        } catch {
          // Continue past prose or malformed blocks.
        }
      }
    }
    throw new Error('模型没有返回可解析的 JSON。请重试或在设置中更换模型。');
  }
}
