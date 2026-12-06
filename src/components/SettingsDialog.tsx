import { useState } from 'react';
import { testConnection } from '../lib/llm';
import { PROVIDERS, type Backend, type LlmConfig, type Provider } from '../lib/providers';
import type { Settings } from '../lib/settings';
import { Button } from './Button';
import { Dialog } from './Dialog';
import { BridgeGuide, BridgePrivacy, BridgeSetup, BridgeStatus, type BridgeHealth } from './LocalAiIntro';

interface Props {
  settings: Settings;
  config: LlmConfig;
  bridge: BridgeHealth;
  onSettings: (patch: Partial<Settings>) => void;
  onApiKey: (value: string) => void;
  onClose: () => void;
}

export function SettingsDialog({ settings, config, bridge, onSettings, onApiKey, onClose }: Props) {
  const [visible, setVisible] = useState(false);
  const [testing, setTesting] = useState(false);
  const [notice, setNotice] = useState('');
  const { provider, apiKey } = config;
  const local = provider === 'bridge';
  const canEditUrl = local || provider === 'custom';

  function updateBackend(patch: Partial<Backend>) {
    setNotice('');
    onSettings({ backends: { ...settings.backends, [provider]: { ...settings.backends[provider], ...patch } } });
  }

  async function check() {
    setTesting(true);
    setNotice('');
    try {
      await testConnection(config);
      setNotice(local ? '桥接服务和令牌验证成功。' : '模型连接成功。');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '连接失败。');
    } finally {
      setTesting(false);
    }
  }

  return (
    <Dialog title="设置" onClose={onClose}>
      <fieldset disabled={testing} className="bare-fields">
        <label className="field">AI 后端
          <select className={local ? 'recommended-backend' : undefined} value={provider} onChange={(event) => {
            setNotice('');
            setVisible(false);
            onSettings({ provider: event.target.value as Provider });
          }}>
            {Object.entries(PROVIDERS).map(([id, item]) => <option key={id} value={id}>{item.label}</option>)}
          </select>
        </label>
        {local && <div className="bridge-box">
          <div className="bridge-head"><strong>本地桥接</strong><BridgeStatus connected={bridge.connected} /></div>
          <BridgeSetup />
          <BridgePrivacy />
          <p className="help"><BridgeGuide /></p>
        </div>}
        {canEditUrl ? <label className="field">接口地址
          <input value={config.baseUrl} placeholder={local ? 'http://127.0.0.1:8765/v1' : 'https://你的接口域名/v1'}
            onChange={(event) => updateBackend({ baseUrl: event.target.value })} spellCheck={false} />
        </label> : <p className="help">{PROVIDERS[provider].baseUrl}</p>}
        {!local && <label className="field">模型编号
          <input value={config.model} placeholder={PROVIDERS[provider].model}
            onChange={(event) => updateBackend({ model: event.target.value })} spellCheck={false} />
        </label>}
        <label className="field">{local ? '启动时打印的桥接令牌' : '当前后端的 API 密钥'}
          <input type={visible ? 'text' : 'password'} autoComplete="off" autoCapitalize="off" spellCheck={false}
            value={apiKey} onChange={(event) => { setNotice(''); onApiKey(event.target.value); }} />
        </label>
        <p className="help">{local
          ? '启用记住后，浏览器会按地址保存令牌。重启桥接后需要填写新令牌。'
          : '密钥只随所选接口的请求发送。启用记住后，浏览器会按后端和地址保存密钥。'}</p>
        <div className="actions">
          <label className="check"><input type="checkbox" checked={visible}
            onChange={(event) => setVisible(event.target.checked)} />显示{local ? '令牌' : '密钥'}</label>
          <label className="check"><input type="checkbox" checked={settings.rememberKey}
            onChange={(event) => onSettings({ rememberKey: event.target.checked })} />在此浏览器记住{local ? '令牌' : '密钥'}</label>
          <Button onClick={() => onApiKey('')} disabled={!apiKey}>清除当前{local ? '令牌' : '密钥'}</Button>
          <Button onClick={local ? bridge.test : () => void check()} disabled={!apiKey.trim() || (local && bridge.testing)}>
            {testing || (local && bridge.testing) ? '测试中…' : '测试连接'}
          </Button>
        </div>
        {local && bridge.notice && <p className="help" role="status">{bridge.notice}</p>}
        {!local && <label className="check"><input type="checkbox" checked={config.vision}
          onChange={(event) => updateBackend({ vision: event.target.checked })} />当前模型支持图片输入</label>}
        <label className="field">联系邮箱
          <input type="email" autoComplete="email" value={settings.mailto}
            onChange={(event) => onSettings({ mailto: event.target.value })} />
        </label>
        <p className="help">邮箱用于 OpenAlex、Crossref 和 Unpaywall。未填写时跳过 Unpaywall 查询。</p>
      </fieldset>
      {notice && <p className="callout" role="status">{notice}</p>}
    </Dialog>
  );
}
