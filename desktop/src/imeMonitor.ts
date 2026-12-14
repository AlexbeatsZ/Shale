import type { IpcMainEvent, IpcMainInvokeEvent, WebContents } from 'electron';

export type ContextState = 'inactive' | 'ready' | 'missing' | 'marked';
export interface MacContext { inspect(): ContextState; source(): string; kind(): 'layout' | 'input-method' | 'unknown'; notification: string }
export const imeEvents = [
  'focus', 'blur', 'editable', 'command', 'composition-start', 'composition-update', 'composition-end',
  'main', 'split', 'sidebar', 'live', 'reading', 'source', 'visual', 'composition-interrupted',
  'composition-reset', 'plain-input', 'repair', 'restored', 'superseded', 'limit', 'probe-error',
] as const;
export type ImeEvent = typeof imeEvents[number];
type Area = 'editor' | 'web' | 'system';
type Event = ImeEvent | ContextState | 'layout' | 'input-method' | 'unknown' | 'focus-lost' | 'normal' | 'insert' | 'release'
  | 'switch-start' | 'switch-done' | 'switch-failed' | 'switch-cancelled' | 'already-english';
type Entry = { time: number; area: Area; event: Event; count: number; guest?: number };

// A closed vocabulary at the IPC boundary. No URLs, paths, source IDs, key
// names, text, selected ranges or caller-supplied objects enter the history.
export class ImeHistory {
  private entries: Entry[] = [];
  record(area: Area, event: Event, guest?: number) {
    const time = Date.now(), last = this.entries.at(-1);
    if (last && last.area === area && last.guest === guest && last.event === event && time - last.time < 1500) {
      last.count++;
      return;
    }
    if (this.entries.length === 512) this.entries.shift();
    this.entries.push({ time, area, event, count: 1, ...(guest === undefined ? {} : { guest }) });
  }
  snapshot() { return this.entries.map(entry => ({ ...entry })); }
  attach(contents: WebContents, area: 'editor' | 'web', context: MacContext, focused: () => boolean,
    onComposition: () => void) {
    const guest = area === 'web' ? contents.id : undefined;
    let last: ContextState | undefined;
    contents.ipc.handle('ime:inspect', (event: IpcMainInvokeEvent) => {
      if (event.senderFrame !== contents.mainFrame || !focused()) return 'inactive';
      const state = context.inspect();
      if (last !== state) {
        this.record(area, state, guest);
        if (state === 'missing') this.record('system', context.kind());
      }
      last = state;
      return state;
    });
    contents.ipc.on('ime:event', (event: IpcMainEvent, name: ImeEvent) => {
      if (event.senderFrame !== contents.mainFrame || !imeEvents.includes(name)) return;
      if (name === 'composition-start' && area === 'editor') onComposition();
      if (name === 'blur' || name === 'focus') last = undefined;
      this.record(area, name, guest);
    });
  }
}
