import { useEffect, useState } from 'react';
import { actions, defaults, readPenSettings, type PenAction, type PenSettings } from '../lib/boardPenKeys';
import { host } from '../lib/host';
import '../styles/boardPenSettings.css';

export default function BoardPenSettings() {
  const [saved, setSaved] = useState<PenSettings>();
  const [draft, setDraft] = useState<PenSettings>();
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    void host.penSettings().then(value => { const next = readPenSettings(value); setSaved(next); setDraft(next); }).catch(() => setError('无法读取快捷键设置'));
  }, []);
  async function save() {
    if (!draft || saving) return;
    setSaving(true);
    try { await host.penSettings({ ...draft, profileVersion: 3 }); setSaved(draft); setError(''); }
    catch { setError('保存失败，请重试'); }
    finally { setSaving(false); }
  }
  return <details className="board-pen-settings">
    <summary>小米触控笔快捷键</summary>
    <div className="pen-bindings">
      {draft && <>
        {(['upper', 'lower'] as const).map(key => <fieldset key={key} disabled={saving}>
          <legend>{key === 'upper' ? '上键（远离笔尖，PageUp）' : '下键（靠近笔尖，PageDown）'}</legend>
          {(['single', 'double', 'hold'] as const).map(kind => <label key={kind}>
            {{ single: '单击', double: '双击', hold: '按住' }[kind]}
            <select value={draft[key][kind]} onChange={e =>
              setDraft({ ...draft, [key]: { ...draft[key], [kind]: e.target.value as PenAction } })}>
              {Object.entries(actions).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
            </select>
          </label>)}
        </fieldset>)}
        <p>当单击为「右键菜单」、双击为「无操作」、按住为「套索」时，笔尖接触即预览套索，短按松开弹右键菜单，长按或抬笔直接提交套索。单独绑定工具按住时松开恢复原工具。</p>
        {(['doubleMs', 'holdMs'] as const).map(name => <label className="pen-delay" key={name}>
          {name === 'doubleMs' ? '双击间隔' : '按住阈值'}<output>{draft[name]} 毫秒</output>
          <input type="range" min={name === 'doubleMs' ? 150 : 200} max={name === 'doubleMs' ? 600 : 1200}
            step="10" value={draft[name]} onChange={e => setDraft({ ...draft, [name]: e.target.valueAsNumber })} />
        </label>)}
      </>}
      {error && <p role="alert">{error}</p>}
    </div>
    <footer>
      <button disabled={!draft || saving} onClick={() => setDraft(defaults)}>恢复默认</button>
      <button disabled={saving || draft === saved} onClick={() => { setDraft(saved); setError(''); }}>取消</button>
      <button className="mod-cta" disabled={!draft || saving || draft === saved} onClick={save}>保存</button>
    </footer>
  </details>;
}
