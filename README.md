# 毕设文献助手 · Thesis Literature Assistant

**用你电脑里已经装好的 AI** —— 优先通过本地桥接调用你电脑里已登录的 **Codex / Antigravity / Grok CLI**，无需额外云端 API 密钥（也支持 Grok / DeepSeek / Kimi / OpenAI 兼容 API Key 作为备选）。纯前端静态 PWA，内置一键综述流水线、成果与文献证据匹配、多格式题录导入（RIS / EndNote / NoteExpress / RefWorks / DOI 列表）、零密钥真实论文演示，以及 Word / Markdown / GB/T 7714 / BibTeX / RIS / ZIP 导出。

**Use the AI already installed on your computer** — local-first thesis literature workflow powered by your signed-in **Codex, Antigravity, or Grok CLI** via local bridge with no extra cloud API key required (cloud API keys remain an optional fallback). Static installable PWA featuring a one-click review pipeline, results-to-evidence matching, reference imports, key-free real-paper demo mode, and DOCX / Markdown / GB/T 7714 / BibTeX / RIS / ZIP export.

- **在线演示 / Live Demo**：https://xujiejiang88-hub.github.io/thesis-lit-assistant-/
- **中文快速上手**：3 分钟跑通演示 / 本地桥接 / 知网题录导入 / 报错排查，详见 **[`docs/quickstart-zh.md`](docs/quickstart-zh.md)**。
- **零密钥体验**：打开页面后直接点击 **「体验演示（无需密钥）」**，即可使用 7 篇真实 OpenAlex 化工论文（CO2 电催化还原铜基催化剂）体验完整流程，全程不发起任何外部 AI 请求。
- **中文说明** 在下方优先呈现；[English documentation](#english) follows below.

---

## 界面预览 / Screenshots

> 注：仓库提供真实桌面端（浅色 Sand / 深色）与移动端截图；如需交互式体验，可直接访问上方在线演示并点击「体验演示（无需密钥）」（暂未附带大体积 GIF，以保持仓库轻量）。

### 桌面端：首页（浅色 Sand · 本地 AI 优先引导）

![桌面首页：本地 AI 引导、零密钥演示入口与化工课题检索](docs/screenshots/desktop-home.png)

### 桌面端：零密钥演示结果（浅色 Sand · 真实 OpenAlex 论文与综述提纲）

![桌面检索结果：CO2 电催化还原铜基催化剂真实论文卡片、展开摘要与防编造引用提纲](docs/screenshots/desktop-result-detail.png)

### 桌面端：深色主题（Dark · 一键切换 / 跟随系统）

![桌面深色主题：演示模式横幅、真实论文列表与 GB/T 7714 参考文献](docs/screenshots/desktop-demo-dark.png)

### 桌面端：阅读清单与设置面板

![桌面阅读清单：笔记、标签与 GB/T 7714 著录](docs/screenshots/desktop-reading-list.png)

![设置面板：密钥仅留在本地浏览器](docs/screenshots/desktop-settings.png)

### 移动端响应式视图（390px · 浅色 / 深色）

<p>
  <img src="docs/screenshots/mobile-home.png" alt="手机首页（浅色）" width="280" />
  <img src="docs/screenshots/mobile-results.png" alt="手机检索结果（深色）" width="280" />
</p>

---

## 中文说明

### 核心特性

1. **用你电脑里已经装好的 AI（本地桥接优先 + `/health` 实时状态 + 无缝云端回退）**
   - 首页直接展示本地桥接实时连接状态（`已连接` / `未连接`，调用桥接 `/health` 接口），设置面板将本地桥接置于首位推荐。本地桥接已连接时默认优先使用；如桥接中途不可用且配置了云端 API Key（Grok、DeepSeek、Kimi 等 OpenAI 兼容接口），将自动回退至云端继续执行且不丢失任何手动编辑。
2. **以人为本的深度干预：7 阶段一键综述流水线 + 持久化提示词 + 即时引导**
   - 输入课题即可按阶段自动运行或随时在任意阶段点击 **「本步后暂停」** / **「取消」** / **「编辑」** / **「重跑本步」** / **「通过并继续」**；页面显著提示「你始终可以编辑、暂停或重跑任一步」。
   - **脏编辑保护（Dirty-edit / `userOverride`）**：检索前修改查询词、筛选后增删或上移/下移重排文献、手动修改单篇总结或综述大纲/正文时，系统都会打上「已手动修改 · 已保护」标记，后续恢复或补跑不会静默覆盖你的改动。
   - **单篇 / 单节深度加工（证据门控）**：支持 **「重新生成」** 单篇总结、**「改写 / 重生成本节」**（只重写指定小节并保持其余章节不变），以及 **「加深这一篇」** / **「加深这一节」**（严格仅基于真实摘要与已合法获取的 OA 文本输出研究问题、方法、发现、局限性与课题关联，绝不编造新文献）。
   - **可编辑且自动持久化的提示词与运行中引导**：在「设置」中可自定义全局系统提示词、综述写作要求与各阶段独立提示词并一键「恢复默认」；在流水线顶部可直接通过 **「按这个要求继续：…」** 实时向当前/下一阶段传递要求，并以通俗中文实时显示模型正在做什么。
   - 支持上传实验数据表（CSV / XLSX）、文稿（DOCX / MD / TXT）或图表，在「我的成果」中整理关键发现并为每条讨论论断匹配经过摘要原文核对的文献证据。详见 [一键综述与我的成果指南 `docs/pipeline.md`](docs/pipeline.md)。
3. **零密钥演示模式（内置真实 OpenAlex 论文）**
   - 点击「体验演示（无需密钥）」即可载入「CO2 电催化还原 铜基催化剂」主题的 **7 篇真实 OpenAlex 论文**（含 *Chemical Reviews*、*Science*、*I&ECR*、*Nature Catalysis* 与中文期刊《清洁能源科学与技术》的真实 DOI 与摘要），以及明确标有「示例数据」的检索词、单篇总结与综述提纲。演示模式下不发送任何外部 AI 网络请求。
4. **多源开放学术检索、检后即时排序筛选、合规外链与题录导入**
   - 默认检索 **OpenAlex**（主）与 **Crossref**（辅），可选 **Semantic Scholar**，按 DOI 合并去重并还原 OpenAlex 摘要；检后支持按 **相关度 / 发表年份（新→旧 / 旧→新）/ 被引次数**（如实标注「被引次数」，绝不伪造「影响因子」/ JCR IF）以及开放获取、来源、关键词即时排序与筛选。
   - 卡片与流程中一等公民展示 **DOI、原文落地页、OA/Unpaywall 链接与合法 OA PDF 预览**，并清晰标示 `OpenAlex / Crossref / S2 / 导入` 来源徽章。
   - 提供 **「在谷歌学术中打开」** 与 **「在知网中打开」** 当前检索词快捷跳转（仅在新标签页打开检索页供你手动浏览与导出题录，**绝不自动登录、不抓取受限库、不绕过任何付费墙**）；支持导入 RIS / EndNote / NoteExpress / RefWorks / BibTeX 题录与批量 DOI 解析。
   - 单篇总结、深度笔记与综述仅基于真实题录和摘要，自动剥离无法对应到已选文献的 `[n]` 编号并标记越界 DOI 与「无文献支撑」段落。
5. **浅色（Sand）/ 深色 / 跟随系统三态切换、中英双语、可安装 PWA**
   - 顶部提供 **浅色 / 深色 / 系统** 三态切换与 **中文 / EN** 双语切换并自动持久化；支持作为桌面/手机 PWA 安装并缓存应用外壳离线启动（学术库与 AI 接口始终 `NetworkOnly`）。

### 快速开始

#### 方式 A：直接在线使用（推荐）

打开 https://xujiejiang88-hub.github.io/thesis-lit-assistant-/ ：
- 想先看效果：点 **「体验演示（无需密钥）」**。
- 已有本地桥接或云端 API Key：直接输入研究课题即可检索和生成提纲。
- 在 Chrome / Edge 地址栏右侧点击「安装」图标，可作为独立桌面应用使用。

#### 方式 B：本地开发运行

需要 **Node.js 20+**（推荐 Node 22）：

```bash
git clone https://github.com/xujiejiang88-hub/thesis-lit-assistant-.git
cd thesis-lit-assistant-
npm ci
npm run dev
```

访问 `http://localhost:5173/thesis-lit-assistant-/`（因 GitHub Pages 仓库路径固定，Vite `base` 为 `/thesis-lit-assistant-/`）。

运行全部检查与测试：

```bash
npm run lint
npm test
npm run build
npx playwright install chromium   # 首次运行 e2e 前安装浏览器
npm run e2e
```

如需联网实测 OpenAlex / Crossref / Semantic Scholar 接口：

```bash
LIVE_API=1 npx vitest run src/lib/live.test.ts
```

### 本地桥接 Local bridge (Codex / Antigravity CLI)

如果你电脑上已经安装并登录了 **Codex CLI**、**Antigravity CLI** 或 **Grok CLI**，可以通过本地桥接直接驱动本应用的检索词、单篇总结与综述提纲能力，无需额外云端 API Key：

- 详细安装与启动步骤请参见 **[本地桥接指南 `docs/bridge.md`](docs/bridge.md)**（该文档随桥接分支维护）。
- **前置条件**：
  1. 本地桥接服务必须正在你本机运行（默认仅监听 `127.0.0.1` 回环地址）；
  2. 你选用的本机 CLI（Codex / Antigravity / Grok）已经在本机完成登录认证。
- **隐私说明**：提示词与论文摘要只在你的浏览器与本机桥接进程之间传输，不会经过任何第三方中转服务器；**除你所调用的本地 CLI 工具自身发往其对应模型服务商的请求外**，数据留在你的电脑上。

### 使用云端 API Key（备选：Grok / DeepSeek / Kimi / OpenAI 兼容）

如果你在没有本地 CLI 的设备（如平板、实验室公用电脑）上使用，可在右上角 **「设置」** 填入你自己的 API Key：

1. **xAI Grok**：在 [xAI 控制台](https://console.x.ai/team/default/api-keys) 创建密钥，填入设置面板，默认模型为 `grok-4.7`（可在设置中按 xAI 文档改为其他模型编号）。
2. **DeepSeek / Kimi（Moonshot）/ 其他 OpenAI 兼容接口**：支持自定义 Base URL 与模型编号（随多提供商设置面板提供；均采用标准 `/v1/chat/completions` 接口）。注意浏览器直连需要目标服务商响应允许跨域的 CORS 头，否则建议使用上述本地桥接模式。
3. 默认仅将密钥保存在当前标签页内存中；勾选「在此浏览器记住密钥」后才会写入 `localStorage`，且可随时点击「清除密钥」彻底删除。

### 常见问题（FAQ）

**Q：不填任何 API Key 也不装本地桥接能用吗？**  
A：可以。**零密钥演示模式**完全离线可用；**OpenAlex / Crossref 实时检索、去重、阅读清单管理、GB/T 7714 与 BibTeX 导出**也全部无需 AI 密钥。只有「生成检索词」「AI 总结」「生成提纲」需要本地桥接或云端 API Key。

**Q：为什么找不到我在知网上看到的那篇中文核心期刊全文？**  
A：知网（CNKI）、万方、维普没有面向浏览器的免费开放检索接口。OpenAlex 能检索到部分中文期刊和带 DOI 的国内论文，但无法替代知网。建议把本工具生成的中文布尔检索式复制到知网检索，再对照整理。

**Q：为什么有些论文卡片显示「该记录没有摘要」？**  
A：部分出版商（尤其是闭源商业期刊）不向 OpenAlex / Crossref 开放摘要字段。此时程序会明确标出无摘要，不会让模型脑补实验数据。

**Q：可以离线打开吗？**  
A：可以。安装为 PWA 或访问过一次后，Service Worker 会缓存前端应用外壳，离线时可打开页面、体验演示模式并编辑/导出你的本地阅读清单；外部文献检索与 AI 请求始终走网络（`NetworkOnly`），不会返回过期缓存。

### 诚实局限（请务必阅读）

- **无法访问知网全文或付费墙 PDF**：本应用仅查询开放元数据接口（OpenAlex、Crossref、可选 Semantic Scholar）并链接作者/机构公开的开放获取（OA）地址，不能绕过高校图书馆付费墙或抓取知网全文。
- **AI 输出必须对照原文核验**：检索词、单篇总结和综述提纲均仅基于**题录与摘要**（看不到正文、图表和实验细节），模型仍可能出现理解偏差或遗漏。写进毕业论文前请逐条核对原文。
- **不保证论文通过查重、盲审或答辩**：本工具只是辅助文献调研与引用格式整理的效率工具，学术判断、文献评述与最终合规责任完全由作者本人承担。
- **免费开放接口配额限制**：OpenAlex 免费层按网络 IP 共享每日额度；Crossref 礼貌池约 3 req/s；Semantic Scholar 无密钥时易返回 `429`（故默认关闭）。
- **GB/T 7714 边角情况**：程序按 GB/T 7714-2015 自动格式化期刊 `[J]`、超过 3 位作者用「等 / et al.」、西文姓在前名缩写；但复姓、贵族姓、拼音化中文名及学位论文/标准/专利等特殊文献类型仍建议终稿前人工复核。

### 隐私声明

- **纯静态前端，无自建后端**：没有代持密钥或收集课题的服务器。
- **云端密钥只留浏览器**：勾选记住后单独存在 `localStorage`（`tla.apikey.v1`），与阅读清单隔离，绝不写入日志或导出的 JSON。
- **本地桥接隐私边界**：使用本地桥接时，提示词留在你本机与本地 CLI 工具本身（不包含除该本地工具自身上游请求外的任何额外上报）。
- **礼貌邮箱（mailto）**：仅作为查询参数发给 OpenAlex / Crossref，不发给任何 AI 服务商。

### 参与贡献与开源协议

- 贡献流程与代码规范请见 [CONTRIBUTING.md](CONTRIBUTING.md)
- 社区行为准则请见 [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)
- 安全策略与漏洞私密报告请见 [SECURITY.md](SECURITY.md)
- 版本变更日志请见 [CHANGELOG.md](CHANGELOG.md)
- 第三方许可与 CC BY-SA 署名声明请见 [NOTICE](NOTICE)
- 开源协议：**MIT License**，详见 [LICENSE](LICENSE)（内置 GB/T 7714-2015 CSL 样式文件遵循 **CC BY-SA 3.0**）。

---

## 借鉴与引用 / References & inspiration

> **声明 / Non-affiliation note**：以下开源项目均为本仓库的参考文献、上游依赖或架构/交互灵感来源，与本项目无隶属、合作或官方背书关系（References and inspiration only; no affiliation or endorsement is implied）。本仓库不抓取知网或绕过任何付费墙，也不包含任何 Grok/xAI 商标或品牌素材。

### 已集成或应用其设计模式的开源项目 / Implemented & pattern-applied references

| 项目 / Project | 仓库地址 / URL | 开源协议 / License | 使用方式 / How we used it |
| --- | --- | --- | --- |
| **citation-js** | https://github.com/citation-js/citation-js | MIT | **已实现 / Implemented**：通过 `@citation-js/core`、`plugin-csl`、`plugin-bibtex`、`plugin-ris` 驱动 GB/T 7714-2015 渲染及 BibTeX / RIS 导入导出。 |
| **zotero-chinese/styles** | https://github.com/zotero-chinese/styles | CC BY-SA 3.0 | **已参考并署名 / Referenced + attributed**：参考中文 GB/T 7714-2015 CSL 著录规则与中英混排约定；因 `citation-js` 运行标准 CSL 1.0 而非 CSL-M，实际运行时优先采用下方标准 CSL 1.0 文件，并在 `NOTICE` 与此处同时署名。 |
| **citation-style-language/styles**（[citationstyles.org](https://citationstyles.org/)） | https://github.com/citation-style-language/styles | CC BY-SA 3.0 | **已实现 / Implemented**：原样内置 `vendor/csl/china-national-standard-gb-t-7714-2015-numeric.csl`（作者：牛耕田 / Zeping Lee），保留完整 `<info>` 元数据与 CC BY-SA 3.0 声明。 |
| **PaperQA** | https://github.com/Future-House/paper-qa | Apache-2.0 | **已实现 / Implemented**：在 `review.ts`、`matcher.ts`、`resultsModel.ts`、`citations.ts` 与前端界面实现硬性引文证据门控（禁止编造文献、要求摘要逐字原文片段，无支持论断在 UI 标为「无文献支撑」）。 |
| **OpenScholar** | https://github.com/OpenSciLM/OpenScholar | Apache-2.0 | **已实现并引用 / Implemented & cited**：借鉴证据门控式回答与逐条/逐段引文核验思路，在提纲、综述与讨论卡片标注缺少有效 `[n]` 引用的内容。 |
| **STORM** | https://github.com/stanford-oval/storm | MIT | **已实现 / Implemented**：借鉴分阶段综述工作流（检索词 → 多库检索 → 筛选 → 总结 → 分节综述与引文核验 → 开放获取 → 导出），展示可视化阶段列表、进度条与取消/断点恢复。 |
| **GPT-Researcher** | https://github.com/assafelovic/gpt-researcher | Apache-2.0 | **已实现 / Implemented**：应用分阶段研究流水线、进度反馈与可暂停/可恢复的检查点交互模式。 |
| **local-deep-research** | https://github.com/LearningCircuit/local-deep-research | MIT | **已实现 / Implemented**：实现本地桥接优先（local-bridge-first）的首页引导、实时 `/health` 健康状态芯片与本地 CLI 优先配置体验。 |
| **LibreChat** | https://github.com/danny-avila/LibreChat | MIT | **引用并应用模式 / Cited & applied patterns**：借鉴多模型提供商切换、能力标签（本机/云端/视觉/OpenAI 兼容）与自定义端点设置体验。 |
| **AnythingLLM** | https://github.com/Mintplex-Labs/anything-llm | MIT | **引用并应用模式 / Cited & applied patterns**：借鉴本地优先（local-first）工作区设置排序、一键复制本地命令与隐私边界提示模式。 |
| **Unpaywall extension** | https://github.com/ourresearch/unpaywall-extension | MIT | **已实现 / Implemented**：通过 Unpaywall API 为论文卡片、流水线第 6 阶段与 BibTeX/RIS 导出补充合法开放获取（OA）PDF 与落地页链接。 |
| **pdf.js** | https://github.com/mozilla/pdf.js | Apache-2.0 | **已实现 / Implemented**：通过按需动态加载的 `pdfjs-dist` 提供可选浏览器内 PDF 预览弹窗，仅对合法 OA PDF 链接启用，遇到 CORS 限制时回退为新标签页直开。 |
| **Better BibTeX** | https://github.com/retorquere/zotero-better-bibtex | MIT | **已实现规则 / Implemented rules**：学习其稳定引用键生成规则（欧洲变音折叠、姓氏介词处理、停用词跳过、确定性重名后缀）与清洁导出字段规范（未打包或引入 Zotero 插件本身）。 |
| **OpenAlex tutorials** | https://github.com/ourresearch/openalex-api-tutorials | MIT | **已实现 / Implemented**：优化 `openalex.ts` 查询用法（字段投影 `select` 含 `best_oa_location`、礼貌池 `mailto`、批量管道分隔 DOI 过滤辅助方法与查询清洗）。 |
| **semanticscholar / s2-folks** | https://github.com/allenai/s2-folks | MIT | **已实现查询优化 / Implemented query improvements**：参考官方文档改进 `semanticscholar.ts` 的字段选择（含 `journal`/`publicationTypes`）、`minCitationCount`、`openAccessPdf` 过滤与 `Retry-After` 限流处理（未引入 Python 客户端）。 |
| **litellm** | https://github.com/BerriAI/litellm | MIT (core) | **已实现 / Implemented**：在 `providers.ts` 与 `llm.ts` 借鉴统一 OpenAI 兼容提供商路由表、`provider/model` 前缀规范化与不支持参数的自动回退（`drop_params` 思路）。 |
| **PaperSpine** | https://github.com/WUBING2023/PaperSpine | MIT | **已应用文档模式 / Applied docs patterns**：借鉴面向中文用户的清晰分路线快速上手指南与排错表格组织方式（见 [`docs/quickstart-zh.md`](docs/quickstart-zh.md)）。 |

### 仅思路参考（未复制任何代码）/ Ideas-only references (no code copied)

以下项目因协议限制或无开源许可证，**仅作为研究思路与领域背景参考，未复制其任何源代码**：

- **AutoSurveys / AutoSurvey**（无 LICENSE）— 仅参考自动学术综述分节与评估思路，未复制代码。
- **zotero/citeproc-js**（CPAL-1.0 / AGPL-3.0）— 仅作为 CSL 处理器背景参考，未在本仓库复制其代码。
- **khoj**（AGPL-3.0）— 仅参考本地个人知识/研究助手交互思路，未复制代码。
- **oobabooga**（`text-generation-webui`，AGPL-3.0）— 仅参考本地模型接入体验思路，未复制代码。
- **zepinglee/gbt7714-bibtex-style**（LPPL-1.3c）— 仅参考 GB/T 7714-2015 中文著录边角案例规范，未复制代码。

---

## English

### One-Line Pitch

**Use the AI already installed on your computer** (Codex, Antigravity, or Grok via local bridge—no extra cloud key needed when your local CLI is signed in; API keys remain an optional fallback) to search real open literature, draft citation-checked review outlines, and export GB/T 7714 / BibTeX in an installable static PWA.

- **Live Demo**: https://xujiejiang88-hub.github.io/thesis-lit-assistant-/
- Click **"Try Demo (No Key Needed)"** (or toggle `EN` in the top bar) to explore 7 real OpenAlex papers on *Electrocatalytic CO2 reduction on copper-based catalysts* with zero external AI calls.

### Key Features

1. **Local-AI First (Codex / Antigravity / Grok local bridge + `/health` status chip)**: Landing hero displays live bridge connection status (`Connected` / `Disconnected`) via `/health`, and Settings highlights the local bridge first so you can reuse your signed-in local CLI without an extra cloud API key (cloud API keys remain an optional fallback).
2. **One-Click Review Pipeline & My Results Evidence Matcher**: Run automatic or stage-by-stage bilingual search, screening, summaries, citation-verified review synthesis, Unpaywall OA lookups, and DOCX / Markdown / GB/T 7714 / BibTeX / RIS / ZIP exports. Upload CSV/XLSX/DOCX/MD/TXT or figures in **My Results** to match discussion claims against verified abstracts (see [`docs/pipeline.md`](docs/pipeline.md)).
3. **Key-Free Demo Mode**: Bundled snapshot of 7 real OpenAlex papers (real DOIs, authors, venues, citation counts, and abstracts) plus clearly labeled *"Sample Data"* keywords, summaries, and outline. Makes zero external AI network requests.
4. **Real Open Literature Search & Reference Imports**: Queries OpenAlex (primary), Crossref (secondary), and optional Semantic Scholar; supports RIS, EndNote, NoteExpress, RefWorks, and bulk DOI resolution into your local Reading List and projects.
5. **Bilingual UI, Light (Sand) / Dark / System Toggle & Offline-Shell PWA**: Persisted `zh` / `en` switch updating `<html lang>`, 3-way Light / Dark / System theme control, and Workbox app-shell caching with `NetworkOnly` policy for all external APIs.

### Quick Start

Requires **Node.js 20+** (Node 22 recommended):

```bash
git clone https://github.com/xujiejiang88-hub/thesis-lit-assistant-.git
cd thesis-lit-assistant-
npm ci
npm run dev
```

Open `http://localhost:5173/thesis-lit-assistant-/` (Vite `base` is `/thesis-lit-assistant-/`).

Run the full verification suite:

```bash
npm run lint
npm test
npm run build
npx playwright install chromium   # first time only
npm run e2e
```

### Local Bridge (Codex / Antigravity / Grok CLI)

See **[`docs/bridge.md`](docs/bridge.md)** for full setup instructions.

- **Requirements**: The local bridge service must be running on your machine, and the corresponding local CLI (Codex, Antigravity, or Grok) must already be signed in.
- **Privacy**: Local prompts stay on your machine except what the local CLI tool itself sends to its upstream provider. No intermediary relay server is operated by this project.

### Using a Cloud API Key (Fallback: Grok / DeepSeek / Kimi / OpenAI-compatible)

Open **Settings** in the top-right bar to paste an API key:
- **xAI Grok**: Create a key in the [xAI console](https://console.x.ai/team/default/api-keys) (default model `grok-4.7`, editable).
- **DeepSeek / Kimi / OpenAI-compatible endpoints**: Standard `/v1/chat/completions` format (browser direct calls require provider CORS headers; otherwise use the local bridge).
- Keys stay in memory unless you opt into browser `localStorage`, and can be cleared anytime.

### FAQ

- **Can I use the app without any AI key or local bridge?** Yes. Both the key-free demo mode and live OpenAlex/Crossref search, reading list, and GB/T 7714 / BibTeX exports work without any AI configuration.
- **Why are some Chinese papers or abstracts missing?** CNKI, Wanfang, and VIP do not offer free browser APIs, and many paywalled publishers withhold abstracts from OpenAlex/Crossref. Use the generated Boolean queries inside your university library portal for full Chinese coverage.
- **Does it work offline?** Once installed or visited, the PWA caches the app shell so demo mode and your local reading list remain accessible offline. All external API requests remain `NetworkOnly`.

### Honest Limitations

- **No CNKI full text or paywalled PDFs**: Only open metadata APIs and public OA links are accessed.
- **Always verify AI output against original papers**: Summaries and outlines only inspect metadata and abstracts and can contain mistakes.
- **No guarantee of thesis acceptance**: This tool assists research workflow and formatting only; scholarly judgment and academic integrity remain the author's responsibility.
- **Public API rate limits**: OpenAlex shares a free IP-level daily budget; Crossref polite pool is ~3 req/s; Semantic Scholar often returns `429` without a key (off by default).

### Privacy

- Pure static web app with no backend server.
- Cloud API keys stay strictly in your browser and are never written to logs or exported JSON.
- With the local bridge, prompts stay on your machine except what the local CLI tool itself sends.

### Project Layout

```text
src/demo/           Bundled real OpenAlex CO2 demo dataset + sample summaries/outline
src/i18n/           Typed zh/en dictionaries and React context
src/theme/          Light (Sand) / Dark theme manager (system default + toggle)
src/lib/            OpenAlex/Crossref/S2 search, dedupe, GB/T 7714, BibTeX, citation guard
src/components/     UI panels, dialogs, reading list, toggles, banners
e2e/                Deterministic Playwright Chromium end-to-end tests
docs/               Screenshots & repo metadata suggestions
.github/            CI workflow, GitHub Pages deploy, Issue & PR templates
```

### Contributing & License

- See [CONTRIBUTING.md](CONTRIBUTING.md), [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md), [SECURITY.md](SECURITY.md), [CHANGELOG.md](CHANGELOG.md), and [NOTICE](NOTICE) (third-party & CC BY-SA 3.0 CSL attributions).
- Chinese quick-start guide: [`docs/quickstart-zh.md`](docs/quickstart-zh.md); full open-source references & inspiration list: [借鉴与引用 / References & inspiration](#借鉴与引用--references--inspiration).
- Licensed under the **MIT License** — see [LICENSE](LICENSE) (vendored GB/T 7714-2015 CSL stylesheet is under **CC BY-SA 3.0**).
