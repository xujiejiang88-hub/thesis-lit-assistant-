import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import PptxGenJS from 'pptxgenjs';
import { buildPdfPages, buildSimplePdf } from '../src/lib/simplePdf';

test.beforeEach(async ({ page }) => {
  // Deterministic tests: intercept any non-local requests.
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith('http://127.0.0.1:') || url.startsWith('http://localhost:') || url.startsWith('data:') || url.startsWith('blob:')) {
      return route.continue();
    }
    if (url.startsWith('https://api.openalex.org/')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ results: [] }),
      });
    }
    if (url.startsWith('https://api.crossref.org/')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ message: { items: [] } }),
      });
    }
    return route.abort('blockedbyclient');
  });
});

test('loads app with local-AI hero copy, bridge status chip, privacy note, and light/dark/system theme toggle', async ({ page }) => {
  await page.goto('');

  await expect(page).toHaveTitle('毕设文献助手');
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
  await expect(page.getByRole('heading', { level: 1, name: '毕设文献助手' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: '用你电脑里已经装好的 AI' })).toBeVisible();
  await expect(page.getByTestId('hero-privacy-note')).toBeVisible();

  const chip = page.getByTestId('bridge-status-chip');
  await expect(chip).toBeVisible();
  await expect(chip).toHaveAttribute('data-status', 'disconnected');
  await expect(chip).toContainText('未连接');

  // Switch to Dark and verify persistence.
  await page.getByTestId('theme-dark').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme-preference', 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme-preference', 'dark');

  // Switch to Light and verify persistence.
  await page.getByTestId('theme-light').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(page.locator('html')).toHaveAttribute('data-theme-preference', 'light');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

  // Switch back to System and verify persistence.
  await page.getByTestId('theme-system').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme-preference', 'system');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme-preference', 'system');
});

test('settings highlights local bridge first and bridge chip turns connected via /health', async ({ page }) => {
  await page.route('http://127.0.0.1:8765/health', (route) => {
    const auth = route.request().headers().authorization;
    if (auth === 'Bearer test-bridge-token') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true, engine: 'codex', vision: false }),
      });
    }
    return route.fulfill({
      status: 401,
      contentType: 'application/json',
      body: JSON.stringify({ error: { message: '需要正确的桥接令牌。' } }),
    });
  });

  await page.goto('');
  await page.getByTestId('open-settings-btn').click();

  const dialog = page.getByRole('dialog');
  await expect(dialog.getByTestId('settings-local-card')).toBeVisible();
  const firstOptionValue = await dialog.getByTestId('settings-provider-select').locator('option').first().getAttribute('value');
  expect(firstOptionValue).toBe('bridge');

  await dialog.getByTestId('switch-to-bridge-btn').click();
  await dialog.getByTestId('settings-credential-input').fill('test-bridge-token');
  await dialog.getByTestId('settings-test-btn').click();

  await expect(dialog.getByTestId('settings-notice')).toContainText('桥接服务和令牌验证成功');
  await expect(dialog.getByTestId('settings-bridge-status')).toHaveAttribute('data-status', 'connected');
  await expect(dialog.getByTestId('settings-bridge-status')).toContainText('已连接');

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  const heroChip = page.getByTestId('bridge-status-chip');
  await expect(heroChip).toHaveAttribute('data-status', 'connected');
  await expect(heroChip).toContainText('已连接');
});

test('demo mode renders real CO2 papers, outline, and summary with zero external AI calls', async ({ page }) => {
  const aiRequests: string[] = [];
  await page.route('https://api.x.ai/**', (route) => {
    aiRequests.push(route.request().url());
    return route.abort('blockedbyclient');
  });

  await page.goto('');
  await page.getByTestId('try-demo-btn').click();

  await expect(page.getByTestId('demo-banner')).toBeVisible();
  await expect(page.getByTestId('demo-banner')).toContainText('示例数据');

  const cards = page.getByTestId('paper-card');
  await expect(cards).toHaveCount(7);
  await expect(cards.first()).toContainText('Progress and Perspectives of Electrochemical CO2 Reduction on Copper');
  await expect(cards.first()).toContainText('10.1021/acs.chemrev.8b00705');
  // Legal OA PDF paper (#2, PMC PDF) exposes optional pdf.js preview button; non-OA paper (#6) does not.
  await expect(cards.nth(1).getByTestId('preview-oa-pdf-btn')).toBeVisible();
  await expect(cards.nth(5).getByTestId('preview-oa-pdf-btn')).toHaveCount(0);
  await expect(cards.nth(6)).toContainText('碳和二氧化硅包裹的无定形CuO混合材料');

  // Outline is shown and marked as sample data.
  await expect(page.getByTestId('outline-content')).toBeVisible();
  await expect(page.getByTestId('outline-content')).toContainText('示例数据');

  // Triggering keyword suggestion & summary in demo mode must not call external AI APIs.
  await page.getByRole('button', { name: '生成检索词' }).click();
  await cards.first().getByRole('button', { name: '示例总结' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('示例数据');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  expect(aiRequests).toEqual([]);
});

test('step workflow opens search for editing instead of skipping it', async ({ page }) => {
  const searched: string[] = [];
  page.on('request', (request) => {
    const url = request.url();
    if (url.includes('api.openalex.org') || url.includes('api.crossref.org')) searched.push(url);
  });

  await page.goto('');
  await page.getByTestId('pipeline-topic-input').fill('锂离子电池正极材料改性');
  await page.getByTestId('pipeline-start-btn').click();

  const searchPanel = page.getByTestId('stage-panel-1');
  await expect(searchPanel).toBeVisible();
  await expect(page.getByTestId('stage-panel-0')).toHaveCount(0);
  await expect(page.getByTestId('search-query-fallback')).toContainText('锂离子电池正极材料改性');
  await expect(page.getByTestId('search-query-hint')).toBeVisible();
  await expect(page.getByTestId('pipeline-primary-run-btn')).toContainText('运行本步');
  await expect(page.getByTestId('pipeline-primary-run-btn')).toContainText('多源文献检索');
  await expect(page.getByTestId('stage-approve-btn-1')).toHaveAttribute('data-action', 'run');
  expect(searched).toEqual([]);

  await page.getByTestId('search-fill-query-btn').click();
  await expect(page.getByTestId('pipeline-queries-textarea')).toHaveValue('锂离子电池正极材料改性');
  await page.getByTestId('pipeline-queries-textarea').fill('lithium-ion cathode coating');
  await expect(page.getByTestId('search-query-fallback')).toHaveCount(0);

  await page.getByTestId('workflow-step-ingest').click();
  await expect(page.getByTestId('stage-panel-0')).toBeVisible();
  await expect(page.getByTestId('stage-approve-btn-0')).toHaveAttribute('data-action', 'approve');
  await expect(page.getByTestId('pipeline-primary-run-btn')).toContainText('继续下一阶段');
  await page.getByTestId('pipeline-primary-run-btn').click();
  await expect(searchPanel).toBeVisible();
  await expect(page.getByTestId('pipeline-queries-textarea')).toHaveValue('lithium-ion cathode coating');
  expect(searched).toEqual([]);
});

test('pipeline and results views create a project and support zh/en switching', async ({ page }) => {
  await page.goto('');
  await page.getByTestId('pipeline-topic-input').fill('CO2 电催化还原 铜基催化剂');
  await page.getByTestId('pipeline-prepare-btn').click();

  await expect(page.getByTestId('pipeline-project')).toBeVisible();
  await expect(page.getByTestId('pipeline-project')).toContainText('CO2 电催化还原 铜基催化剂');

  await page.getByTestId('nav-results').click();
  await expect(page.getByTestId('results-materials-panel')).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: '我的成果' })).toBeVisible();

  await page.getByTestId('lang-toggle').click();
  await expect(page.getByRole('heading', { level: 2, name: 'My Results' })).toBeVisible();
  await page.getByTestId('nav-pipeline').click();
  await expect(page.getByRole('heading', { level: 2, name: 'Thesis AI Workflow' })).toBeVisible();
});

test('adds and removes a paper in the reading list', async ({ page }) => {
  await page.goto('');
  await page.getByTestId('try-demo-btn').click();

  const firstSave = page.getByTestId('paper-card').first().getByTestId('save-paper-btn');
  await firstSave.click();
  await expect(firstSave).toBeDisabled();
  await expect(page.getByTestId('nav-library')).toContainText('1');

  await page.getByTestId('nav-library').click();
  await expect(page.getByTestId('library-item')).toHaveCount(1);
  await expect(page.getByTestId('library-item').first()).toContainText('Chemical Reviews');

  // Remove with two-step confirmation.
  await page.getByTestId('remove-item-btn').click();
  await page.getByTestId('confirm-remove-btn').click();
  await expect(page.getByTestId('library-item')).toHaveCount(0);
  await expect(page.getByText('阅读清单是空的。')).toBeVisible();
});

test('downloads GB/T 7714 references file', async ({ page }) => {
  await page.goto('');
  await page.getByTestId('try-demo-btn').click();

  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('export-gbt-txt').click();
  const download = await downloadPromise;

  expect(download.suggestedFilename()).toBe('gbt7714-references.txt');
  const filePath = await download.path();
  expect(filePath).toBeTruthy();
  const content = await readFile(filePath!, 'utf8');
  expect(content).toContain('[1]');
  expect(content).toMatch(/\[J(?:\/OL)?\]/);
  expect(content).toContain('Chemical Reviews, 2019');
  expect(content).toContain('清洁能源科学与技术, 2024');
});

test('opens and closes Settings dialog via keyboard', async ({ page }) => {
  await page.goto('');
  const settingsBtn = page.getByTestId('open-settings-btn');
  await settingsBtn.click();

  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute('aria-modal', 'true');
  await expect(dialog.getByLabel('当前后端的 API 密钥')).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('toggles Chinese/English language, updates html lang, and persists', async ({ page }) => {
  await page.goto('');
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');

  await page.getByTestId('lang-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page).toHaveTitle('Thesis Literature Assistant');
  await expect(page.getByTestId('try-demo-btn')).toHaveText('Try Demo (No Key Needed)');

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('heading', { level: 1, name: 'Thesis Literature Assistant' })).toBeVisible();

  // Switch back to Chinese.
  await page.getByTestId('lang-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
  await expect(page.getByRole('heading', { level: 1, name: '毕设文献助手' })).toBeVisible();
});

test('renders cleanly on mobile viewport without horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('');
  await expect(page.getByTestId('bridge-status-chip')).toBeVisible();
  const homeOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(homeOverflow).toBeLessThanOrEqual(1);

  await page.getByTestId('try-demo-btn').click();
  await expect(page.getByTestId('paper-card').first()).toBeVisible();

  const demoOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(demoOverflow).toBeLessThanOrEqual(1);
});

test('persists editable default prompts in Settings and supports restoring defaults', async ({ page }) => {
  await page.goto('');
  await page.getByTestId('open-settings-btn').click();
  const dialog = page.getByRole('dialog');

  const sysPrompt = dialog.getByTestId('settings-system-prompt');
  const userPrompt = dialog.getByTestId('settings-user-prompt');
  const resetBtn = dialog.getByTestId('reset-prompts-btn');
  await expect(sysPrompt).toBeVisible();
  await expect(resetBtn).toBeDisabled();

  const defaultSys = await sysPrompt.inputValue();
  await sysPrompt.fill('自定义化工文献综述系统提示词：严格以真实摘要为据。');
  await userPrompt.fill('自定义综述写作要求：重点对比催化剂稳定性。');
  await expect(resetBtn).toBeEnabled();

  await page.keyboard.press('Escape');
  await page.reload();

  await page.getByTestId('open-settings-btn').click();
  const reopened = page.getByRole('dialog');
  await expect(reopened.getByTestId('settings-system-prompt')).toHaveValue(
    '自定义化工文献综述系统提示词：严格以真实摘要为据。',
  );
  await expect(reopened.getByTestId('settings-user-prompt')).toHaveValue(
    '自定义综述写作要求：重点对比催化剂稳定性。',
  );

  await reopened.getByTestId('reset-prompts-btn').click();
  await expect(reopened.getByTestId('settings-system-prompt')).toHaveValue(defaultSys);
  await expect(reopened.getByTestId('reset-prompts-btn')).toBeDisabled();
});

test('persists the multi-AI preset and lets the author override one stage', async ({ page }) => {
  await page.goto('');
  await page.getByTestId('open-settings-btn').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByText('多 AI 协作', { exact: true }).click();
  await dialog.getByRole('button', { name: '使用 Codex 撰写、Antigravity 审校' }).click();
  await expect(dialog.getByText('npm run bridge -- --engine multi', { exact: true })).toBeVisible();
  await expect(dialog.getByTestId('settings-workflow-ai-typeset')).toHaveValue('codex');
  await expect(dialog.getByTestId('settings-workflow-ai-quality')).toHaveValue('agy');
  await dialog.getByTestId('settings-workflow-ai-ingest').selectOption('codex');
  await page.keyboard.press('Escape');

  await page.reload();
  await page.getByTestId('pipeline-topic-input').fill('铜基催化剂研究');
  await page.getByTestId('pipeline-prepare-btn').click();
  await expect(page.getByTestId('stage-assigned-ai-ingest')).toContainText('Codex');
  await page.getByTestId('workflow-step-quality').click();
  await expect(page.getByTestId('stage-assigned-ai-quality')).toContainText('Antigravity');
});

test('sends template references and uploaded styles to AI and exports editable defense slides', async ({ page }) => {
  const source = new PptxGenJS();
  source.theme = { headFontFace: 'Georgia', bodyFontFace: 'Arial' };
  source.addSlide().addText('TEMPLATE BODY MUST STAY LOCAL');
  const sourceBlob = await source.write({ outputType: 'uint8array' }) as Uint8Array;
  const templateZip = unzipSync(sourceBlob);
  const themePath = 'ppt/theme/theme1.xml';
  const theme = strFromU8(templateZip[themePath]!)
    .replace(/<a:accent1>.*?<\/a:accent1>/s, '<a:accent1><a:srgbClr val="654B8D"/></a:accent1>')
    .replace(/(<a:majorFont>.*?)<a:font script="Hans" typeface="[^"]*"\s*\/>/s, '$1<a:font script="Hans" typeface="Noto Serif CJK SC"/>')
    .replace(/(<a:minorFont>.*?)<a:font script="Hans" typeface="[^"]*"\s*\/>/s, '$1<a:font script="Hans" typeface="Noto Sans CJK SC"/>');
  templateZip[themePath] = strToU8(theme);

  const requests: Array<Record<string, unknown>> = [];
  await page.route('http://127.0.0.1:8765/v1/chat/completions', async (route) => {
    const { messages } = route.request().postDataJSON();
    requests.push(JSON.parse(messages[1].content));
    await route.fulfill({ json: { choices: [{ message: { content: JSON.stringify({ slides: [
      { layout: 'cover', title: '铜基催化剂答辩', bullets: ['研究背景'], speakerNotes: '介绍研究问题。' },
      { layout: 'comparison', title: '研究路线对照', bullets: ['路线甲', '路线乙'], speakerNotes: '解释比较条件。' },
      { layout: 'takeaway', title: '研究局限', bullets: ['缺少长期稳定性数据'], speakerNotes: '说明后续实验。' },
    ] }) } }] } });
  });

  await page.goto('');
  await page.getByTestId('open-settings-btn').click();
  const settings = page.getByRole('dialog');
  await settings.getByTestId('switch-to-bridge-btn').click();
  await settings.getByTestId('settings-credential-input').fill('test-pptx-token');
  await page.keyboard.press('Escape');
  await page.getByTestId('pipeline-topic-input').fill('铜基催化剂研究');
  await page.getByTestId('pipeline-prepare-btn').click();
  await page.getByTestId('workflow-step-visuals').click();
  await page.getByTestId('defense-template-select').selectOption('university');
  await expect(page.getByTestId('defense-template-source')).toHaveAttribute('href', /touying.*university/);
  await page.getByTestId('generate-defense-ppt').click();
  await expect(page.getByTestId('workflow-step-visuals')).toHaveAttribute('data-status', 'done');
  expect(requests[0]?.slideTemplate).toMatchObject({ sourceUrl: expect.stringContaining('examples/university.typ') });

  await page.getByTestId('defense-template-file').setInputFiles({
    name: '学校答辩模板.pptx',
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    buffer: Buffer.from(zipSync(templateZip)),
  });
  await expect(page.getByTestId('defense-template-select')).toHaveValue('uploaded');
  await page.getByTestId('generate-defense-ppt').click();
  await expect.poll(() => requests.length).toBe(2);
  await expect(page.getByTestId('workflow-step-visuals')).toHaveAttribute('data-status', 'done');
  expect(requests[1]?.slideTemplate).toMatchObject({
    palette: { accent: '654B8D' }, titleFont: 'Noto Serif CJK SC', bodyFont: 'Noto Sans CJK SC',
  });
  expect(JSON.stringify(requests[1])).not.toContain('TEMPLATE BODY MUST STAY LOCAL');

  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('download-pptx-btn').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('defense-slides.pptx');
  const result = unzipSync(await readFile((await download.path())!));
  const cover = strFromU8(result['ppt/slides/slide1.xml']!);
  const comparison = strFromU8(result['ppt/slides/slide2.xml']!);
  expect(cover).toContain('654B8D');
  expect(cover).toContain('Noto Serif CJK SC');
  expect(comparison).toContain('路线甲');
  expect(comparison).toContain('路线乙');
  expect(strFromU8(result['ppt/notesSlides/notesSlide2.xml']!)).toContain('解释比较条件');
});

test('supports post-search sort/filter, citation count label (no fake IF), and Scholar/CNKI deep links', async ({ page }) => {
  await page.goto('');
  await page.getByTestId('try-demo-btn').click();

  // Verify Google Scholar & CNKI deep links use current keywords and never claim fake impact factor.
  const scholarHref = await page.getByTestId('search-open-scholar').getAttribute('href');
  const cnkiHref = await page.getByTestId('search-open-cnki').getAttribute('href');
  expect(scholarHref).toContain('https://scholar.google.com/scholar?q=');
  expect(cnkiHref).toContain('https://kns.cnki.net/');

  const bodyText = await page.locator('main').innerText();
  expect(bodyText).toContain('被引次数');
  expect(bodyText).not.toContain('影响因子');
  expect(bodyText).not.toContain('JCR IF');

  const toolbar = page.getByTestId('post-search-toolbar');
  await expect(toolbar).toBeVisible();

  // Sort by year new -> old vs old -> new
  await page.getByTestId('post-filter-sort').selectOption('year');
  const newestTitle = await page.getByTestId('paper-card').first().innerText();
  expect(newestTitle).toContain('2024');

  await page.getByTestId('post-filter-sort').selectOption('year_asc');
  const oldestTitle = await page.getByTestId('paper-card').first().innerText();
  expect(oldestTitle).toContain('2018');

  // Sort by citations high -> low
  await page.getByTestId('post-filter-sort').selectOption('citations');
  const topCited = await page.getByTestId('paper-card').first().innerText();
  expect(topCited).toContain('Chemical Reviews');

  // Filter OA only & text filter
  await page.getByTestId('post-filter-oa').check();
  const oaCount = await page.getByTestId('paper-card').count();
  expect(oaCount).toBeGreaterThan(0);
  expect(oaCount).toBeLessThan(7);

  await page.getByTestId('post-filter-reset').click();
  await expect(page.getByTestId('paper-card')).toHaveCount(7);
});

test('deep-reads a mocked OA PDF and an uploaded PDF without calling an AI', async ({ page }) => {
  const oaPdf = buildSimplePdf('Faradaic efficiency reached 64 percent.');
  const uploadedPdf = buildSimplePdf('Uploaded cathode stability exceeded 80 hours in the test.');
  await page.route('https://api.openalex.org/**', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      results: [{
        id: 'https://openalex.org/Wdeep1',
        doi: 'https://doi.org/10.1000/deep-read',
        display_name: 'Oxide-derived copper for ethylene',
        publication_year: 2024,
        cited_by_count: 12,
        open_access: { is_oa: true, oa_url: 'https://oa.example.org/landing' },
        best_oa_location: {
          is_oa: true,
          pdf_url: 'https://oa.example.org/sample.pdf',
          landing_page_url: 'https://oa.example.org/landing',
        },
        authorships: [{ author: { display_name: 'Ada Lovelace' } }],
        abstract_inverted_index: { Copper: [0], catalysts: [1] },
      }],
    }),
  }));
  await page.route('https://oa.example.org/**', (route) => route.fulfill({
    status: 200,
    contentType: 'application/pdf',
    body: Buffer.from(oaPdf),
  }));

  await page.goto('');
  await page.getByTestId('pipeline-topic-input').fill('铜基催化剂乙烯选择性');
  await page.getByTestId('pipeline-start-btn').click();
  await expect(page.getByTestId('stage-panel-1')).toBeVisible();
  await page.getByTestId('pipeline-primary-run-btn').click();
  await expect(page.getByTestId('deep-read-paper')).toContainText('Oxide-derived copper for ethylene');
  const panelAfterList = await page.evaluate(() => {
    const list = document.querySelector('[data-testid="workflow-paper-list"]');
    const panel = document.querySelector('[data-testid="deep-read-panel"]');
    const links = document.querySelector('[data-testid="workflow-open-scholar"]');
    if (!list || !panel || !links) return false;
    const listBeforePanel = (list.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    const linksBeforeList = (links.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    return listBeforePanel && linksBeforeList;
  });
  expect(panelAfterList).toBe(true);
  await page.getByTestId('workflow-paper-list').locator('input[type="checkbox"]').first().uncheck();
  await expect(page.getByTestId('deep-read-panel')).toContainText('先在上方勾选要引用的文献');
  await page.getByTestId('workflow-paper-list').locator('input[type="checkbox"]').first().check();
  await expect(page.getByTestId('deep-read-paper')).toBeVisible();

  await page.getByTestId('deep-read-toggle').check();
  await page.getByTestId('deep-read-run').click();
  await expect(page.getByTestId('deep-read-card')).toContainText('64 percent', { timeout: 20_000 });
  await expect(page.getByTestId('deep-read-card')).toContainText('未调用模型');

  await page.getByTestId('deep-read-upload').setInputFiles({
    name: 'library-copy.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(uploadedPdf),
  });
  await expect(page.getByTestId('deep-read-paper')).toContainText('library-copy.pdf');
  await page.getByTestId('deep-read-run').click();
  await expect(page.getByTestId('deep-read-card')).toContainText('80 hours', { timeout: 20_000 });
  await expect(page.getByTestId('deep-read-card')).not.toContainText('64 percent');

  await page.getByTestId('theme-dark').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByTestId('deep-read-card')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test('keeps a deep-read card after reload and view changes, and re-reads an uploaded PDF from storage', async ({ page }) => {
  const uploadedPdf = buildSimplePdf('Uploaded cathode stability exceeded 80 hours in the test.');
  await page.route('https://api.openalex.org/**', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      results: [{
        id: 'https://openalex.org/Wpersist1',
        doi: 'https://doi.org/10.1000/deep-persist',
        display_name: 'Persisted copper cathode study',
        publication_year: 2024,
        cited_by_count: 3,
        authorships: [{ author: { display_name: 'Ada Lovelace' } }],
        abstract_inverted_index: { Copper: [0], cathode: [1] },
      }],
    }),
  }));

  await page.goto('');
  await page.getByTestId('pipeline-topic-input').fill('铜阴极稳定性持久化');
  await page.getByTestId('pipeline-start-btn').click();
  await expect(page.getByTestId('stage-panel-1')).toBeVisible();
  await page.getByTestId('pipeline-primary-run-btn').click();
  await expect(page.getByTestId('deep-read-paper')).toContainText('Persisted copper cathode study');
  await page.getByTestId('deep-read-upload').setInputFiles({
    name: 'library-copy.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(uploadedPdf),
  });
  await expect(page.getByTestId('deep-read-paper')).toContainText('library-copy.pdf');
  await page.getByTestId('deep-read-toggle').check();
  await page.getByTestId('deep-read-run').click();
  const card = page.getByTestId('deep-read-card');
  await expect(card).toContainText('80 hours', { timeout: 20_000 });
  await expect(card).toContainText('未调用模型');

  const openDeepReadPanel = async () => {
    await expect(page.getByTestId('pipeline-project')).toBeVisible();
    await page.getByTestId('workflow-step-search').click();
    await expect(page.getByTestId('stage-panel-1')).toBeVisible();
  };

  await page.reload();
  await openDeepReadPanel();
  await expect(page.getByTestId('deep-read-card')).toContainText('80 hours');
  await expect(page.getByTestId('deep-read-card')).toContainText('未调用模型');
  await expect(page.getByTestId('deep-read-paper')).toContainText('library-copy.pdf');

  await page.getByTestId('nav-results').click();
  await expect(page.getByTestId('results-materials-panel')).toBeVisible();
  await page.getByTestId('nav-search').click();
  await page.getByTestId('nav-pipeline').click();
  await openDeepReadPanel();
  await expect(page.getByTestId('deep-read-card')).toContainText('80 hours');
  await expect(page.getByTestId('deep-read-card')).toContainText('未调用模型');
  await expect(page.getByTestId('deep-read-paper')).toContainText('library-copy.pdf');

  await page.reload();
  await openDeepReadPanel();
  await expect(page.getByTestId('deep-read-paper')).toContainText('library-copy.pdf');
  await page.getByTestId('deep-read-toggle').check();
  await page.getByTestId('deep-read-run').click();
  await expect(page.getByTestId('deep-read-card')).toContainText('80 hours', { timeout: 20_000 });
  await expect(page.getByTestId('deep-read-card')).toContainText('未调用模型');
});

test('chunks a long PDF and labels scanned and figure pages when the model is not called', async ({ page }) => {
  const longPdf = buildPdfPages([
    'Introduction to copper catalysts for ethylene.',
    null,
    'Fig. 1 copper selectivity versus potential for the foil.',
    ...Array.from({ length: 7 }, () => 'Background sentence about the reactor setup and electrodes.'),
    'UNIQUEPAGE11TOKEN copper foil baseline remained unchanged throughout.',
    'Conclusion sentence about the copper cathode stability.',
  ]);
  await page.route('https://api.openalex.org/**', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      results: [{
        id: 'https://openalex.org/Wlong1',
        doi: 'https://doi.org/10.1000/long-read',
        display_name: 'Long copper cathode study',
        publication_year: 2023,
        cited_by_count: 4,
        authorships: [{ author: { display_name: 'Grace Hopper' } }],
      }],
    }),
  }));
  await page.goto('');
  await page.getByTestId('pipeline-topic-input').fill('铜阴极长文阅读');
  await page.getByTestId('pipeline-start-btn').click();
  await expect(page.getByTestId('stage-panel-1')).toBeVisible();
  await expect(page.getByTestId('deep-read-estimate')).toContainText('40');
  await page.getByTestId('pipeline-primary-run-btn').click();
  await expect(page.getByTestId('deep-read-paper')).toContainText('Long copper cathode study');
  await page.getByTestId('deep-read-toggle').check();
  await page.getByTestId('deep-read-upload').setInputFiles({
    name: 'long-scan.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(longPdf),
  });
  await expect(page.getByTestId('deep-read-paper')).toContainText('long-scan.pdf');
  await page.getByTestId('deep-read-run').click();
  const card = page.getByTestId('deep-read-card');
  await expect(card).toContainText('UNIQUEPAGE11TOKEN', { timeout: 20_000 });
  await expect(card).toContainText('扫描页');
  await expect(card).toContainText('p.2');
  await expect(card).toContainText('图表页');
  await expect(card).toContainText('未调用模型');
  await expect(card).toContainText('12/12');
});

test('exposes 6-stage thesis workflow, [AI推荐] source priority, skip/dirty-edit controls, honest review, and dual exports', async ({ page }) => {
  await page.goto('');
  await page.getByTestId('pipeline-topic-input').fill('CO2 电催化还原 铜基催化剂');
  await page.getByTestId('pipeline-prepare-btn').click();

  await expect(page.getByTestId('pipeline-human-help')).toContainText('你始终可以编辑、跳过、暂停或重跑任一步');
  await expect(page.getByTestId('pipeline-steering-input')).toBeVisible();
  await page.getByTestId('pipeline-steering-input').fill('重点比较法拉第效率与电极稳定性');

  // Verify all 6 stages appear in the visible pipeline stepper
  await expect(page.getByTestId('workflow-step-ingest')).toBeVisible();
  await expect(page.getByTestId('workflow-step-search')).toBeVisible();
  await expect(page.getByTestId('workflow-step-typeset')).toBeVisible();
  await expect(page.getByTestId('workflow-step-visuals')).toBeVisible();
  await expect(page.getByTestId('workflow-step-quality')).toBeVisible();
  await expect(page.getByTestId('workflow-step-export')).toBeVisible();

  // Stage 1: Skip button works cleanly
  await expect(page.getByTestId('stage-skip-btn-0')).toBeVisible();
  await page.getByTestId('stage-skip-btn-0').click();
  await expect(page.getByTestId('workflow-step-ingest')).toHaveAttribute('data-status', 'skipped');

  // Stage 2: Search shows [AI推荐] card, source priority reorder, official Scholar/CNKI deep links, and dirty-edit protection
  await expect(page.getByTestId('search-ai-recommendation')).toContainText('[AI推荐]');
  await page.getByTestId('accept-ai-recommendation-btn').click();
  await expect(page.getByTestId('search-ai-recommendation')).toContainText('已采纳推荐顺序');

  const scholarHref = await page.getByTestId('workflow-open-scholar').getAttribute('href');
  const cnkiHref = await page.getByTestId('workflow-open-cnki').getAttribute('href');
  expect(scholarHref).toContain('https://scholar.google.com/scholar?q=');
  expect(cnkiHref).toContain('https://kns.cnki.net/');

  const queryBox = page.getByTestId('pipeline-queries-textarea');
  await expect(queryBox).toBeVisible();
  await queryBox.fill('copper electrocatalytic CO2 reduction\n铜基催化剂 电催化 CO2');
  await expect(page.getByTestId('stage-override-badge-1')).toContainText('已手动修改');

  await expect(page.getByTestId('stage-edit-btn-1')).toBeVisible();
  await expect(page.getByTestId('stage-approve-btn-1')).toBeVisible();
  await page.getByTestId('stage-rerun-btn-1').click();
  await expect(page.getByTestId('stage-confirm-rerun-1')).toBeVisible();
  await expect(page.getByTestId('stage-confirm-rerun-1')).toContainText('保留手动项并补跑');
  await expect(page.getByTestId('stage-confirm-rerun-1')).toContainText('确认覆盖重跑');

  await page.getByTestId('workflow-step-typeset').click();
  await page.getByRole('textbox', { name: '中文摘要' }).fill('本文研究铜基催化剂。[TODO: 补充样本量]');

  // Stage 4: Visuals & PPT (.pptx download button)
  await page.getByTestId('workflow-step-visuals').click();
  await expect(page.getByTestId('download-pptx-btn')).toBeVisible();
  await page.getByTestId('add-slide-btn').click();
  await expect(page.getByTestId('slide-card-0')).toBeVisible();

  // Stage 5: Honest quality review banner explicitly states NOT 降AI / plagiarism evasion
  await page.getByTestId('workflow-step-quality').click();
  const ethicalBanner = page.getByTestId('quality-ethical-banner');
  await expect(ethicalBanner).toBeVisible();
  await expect(ethicalBanner).toContainText('诚实学术质量审校');
  await expect(ethicalBanner).toContainText('不提供任何「降AI');
  const evidenceGap = page.getByTestId('quality-issue-card').filter({ hasText: '待补证据' });
  await expect(evidenceGap).toContainText('[TODO: 补充样本量]');

  // Stage 6: Dual export packages (正式版 + AI 协作版) and JSON handoff download
  await page.getByTestId('workflow-step-export').click();
  await expect(page.getByTestId('export-formal-card')).toBeVisible();
  await expect(page.getByTestId('export-collab-card')).toBeVisible();

  const jsonDownloadPromise = page.waitForEvent('download');
  await page.getByTestId('export-collab-json-btn').click();
  const jsonDownload = await jsonDownloadPromise;
  expect(jsonDownload.suggestedFilename()).toBe('ai-handoff.json');
  const jsonPath = await jsonDownload.path();
  const handoffObj = JSON.parse(await readFile(jsonPath!, 'utf8')) as {
    purpose: string;
    ethicalBoundary: { noDetectorOrPlagiarismEvasion: boolean };
    continuationPrompt: string;
  };
  expect(handoffObj.purpose).toBe('transparent-ai-collaboration-handoff');
  expect(handoffObj.ethicalBoundary.noDetectorOrPlagiarismEvasion).toBe(true);
  expect(handoffObj.continuationPrompt).toContain('严禁编造');
  expect(handoffObj.continuationPrompt).toContain('[TODO: 补充样本量]');
});

const THEME_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Probe">
  <a:themeElements>
    <a:clrScheme name="Probe">
      <a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1>
      <a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>
      <a:dk2><a:srgbClr val="1F4E79"/></a:dk2>
      <a:lt2><a:srgbClr val="E7E6E6"/></a:lt2>
      <a:accent1><a:srgbClr val="C00000"/></a:accent1>
      <a:accent2><a:srgbClr val="00B050"/></a:accent2>
      <a:accent3><a:srgbClr val="4BACC6"/></a:accent3>
      <a:accent4><a:srgbClr val="8064A2"/></a:accent4>
      <a:accent5><a:srgbClr val="F79646"/></a:accent5>
      <a:accent6><a:srgbClr val="4F81BD"/></a:accent6>
      <a:hlink><a:srgbClr val="0000FF"/></a:hlink>
      <a:folHlink><a:srgbClr val="800080"/></a:folHlink>
    </a:clrScheme>
    <a:fontScheme name="Probe">
      <a:majorFont><a:latin typeface="Calibri"/><a:ea typeface="微软雅黑"/></a:majorFont>
      <a:minorFont><a:latin typeface="Calibri"/><a:ea typeface="宋体"/></a:minorFont>
    </a:fontScheme>
    <a:fmtScheme name="Probe"><a:fillStyleLst/><a:lnStyleLst/><a:effectStyleLst/><a:bgFillStyleLst/></a:fmtScheme>
  </a:themeElements>
</a:theme>`;

function templateMaster(fill: string, map: string): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:bg><p:bgPr>${fill}</p:bgPr></p:bg>
    <p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree>
  </p:cSld>
  <p:clrMap ${map} bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
</p:sldMaster>`;
}

function templateFile(name: string, masterXml: string) {
  return {
    name,
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    buffer: Buffer.from(zipSync({
      'ppt/theme/theme1.xml': strToU8(THEME_XML),
      'ppt/slideMasters/slideMaster1.xml': strToU8(masterXml),
    })),
  };
}

test('reads scheme colors with luminance changes, gradients, and picture backgrounds', async ({ page }) => {
  await page.goto('');
  await page.getByTestId('pipeline-topic-input').fill('模板配色');
  await page.getByTestId('pipeline-prepare-btn').click();
  await page.getByTestId('workflow-step-visuals').click();

  await page.getByTestId('defense-template-file').setInputFiles(templateFile(
    '深色答辩.potx',
    templateMaster('<a:solidFill><a:schemeClr val="bg1"><a:lumMod val="15000"/></a:schemeClr></a:solidFill>', 'bg1="lt1" tx1="lt1"'),
  ));
  const preview = page.getByTestId('defense-template-preview');
  await expect(preview).toHaveAttribute('data-background', '262626');
  await expect(preview).toHaveAttribute('data-ink', 'FFFFFF');
  await expect(preview).toHaveAttribute('data-accent', 'C00000');

  await page.getByTestId('defense-template-file').setInputFiles(templateFile(
    '渐变.pptx',
    templateMaster('<a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="C00000"/></a:gs><a:gs pos="100000"><a:srgbClr val="FFFFFF"/></a:gs></a:gsLst></a:gradFill>', 'bg1="lt1" tx1="dk1"'),
  ));
  await expect(preview).toHaveAttribute('data-background', 'C00000');
  await expect(preview).toHaveAttribute('data-ink', 'FFFFFF');

  await page.getByTestId('defense-template-file').setInputFiles(templateFile(
    '图片背景.pptx',
    templateMaster('<a:blipFill><a:blip/></a:blipFill>', 'bg1="dk1" tx1="lt1"'),
  ));
  await expect(preview).toHaveAttribute('data-background', '000000');
  await expect(preview).toHaveAttribute('data-ink', 'FFFFFF');

  await page.getByTestId('defense-template-file').setInputFiles({
    name: 'no-theme.pptx',
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    buffer: Buffer.from(zipSync({ 'ppt/slides/slide1.xml': strToU8('<p:sld/>') })),
  });
  await expect(page.getByRole('alert')).toContainText('没有可识别的 PowerPoint 主题');
});

test('embeds generated charts and uploaded WebP images in the formal thesis package', async ({ page }) => {
  await page.goto('');
  const webpBase64 = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 48;
    canvas.height = 24;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('canvas unavailable');
    context.fillStyle = '#1680f3';
    context.fillRect(0, 0, 48, 24);
    const url = canvas.toDataURL('image/webp');
    if (!url.startsWith('data:image/webp;base64,')) throw new Error('webp unavailable');
    return url.slice('data:image/webp;base64,'.length);
  });

  await page.getByTestId('pipeline-topic-input').fill('铜基催化剂图表');
  await page.getByTestId('pipeline-prepare-btn').click();
  await page.getByTestId('workflow-material-upload').setInputFiles([
    {
      name: 'catalyst.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('催化剂,乙烯法拉第效率\nCu-foil,28.5\nOD-Cu,64.2\nCu-Ag,59.1\n'),
    },
    {
      name: 'plot.webp',
      mimeType: 'image/webp',
      buffer: Buffer.from(webpBase64, 'base64'),
    },
  ]);
  await expect(page.getByText('catalyst.csv')).toBeVisible();
  await expect(page.getByText('plot.webp')).toBeVisible();

  await page.getByTestId('workflow-step-visuals').click();
  await page.getByTestId('defense-template-select').selectOption('midnight');
  await page.getByTestId('pipeline-primary-run-btn').click();
  await expect(page.getByTestId('workflow-step-visuals')).toHaveAttribute('data-status', 'done');
  await expect(page.getByTestId('workflow-figure-card')).toHaveCount(2);

  await page.getByTestId('workflow-step-export').click();
  await expect(page.getByTestId('export-formal-zip-btn')).toBeVisible();
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('export-formal-zip-btn').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('正式版-论文交付包.zip');
  const packed = unzipSync(await readFile((await download.path())!));
  const docx = unzipSync(packed['thesis-formal.docx']!);
  const pngs = Object.entries(docx).filter(([name]) => name.startsWith('word/media/') && name.endsWith('.png'));
  const pngSize = (bytes: Uint8Array) => {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { width: view.getUint32(16), height: view.getUint32(20) };
  };
  expect(pngs.map(([, bytes]) => pngSize(bytes))).toEqual(expect.arrayContaining([
    { width: 680, height: 360 },
    { width: 48, height: 24 },
  ]));
  const documentXml = strFromU8(docx['word/document.xml']!);
  const ratios = [...documentXml.matchAll(/cx="(\d+)" cy="(\d+)"/g)].map((match) => Number(match[1]) / Number(match[2]));
  expect(ratios.some((ratio) => Math.abs(ratio - 680 / 360) < 0.02)).toBe(true);
  expect(ratios.some((ratio) => Math.abs(ratio - 2) < 0.02)).toBe(true);

  const slides = unzipSync(packed['defense-slides.pptx']!);
  const chartNames = Object.keys(slides).filter((name) => /^ppt\/charts\/chart\d+\.xml$/.test(name));
  expect(chartNames.length).toBeGreaterThan(0);
  const chartXml = chartNames.map((name) => strFromU8(slides[name]!)).join('\n');
  expect(chartXml).toContain('64.2');
  expect(chartXml).toContain('28.5');
  expect(chartXml).toContain('EFF5FF');
  expect(chartXml).toContain('23304A');
  expect(chartXml).toContain('BCCCE4');
  const media = Object.keys(slides).filter((name) => name.startsWith('ppt/media/image'));
  expect(media.some((name) => name.endsWith('.png'))).toBe(true);
  expect(media.some((name) => name.endsWith('.webp'))).toBe(false);
  const slideXml = Object.entries(slides)
    .filter(([name]) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .map(([, bytes]) => strFromU8(bytes))
    .join('\n');
  expect(slideXml).toContain('<p:pic');
  expect(slideXml).toContain('<c:chart');
});
