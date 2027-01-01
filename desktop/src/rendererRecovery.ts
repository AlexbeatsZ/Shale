import type { BrowserWindow } from 'electron';

/** One recovery budget per native window, independent of the HTTP child. */
export function watchRenderer(window: BrowserWindow, host: {
  available(): boolean;
  closing(): boolean;
  pendingClose(): Promise<void> | undefined;
  ready(): boolean;
  url(): string;
  lost(): void;
  record(event: string): void;
  retry(signal: AbortSignal, stalled: boolean): Promise<boolean>;
}) {
  const contents = window.webContents;
  const attempts: number[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let prompt: AbortController | undefined;
  let generation = 0;
  let failed = false;
  let recovering = false;
  let waitingForService = false;
  const closed = () => window.isDestroyed() || host.closing();
  function cancel() {
    generation++;
    clearTimeout(timer);
    prompt?.abort();
    prompt = undefined;
  }
  function mounted() {
    cancel();
    failed = waitingForService = false;
    if (recovering) {
      recovering = false;
      host.record('renderer recovered');
      contents.send('desktop:renderer-recovered');
    }
  }
  function open() {
    if (closed() || host.ready()) return;
    const closing = host.pendingClose();
    if (closing) {
      // Do not navigate behind the explicit discard/cancel dialog.
      const ticket = generation;
      void closing.then(() => { if (ticket === generation) open(); });
      return;
    }
    cancel();
    failed = false;
    waitingForService = !host.available();
    if (waitingForService) return;
    const ticket = generation;
    // Electron also reports failed loads via did-fail-load. A crash can
    // reject this same promise, or a newer navigation may have replaced it.
    void window.loadURL(host.url()).catch((error: { code?: string }) => {
      if (generation === ticket && error.code !== 'ERR_ABORTED') fail('load rejected');
    });
  }
  function ask(stalled: boolean) {
    if (closed() || host.ready() || prompt) return;
    const controller = prompt = new AbortController();
    void host.retry(controller.signal, stalled).then(retry => {
      if (controller.signal.aborted || closed() || host.ready()) return;
      prompt = undefined;
      if (retry) open();
    }).catch(() => {
      if (!controller.signal.aborted) { prompt = undefined; host.record('renderer prompt failed'); }
    });
  }
  function fail(reason: string) {
    if (closed() || host.ready() || failed) return;
    cancel();
    failed = recovering = true;
    host.record('renderer ' + reason);
    const now = Date.now();
    while (attempts.length && now - attempts[0] >= 300_000) attempts.shift();
    if (attempts.length >= 2) { ask(false); return; }
    attempts.push(now);
    timer = setTimeout(open, 750 * attempts.length);
  }
  contents.on('render-process-gone', (_event, details) => {
    host.lost();
    fail(`gone reason=${details.reason} code=${details.exitCode}`);
  });
  contents.on('did-fail-load', (_event, code, _description, _url, main) => {
    // ERR_ABORTED includes beforeunload vetoes and superseded navigation.
    if (main && code !== -3) fail('load failed code=' + code);
  });
  function waitForMount() {
    if (closed() || contents.isCrashed()) return;
    cancel();
    failed = false;
    if (!host.available()) return;
    // A missing entry bundle or failed startup may still produce HTTP 200.
    // A slow live renderer gets a choice, never a timed destructive reload.
    timer = setTimeout(() => ask(true), 30_000);
  }
  contents.on('did-start-navigation', (_event, _url, same, main) => {
    if (main && !same) waitForMount();
  });
  window.once('closed', cancel);
  return {
    mounted,
    unmounted() { if (!failed) waitForMount(); },
    serviceReady() { if (waitingForService) open(); },
    open,
    retryFailed() {
      if (host.ready()) return false;
      if (failed || contents.isCrashed()) open();
      else ask(true);
      return true;
    },
  };
}
