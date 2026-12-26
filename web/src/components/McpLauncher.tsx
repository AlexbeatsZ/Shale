import { useEffect, useRef, useState } from 'react';
import type { RemoteMcpState } from '../../../desktop/src/agentRemote';
import { NoteLinkSection as Section } from './NoteLinks';
import { SettingRow } from './SettingRow';
import LoadingIndicator from './LoadingIndicator';
import { formatUserError } from '../lib/userError';

/** Manages the unified Remote Agent MCP server (loopback direct + optional HTTPS OAuth). */
export default function McpLauncher({ settings = false }: { settings?: boolean }) {
  const bridge = window.shaleDesktop?.mcp;
  const [state, setState] = useState<RemoteMcpState>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [port, setPort] = useState('18749');
  const [origin, setOrigin] = useState('');
  const [configOpen, setConfigOpen] = useState(false);
  const [open, setOpen] = useState<boolean>();
  const pending = useRef(false);
  const generation = useRef(0);

  useEffect(() => {
    if (!bridge) return;
    let initialized = false;
    const refresh = () => {
      const ticket = ++generation.current;
      void bridge.inspect().then(result => {
        if (generation.current !== ticket) return;
        setState(result);
        if (!initialized) {
          setPort(String(result.port));
          setOrigin(result.origin);
          initialized = true;
        }
        if (result.running || !result.enabled) setError('');
      }, reason => {
        if (generation.current === ticket) setError(formatUserError(reason));
      });
    };
    const unsubscribe = bridge.subscribe(refresh);
    refresh();
    return () => { generation.current++; unsubscribe(); };
  }, [bridge]);

  if (!bridge) return null;

  const disabled = state?.enabled === false;
  const failed = Boolean(error || state?.error);
  const running = Boolean(state?.running);
  const status = disabled ? '已关闭' : busy ? '' : failed ? '启动失败' : running ? '已启动' : '未启动';
  const expanded = disabled ? (Boolean(error) || Boolean(open)) : (open ?? (configOpen || failed || state?.vaultMismatch || !running));

  const runAction = async (work: () => Promise<void>, nextMessage = '') => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true); setError(''); setMessage('');
    try {
      await work();
      if (nextMessage) setMessage(nextMessage);
    } catch (reason) {
      setError(formatUserError(reason));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };

  const toggle = () => {
    if (!state) return;
    void runAction(async () => {
      generation.current++;
      const next = await bridge.setEnabled(!state.enabled);
      setState(next);
      setPort(String(next.port));
      setOrigin(next.origin);
      if (!next.enabled) { setConfigOpen(false); setOpen(undefined); }
    });
  };

  const control = (
    <input
      type="checkbox"
      title="启用学习助手 MCP"
      aria-label="启用学习助手 MCP"
      checked={!!state?.enabled}
      disabled={!state || busy}
      onChange={toggle}
    />
  );

  if (settings) {
    return (
      <SettingRow
        name="启用学习助手 MCP"
        error={error || state?.error}
        desc="同时提供本机直连（Codex / Claude Code）与公网 OAuth（ChatGPT / Claude 网页端），权限跟随学习对话设置。"
      >
        {control}
      </SettingRow>
    );
  }

  const saveConfig = () => {
    const parsedPort = Number(port.trim());
    void runAction(async () => {
      generation.current++;
      const next = await bridge.configure({ port: parsedPort, origin: origin.trim() });
      setState(next);
      setPort(String(next.port));
      setOrigin(next.origin);
      setConfigOpen(false);
    }, '配置已保存');
  };

  return (
    <Section
      title="远程学习助手"
      count={status}
      actions={<>{busy && <LoadingIndicator compact />}{control}</>}
      open={expanded}
      onToggle={() => setOpen(!expanded)}
    >
      <div className="mcp-launcher">
        {(error || state?.error) && <div className="editor-error" role="alert">{error || state?.error}</div>}
        {state?.vaultMismatch && (
          <div className="editor-error" role="alert">
            当前笔记库与远程助手绑定仓库不一致。点下方「配置 → 保存配置」可切换到当前仓库。
          </div>
        )}
        {message && <div className="mcp-launcher-note">{message}</div>}

        {running && state && (
          <>
            <div className="mcp-launcher-note">本机：{state.localUrl}</div>
            <div className="mcp-launcher-actions">
              <button type="button" className="btn secondary" disabled={busy || !state.localConfig}
                onClick={() => void runAction(() => bridge.copyLocalConfig(), '已复制本机 MCP 配置')}>
                复制本机配置
              </button>
              <button type="button" className="btn secondary" disabled={busy}
                onClick={() => void runAction(async () => { setState(await bridge.resetLocalToken()); }, '已重置本机令牌')}>
                重置令牌
              </button>
            </div>

            {state.remoteUrl && (
              <>
                <div className="mcp-launcher-note">公网：{state.remoteUrl}</div>
                <div className="mcp-launcher-actions">
                  <button type="button" className="btn secondary" disabled={busy}
                    onClick={() => void runAction(() => bridge.copyRemoteUrl(), '已复制公网 MCP 地址')}>
                    复制公网地址
                  </button>
                  <button type="button" className="btn secondary" disabled={busy}
                    onClick={() => void runAction(async () => { await bridge.createInvite(); }, '已复制 10 分钟配对码')}>
                    生成配对码
                  </button>
                </div>
                {state.connections.length > 0 && (
                  <div className="mcp-launcher-connections">
                    <div className="mcp-launcher-note">已授权连接（{state.connections.length}）</div>
                    {state.connections.map(conn => (
                      <div key={conn.id} className="mcp-launcher-actions">
                        <span className="mcp-context-path">{conn.label} · {conn.id.slice(0, 6)}</span>
                        <button type="button" className="btn secondary" disabled={busy}
                          onClick={() => void runAction(async () => { setState(await bridge.revoke(conn.id)); }, `已撤销 ${conn.label}`)}>
                          撤销
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </>
        )}

        <div className="mcp-launcher-actions">
          <button type="button" className="btn secondary" disabled={busy} onClick={() => setConfigOpen(v => !v)}>
            {configOpen ? '收起配置' : '配置'}
          </button>
        </div>

        {configOpen && (
          <form className="mcp-launcher-form" onSubmit={e => { e.preventDefault(); saveConfig(); }}>
            <label>
              监听端口（127.0.0.1）
              <input className="text-input" type="number" min={1024} max={65535} value={port}
                onChange={e => setPort(e.target.value)} disabled={busy} />
            </label>
            <label>
              公网 HTTPS 域名（可选，留空仅本机直连）
              <input className="text-input" type="url" placeholder="https://shale.example.com" value={origin}
                onChange={e => setOrigin(e.target.value)} disabled={busy} />
            </label>
            <button type="submit" className="btn" disabled={busy}>保存配置</button>
          </form>
        )}
      </div>
    </Section>
  );
}
