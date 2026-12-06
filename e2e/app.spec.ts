import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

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

test('loads app with local-AI hero copy and toggles light/dark theme', async ({ page }) => {
  await page.goto('');

  await expect(page).toHaveTitle('毕设文献助手');
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
  await expect(page.getByRole('heading', { level: 1, name: '毕设文献助手' })).toBeVisible();
  await expect(page.getByText('用你电脑里已经装好的 AI 写文献综述')).toBeVisible();

  const toggle = page.getByTestId('theme-toggle');
  const initialTheme = await page.locator('html').getAttribute('data-theme');
  await toggle.click();
  const nextTheme = initialTheme === 'dark' ? 'light' : 'dark';
  await expect(page.locator('html')).toHaveAttribute('data-theme', nextTheme);

  // Persists across reload.
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', nextTheme);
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
  expect(content).toContain('[J]');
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
  await page.getByTestId('try-demo-btn').click();
  await expect(page.getByTestId('paper-card').first()).toBeVisible();

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
