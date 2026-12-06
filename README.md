# 毕设文献助手

# Thesis Literature Assistant

给化工专业本科毕业设计用的文献工作台。用电脑里已登录的 Codex CLI、Antigravity CLI，或通过自定义程序连接 Grok，无需为文献助手额外配置云端密钥。也可用自己的 API 密钥。网页支持开放文献检索、一键综述、成果写作和引用导出。[本地桥接指南](docs/bridge.md)

A static research desk for a chemical-engineering undergraduate thesis. Generate with your signed-in Codex or Antigravity CLI, or connect Grok through a custom executable. Your own API key is a fallback. Search open literature, draft reviews and results, and export references. [Local bridge guide (Chinese)](docs/bridge.md)

在线演示（需要仓库所有者在 GitHub Pages 里把 Source 设为 GitHub Actions 之后才会打开）：

Live demo (it stays blank until the repository owner sets GitHub Pages → Source to GitHub Actions):

https://xujiejiang88-hub.github.io/thesis-lit-assistant-/

## 界面 / Screenshots

桌面，课题与检索条件：

![桌面首页：课题输入、化工示例和检索条件](docs/screenshots/desktop-home.png)

桌面，OpenAlex 与 Crossref 的真实检索结果，右侧是提纲和导出：

![桌面检索结果：中文论文卡片、摘要和 GB/T 7714 导出](docs/screenshots/desktop-result-detail.png)

桌面，阅读清单里的 GB/T 7714 著录（作者已分开，期刊用中文刊名）：

![桌面阅读清单：笔记、标签和 GB/T 7714](docs/screenshots/desktop-reading-list.png)

桌面，旧版 API 密钥设置：

![设置面板：xAI 密钥、模型编号和 mailto](docs/screenshots/desktop-settings.png)

手机首页与检索结果：

![手机首页](docs/screenshots/mobile-home.png)

![手机检索结果：胺吸收捕集 CO2 的论文](docs/screenshots/mobile-results.png)

## 中文说明

### 它是什么

面向化工 27 届本科毕设的文献助手。课题示例默认是化工方向，例如锂离子电池正极材料改性和胺吸收捕集 CO2。界面全部是简体中文。

### 功能

1. 中文或英文课题。点示例即可填入。
2. Grok 检索词。调用 xAI 的 OpenAI 兼容接口 `POST https://api.x.ai/v1/chat/completions`，给出中英文关键词和布尔检索式。模型编号可以在设置里改，默认是 `grok-4.7`（xAI 模型文档在 2026-11-26 列出的旗舰模型）。
3. 真实文献检索。OpenAlex 为主，Crossref 为辅，Semantic Scholar 可选。可按年份、最少被引、是否开放获取筛选，并按相关度、被引或年份排序。按 DOI 合并去重。展示题名、作者、年份、来源、被引、DOI、摘要和开放获取链接。OpenAlex 的 `abstract_inverted_index` 会在浏览器里还原成摘要。
4. 单篇中文总结。只根据返回的题录和摘要生成研究问题、方法、发现和与课题的关系。没有摘要时会明确标明，不能当成研究发现。
5. 文献综述提纲。只允许引用你选中的、确实检索到的文献。程序会检查模型输出，删掉对不上编号的 `[n]`，并忽略模型自己编的参考文献表。文末的文献表由程序按真实记录生成。
6. 阅读清单。保存在 localStorage，可写笔记和标签，可删除，可导入导出 JSON。
7. 参考文献。GB/T 7714-2015（期刊用 `[J]`，超过 3 位作者用“等”或 `et al.`，西文姓名姓在前、名用首字母且不加缩写点）和 BibTeX。可以复制，也可以下载 `.txt` / `.bib`。

### 本地运行

需要 Node.js 20 或更新版本。

```bash
npm install
npm run dev
npm test
npm run lint
npm run build
```

开发地址是 http://localhost:5173/thesis-lit-assistant-/ 。`base` 固定为 `/thesis-lit-assistant-/`，所以本地也带这个前缀。

`npm test` 不访问网络。要再打一次 OpenAlex、Crossref 和 Semantic Scholar，可以运行：

```bash
LIVE_API=1 npx vitest run src/lib/live.test.ts
```

### 如何获取 xAI API 密钥

1. 打开 [xAI 控制台](https://console.x.ai/team/default/api-keys) 并登录。
2. 创建一支 API key。
3. 在本应用右上角「设置」里粘贴。默认不写入磁盘；勾选「在此浏览器记住密钥」后才存进 localStorage。随时可以清除。

接口说明见 [xAI 文档](https://docs.x.ai/developers/models)。Chat Completions 仍可使用，文档也把它标成 Responses API 的前身。本应用按设计调用 `/v1/chat/completions`。

### 部署到 GitHub Pages

仓库里的 `.github/workflows/pages.yml` 会在推送到 `main` 时先跑 lint、测试和构建，再部署 `dist/`。

所有者需要做一次：

1. 打开仓库 Settings → Pages。
2. Build and deployment → Source 选 **GitHub Actions**。
3. 把 `main` 上的这次改动合并进去，或在 Actions 里手动重跑 “Deploy GitHub Pages”。

Vite 的 `base` 已设为 `/thesis-lit-assistant-/`（仓库名末尾有连字符）。演示地址是 https://xujiejiang88-hub.github.io/thesis-lit-assistant-/ 。

### 隐私

- xAI 密钥只存在这台浏览器。勾选记住后放在 `localStorage` 的 `tla.apikey.v1`，和阅读清单分开存放。
- 密钥只出现在发往 `https://api.x.ai/v1/chat/completions` 的 `Authorization` 头里。代码会拒绝把密钥发到其他来源，也不会把它写进日志、阅读清单或导出的 JSON。
- 联系邮箱（mailto）存在本地设置里，只作为查询参数发给 OpenAlex 和 Crossref，不发给 xAI。
- 课题、题录和摘要只有在你点击「生成检索词」「Grok 总结」或「生成提纲」时才会发给 api.x.ai。
- 2026-12-06 实测：对 `https://api.x.ai/v1/chat/completions` 的预检和未带密钥的 POST 都返回 `Access-Control-Allow-Origin: *`。因此静态网页可以直接调用，不需要代持密钥的服务器。如果以后这个头消失，相关按钮会显示错误，应用不会改道到自建后端。

### 局限

- OpenAlex 在 2026-12 的免费层按网络 IP 共享每天约 0.10 美元额度，`mailto` 不会提高这个额度。额度用完时检索会失败，提示写在页面上。
- Crossref 对礼貌请求大约每秒 3 次。Semantic Scholar 不带 key 时经常返回 429，所以默认关闭；失败不会丢掉另外两个库的结果。
- Grok 的检索词、总结和提纲都会错。写进论文之前对照原文。
- 总结和提纲只看得到题录和摘要，看不到全文。
- 知网、万方、维普没有免费的浏览器接口，中文期刊覆盖不完整。OpenAlex 能查到一部分中文论文，但不是知网的替代。
- 西文作者按 “名 姓” 拆成 GB/T 7714 的姓氏大写加首字母。复姓、贵族姓和已经是拼音的中文名不一定拆得完美。

## English

### What it is

A literature desk for a chemical-engineering bachelor's thesis (class of 2027). The sample topics are chemical-engineering subjects, such as cathode modification for lithium-ion batteries and CO2 capture by amine absorption. The interface itself is Simplified Chinese.

### Features

1. A topic in Chinese or English, with example chips.
2. Grok keyword suggestions through the OpenAI-compatible endpoint `POST https://api.x.ai/v1/chat/completions`: Chinese and English keywords plus Boolean query strings. The model id is editable. The default is `grok-4.7`, the flagship listed in the xAI model docs as of 26 November 2026.
3. Live search. OpenAlex is primary, Crossref is secondary, and Semantic Scholar is optional. Filter by year, minimum citations, and open access; sort by relevance, citations, or year. Records are merged and de-duplicated by DOI. Each card shows title, authors, year, venue, citations, a DOI link, the abstract (OpenAlex `abstract_inverted_index` rebuilt in the browser), and an open-access link when one exists.
4. A per-paper summary in Chinese, covering the research question, method, findings, and relevance to the topic. It is generated only from the metadata and abstract that the search returned. If there is no abstract, the card says so and does not present the text as a finding.
5. A short literature-review outline. The prompt tells the model to cite only the papers that were actually selected. The client then strips any `[n]` that does not map onto that list and discards any bibliography the model invents. The numbered reference list under the outline is rendered from the real records.
6. A reading list in `localStorage`, with notes, tags, remove, and JSON import/export.
7. References in GB/T 7714-2015 (`[J]` for journals, “等” or `et al.` after three authors, Western names as surname capitals plus initials with the abbreviation dots omitted) and BibTeX. Copy or download `.txt` / `.bib`.

### Local setup

Node.js 20 or newer.

```bash
npm install
npm run dev
npm test
npm run lint
npm run build
```

Open http://localhost:5173/thesis-lit-assistant-/ . The Vite `base` is `/thesis-lit-assistant-/`, so the dev server uses that prefix too.

`npm test` stays offline. To hit OpenAlex, Crossref, and Semantic Scholar again:

```bash
LIVE_API=1 npx vitest run src/lib/live.test.ts
```

### Getting an xAI API key

1. Sign in at the [xAI console](https://console.x.ai/team/default/api-keys).
2. Create an API key.
3. Paste it into Settings in this app. It is kept in memory unless you check “remember in this browser”, which stores it in `localStorage`. Clear it whenever you want.

Model notes: [xAI models](https://docs.x.ai/developers/models). Chat Completions still works and is documented as the predecessor of the Responses API. This app calls `/v1/chat/completions` on purpose.

### Deploying to GitHub Pages

`.github/workflows/pages.yml` lints, tests, builds, and deploys `dist/` on every push to `main`.

The owner does this once:

1. Open Settings → Pages.
2. Under Build and deployment, set Source to **GitHub Actions**.
3. Merge this branch into `main`, or re-run the “Deploy GitHub Pages” workflow.

The Vite base is `/thesis-lit-assistant-/` because the repository name ends with a hyphen. The demo URL is https://xujiejiang88-hub.github.io/thesis-lit-assistant-/ .

### Privacy

- The xAI key stays in the browser. If you opt in, it is stored separately from the reading list, under `tla.apikey.v1`.
- It is sent only as the `Authorization` bearer to `https://api.x.ai/v1/chat/completions`. The client refuses any other origin, and the key is not written to logs, the reading list, or exported JSON.
- The optional mailto address is stored locally and sent only as a query parameter to OpenAlex and Crossref.
- The topic, metadata, and abstracts are sent to api.x.ai only when you click a Grok button.
- Checked on 6 December 2026: both the CORS preflight and an unauthenticated POST to `https://api.x.ai/v1/chat/completions` return `Access-Control-Allow-Origin: *`. A static page can call the API directly. There is no proxy. If that header disappears later, the Grok buttons show an error instead of forwarding the key through a server.

### Limitations

- As of December 2026, OpenAlex's free tier shares about $0.10 per day across a network IP. The `mailto` parameter does not raise that budget. When it is exhausted, search fails with a message on the page.
- Crossref's polite pool is about three requests per second. Semantic Scholar often returns 429 without an API key, so it is off by default. A failure there does not drop the OpenAlex and Crossref results.
- Grok keywords, summaries, and outlines can be wrong. Check them against the papers before they go into a thesis.
- Summaries and outlines only see metadata and abstracts, not the full text.
- CNKI, Wanfang, and VIP have no free browser API, so Chinese-language journal coverage is incomplete. OpenAlex has some Chinese papers; it is not a substitute for CNKI.
- Western author names are split as given-name plus family-name. Compound surnames, particles, and romanized Chinese names are not always perfect.

## Project layout

```
src/lib/            search, Grok client, GB/T 7714, BibTeX, de-duplication
src/components/     Chinese UI
src/lib/*.test.ts   Vitest: GB/T 7714, BibTeX, abstracts, DOI de-duplication
.github/workflows/  GitHub Pages
docs/screenshots/   desktop and mobile screenshots
```

## License

MIT. See [LICENSE](LICENSE).
