// The log owns scrolling for every message, including nested table editors.
// Use rendered DOM rather than a source offset: the height map can still
// contain estimates for a diagram or a whole range of newly mounted lines.
function blockAt(parent: Element, y: number): Element | undefined {
  const children = parent.children;
  let low = 0, high = children.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (children[mid].getBoundingClientRect().bottom <= y) low = mid + 1;
    else high = mid;
  }
  return children[low];
}

export function preserveAgentScroll(log: HTMLElement, following: () => boolean, paused: () => boolean = () => false) {
  const column = log.firstElementChild!;
  let previousTop = log.scrollTop, upward = false;
  // A user gesture owns the next scroll event. Do not apply the old content
  // anchor to that event, otherwise the anchor correction fights the wheel or
  // touch gesture and appears as a page that keeps being pulled downward.
  let userScroll = false;
  type Anchor = { node: Element; edge: 'top' | 'bottom'; offset: number };
  let anchor: Anchor | undefined, preceding: Anchor | undefined;

  function capture() {
    anchor = preceding = undefined;
    // The first upward scroll arrives before React turns off bottom follow.
    if (paused() || (following() && !upward) || !log.scrollTop || !log.clientHeight) return;
    const viewport = log.getBoundingClientRect();
    // Favor text already on screen, away from the edge where new blocks
    // are entering. A placeholder may be well inside the viewport by now.
    const y = viewport.top + log.clientHeight * (upward ? 0.8 : 0.2);
    const message = blockAt(column, y);
    const content = message?.querySelector('.agent-md .cm-content');
    const node = content && (blockAt(content, y) ?? content.lastElementChild);
    if (!node || node.classList.contains('cm-gap')) return;
    const rect = node.getBoundingClientRect();
    if (rect.top >= viewport.bottom || rect.bottom <= viewport.top) return;
    const origin = viewport.top - log.scrollTop;
    anchor = { node, edge: 'top', offset: rect.top - origin };
    // A tall preview can push the anchor out of CodeMirror's rendered range
    // before resize delivery. Its lower edge still marks the following text.
    let block = node.previousElementSibling;
    while (block?.classList.contains('cm-line')) block = block.previousElementSibling;
    if (block && !block.classList.contains('cm-gap')) {
      preceding = { node: block, edge: 'bottom', offset: block.getBoundingClientRect().bottom - origin };
    }
  }

  function restore() {
    if (paused()) { previousTop = log.scrollTop; anchor = preceding = undefined; return; }
    if (userScroll) {
      userScroll = false;
      previousTop = log.scrollTop;
      anchor = preceding = undefined;
      capture();
      return;
    }
    if (log.scrollTop !== previousTop) upward = log.scrollTop < previousTop;
    const target = anchor?.node.isConnected ? anchor : preceding;
    if (target && !following() && log.scrollTop && log.clientHeight &&
        Math.abs(log.scrollTop - previousTop) < log.clientHeight && log.contains(target.node)) {
      // Compare content coordinates, so wheel momentum between measurement
      // and paint is preserved. Never restore an absolute scrollTop.
      const offset = target.node.getBoundingClientRect()[target.edge] - log.getBoundingClientRect().top + log.scrollTop;
      const delta = offset - target.offset;
      if (Math.abs(delta) >= 0.5) log.scrollTop += delta;
    }
    previousTop = log.scrollTop;
    capture();
  }

  function onScroll(event: Event) {
    // The scroll event queued by our own adjustment may arrive after math
    // has reflowed again. Settle that change before choosing a new anchor.
    if (event.target === log) restore();
  }

  const onUserScroll = (event: Event) => {
    if (event.type === 'keydown' && !['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes((event as KeyboardEvent).key)) return;
    userScroll = true;
    anchor = preceding = undefined;
  };

  // Capture before the individual editors handle scroll and replace gaps.
  // ResizeObserver runs after layout and before the new frame is painted.
  log.dataset.agentScrollAnchor = '';
  log.addEventListener('scroll', onScroll, { capture: true, passive: true });
  for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown'])
    log.addEventListener(type, onUserScroll, { capture: true, passive: true });
  const observer = new ResizeObserver(restore);
  observer.observe(column);
  return () => {
    observer.disconnect();
    log.removeEventListener('scroll', onScroll, true);
    for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown'])
      log.removeEventListener(type, onUserScroll, true);
    delete log.dataset.agentScrollAnchor;
  };
}
