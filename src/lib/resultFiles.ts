import { decodeReferenceText } from './referenceImport';
import type { ResultMaterial } from './resultsModel';

const MAX_ROWS = 250;
const MAX_COLUMNS = 50;
const MAX_TEXT = 35_000;
const MAX_SHEETS = 12;

async function asImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('无法读取图片。'));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(file);
  });
}

export async function loadMaterial(file: File): Promise<ResultMaterial> {
  if (file.size > 5_000_000) throw new Error('资料文件超过 5 MB。');
  const item: ResultMaterial = { id: crypto.randomUUID(), name: file.name, text: '' };
  const extension = file.name.split('.').at(-1)?.toLowerCase();
  if (/^image\/(?:png|jpeg|webp|gif)$/.test(file.type)) {
    if (file.size > 2_000_000) throw new Error('图片超过 2 MB，请缩小后上传。');
    return { ...item, image: await asImage(file) };
  }
  const bytes = await file.arrayBuffer();
  if (extension === 'xlsx' || extension === 'csv') {
    const { read, utils } = await import('xlsx');
    const workbook = extension === 'csv'
      ? read(decodeReferenceText(bytes), { type: 'string', raw: true, sheetRows: MAX_ROWS + 1 })
      : read(bytes, { type: 'array', sheetRows: MAX_ROWS + 1 });
    let partial = workbook.SheetNames.length > MAX_SHEETS;
    const tables = workbook.SheetNames.slice(0, MAX_SHEETS).flatMap((name) => {
      const sheet = workbook.Sheets[name];
      if (!sheet?.['!ref']) return [];
      const rawRange = utils.decode_range(sheet['!fullref'] ?? sheet['!ref']);
      const range = utils.decode_range(sheet['!ref']);
      const lastRow = Math.min(range.e.r, range.s.r + MAX_ROWS - 1);
      const lastCol = Math.min(range.e.c, range.s.c + MAX_COLUMNS - 1);
      partial ||= rawRange.e.r > lastRow || rawRange.e.c > lastCol;
      const rows = utils.sheet_to_json<unknown[]>(sheet, {
        header: 1, raw: false, range: { s: range.s, e: { r: lastRow, c: lastCol } }, defval: '',
      });
      return [`工作表：${name}（读取 ${rows.length} 行）\n${rows.map((row) =>
        row.map((value) => String(value ?? '').replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\n')}`];
    });
    item.text = tables.join('\n\n');
    if (partial) item.warning = `预览最多 ${MAX_SHEETS} 张工作表，每张前 ${MAX_ROWS} 行、${MAX_COLUMNS} 列。请分表上传以覆盖其余数据。`;
  } else if (extension === 'docx') {
    const mammoth = await import('mammoth');
    const document = await mammoth.extractRawText({ arrayBuffer: bytes });
    item.text = document.value;
    item.warning = 'DOCX 已提取文字。文档中的图片请单独上传。';
  } else if (extension === 'md' || extension === 'txt') {
    item.text = decodeReferenceText(bytes);
  } else {
    throw new Error('支持 CSV、XLSX、DOCX、MD、TXT 以及 PNG、JPEG、WebP、GIF 图片。');
  }
  if (!item.text.trim()) throw new Error('这个文件没有可读取的内容。');
  if (item.text.length > MAX_TEXT) {
    item.warning = [item.warning, `文字超过 ${MAX_TEXT} 字符，已截取开头。请分文件上传以覆盖余下内容。`].filter(Boolean).join(' ');
    item.text = item.text.slice(0, MAX_TEXT);
  }
  return item;
}
