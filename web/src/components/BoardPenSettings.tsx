import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { actions, defaults, readPenSettings, type PenSettings } from '../lib/boardPenKeys';
import { host, registerBackHandler } from '../lib/host';
import '../styles/boardPenSettings.css';

export function openBoardPenSettings(done: () => void) {
  const dialog = document.createElement('dialog');
  dialog.className = 'board-pen-settings';
  document.body.append(dialog);
  const root = createRoot(dialog);
  const close = () => dialog.close();
  const stop = registerBackHandler(close);
  dialog.onclose = done;
  root.render(<Settings close={close} />);
  dialog.showModal();
  return () => {
    stop();
    dialog.onclose = null;
    dialog.close();
    dialog.remove();
    queueMicrotask(() => root.unmount());
  };
}

function Settings({ close }: { close: () => void }) {
  const [draft, setDraft] = useState<PenSettings>();
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    void host.penSettings().then(value => setDraft(readPenSettings(value))).catch(() => setError('无法读取快捷键设置'));
  }, []);
  async function save() {
    if (!draft || saving) return;
    setSaving(true);
    try { await host.penSettings(draft); close(); }
    catch { setError('保存失败，请重试'); setSaving(false); }
  }
  return <>
    <h2>小米触控笔快捷键</h2>
    <div className="pen-bindings">
      {draft && <>
        {(['upper', 'lower'] as const).map(key => <fieldset key={key}>
          <legend>{key === 'upper' ? '上键 · PageUp' : '下键 · PageDown'}</legend>
          {(['single', 'double', 'hold'] as const).map(kind => <label key={kind}>
            {{single: '单击', double: '双击', hold: '按住'}[kind]}
            <select value={draft[key][kind]} onChange={e =>
              setDraft({ ...draft, [key]: { ...draft[key], [kind]: e.target.value } })}>
              {Object.entries(actions).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
            </select>
          </label>)}
        </fieldset>)}
        <p>单击或双击切换工具，再按一次恢复。按住切换工具时，松开即恢复。</p>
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
      <button onClick={close}>取消</button>
      <button className="mod-cta" disabled={!draft || saving} onClick={save}>保存</button>
    </footer>
  </>;
}
