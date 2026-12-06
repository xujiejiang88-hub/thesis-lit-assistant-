import type { useBridgeHealth } from '../hooks/useBridgeHealth';
import bridgeGuide from '../../docs/bridge.md?url&no-inline';
import { Button } from './Button';

export type BridgeHealth = ReturnType<typeof useBridgeHealth>;

export function BridgeStatus({ connected }: { connected: boolean }) {
  return <span className="bridge-status" data-connected={connected} role="status">
    {connected ? '已连接' : '未连接'}
  </span>;
}

export function BridgeSetup({ onSettings }: { onSettings?: () => void }) {
  return <ol className="bridge-steps">
    <li>安装并登录本机的 CLI。</li>
    <li>在仓库终端运行 <code>npm run bridge -- --engine codex</code>。</li>
    <li>将终端打印的地址和令牌填入{onSettings
      ? <button type="button" className="link-button" onClick={onSettings}>桥接设置</button>
      : '桥接设置'}，再测试连接。</li>
  </ol>;
}

export function BridgeGuide() {
  return <a href={bridgeGuide} target="_blank" rel="noreferrer">桥接文档（bridge.md）</a>;
}

export function BridgePrivacy() {
  return <p className="help">选择本地 AI 时，提示词留在本机（除非本地工具自身再外发）。</p>;
}

interface Props {
  health: BridgeHealth;
  onSettings: () => void;
  onCloudSettings: () => void;
}

export function LocalAiIntro({ health, onSettings, onCloudSettings }: Props) {
  return <section className="local-ai" aria-labelledby="local-ai-title">
    <div className="local-intro">
      <h2 id="local-ai-title">用你电脑里已经装好的 AI</h2>
      <p className="local-engines">Codex CLI / Antigravity CLI / Grok</p>
      <p>通过本地桥接使用已登录的 CLI，无需额外云端密钥。Grok 通过自定义 CLI 或包装器接入。</p>
      <BridgePrivacy />
      <div className="local-actions">
        <Button variant="primary" onClick={onSettings}>设置本地 AI</Button>
        <button type="button" className="link-button" onClick={onCloudSettings}>改用 API 密钥</button>
      </div>
    </div>
    <div className="bridge-box">
      <div className="bridge-head">
        <h3>本地桥接</h3>
        <BridgeStatus connected={health.connected} />
      </div>
      <BridgeSetup onSettings={onSettings} />
      <div className="local-actions">
        <Button onClick={health.hasToken ? health.test : onSettings} disabled={health.testing}>
          {health.testing ? '测试中…' : '测试连接'}
        </Button>
        <BridgeGuide />
      </div>
      {health.notice && <p className="help" role="status">{health.notice}</p>}
    </div>
  </section>;
}
