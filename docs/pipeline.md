# 一键综述与我的成果

在「设置」选择 AI 后端并填写密钥，或配置[本地桥接](bridge.md)。在线接口需要允许页面的跨域请求。 实测 DeepSeek 与 Kimi 的预检允许 GitHub Pages 来源的 Authorization 请求头。xAI 的预检只返回通配符，浏览器可按 [Fetch 跨域规则](https://fetch.spec.whatwg.org/#cors-non-wildcard-request-header-name) 拦截带 Authorization 的请求。如遇到该错误，可选择 DeepSeek、Kimi 或本地桥接。联系邮箱用于 OpenAlex、Crossref 和 Unpaywall，留空时只跳过 Unpaywall。密钥按后端与地址保存在本机浏览器，默认只保留到当前页面关闭。

1. 在「一键综述」输入课题，选择自动运行或每阶段暂停。自动检索使用中英文查询，各查询取 OpenAlex、Crossref 和可选 Semantic Scholar 的前十条结果。也可先建立项目再导入题录。
2. 暂停时可以编辑实际查询、剔除候选、改动筛选理由、在排名结果中勾选最多 20 篇、修改摘要总结或综述正文。改动检索和纳入条件后，依赖这些条件的阶段需要重新运行。已完成的阶段和批次保存在当前浏览器的 IndexedDB，可从历史项目恢复。
3. 综述使用纳入文献的连续编号。打开参考文献可核对编号来源。正文编辑器会提示未知编号和 DOI，导出时移除无法对应的引文。可单独下载 Markdown、Word、GB/T 7714-2015、BibTeX、RIS 和阅读清单 JSON，也可下载 ZIP。Unpaywall 找到的 PDF 以链接显示，并随题录保存。
4. 在「我的成果」添加表格、图片、DOCX、Markdown 或文字。无视觉输入能力时为每张图填写说明。表格预览范围会在截取时提示，长表可分表上传。讨论给每条提取的论断附上已核对的摘要片段。文献不足时按论断补检，缺少支持时标为「无文献支撑/unsupported」。引用编号跟随项目导出，新增匹配文献追加到综述参考文献之后。

「阅读清单 → 导入文献」支持 RIS、EndNote Tagged/XML、NoteExpress 字段、RefWorks 和部分带标签的 CNKI 纯文本，也支持从 Crossref 逐个解析粘贴或上传的 DOI。优先在知网选择 EndNote、NoteExpress 或 RefWorks 题录导出。二进制数据库文件和只有排版引文的复制文本不适用。导入后可查看失败明细。

排序、总结和讨论匹配依据题录与可用摘要。写入论文前，请对照原文确认摘要片段确实支持具体论断，并核对数据、样本和研究条件。
