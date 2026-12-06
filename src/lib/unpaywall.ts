import { normalizeDoi } from './ids';
import { objectOf } from './llmJson';
import { requestText } from './network';
import { isEmail, safeHttpUrl } from './text';

export interface OaLocation {
  isOpenAccess: boolean;
  pdfUrl: string | null;
  landingUrl: string | null;
}

export function mapUnpaywall(value: unknown, expectedDoi: string): OaLocation {
  const data = objectOf(value);
  const normalized = normalizeDoi(expectedDoi);
  if (!normalized || typeof data.doi !== 'string' || normalizeDoi(data.doi) !== normalized) {
    throw new Error('Unpaywall 返回的 DOI 与请求不一致。');
  }
  if (typeof data.is_oa !== 'boolean') throw new Error('Unpaywall 返回的开放状态无法识别。');
  const locations = [data.best_oa_location, ...(Array.isArray(data.oa_locations) ? data.oa_locations : [])].map(objectOf);
  const links = (field: string) => locations.map((location) =>
    safeHttpUrl(typeof location[field] === 'string' ? location[field] : null)).find(Boolean) ?? null;
  return {
    isOpenAccess: data.is_oa,
    pdfUrl: data.is_oa ? links('url_for_pdf') : null,
    landingUrl: data.is_oa ? links('url_for_landing_page') ?? links('url') : null,
  };
}

export async function findOpenAccess(doi: string, email: string, signal?: AbortSignal): Promise<OaLocation | null> {
  signal?.throwIfAborted();
  const normalized = normalizeDoi(doi);
  if (!normalized || !isEmail(email)) return null;
  const url = new URL(`https://api.unpaywall.org/v2/${normalized.split('/').map(encodeURIComponent).join('/')}`);
  url.searchParams.set('email', email.trim());
  const { response, body } = await requestText(url.toString(), { signal });
  if (response.status === 404) return null;
  if (response.status === 422) throw new Error('Unpaywall 拒绝了查询，请核对 DOI 和联系邮箱。');
  if (response.status === 429) throw new Error('Unpaywall 查询频率过高，请稍后继续。');
  if (!response.ok) throw new Error(`Unpaywall 查询失败（HTTP ${response.status}），请稍后继续。`);
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch (error) {
    throw new Error('Unpaywall 返回的响应无法解析，请稍后继续。', { cause: error });
  }
  return mapUnpaywall(data, normalized);
}
