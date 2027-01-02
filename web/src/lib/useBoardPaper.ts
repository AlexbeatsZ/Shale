import { useLayoutEffect, useMemo, useRef, type RefObject } from 'react';
import { appendedItems, boardBlocks, type BoardItem, type Block } from './board';
import { growPaper, initialPaper, paperForItems, type BoardPaper } from './boardPaper';
import { useStore } from './store';

export function useBoardPaper(path: string, items: BoardItem[], content: RefObject<HTMLDivElement | null>, resizing: boolean) {
  const saved = useStore(s => s.boardPapers[path] ?? initialPaper);
  const remember = useStore(s => s.rememberBoardPaper);
  const measured = useRef<{ items: BoardItem[]; paper: BoardPaper }>();
  const paper = useMemo(() => {
    const prior = measured.current;
    const added = prior && prior.paper.width <= saved.width && prior.paper.height <= saved.height
      ? appendedItems(prior.items, items) : undefined;
    return paperForItems(saved, added ?? items);
  }, [saved, items]);
  const text = boardBlocks(items);

  useLayoutEffect(() => {
    measured.current = { items, paper };
    if (paper !== saved) remember(path, paper);
  }, [path, items, paper, saved, remember]);

  // Observe unscaled layout, including late image/font loads. Never use the
  // transformed screen rectangle or a temporary width from an unfinished drag.
  useLayoutEffect(() => {
    if (resizing || !content.current) return;
    const blocks = new Map<string, Block>();
    for (const item of text) if (item.source.trim()) blocks.set(item.id, item);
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
  }, [path, text, paper, resizing, content, remember]);

  return paper;
}
