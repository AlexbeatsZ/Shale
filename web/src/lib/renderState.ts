import { StateEffect, StateField } from '@codemirror/state';

export const setLivePreviewEnabled = StateEffect.define<boolean>();

export const livePreviewState = StateField.define<boolean>({
  create: () => true,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setLivePreviewEnabled)) return e.value;
    return value;
  },
});

/**
 * Reading mode = the SAME Live Preview pipeline, read-only: when set, the
 * caret/selection never reveals raw syntax, so everything stays rendered.
 */
export const setLivePreviewReadonly = StateEffect.define<boolean>();

export const livePreviewReadonly = StateField.define<boolean>({
  create: () => false,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setLivePreviewReadonly)) return e.value;
    return value;
  },
});

/** Explicitly opt a fenced HTML block into sandbox execution, independently of editing. */
export const requestHtmlRender = StateEffect.define<number>();

/** Positions (opening-fence line starts) whose ```html block is rendered. */
export const htmlRenderedState = StateField.define<readonly number[]>({
  create: () => [],
  update(value, tr) {
    let v = tr.docChanged ? value.map((p) => tr.changes.mapPos(p, 1)) : value;
    for (const e of tr.effects) {
      if (e.is(requestHtmlRender) && !v.includes(e.value)) v = [...v, e.value];
    }
    return v;
  },
});
