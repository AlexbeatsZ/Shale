import MatchLabel from './MatchLabel';
import { matchName, useSearch } from '../lib/search';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useExitGhost } from '../lib/exitGhost';
import { useStore } from '../lib/store';
import { pruneDescendants } from '../lib/tree';
import { formatUserError } from '../lib/userError';
import Icon from './Icon';

/**
 * Shale's "Move file to…" folder suggester: type to filter folders, ↑↓ to
 * navigate, ↵ to move into the highlighted folder, shift+↵ to create the typed
 * folder and move there, esc to dismiss. Driven by store.movePath.
 */
export default function FolderPicker() {
  const movePath = useStore((s) => s.movePath);
  const setMovePath = useStore((s) => s.setMovePath);
  const { entries, settings: searchConfig } = useSearch();
  const movePaths = useStore((s) => s.movePaths);
  const notify = useStore((s) => s.notify);

  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const exitRef = useExitGhost<HTMLDivElement>('folder-picker');
  const listRef = useRef<HTMLDivElement>(null);

  // movePath is a single path (string) or several (array, bulk move).
  const froms = useMemo(
    () => (movePath == null ? [] : pruneDescendants(Array.isArray(movePath) ? movePath : [movePath])),
    [movePath],
  );
  const single = froms.length === 1 ? froms[0] : null;
  const currentDir = single && single.includes('/') ? single.slice(0, single.lastIndexOf('/')) : '';

  // Root + every folder, minus targets that would move a folder into itself or a
  // descendant of any source (and, for a single item, its own folder — a no-op).
  const folders = useMemo(() => {
    const all = ['', ...entries.filter((e) => e.kind === 'folder').map((e) => e.path)];
    return all.filter((f) => {
      if (single !== null && f === currentDir) return false;
      if (froms.some((src) => f === src || f.startsWith(`${src}/`))) return false;
      return true;
    });
  }, [entries, froms, single, currentDir]);

  const lc = q.trim().toLowerCase();
  const matches = useMemo(
    () =>
      folders
        .flatMap((f) => {
          const match = matchName(lc, f || '/');
          return match ? [{ f, score: match.score }] : [];
        })
        .sort((a, b) => b.score - a.score)
        .map((x) => x.f),
    [folders, lc, searchConfig],
  );

  // shift+↵ creates a new folder — offer it when the typed name isn't an exact match.
  const typed = q.trim().replace(/^\/+|\/+$/g, '');
  const canCreate = typed.length > 0 && !folders.some((f) => f.toLowerCase() === typed.toLowerCase());

  useEffect(() => {
    setQ('');
    setSel(0);
  }, [movePath]);
  useEffect(() => setSel(0), [q]);
  useEffect(() => {
    listRef.current?.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
  }, [sel]);

  if (!movePath || !froms.length) return null;

  const move = async (folder: string) => {
    const targetDir = folder.replace(/\/+$/, '');
    setMovePath(null);
    const items: { from: string; to: string }[] = [];
    for (const src of froms) {
      const b = src.split('/').pop()!;
      const to = targetDir ? `${targetDir}/${b}` : b;
      if (to === src) continue; // already in the chosen folder
      if (targetDir === src || targetDir.startsWith(`${src}/`)) continue; // into self/descendant
      items.push({ from: src, to });
    }
    const dest = folder || '仓库根目录';
    if (!items.length) {
      useStore.getState().setSelected([]);
      return;
    }
    try {
      const { moved, failed } = await movePaths(items);
      useStore.getState().setSelected([]);
      if (failed.length) {
        const first = failed[0];
        const reason = formatUserError(first.error, '移动失败');
        notify(moved.length
          ? `已移动 ${moved.length} 项至 ${dest}，${failed.length} 项失败：${first.from}（${reason}）`
          : failed.length === 1 ? reason : `${failed.length} 项移动失败：${first.from}（${reason}）`);
      } else if (moved.length) {
        notify(moved.length > 1 ? `已移动 ${moved.length} 项至 ${dest}` : `已移动至 ${dest}`);
      }
    } catch (e) {
      notify(formatUserError(e, '移动失败'));
    }
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Tab' && matches[sel] !== undefined) {
      e.preventDefault();
      setQ(matches[sel]);
      return;
    }
    if (e.key === 'Escape') setMovePath(null);
    else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSel((s) => Math.min(s + 1, matches.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSel((s) => Math.max(s - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (e.shiftKey && canCreate) move(typed);
      else if (matches[sel] !== undefined) move(matches[sel]);
      else if (canCreate) move(typed);
    }
  };

  return (
    <div ref={exitRef} className="modal-bg" onClick={() => setMovePath(null)}>
      <div className="modal folder-picker-modal" role="dialog" aria-modal="true" aria-label="移动到文件夹" onClick={(e) => e.stopPropagation()}>
        <div className="palette-search-row">
          <Icon name="search" size={16} />
          <input
            className="palette-input"
            role="combobox"
            aria-expanded="true"
            aria-controls="folder-picker-list"
            aria-label="文件夹名称"
            placeholder={froms.length > 1 ? `移动 ${froms.length} 项至哪个文件夹？` : "输入文件夹名称"}
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onKey}
          />
          {q && (
            <button type="button" className="tool-btn" aria-label="清空输入" onClick={() => setQ('')}>
              <Icon name="x" size={15} />
            </button>
          )}
        </div>
        <div className="palette-list" id="folder-picker-list" role="listbox" ref={listRef}>
          {matches.map((f, i) => (
            <div
              key={f || '/'}
              role="option"
              aria-selected={i === sel}
              className={`palette-item ${i === sel ? 'sel' : ''}`}
              onMouseEnter={() => setSel(i)}
              onClick={() => move(f)}
            >
              <span>
                <MatchLabel text={f || '/'} ranges={matchName(q, f || '/')?.matches} />
              </span>
            </div>
          ))}
          {canCreate && (
            <div role="option" aria-selected={sel === -1} className="palette-item" onMouseEnter={() => setSel(-1)} onClick={() => move(typed)}>
              <span>创建「{typed}」</span>
              <kbd className="kbd">⇧↵</kbd>
            </div>
          )}
          {matches.length === 0 && !canCreate && <div className="palette-empty">无文件夹</div>}
        </div>
        <div className="palette-footer">
          <span>
            <kbd className="kbd">↑↓</kbd> 导航
          </span>
          <span>
            <kbd className="kbd">↵</kbd> 移动
          </span>
          <span>
            <kbd className="kbd">⇧↵</kbd> 创建
          </span>
          <span>
            <kbd className="kbd">Esc</kbd> 关闭
          </span>
        </div>
      </div>
    </div>
  );
}
