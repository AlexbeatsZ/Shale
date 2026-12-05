import { createContext, useContext, useLayoutEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';

export type SidebarMemory = Map<string, unknown>;
const Context = createContext<SidebarMemory | null>(null);

/** The sidebar owns one in-memory value per open tab, never a disk preference. */
export function SidebarPanelState({ memory, panel, children }: { memory: SidebarMemory; panel: string; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const host = root.current!;
    const scrolls = new Map<HTMLElement, number>();
    const seen = new WeakSet<HTMLElement>();
    const elements = () => [...host.querySelectorAll<HTMLElement>('.sidebar-body')];
    const key = (index: number) => `scroll:${panel}:${index}`;
    const restore = () => elements().forEach((element, index) => {
      if (!seen.has(element)) {
        seen.add(element);
        const saved = memory.get(key(index));
        if (typeof saved === 'number') scrolls.set(element, saved);
      }
      const top = scrolls.get(element);
      if (top !== undefined && element.scrollHeight >= top + element.clientHeight) {
        element.scrollTop = top; scrolls.delete(element);
      }
    });
    const remember = (event: Event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement) || scrolls.has(target)) return;
      const index = elements().indexOf(target);
      if (index >= 0) memory.set(key(index), target.scrollTop);
    };
    const observer = new MutationObserver(restore);
    observer.observe(host, { childList: true, subtree: true }); restore();
    const resize = new ResizeObserver(restore); resize.observe(host.parentElement ?? host);
    host.addEventListener('scroll', remember, true);
    return () => {
      elements().forEach((element, index) => { if (!scrolls.has(element)) memory.set(key(index), element.scrollTop); });
      observer.disconnect(); resize.disconnect(); host.removeEventListener('scroll', remember, true);
    };
  }, [memory, panel]);
  return <Context.Provider value={memory}><div ref={root} className="sidebar-panel-state">{children}</div></Context.Provider>;
}

export function useSidebarValue<T>(key: string, initial: () => T): [T, Dispatch<SetStateAction<T>>] {
  const memory = useContext(Context);
  const [value, update] = useState<T>(() => memory?.has(key) ? memory.get(key) as T : initial());
  return [value, next => update(previous => {
    const value = typeof next === 'function' ? (next as (value: T) => T)(previous) : next;
    memory?.set(key, value); return value;
  })];
}

export function RememberedDetails({ identity, children, className }: { identity: string; children: ReactNode; className: string }) {
  const [open, setOpen] = useSidebarValue(`details:${identity}`, () => true);
  return <details open={open} className={className} onClick={event => {
    if (!(event.target as Element).closest('summary')) return;
    event.preventDefault(); setOpen(previous => !previous);
  }}>{children}</details>;
}
