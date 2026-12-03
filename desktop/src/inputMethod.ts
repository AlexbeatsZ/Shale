import { execFile } from 'node:child_process';
import type { InputMethodRequest, InputMethodState, InputSource } from './inputMethodTypes';

export interface InputMethodBackend {
  list(): Promise<InputSource[]>;
  select(state: InputMethodState): Promise<void>;
}

/** English-only switches, serialized against the latest focused editor intent. */
export class InputMethodService {
  private queue: Promise<unknown> = Promise.resolve();
  private current?: { owner: string };
  private sources?: Promise<InputSource[]>;
  constructor(private backend: InputMethodBackend, private foreground: () => boolean,
    private editorOwnsFocus: () => boolean | Promise<boolean> = () => true) {}
  list() {
    const sources = this.backend.list().catch(error => {
      if (this.sources === sources) this.sources = undefined;
      throw error;
    });
    return this.sources = sources;
  }
  releaseAll(stillApplicable: () => boolean = () => true): Promise<void> {
    if (stillApplicable()) this.current = undefined;
    return this.queue.then(() => {}, () => {});
  }
  update(request: unknown): Promise<void> {
    if (!request || typeof request !== 'object') return Promise.reject(new Error('Invalid input-method request'));
    const input = request as InputMethodRequest;
    if (typeof input.owner !== 'string' || !/^[\w:-]{1,128}$/.test(input.owner) ||
        !['normal', 'insert', 'release'].includes(input.mode) ||
        (input.englishSource !== undefined && (typeof input.englishSource !== 'string' || input.englishSource.length > 256)))
      return Promise.reject(new Error('Invalid input-method request'));
    if (input.mode === 'release') {
      if (this.current?.owner === input.owner) this.current = undefined;
      return this.queue.then(() => {}, () => {});
    }
    // Escape+i in the same editor must still complete the English switch.
    // A different split's Insert must invalidate the previous split's work.
    const intent = input.mode === 'insert' && this.current?.owner === input.owner
      ? this.current : this.current = { owner: input.owner };
    if (input.mode === 'insert') return this.queue.then(() => {}, () => {});
    const run = async () => {
      // The focus probe may be asynchronous (it asks the host DOM); a
      // synchronous probe keeps the switch on the same microtask.
      const canSwitch = (): boolean | Promise<boolean> => {
        if (this.current !== intent || !this.foreground()) return false;
        const owns = this.editorOwnsFocus();
        return typeof owns === 'boolean' ? owns : owns.then(value => value && this.current === intent && this.foreground());
      };
      let allowed = canSwitch();
      if (typeof allowed !== 'boolean') allowed = await allowed;
      if (!allowed) return;
      const sources = await (this.sources ?? this.list());
      allowed = canSwitch();
      if (typeof allowed !== 'boolean') allowed = await allowed;
      if (!allowed) return;
      const english = input.englishSource ? sources.find(source => source.id === input.englishSource && source.english)
        : sources.find(source => source.english);
      if (!english) {
        this.sources = undefined;
        throw new Error('没有可用的英文输入源，请在设置 › 编辑器中选择已启用的英文布局');
      }
      try { await this.backend.select({ source: english.id, open: false }); }
      catch (error) { this.sources = undefined; throw error; }
    };
    const pending = this.queue.catch(() => {}).then(run);
    this.queue = pending;
    return pending;
  }
}

export function inputMethodBackend(binary: string, pid: number, macism?: string): InputMethodBackend {
  const run = <T>(action: string, state?: InputMethodState): Promise<T> => new Promise((resolve, reject) => {
    const terminalSwitch = action === 'select' && macism && state;
    const args = terminalSwitch ? [state.source] : action === 'list' ? [action]
      : [action, String(pid), ...(state ? [JSON.stringify(state)] : [])];
    execFile(terminalSwitch ? macism : binary, args, { timeout: 2500, maxBuffer: 128 * 1024, windowsHide: true }, (error, stdout, stderr) => {
      if (error) { reject(new Error(stderr.trim() || `输入法切换失败：${error.message}`)); return; }
      if (terminalSwitch) { resolve(undefined as T); return; }
      try { resolve(JSON.parse(stdout)); } catch { reject(new Error('输入法助手返回了无效数据')); }
    });
  });
  return { list: () => run<InputSource[]>('list'),
    select: async state => { await run('select', state); } };
}
