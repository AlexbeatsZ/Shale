import { useRef, type ReactNode } from 'react';
import { usePresence } from '../lib/motion';

/** The bottom operation message. Keeps its last content while the exit fade plays. */
export default function Snackbar({ open, busy = false, children }: { open: boolean; busy?: boolean; children: ReactNode }) {
  const presence = usePresence(open);
  const last = useRef({ busy, children });
  if (open) last.current = { busy, children };
  if (!open && !presence.mounted) return null;
  const exiting = !open;
  const shown = last.current;
  return <div className={shown.busy ? 'toast is-busy' : 'toast'} role={shown.busy && !exiting ? 'status' : undefined}
    data-motion={exiting ? 'exit' : undefined} aria-hidden={exiting || undefined}>
    {shown.children}
  </div>;
}
