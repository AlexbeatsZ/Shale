import { spawn, type ChildProcess } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { writeJson } from './files';

export interface McpConnectionInput { tunnelId: string; apiKey?: string }
export interface McpLauncherState {
  available: boolean;
  tunnelId: string;
  hasKey: boolean;
  connected: boolean;
  connecting?: boolean;
  clientConfig: string;
  ok?: boolean;
  output?: string;
}
interface Options {
  runtimeDir: string;
  binary: string;
  mcpEntry: string;
  executable: string;
  endpointFile: string;
  serverUrl: string;
  changed(): void;
  log(event: string): void;
  resolveProxy: () => Promise<string>;
  // Structural boundary keeps web-only builds independent of Electron types.
  secrets: {
    isAsyncEncryptionAvailable(): Promise<boolean>;
    encryptStringAsync(value: string): Promise<Buffer>;
    decryptStringAsync(value: Buffer): Promise<{ result: string }>;
    getSelectedStorageBackend?(): string;
  };
}
interface Connection { tunnelId: string; encryptedKey: string }

// Only the primary system route is authoritative. Never parse embedded credentials,
// replace DIRECT with a fallback proxy, or apply a web proxy to the local MCP.
export function localControlProxy(routes: string): string | undefined {
  const route = routes.split(';', 1)[0].trim();
  const match = /^PROXY\s+(127\.0\.0\.1|localhost|\[::1\]):(\d{1,5})$/i.exec(route);
  if (!match || Number(match[2]) < 1 || Number(match[2]) > 65535) return undefined;
  return 'http://' + match[1].toLowerCase() + ':' + Number(match[2]);
}

export interface PollHealth {
  status?: string;
  details?: { last_success?: string; consecutive_failures?: number; http_status?: number };
}
export function pollReady(health: PollHealth | undefined, now = Date.now()): boolean {
  const age = now - Date.parse(health?.details?.last_success ?? '');
  return health?.status === 'ok' && health.details?.consecutive_failures === 0 &&
    age >= -5000 && age <= 75000;
}

/** One application-owned Tunnel process; all MCP tools remain in the server. */
export class McpLauncher {
  private configuring = false;
  private closed = false;
  private attempt?: Promise<McpLauncherState>;
  private timer?: ReturnType<typeof setTimeout>;
  private failures = 0;
  private connecting = false;
  private output?: string;
  private child?: ChildProcess;
  private route?: string;
  private statusCode?: number;
  constructor(private readonly options: Options) {}

  private get configFile() { return path.join(this.options.runtimeDir, 'connection.json'); }
  private get healthFile() { return path.join(this.options.runtimeDir, 'health.url'); }

  private async readConnection(): Promise<Connection> {
    try {
      const value = JSON.parse(await fs.readFile(this.configFile, 'utf8'));
      if (typeof value.tunnelId !== 'string' || typeof value.encryptedKey !== 'string') throw new Error('MCP 连接设置无效');
      return value;
    } catch (error: any) {
      if (error.code === 'ENOENT') return { tunnelId: '', encryptedKey: '' };
      throw error;
    }
  }

  async inspect(): Promise<McpLauncherState> {
    const connection = await this.readConnection();
    const available = await Promise.all([this.options.mcpEntry, this.options.binary].map(file => fs.stat(file).then(entry => entry.isFile(), () => false)));
    const connected = await this.healthy();
    return {
      available: available.every(Boolean), tunnelId: connection.tunnelId, hasKey: !!connection.encryptedKey,
      connected, connecting: this.connecting,
      ...(!connected && !this.connecting && this.output ? { ok: false, output: this.output } : {}),
      clientConfig: JSON.stringify({ mcpServers: { shale: {
        command: this.options.executable, args: [this.options.mcpEntry],
        env: { ELECTRON_RUN_AS_NODE: '1', SHALE_ENDPOINT_FILE: this.options.endpointFile },
      } } }, null, 2),
    };
  }

  async configure(input: McpConnectionInput): Promise<McpLauncherState> {
    if (this.closed || this.configuring || this.attempt) throw new Error('MCP 操作仍在进行，请稍候');
    this.configuring = true;
    const scheduled = this.timer !== undefined;
    clearTimeout(this.timer);
    let saved = false;
    try {
      if (!input || typeof input.tunnelId !== 'string' || !/^tunnel_[a-zA-Z0-9_-]{8,120}$/.test(input.tunnelId.trim()))
        throw new Error('Tunnel ID 无效');
      if (input.apiKey !== undefined && (typeof input.apiKey !== 'string' || input.apiKey.length > 4096 || /[\r\n\0]/.test(input.apiKey)))
        throw new Error('运行密钥无效');
      const previous = await this.readConnection();
      const apiKey = input.apiKey?.trim();
      let encryptedKey = previous.encryptedKey;
      if (apiKey) {
        if (!await this.options.secrets.isAsyncEncryptionAvailable() || this.options.secrets.getSelectedStorageBackend?.() === 'basic_text')
          throw new Error('系统密钥存储不可用，无法保存运行密钥');
        encryptedKey = (await this.options.secrets.encryptStringAsync(apiKey)).toString('base64');
      }
      if (!encryptedKey) throw new Error('请填写 Tunnel 运行密钥');
      const connection = { tunnelId: input.tunnelId.trim(), encryptedKey };
      await this.stopChild();
      await writeJson(this.configFile, connection);
      saved = true;
      this.output = undefined;
      this.failures = 0;
      return await this.inspect();
    } finally {
      this.configuring = false;
      if (saved || scheduled) this.start(250);
    }
  }

  private async healthy(): Promise<boolean> {
    const child = this.child;
    if (!child || child.exitCode !== null || child.signalCode != null || child.killed) return false;
    try {
      const url = new URL((await fs.readFile(this.healthFile, 'utf8')).trim());
      if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.username || url.password) return false;
      const signal = AbortSignal.timeout(1500);
      const [ready, health] = await Promise.all(['/readyz', '/health?details=true'].map(route =>
        fetch(new URL(route, url), { signal, redirect: 'error' })));
      if (!ready.ok || !health.ok) return false;
      const data = await health.json() as { components?: { 'control-plane'?: PollHealth } };
      const poll = data.components?.['control-plane'];
      const status = poll?.details?.http_status;
      this.statusCode = typeof status === 'number' && status >= 400 && status <= 599 ? status : undefined;
      return this.child === child && !child.killed && child.exitCode === null && child.signalCode == null && pollReady(poll);
    } catch { return false; }
  }

  // One timer belongs to the main process, independent of sidebar/window lifetime.
  start(delay = 0) {
    if (this.closed || this.configuring || this.attempt) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.connect(true).catch(() => this.options.log('connection check failed'));
    }, delay);
    this.timer.unref();
  }

  connect(automatic = false): Promise<McpLauncherState> {
    if (this.closed || this.configuring) return Promise.reject(new Error('MCP 服务当前不可用'));
    if (this.attempt) return this.attempt;
    clearTimeout(this.timer);
    this.timer = undefined;
    let delay: number | undefined;
    this.attempt = this.run(automatic).then(state => {
      if (state.connected) {
        delay = 20_000;
        this.failures = 0;
        this.output = undefined;
      } else {
        this.output = state.output;
        if (state.tunnelId && state.hasKey) delay = this.retryDelay();
      }
      return state;
    }, error => {
      delay = this.retryDelay();
      throw error;
    }).finally(() => {
      this.attempt = undefined;
      this.connecting = false;
      if (!this.closed) {
        if (delay !== undefined) this.start(delay);
        this.options.changed();
      }
    });
    return this.attempt;
  }

  private retryDelay() {
    const delay = Math.min(120_000, 5000 * 2 ** Math.min(this.failures++, 5));
    this.options.log('retry in ' + delay / 1000 + 's' + (this.statusCode ? ' HTTP ' + this.statusCode : ''));
    return delay;
  }

  private async run(automatic: boolean): Promise<McpLauncherState> {
    const state = await this.inspect();
    if (automatic && (!state.tunnelId || !state.hasKey)) return state;
    try {
      if (!state.available) throw new Error('安装包缺少内置 MCP 组件，请重新安装 Shale');
      if (!state.tunnelId || !state.hasKey) throw new Error('请先在连接设置中填写 Tunnel ID 和运行密钥');
      if (this.closed) throw new Error('MCP 已停止');
      const local = await fetch(`${this.options.serverUrl}/healthz`, { signal: AbortSignal.timeout(3000), redirect: 'error' }).catch(() => undefined);
      if (!local?.ok || !(await local.json() as { ok?: boolean }).ok) throw new Error('本机 Shale 服务尚未就绪');
      let timer: ReturnType<typeof setTimeout> | undefined;
      let proxy: string | undefined;
      try {
        proxy = localControlProxy(await Promise.race([
          this.options.resolveProxy(),
          new Promise<string>(resolve => { timer = setTimeout(() => resolve(''), 3000); }),
        ]));
      } catch { /* Preserve existing environment when system lookup is unavailable. */ }
      finally { clearTimeout(timer); }
      if (state.connected && this.route === proxy && this.child?.exitCode === null && this.child.signalCode == null)
        return { ...state, connected: true, ok: true, output: '已连接' };
      this.connecting = true;
      this.options.changed();
      await this.stopChild();
      const connection = await this.readConnection();
      this.options.log('requesting stored key');
      const { result: apiKey } = await this.options.secrets.decryptStringAsync(Buffer.from(connection.encryptedKey, 'base64'))
        .catch(() => { throw new Error('无法读取 MCP 运行密钥，请检查系统密钥存储权限'); });
      if (this.closed) throw new Error('MCP 已停止');
      if (!apiKey) throw new Error('未取得 MCP 运行密钥');
      await fs.mkdir(this.options.runtimeDir, { recursive: true });
      await fs.rm(this.healthFile, { force: true });
      const env = { ...process.env };
      for (const key of Object.keys(env)) if (/^(CONTROL_PLANE_|OPENAI_|TUNNEL_|MCP_|ELECTRON_RUN_AS_NODE)/i.test(key)) delete env[key];
      env.CONTROL_PLANE_API_KEY = apiKey;
      const bypass = [env.NO_PROXY, env.no_proxy, '127.0.0.1', 'localhost', '::1'].filter(Boolean).join(',');
      env.NO_PROXY = env.no_proxy = bypass;
      this.statusCode = undefined;
      this.route = proxy;
      if (this.closed) throw new Error('MCP 已停止');
      this.options.log('starting tunnel');
      const child = spawn(this.options.binary, [
        'run', '--control-plane.tunnel-id', connection.tunnelId,
        '--control-plane.initial-poll-timeout', '3s',
        ...(proxy ? ['--control-plane.http-proxy', proxy] : []),
        '--mcp.server-url', `${this.options.serverUrl}/mcp`,
        '--health.listen-addr', '127.0.0.1:0', '--health.url-file', this.healthFile,
      ], { cwd: this.options.runtimeDir, env, windowsHide: true, stdio: 'ignore' });
      this.child = child;
      let failure: Error | undefined;
      child.on('error', error => { failure = error; });
      child.once('close', (code, signal) => {
        if (this.child !== child || this.stopping || this.closed) return;
        this.options.log('tunnel exited ' + (signal ?? code));
        if (!this.attempt) {
          this.output = 'MCP 隧道已退出，稍后自动重连';
          this.start(this.retryDelay());
          this.options.changed();
        }
      });
      const deadline = Date.now() + 30_000;
      while (!this.closed && Date.now() < deadline) {
        if (failure) throw new Error(`MCP 连接失败：${failure.message}`);
        if (child.exitCode !== null || child.signalCode != null) throw new Error(`MCP 隧道已退出（${child.signalCode ?? child.exitCode}）`);
        if (await this.healthy()) {
          this.options.log('control plane connected');
          return { ...state, connected: true, ok: true, output: '已连接' };
        }
        await new Promise(resolve => setTimeout(resolve, 250));
      }
      throw new Error(this.statusCode
        ? `MCP 控制面未连接（HTTP ${this.statusCode}），请检查网络和连接权限`
        : 'MCP 控制面未完成轮询，请检查网络与系统代理');
    } catch (error) {
      await this.stopChild();
      return { ...await this.inspect(), connecting: false, ok: false, connected: false, output: (error as Error).message };
    }
  }

  private stopping?: Promise<void>;
  stop(): Promise<void> {
    this.closed = true;
    clearTimeout(this.timer);
    return this.stopChild();
  }

  private stopChild(): Promise<void> {
    if (this.stopping) return this.stopping;
    const child = this.child;
    if (!child || child.exitCode !== null || child.signalCode != null || !child.pid) {
      this.child = undefined;
      return Promise.resolve();
    }
    this.stopping = new Promise<void>((resolve, reject) => {
      const force = setTimeout(() => child.kill('SIGKILL'), 5000);
      const timeout = setTimeout(() => finish(new Error('MCP 连接无法停止')), 10_000);
      const finish = (error?: Error) => {
        clearTimeout(force);
        clearTimeout(timeout);
        child.removeListener('close', closed);
        if (error) reject(error);
        else { if (this.child === child) this.child = undefined; resolve(); }
      };
      const closed = () => finish();
      child.once('close', closed);
      child.kill();
    }).finally(() => { this.stopping = undefined; });
    return this.stopping;
  }
}
