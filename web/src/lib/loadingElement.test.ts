import { describe, expect, it } from 'vitest';
import { createLoadingElement, loadingClassName } from './loadingElement';

/** Minimal element stand-in: the helper only needs className, attributes and append. */
function fakeDocument() {
  const create = (tag: string) => {
    const attributes = new Map<string, string>();
    const children: unknown[] = [];
    return { tag, className: '', children, attributes,
      setAttribute: (name: string, value: string) => attributes.set(name, value),
      append: (...nodes: unknown[]) => children.push(...nodes) };
  };
  return { createElement: create } as unknown as Document;
}

describe('loading element', () => {
  it('shares size classes with LoadingIndicator', () => {
    expect(loadingClassName()).toBe('material-loading');
    expect(loadingClassName('compact')).toBe('material-loading is-compact');
    expect(loadingClassName('inline')).toBe('material-loading is-inline');
  });

  it('builds the indicator with a non-visual label and no text', () => {
    const host = createLoadingElement(fakeDocument(), { size: 'inline', label: '正在渲染公式' }) as unknown as {
      tag: string; className: string; children: { tag: string; attributes: Map<string, string>; children: unknown[] }[];
    };
    expect(host.tag).toBe('span');
    expect(host.className).toBe('material-loading is-inline');
    expect(host.children).toHaveLength(1);
    expect(host.children[0].tag).toBe('m3e-loading-indicator');
    expect(host.children[0].attributes.get('label')).toBe('正在渲染公式');
    expect(host.children[0].children).toHaveLength(0);
  });
});
