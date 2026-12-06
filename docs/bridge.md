# 本地 AI 桥接

使用 Node.js 20 或以上版本。先安装并登录相应的 CLI，再从仓库运行：

```sh
npm run bridge -- --engine codex
npm run bridge -- --engine agy
npx --yes --package=./bridge thesis-lit-bridge --engine codex
```

网页打开「设置 → 本地桥接」，填写终端打印的地址和令牌，点击「测试连接」。测试检查桥接服务和令牌。首次生成实际内容时才会调用 CLI。浏览器可能询问本地网络访问权限，需允许该页面访问本机。页面无法连接时，可以在本机运行 Vite 并打开 `http://localhost:5173/thesis-lit-assistant-/`。

按需用 `--port` 改端口，`--origin https://example.org` 可重复使用并替换整套默认允许列表。默认允许 `http://localhost:5173`、`http://127.0.0.1:5173`、`http://localhost:4173` 和 `https://xujiejiang88-hub.github.io`。URL 保持与终端打印值一致。Antigravity CLI 需支持 [NDJSON 标准输入](https://antigravity.google/docs/cli/headless/)。

可通过 `--engine custom --cmd <可执行文件> --arg=参数` 接入 Grok CLI 或其他程序。给每个固定参数单独写一个 `--arg`。自定义程序或包装器从 stdin 读取 UTF-8 提示词，将完整答案写到 stdout。以参数数组直接启动程序。Windows 支持 EXE、Node 入口和标准 npm CMD 包装器。其他批处理包装器请改用真实可执行文件。

## SECURITY

- 服务绑定 `127.0.0.1`，并检查 HTTP Host。网页请求必须来自明确允许的 Origin。浏览器预检不带凭据，实际的健康检查和生成请求均要求 Bearer 令牌。
- 每次启动生成新的 256 位令牌。令牌只填进自己的浏览器设置。请勿共享启动终端截图、开放端口、建立隧道或把服务放到反向代理后。
- 每次调用使用空的临时工作目录。Codex 使用只读沙箱、不批准模式和临时会话，跳过用户配置。Antigravity 使用 plan 模式和会话级拒绝规则来禁用文件、终端、网页与 MCP 操作。Codex 的只读沙箱仍允许读取其权限范围内的文件。CLI 进程仍可读取自己的登录配置和继承的环境。自定义程序的文件和网络访问权限由其自身及操作系统决定。
- 提示词包含当前任务所用的课题、题录或上传内容，并交给所选 CLI 及其配置的模型服务。仅在可信页面使用桥接，使用权限受限的 CLI 配置。桥接收文字，图片可填人工说明。
- 默认每次调用最多 175 秒，请求体上限 512 KB。中止请求会终止桥接启动的 CLI。已由某些 CLI 单独启动的后台进程由该 CLI 管理。终端按 Ctrl+C 停止桥接，再在网页设置里清除令牌。
