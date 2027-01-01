import { useExistingDocumentValue } from '../lib/useDocumentSession';

export default function DocumentTabIndicator({ path }: { path: string | null }) {
  const state = useExistingDocumentValue(path, doc => doc?.snapshot.conflict ? 'conflict' : doc?.snapshot.dirty ? 'dirty' : 'clean');
  if (state === 'conflict') return <span className="dot" role="img" aria-label="磁盘版本不同，待审阅">⚠</span>;
  return state === 'dirty' ? <span className="dot" aria-label="未保存的更改">●</span> : null;
}
