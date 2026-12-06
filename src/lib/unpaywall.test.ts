import { describe, expect, it, vi } from 'vitest';
import { findOpenAccess, mapUnpaywall } from './unpaywall';

describe('Unpaywall', () => {
  it('prefers the best OA PDF and can find alternate PDF links', () => {
    const data = {
      doi: '10.1234/X', is_oa: true,
      best_oa_location: { url_for_landing_page: 'https://example.org/article', url_for_pdf: 'javascript:alert(1)' },
      oa_locations: [{ url_for_pdf: 'https://repository.example.org/example.pdf' }],
    };
    expect(mapUnpaywall(data, '10.1234/x')).toEqual({
      isOpenAccess: true, pdfUrl: 'https://repository.example.org/example.pdf', landingUrl: 'https://example.org/article',
    });
    expect(mapUnpaywall({ ...data, is_oa: false }, '10.1234/x')).toEqual({ isOpenAccess: false, pdfUrl: null, landingUrl: null });
    expect(() => mapUnpaywall(data, '10.1234/y')).toThrow('DOI');
  });

  it('skips the network when the email is missing', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    try {
      await expect(findOpenAccess('10.1234/x', '')).resolves.toBeNull();
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
