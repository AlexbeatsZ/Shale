import { bindWebExcerpt } from '../lib/webExcerpt';
import { useEffect, useRef, useState } from 'react';
import type { WebviewTag } from 'electron';
import { parseWebViewerUrl, webViewerPartition } from '../../../desktop/src/webViewerAddress';
import { activateNavigation } from '../lib/activeEditor';
import { floatingIdFromView, isFloatingViewId } from '../lib/floatingWindows';
import { openWebViewer, updateCentralWebViewer } from '../lib/openWebViewer';
import { useStore } from '../lib/store';
import { formatUserError } from '../lib/userError';
import { useActivePage } from '../lib/useActivePage';
import { sharedApp } from '../lib/plugins';
import { subscribeSearch } from '../lib/search';
import { HeadingRail } from './HeadingNav';
import Icon from './Icon';
import LoadingIndicator from './LoadingIndicator';

function addressUrl(input: string) {
  const value = input.trim();
  const bareHost = !/^[a-z][a-z\d+.-]*:/i.test(value) || /^[^\s/:]+:\d+(?:[/?#]|$)/.test(value);
  return parseWebViewerUrl(bareHost ? `https://${value}` : value);
}

const initialLoadTimeout = 20_000;

export default function WebViewerTab({ id, url, active, sidebar = false, viewId: explicitViewId }: { id: string; url: string; active: boolean; sidebar?: boolean; viewId?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const guest = useRef<WebviewTag>();
  const navigate = useRef<(target: string, retry?: boolean) => void>();
  const opened = useRef(false);
  const [marks, setMarks] = useState<{ text: string; level: number }[]>([]);
  const [heading, setHeading] = useState(-1);
  const [address, setAddress] = useState(url);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [restart, setRestart] = useState(0);
  const [controls, setControls] = useState({ back: false, forward: false });
  const targetUrl = parseWebViewerUrl(url)?.href;
  if (active) opened.current = true;
  const mountGuest = opened.current && !!targetUrl;
  const splitPath = useStore(state => state.panes.split.path);
  const selectedView = useActivePage().viewId;
  const selected = active && selectedView === (explicitViewId ?? (sidebar ? 'sidebar:' + id : splitPath === id ? 'split' : 'main'));
  const viewId = () => explicitViewId ?? (sidebar ? 'sidebar:' + id : useStore.getState().panes.split.path === id ? 'split' : 'main');
  const select = () => {
    if (!host.current || host.current.closest('[hidden], [inert], [aria-hidden="true"]')) return;
    const state = useStore.getState(), owner = viewId();
    if (isFloatingViewId(owner)) {
      const floatId = floatingIdFromView(owner);
      if (floatId) state.focusFloatingWindow(floatId);
      return;
    }
    if (sidebar || state.currentPath(owner) === id) activateNavigation(owner);
  };
  const updateTab = (address: string, title: string) => {
    if (!sidebar) return updateCentralWebViewer(id, address, title);
    const state = useStore.getState();
    const current = state.rightTabs.find(item => item.id === id);
    if (current && (current.state.url !== address || current.title !== title)) {
      state.updateRightTab(id, { state: { url: address }, title });
    }
  };

  useEffect(() => {
    // A sliding sidebar can still be outside the viewport when the tab becomes active.
    if (active && !url) input.current?.focus({ preventScroll: true });
  }, [active, url]);

  useEffect(() => {
    const container = host.current;
    const bridge = window.shaleDesktop?.webViewer;
    if (!mountGuest || !targetUrl || !container || !bridge) return;

    const view = document.createElement('webview') as WebviewTag;
    view.setAttribute('partition', webViewerPartition);
    view.setAttribute('allowpopups', '');
    view.setAttribute('aria-label', '网页内容');
    const initial = targetUrl;
    let desired = initial, issued = initial, expected = initial, committed = '';
    let ready = false, attached = false, destroyed = false, retryPending = false, explicit = true, failed = false;
    let timer: number | undefined, deferred: number | undefined;
    let generation = 0;
    setControls({ back: false, forward: false });
    // Refresh the keys the focused guest hands back; the index is cached per configuration.
    const publishHotkeys = () => bridge.setHotkeys?.(sharedApp.commands.guestHotkeys());
    const stopHotkeys = subscribeSearch(publishHotkeys);
    publishHotkeys();
    const persistTab = (address: string, title: string) => {
      // Native close holds the workspace inert while saving its final layout.
      if (document.getElementById('root')?.inert) return;
      updateTab(address, title);
    };
    const syncControls = () => setControls({ back: view.canGoBack(), forward: view.canGoForward() });
    const finish = (message = '') => {
      window.clearTimeout(timer);
      timer = undefined;
      failed = !!message;
      setLoading(false);
      setError(message);
    };
    const start = () => {
      window.clearTimeout(timer);
      setLoading(true);
      setError('');
      timer = window.setTimeout(() => finish('网页长时间没有响应，可以刷新或重新提交地址'), initialLoadTimeout);
    };
    const syncTitle = (title: string) => {
      if (title && committed && !explicit) persistTab(committed, title.slice(0, 512));
    };
    const current = (target: string) => desired === issued && (!explicit || !target || target === issued || target === expected);
    const updateAddress = (target: string) => {
      const address = parseWebViewerUrl(target)?.href;
      if (!address || !current(address)) return false;
      desired = issued = expected = committed = address;
      explicit = false;
      setAddress(address);
      persistTab(address, view.getTitle().slice(0, 512) || address);
      syncControls();
      return true;
    };
    const flush = () => {
      if (!attached || destroyed || desired === issued && !retryPending) return;
      try {
        view.getWebContentsId();
      } catch {
        // did-attach can arrive before Electron acknowledges the guest ID.
        if (timer !== undefined) deferred = window.setTimeout(flush, 16);
        return;
      }
      const reload = retryPending && ready && !explicit && !failed && desired === committed;
      retryPending = false;
      const target = issued = expected = desired;
      const attempt = ++generation;
      explicit = true;
      if (reload) {
        view.reload();
        return;
      }
      void view.loadURL(target).catch(error => {
        if (destroyed || attempt !== generation || desired !== target || error?.code === 'ERR_ABORTED') return;
        if (timer !== undefined) finish(`页面加载失败：${formatUserError(error?.code ?? error, '请重试')}`);
      });
    };
    navigate.current = (target, retry = false) => {
      if (!retry && target === desired) return;
      if (destroyed || retry && !attached) {
        setRestart(previous => previous + 1);
        return;
      }
      desired = target;
      retryPending = retry;
      setAddress(target);
      window.clearTimeout(deferred);
      start();
      flush();
    };
    view.addEventListener('ipc-message', event => {
      if (destroyed || event.channel !== 'webviewer:headings') return;
      const items = event.args[0];
      if (!Array.isArray(items) || items.length > 2000 || !items.every(item =>
        typeof item?.text === 'string' && item.text.length <= 200 && Number.isInteger(item.level) && item.level >= 1 && item.level <= 6)) return;
      setMarks(items);
      setHeading(-1);
    });
    view.addEventListener('did-attach', () => {
      attached = true;
      flush();
    });
    view.addEventListener('did-start-navigation', event => {
      if (!event.isMainFrame || event.isInPlace || !current(event.url)) return;
      setMarks([]);
      expected = event.url;
      start();
    });
    view.addEventListener('did-redirect-navigation', event => {
      if (event.isMainFrame && desired === issued) expected = event.url;
    });
    view.addEventListener('dom-ready', () => {
      publishHotkeys();
      ready = true;
      if (committed === desired && !explicit) finish();
      syncControls();
      syncTitle(view.getTitle());
    });
    view.addEventListener('did-navigate', event => updateAddress(event.url));
    view.addEventListener('did-navigate-in-page', event => {
      if (event.isMainFrame && updateAddress(event.url)) finish();
    });
    view.addEventListener('page-title-updated', event => syncTitle(event.title));
    view.addEventListener('did-fail-load', event => {
      if (event.isMainFrame && event.errorCode !== -3 && current(event.validatedURL)) {
        finish(`页面加载失败：${formatUserError(event.errorDescription, '请重试')}`);
      }
    });
    view.addEventListener('render-process-gone', () => finish('网页进程已退出，请刷新页面'));
    view.addEventListener('destroyed', () => {
      destroyed = true;
      ready = false;
      setControls({ back: false, forward: false });
      finish('网页未能打开，请刷新页面');
    });
    view.addEventListener('focus', () => { select(); publishHotkeys(); });
    const unsubscribe = bridge.onOpenTab(target => {
      // Only the tab that owns this guest may open its popup.
      if (!ready || document.getElementById('root')?.inert || target.guestId !== view.getWebContentsId()) return;
      void openWebViewer(viewId(), target.url, true).catch(error => useStore.getState().notify(formatUserError(error)));
    });
    const restoreAfterClose = () => {
      if (ready) updateAddress(view.getURL());
    };
    window.addEventListener('desktop-close-cancelled', restoreAfterClose);

    guest.current = view;
    // Initial src creates the guest. Later requests wait for the real attachment
    // and use loadURL: changing src during creation can silently lose the address.
    view.src = initial;
    setAddress(initial);
    start();
    container.append(view);
    const stopExcerpt = sidebar ? undefined : bindWebExcerpt(view);
    return () => {
      destroyed = true;
      window.clearTimeout(timer);
      window.clearTimeout(deferred);
      unsubscribe();
      stopHotkeys();
      stopExcerpt?.();
      window.removeEventListener('desktop-close-cancelled', restoreAfterClose);
      view.remove();
      guest.current = undefined;
      navigate.current = undefined;
    };
  }, [mountGuest, id, sidebar, restart]);

  useEffect(() => {
    const view = guest.current;
    if (!view) return;
    // Mark the selected guest for native accessibility clients. The browser
    // exposes the committed document URL independently of the address input.
    if (selected) view.id = 'shale-active-webviewer';
    else view.removeAttribute('id');
    view.setAttribute('aria-label', selected ? '当前网页内容' : '网页内容');
  }, [mountGuest, id, sidebar, selected, restart]);

  useEffect(() => {
    if (targetUrl) navigate.current?.(targetUrl);
  }, [mountGuest, targetUrl]);

  return <section className="webviewer-tab" tabIndex={sidebar ? -1 : undefined} hidden={!active} data-sidebar-tab={sidebar ? id : undefined}
    onPointerDownCapture={select} onFocusCapture={select}>
    <form className="webviewer-toolbar" onSubmit={event => {
      event.preventDefault();
      const target = addressUrl(address);
      if (!target || target.port === window.location.port) {
        setError('请输入有效的 HTTP(S) 网页地址');
        return;
      }
      if (target.href === targetUrl) {
        navigate.current?.(target.href, true);
      } else {
        updateTab(target.href, target.href);
        navigate.current?.(target.href);
      }
    }}>
      <button type="button" className="tool-btn" title="后退" aria-label="后退" disabled={!controls.back} onClick={() => guest.current?.goBack()}><Icon name="arrow-left" size={16} /></button>
      <button type="button" className="tool-btn" title="前进" aria-label="前进" disabled={!controls.forward} onClick={() => guest.current?.goForward()}><Icon name="arrow-right" size={16} /></button>
      <button type="button" className="tool-btn" title="刷新网页" aria-label="刷新网页" disabled={!mountGuest} onClick={() => { if (targetUrl) navigate.current?.(targetUrl, true); }}><Icon name="refresh-cw" size={16} /></button>
      <input ref={input} className="text-input" aria-label="网页地址" placeholder="输入网页地址" spellCheck={false}
        value={address} onChange={event => { setAddress(event.target.value); setError(''); }} />
      {loading && <span className="webviewer-loading" role="status"><LoadingIndicator size="inline" label="正在打开网页" /></span>}
      <button type="submit" className="tool-btn" title="打开网页" aria-label="打开网页"><Icon name="arrow-up-right" size={16} /></button>
    </form>
    {error && <p className="editor-error" role="alert">{error}</p>}
    <div ref={host} className="webviewer-content" />
    {active && mountGuest && !error && <HeadingRail marks={marks} current={heading} jump={index => {
      select();
      setHeading(index);
      void guest.current?.send('webviewer:jump-heading', index).catch(() => setMarks([]));
    }} />}
  </section>;
}
