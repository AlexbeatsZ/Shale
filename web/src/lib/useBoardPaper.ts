import { useLayoutEffect, useMemo, type RefObject } from 'react';
import type { BoardItem, Block } from './board';
import { growPaper, initialPaper, paperForItems } from './boardPaper';
import { useStore } from './store';

export function useBoardPaper(path: string, items: BoardItem[], content: RefObject<HTMLDivElement | null>, resizing: boolean) {
  const saved = useStore(s => s.boardPapers[path] ?? initialPaper);
  const remember = useStore(s => s.rememberBoardPaper);
  const paper = useMemo(() => paperForItems(saved, items), [saved, items]);

  useLayoutEffect(() => {
    if (paper !== saved) remember(path, paper);
  }, [path, paper, saved, remember]);

  // Observe unscaled layout, including late image/font loads. Never use the
  // transformed screen rectangle or a temporary width from an unfinished drag.
  useLayoutEffect(() => {
    if (resizing || !content.current) return;
    const blocks = new Map<string, Block>();
    for (const item of items) if (item.kind === 'text' && item.source.trim()) blocks.set(item.id, item);
    if (!blocks.size) return;
    const observer = new ResizeObserver(entries => {
      let next = paper;
      for (const { target, contentRect } of entries) {
        const block = blocks.get((target as HTMLElement).dataset.block!);
        if (!block || !contentRect.width) continue;
        next = growPaper(next, block.x + contentRect.width, block.y + contentRect.height);
      }
      if (next !== paper) remember(path, next);
    });
    for (const el of content.current.querySelectorAll<HTMLElement>(':scope > [data-block]')) {
      if (blocks.has(el.dataset.block!)) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [path, items, paper, resizing, content, remember]);

  return paper;
}
