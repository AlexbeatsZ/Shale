import { describe, expect, it, vi } from 'vitest';
import {
  flushTabPositions,
  registerTabPositionFlusher,
  remapTabPosition,
  resolveTextAnchor,
  restoreTabPositions,
  sanitizeTabPosition,
  tabPositionsEqual,
} from './tabPositions';

describe('tabPositions', () => {
  it('sanitizes valid reading positions and drops malformed ones', () => {
    expect(sanitizeTabPosition({ kind: 'text', scrollAnchor: 120.4, scrollOffset: 12.6, scrollLeft: 0 })).toEqual({
      kind: 'text',
      scrollAnchor: 120,
      scrollOffset: 13,
    });
    expect(sanitizeTabPosition({ kind: 'text', scrollAnchor: -1, scrollOffset: 0 })).toBeUndefined();
    expect(sanitizeTabPosition({ kind: 'agent', atBottom: true })).toEqual({ kind: 'agent', atBottom: true });
    expect(sanitizeTabPosition({ kind: 'agent', messageId: 'msg-a-1234', charOffset: 42, offset: 8 })).toEqual({
      kind: 'agent',
      messageId: 'msg-a-1234',
      charOffset: 42,
      offset: 8,
    });
    expect(sanitizeTabPosition({ kind: 'agent' })).toBeUndefined();
    expect(sanitizeTabPosition({ kind: 'paged', page: 5, pageRatio: 1.5, zoom: 1.25 })).toEqual({
      kind: 'paged',
      page: 5,
      pageRatio: 1,
      zoom: 1.25,
    });
    expect(sanitizeTabPosition({ kind: 'paged', page: 0, pageRatio: 0 })).toBeUndefined();
    expect(sanitizeTabPosition({
      kind: 'virtual',
      stream: 'PDF',
      sourcePath: 'book/ch2.pdf',
      page: 3,
      pageRatio: 0.423456,
      pdfZoom: 1,
    })).toEqual({
      kind: 'virtual',
      stream: 'PDF',
      sourcePath: 'book/ch2.pdf',
      page: 3,
      pageRatio: 0.4235,
    });
    expect(sanitizeTabPosition({ kind: 'virtual', stream: '' })).toBeUndefined();
  });

  it('restores only positions belonging to currently open tab keys', () => {
    const restored = restoreTabPositions(
      {
        'notes/a.md': { kind: 'text', scrollAnchor: 80, scrollOffset: 4 },
        'notes/closed.md': { kind: 'text', scrollAnchor: 50, scrollOffset: 0 },
        'sidebar:tab-1': { kind: 'paged', page: 2, pageRatio: 0.25 },
        '__proto__': { kind: 'text', scrollAnchor: 1, scrollOffset: 0 },
      },
      ['notes/a.md', 'sidebar:tab-1'],
    );
    expect(Object.keys(restored)).toEqual(['notes/a.md', 'sidebar:tab-1']);
    expect(restored['notes/a.md']).toEqual({ kind: 'text', scrollAnchor: 80, scrollOffset: 4 });
    expect(restored['sidebar:tab-1']).toEqual({ kind: 'paged', page: 2, pageRatio: 0.25 });
  });

  it('remaps virtual document chapter sourcePath on rename and clears it on delete', () => {
    const pos = { kind: 'virtual' as const, stream: 'MD', sourcePath: 'book/ch1.md', line: 10, charOffset: 220, pdfZoom: 1.2 };
    expect(remapTabPosition(pos, p => p === 'book/ch1.md' ? 'book/01-intro.md' : p)).toEqual({
      ...pos,
      sourcePath: 'book/01-intro.md',
    });
    expect(remapTabPosition(pos, p => p === 'book/ch1.md' ? null : p)).toEqual({
      kind: 'virtual',
      stream: 'MD',
      pdfZoom: 1.2,
    });
  });

  it('resolves text anchor via unique context snippet after edits and falls back safely', () => {
    const edited = 'Added prefix paragraph.\n\nIntro line\nTarget equation $E=mc^2$ here\nEnd.';
    const snippet = 'Intro line\nTarget equation';
    const resolved = resolveTextAnchor(edited, 11, { text: snippet, offset: 11 });
    expect(edited.slice(resolved, resolved + 15)).toBe('Target equation');
    // Falls back gracefully to clamped offset when snippet is missing or ambiguous.
    expect(resolveTextAnchor('short', 999, { text: 'nonexistent', offset: 0 })).toBe(5);
  });

  it('compares positions and invokes registered flushers', () => {
    expect(tabPositionsEqual(
      { kind: 'paged', page: 2, pageRatio: 0.5 },
      { kind: 'paged', page: 2, pageRatio: 0.5 },
    )).toBe(true);
    expect(tabPositionsEqual(
      { kind: 'paged', page: 2, pageRatio: 0.5 },
      { kind: 'paged', page: 2, pageRatio: 0.6 },
    )).toBe(false);
    const fn = vi.fn();
    const stop = registerTabPositionFlusher(fn);
    flushTabPositions();
    expect(fn).toHaveBeenCalledTimes(1);
    stop();
    flushTabPositions();
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
