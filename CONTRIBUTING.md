# 贡献指南 / Contributing Guide

感谢你有兴趣为「毕设文献助手」（Thesis Literature Assistant）做贡献！本项目旨在帮助中文高校本科生与研究生更顺手、透明、合规地完成文献调研与综述梳理。

---

## 中文指南

### 你可以贡献什么

- **问题反馈**：检索解析异常、GB/T 7714 著录边角格式问题、移动端布局或无障碍体验缺陷。
- **功能改进**：新的开放文献数据源适配、引用格式改进、本地桥接兼容、界面与多语言润色。
- **文档与测试**：补充使用说明、FAQ、单元测试（Vitest）或端到端测试（Playwright）。

### 本地开发流程

需要 Node.js 20+（推荐 Node 22）。

```bash
git clone https://github.com/xujiejiang88-hub/thesis-lit-assistant-.git
cd thesis-lit-assistant-
npm ci
npm run dev
```

打开 `http://localhost:5173/thesis-lit-assistant-/` 即可预览。

### 提交前检查

请确保以下所有命令在本地通过：

```bash
npm run lint
npm test
npm run build
npm run e2e
```

首次运行 `npm run e2e` 前，请先安装 Playwright Chromium：

```bash
npx playwright install chromium
```

### 规范与原则

1. **绝不提交密钥**：不要在代码、测试快照、截图或提交信息中包含任何 API Key 或个人隐私信息。
2. **禁止编造文献**：所有演示数据和测试用例中的文献元数据必须来自真实开放学术库（如 OpenAlex / Crossref），不要凭空生成虚假 DOI 或论文标题。
3. **保持纯前端与隐私边界**：云端密钥只能保存在用户本地浏览器；本地桥接相关代码不得绕过用户的本机权限。
4. **中文优先并兼顾英文**：新增用户可见文案请同步添加到 `src/i18n/zh.ts` 与 `src/i18n/en.ts`（单元测试会校验双语键一致）。
5. **清晰的小步提交**：一个 PR 聚焦一个问题或特性，附上变更说明与测试结果；涉及 UI 改动时请附上浅色与深色模式截图。

---

## English Guide

Thank you for your interest in contributing to **Thesis Literature Assistant**!

### Local Setup

Requires Node.js 20+ (Node 22 recommended):

```bash
git clone https://github.com/xujiejiang88-hub/thesis-lit-assistant-.git
cd thesis-lit-assistant-
npm ci
npm run dev
```

Visit `http://localhost:5173/thesis-lit-assistant-/`.

### Verification Before Opening a PR

```bash
npm run lint
npm test
npm run build
npx playwright install chromium # first time only
npm run e2e
```

### Contribution Standards

1. **No secrets**: Never commit API keys, tokens, or personal credentials.
2. **Real metadata only**: Demo fixtures must use real bibliographic metadata from open indexes (OpenAlex / Crossref) rather than fabricated titles or DOIs.
3. **Bilingual i18n**: Add any new UI strings to both `src/i18n/zh.ts` and `src/i18n/en.ts`.
4. **Accessibility & theming**: Ensure keyboard navigability, WCAG AA contrast in both Light (Sand) and Dark themes, and clean mobile layout.
5. **Focused PRs**: Keep changes cohesive and describe how you verified them in the PR template.

## 行为准则 / Code of Conduct

所有参与者须遵守 [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)。
