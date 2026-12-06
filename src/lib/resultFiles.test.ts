import { expect, it } from 'vitest';
import { utils, write } from 'xlsx';
import { loadMaterial } from './resultFiles';

it('reads CSV and xlsx data with Chinese headers and numeric values', async () => {
  const csv = await loadMaterial(new File(['样本,吸收率\nA,0.21\nB,0.25'], 'data.csv'));
  expect(csv.text).toContain('样本\t吸收率\nA\t0.21\nB\t0.25');
  const workbook = utils.book_new();
  utils.book_append_sheet(workbook, utils.aoa_to_sheet([['浓度', '结果'], [5, 21], [8, 25]]), '实验');
  const data = write(workbook, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  const xlsx = await loadMaterial(new File([data], 'data.xlsx'));
  expect(xlsx.text).toContain('工作表：实验');
  expect(xlsx.text).toContain('浓度\t结果\n5\t21\n8\t25');
});
