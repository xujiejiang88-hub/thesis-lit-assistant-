# Security Policy / 安全策略

## Supported Versions / 支持版本

本项目采用持续发布模式，默认仅对 `main` 分支的最新版本提供安全修复。

Only the latest version on the `main` branch receives security updates.

## Security & Privacy Model / 安全与隐私边界

- **纯静态前端（Static Web App）**：在线版没有自建后端，不托管、不中转、不记录你的 API 密钥。
- **云端密钥（Cloud API Keys）**：仅保存在你当前浏览器的内存或（经你明确勾选后的）`localStorage` 中，不会写入导出的阅读清单 JSON 或控制台日志。
- **本地桥接（Local Bridge）**：使用本地桥接（Codex / Antigravity / Grok CLI）时，服务仅应监听本机回环地址（如 `127.0.0.1`），不要将其直接暴露到公网。提示词留在你本机，除对应本地 CLI 工具自身发往其服务商的请求外，本应用不会额外转发。
- **链接与渲染安全**：文献外部链接（如开放获取 URL）经协议白名单校验（仅允许 `http:` / `https:`），避免 `javascript:` 等危险协议注入。

## Reporting a Vulnerability / 漏洞报告

如果你发现了潜在的安全隐患（例如 XSS、密钥意外泄漏、本地桥接越权或依赖供应链漏洞），**请勿在公开 Issue 中直接贴出利用细节**。

请通过 GitHub 仓库的 **Security → Advisories → Report a vulnerability**（私密漏洞报告）提交，或在无法使用时直接联系仓库维护者。请尽量提供：

1. 问题类型与影响范围（如浏览器版本、部署路径或桥接模式）
2. 最小复现步骤
3. 可选的修复建议

我们会在确认问题后尽快评估、修复并同步致谢（如你同意公开署名）。
