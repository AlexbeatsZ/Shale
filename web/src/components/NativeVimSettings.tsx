import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { ensureVimSettings, useVimSettings, useVimFiles, refreshVimSnippets, toggleVimSnippet, type VimSettings } from '../lib/vimSettings';
import { formatUserError } from '../lib/userError';
import { SettingEmpty, SettingError, SettingGroup, SettingRow } from './SettingRow';
import type { InputSource } from '../../../desktop/src/inputMethodTypes';

export default function NativeVimSettings() {
  const settings = useVimSettings(), files = useVimFiles();
  const [sources, setSources] = useState<InputSource[]>([]), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const [fileError, setFileError] = useState('');
  const bridge = window.shaleDesktop?.inputMethod;
  useEffect(() => {
    void ensureVimSettings();
    void refreshVimSnippets();
    let alive = true;
    if (bridge?.supported) void bridge.list().then(value => { if (alive) setSources(value.filter(source => source.english)); })
      .catch(cause => { if (alive) setError(formatUserError(cause)); });
    return () => { alive = false; };
  }, [bridge]);
  const save = async (patch: Partial<VimSettings>) => {
    setError(''); setBusy(true);
    try { await api.putSettings({ ui: patch }); } catch (cause) { setError(`保存失败：${formatUserError(cause)}`); }
    finally { setBusy(false); }
  };
  const toggle = async (name: string, enabled: boolean) => {
    setFileError(''); setBusy(true);
    try { await toggleVimSnippet(name, enabled); }
    catch (cause) { setFileError(formatUserError(cause)); await refreshVimSnippets(); }
    finally { setBusy(false); }
  };
  return <><SettingGroup title="Vim">
    <SettingRow name="启用 Vim" desc="在编辑器中使用 Vim 键位（Esc 返回普通模式）。">
      <input aria-label="启用 Vim" type="checkbox" checked={settings.vimEnabled} disabled={busy}
        onChange={event => void save({ vimEnabled: event.target.checked })} />
    </SettingRow>
    {(['light', 'dark'] as const).map(theme => {
      const key = theme === 'light' ? 'vimCursorLight' : 'vimCursorDark';
      const label = theme === 'light' ? '浅色主题光标颜色' : '深色主题光标颜色';
      return <SettingRow key={theme} name={label} desc="同时用于块光标和插入光标，默认跟随正文颜色。">
        <div className="vim-cursor-setting">
          <input aria-label={label} type="color" value={settings[key] || (theme === 'light' ? '#222222' : '#dadada')}
            disabled={busy} onChange={event => void save({ [key]: event.target.value })} />
          <span>{settings[key] || '跟随主题'}</span>
          <button type="button" aria-label={`恢复${label}默认值`} disabled={busy || !settings[key]}
            onClick={() => void save({ [key]: '' })}>恢复默认</button>
        </div>
      </SettingRow>;
    })}
    <SettingRow name="自动切换输入法" desc={bridge?.supported
      ? '进入普通、可视或命令模式时自动切回英文输入法。'
      : '仅支持 macOS 和 Windows 桌面端。'}>
      <input aria-label="自动切换输入法" type="checkbox" checked={settings.vimInputMethod} disabled={busy || !bridge?.supported}
        onChange={event => void save({ vimInputMethod: event.target.checked })} />
    </SettingRow>
    {bridge?.supported && <SettingRow name="普通模式英文输入源" desc="自动检测已启用的英文布局，也可手动指定。">
      <select className="text-input" aria-label="普通模式英文输入源" value={settings.vimEnglishSource} disabled={busy}
        onChange={event => void save({ vimEnglishSource: event.target.value })}>
        <option value="">自动检测</option>
        {settings.vimEnglishSource && !sources.some(source => source.id === settings.vimEnglishSource) &&
          <option value={settings.vimEnglishSource}>不可用：{settings.vimEnglishSource}</option>}
        {sources.map(source => <option key={source.id} value={source.id}>{source.label}</option>)}
      </select>
    </SettingRow>}
    <SettingError>{error}</SettingError>
  </SettingGroup>
  <SettingGroup title="Vim 配置片段" desc="将 .vimrc 文件放入笔记库的 .shale/snippets/。按文件名顺序加载，后面的映射优先。">
    <button type="button" disabled={busy} onClick={() => { setFileError(''); void refreshVimSnippets(); }}>刷新片段</button>
    <details>
      <summary>映射示例</summary>
      <pre>{['inoremap jk <Esc>', 'exmap bold obcommand editor:toggle-bold', 'vnoremap gb :bold<CR>'].join('\n')}</pre>
    </details>
    {!files.snippets.length && !files.errors.length && <SettingEmpty>未找到 .vimrc 文件</SettingEmpty>}
    {files.snippets.map(file => <SettingRow key={file.name} name={file.name}>
      <input type="checkbox" aria-label={file.name} checked={file.enabled} disabled={busy}
        onChange={event => void toggle(file.name, event.target.checked)} />
    </SettingRow>)}
    {files.errors.map(message => <SettingError key={message}>{message}</SettingError>)}
    <SettingError>{fileError}</SettingError>
  </SettingGroup></>;
}
