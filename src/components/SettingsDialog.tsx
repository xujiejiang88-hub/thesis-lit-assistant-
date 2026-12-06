import { useState } from 'react';
import { MODEL_SUGGESTIONS } from '../lib/grok';
import type { Settings } from '../lib/settings';
import { Button } from './Button';
import { Dialog } from './Dialog';

interface SettingsDialogProps {
  settings: Settings;
  apiKey: string;
  onSettings: (patch: Partial<Settings>) => void;
  onApiKey: (value: string) => void;
  onClearKey: () => void;
  onClose: () => void;
}

export function SettingsDialog({ settings, apiKey, onSettings, onApiKey, onClearKey, onClose }: SettingsDialogProps) {
  const [visible, setVisible] = useState(false);
  return (
    <Dialog title="设置" onClose={onClose}>
      <div className="field">
        <label htmlFor="api-key">xAI API 密钥</label>
        <input
          id="api-key"
          type={visible ? 'text' : 'password'}
          value={apiKey}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          placeholder="粘贴你自己的密钥"
          onChange={(event) => onApiKey(event.target.value)}
        />
        <p className="help">
          密钥只留在这台浏览器里。勾选记住后写入 localStorage；请求只发往 https://api.x.ai/v1/chat/completions，不会写进日志、阅读清单或导出文件。
        </p>
      </div>
      <div className="actions">
        <label className="check">
          <input type="checkbox" checked={visible} onChange={(event) => setVisible(event.target.checked)} />
          显示密钥
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={settings.rememberKey}
            onChange={(event) => onSettings({ rememberKey: event.target.checked })}
          />
          在此浏览器记住密钥
        </label>
        <Button variant="danger" onClick={onClearKey} disabled={!apiKey}>
          清除密钥
        </Button>
      </div>
      <div className="field">
        <label htmlFor="model-id">模型编号</label>
        <input
          id="model-id"
          list="model-suggestions"
          value={settings.model}
          spellCheck={false}
          autoCapitalize="off"
          onChange={(event) => onSettings({ model: event.target.value })}
        />
        <datalist id="model-suggestions">
          {MODEL_SUGGESTIONS.map((model) => (
            <option key={model} value={model} />
          ))}
        </datalist>
        <p className="help">
          默认 grok-4.7，是 xAI 模型文档（2026-11-26）里的旗舰模型。账号若不能调用它，可改成文档中的其他编号，例如 grok-4.6。
        </p>
      </div>
      <div className="field">
        <label htmlFor="mailto">联系邮箱（mailto）</label>
        <input
          id="mailto"
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="you@example.com"
          value={settings.mailto}
          onChange={(event) => onSettings({ mailto: event.target.value })}
        />
        <p className="help">
          只作为 OpenAlex 和 Crossref 的礼貌标识随检索请求发出，不会发给 xAI，也不会用来登录。留空也可以检索。
        </p>
      </div>
      <p className="help">
        2026-12-06 检查时，api.x.ai 的聊天接口返回 Access-Control-Allow-Origin: *，浏览器可以直接调用。若以后不再允许跨域，关键词、总结和提纲会显示错误，应用不会改用服务器代持密钥。
      </p>
    </Dialog>
  );
}
