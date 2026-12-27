import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { AgentPage } from '@shale/markdown-core';
import { agentExcerpt } from '../lib/agentTabs';
import Icon from './Icon';
import '../styles/agent-turn-nav.css';

type Props = { active?: boolean; bookmarks: string[]; toggleBookmark(id: string): void; page: AgentPage; log: RefObject<HTMLDivElement>; onNavigate?: () => void };

export function scrollToTurn(root: HTMLElement, item: HTMLElement) {
  root.scrollTop += item.getBoundingClientRect().top - root.getBoundingClientRect().top - 14;
}

export default function AgentTurnNav(props: Props) {
  return <TurnRail key={props.page.id} {...props} />;
}

function TurnRail({ page, log, onNavigate, bookmarks, toggleBookmark, active: visible = true }: Props) {
  const turns = useMemo(() => page.messages.flatMap((message, i) => {
    if (message.role !== 'user') return [];
    const next = page.messages[i + 1];
    return [{ id: message.id, question: agentExcerpt(message.text), answer: next?.role === 'assistant' ? agentExcerpt(next.text) : '' }];
  }), [page.messages]);
  const saved = useMemo(() => new Set(bookmarks), [bookmarks]);
  const [active, setActive] = useState(0);
  const [preview, setPreview] = useState<{ index: number; top: number }>();
  const rail = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  const jump = useRef<number>();

  useLayoutEffect(() => {
    const root = log.current;
    if (!visible || !root || !turns.length) return;
    const questions = root.querySelectorAll<HTMLElement>('.agent-message.user');
    function update() {
      if (!root || !questions.length) return;
      setHeight(root.clientHeight);
      // Several of the final questions may share the same clamped scroll position.
      if (jump.current === root.scrollTop) return;
      jump.current = undefined;
      if (root.scrollHeight - root.clientHeight - root.scrollTop <= 1) {
        setActive(questions.length - 1);
        return;
      }
      const line = root.getBoundingClientRect().top + Math.min(80, root.clientHeight / 5);
      let low = 0, high = questions.length;
      while (low + 1 < high) {
        const mid = (low + high) >> 1;
        if (questions[mid].getBoundingClientRect().top <= line) low = mid;
        else high = mid;
      }
      setActive(low);
    }
    const observer = new ResizeObserver(update);
    observer.observe(root);
    if (root.firstElementChild) observer.observe(root.firstElementChild);
    root.addEventListener('scroll', update);
    update();
    return () => { observer.disconnect(); root.removeEventListener('scroll', update); };
  }, [log, turns, visible]);

  useLayoutEffect(() => {
    const list = rail.current;
    const item = list?.children[active] as HTMLElement | undefined;
    if (!visible || !list || !item) return;
    if (item.offsetTop < list.scrollTop || item.offsetTop + item.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = item.offsetTop - (list.clientHeight - item.offsetHeight) / 2;
    }
  }, [active, height, turns, visible]);

  if (!turns.length) return null;
  const show = (index: number, item: HTMLElement) => {
    const rect = item.getBoundingClientRect();
    setPreview({ index, top: rect.top + rect.height / 2 - log.current!.getBoundingClientRect().top });
  };
  const navigate = (index: number) => {
    const root = log.current;
    const item = root?.querySelectorAll<HTMLElement>('.agent-message.user')[index];
    if (!root || !item) return;
    onNavigate?.();
    scrollToTurn(root, item);
    jump.current = root.scrollTop;
    setActive(index);
    setPreview(undefined);
  };
  const turn = preview && turns[preview.index];
  return <nav className="agent-turn-nav" aria-label="对话轮次"
    onPointerLeave={() => setPreview(undefined)}
    onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setPreview(undefined); }}
    onKeyDown={e => { if (e.key === 'Escape') setPreview(undefined); }}>
    <div className="agent-turn-rail" ref={rail} onScroll={() => setPreview(undefined)}>
      {turns.map(({ id, question }, index) => (
        <button type="button" key={id} className="agent-turn-mark" aria-current={active === index}
          aria-label={`第 ${index + 1} 轮，${question.slice(0, 80)}`}
          data-saved={saved.has(id)} data-distance={Math.min(4, Math.abs(index - (preview?.index ?? active)))}
          onPointerEnter={e => { if (e.pointerType !== 'touch') show(index, e.currentTarget); }}
          onFocus={e => { if (e.currentTarget.matches(':focus-visible')) show(index, e.currentTarget); }}
          onClick={() => navigate(index)} />
      ))}
    </div>
    {preview && turn && <div className="agent-turn-preview" style={{ top: `clamp(min(62px, 50%), ${preview.top}px, max(50%, 100% - 62px))` }}>
      <div className="agent-turn-heading">
        <strong>{turn.question}</strong>
        <button type="button" className="agent-turn-bookmark" aria-pressed={saved.has(turn.id)}
          title={saved.has(turn.id) ? '取消本轮书签' : '在本机标记本轮'}
          onClick={() => toggleBookmark(turn.id)}><Icon name="bookmark" size={16} /></button>
      </div>
      {turn.answer && <div className="agent-turn-summary">{turn.answer}</div>}
    </div>}
  </nav>;
}
