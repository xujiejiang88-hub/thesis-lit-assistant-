export function normalizeDoi(doi: string | null | undefined): string | null {
  if (!doi) return null;
  let value = doi.trim().toLowerCase();
  if (/^https?:\/\/(dx\.)?doi\.org\//.test(value)) {
    try {
      value = decodeURIComponent(new URL(value).pathname.slice(1)).toLowerCase();
    } catch {
      return null;
    }
  }
  value = value.replace(/^doi:\s*/, '');
  value = value.replace(/[.,;]+$/g, '');
  if (!/^10\.\d{4,9}\/\S+$/.test(value)) return null;
  return value;
}

export function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/<[^>]+>/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}
