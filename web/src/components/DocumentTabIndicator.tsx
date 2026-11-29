import { useExistingDocumentSnapshot } from '../lib/useDocumentSession';

export default function DocumentTabIndicator({ path }: { path: string | null }) {
  const { dirty, conflict } = useExistingDocumentSnapshot(path);
  if (conflict) return <span className="dot" role="img" aria-label="磁盘版本不同，待审阅">⚠</span>;
  return dirty ? <span className="dot" aria-label="未保存的更改">●</span> : null;
}
