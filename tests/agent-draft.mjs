// Read the actual Markdown even when live-preview widgets hide source text.
export function draftEditor(scope) {
  const input = scope.locator('.agent-draft > .cm-host > .cm-editor > .cm-scroller > .cm-content');
  return {
    input,
    value: () => input.evaluate(el => el.cmTile.root.view.state.doc.toString()),
    fill: text => input.evaluate((el, text) => {
      const view = el.cmTile.root.view;
      view.focus();
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text },
        selection: { anchor: text.length }, userEvent: 'input.type' });
    }, text),
    select: (anchor, head) => input.evaluate((el, selection) => {
      el.cmTile.root.view.dispatch({ selection });
    }, { anchor, head }),
    press: key => input.press(key),
  };
}
