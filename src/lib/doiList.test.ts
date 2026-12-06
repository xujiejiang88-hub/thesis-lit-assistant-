import { expect, it } from 'vitest';
import { parseDoiList } from './doiList';

it('normalizes pasted, numbered and mixed DOI formats and reports malformed items', () => {
  expect(parseDoiList('https://doi.org/10.1000/ABC；DIFF\n[2] doi:10.1000/abc\n3. 10.2000/z.\n10.3000/G 10.5000/H'))
    .toEqual({ dois: ['10.1000/abc', '10.2000/z', '10.3000/g', '10.5000/h'], rejected: ['DIFF'] });
});
