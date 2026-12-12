import { useRef, type ReactNode } from 'react';
import { usePresence } from '../lib/motion';

/** The bottom operation message. Keeps its last content while the exit fade plays. */
export default function Snackbar({ open, busy = false, onDismiss, children }: {
  open: boolean;
  busy?: boolean;
  onDismiss?: () => void;
  children: ReactNode;
}) {
  const presence = usePresence(open);
  const last = useRef({ busy, onDismiss, children });
  if (open) last.current = { busy, onDismiss, children };
  if (!open && !presence.mounted) return null;
  const exiting = !open;
  const shown = last.current;
  return <div className={shown.busy ? 'toast is-busy' : 'toast'} role={!exiting ? (shown.onDismiss ? 'alert' : 'status') : undefined}
    data-motion={exiting ? 'exit' : undefined} aria-hidden={exiting || undefined}>
    <span className="toast-text">{shown.children}</span>
    {shown.onDismiss && <button type="button" className="toast-dismiss" onClick={shown.onDismiss} aria-label="关闭提示">关闭</button>}
  </div>;
}
