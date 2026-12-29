import { readFile, writeFile } from 'node:fs/promises';

// CodeMirror 6.43's LIFO buffer reuse can remove a live iframe before reusing
// its widget DOM. Fresh zero-width buffers preserve source/selection semantics
// while allowing the existing widget to stay connected. Review on upgrades.
const root = new URL('../node_modules/@codemirror/view/', import.meta.url);
const { version } = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));
if (version !== '6.43.0') throw new Error(`Review the CodeMirror iframe and scrolling patches for ${version}`);
const before = `        let found = this.cache.find(WidgetBufferTile, undefined, 1 /* Reused.Full */);
        if (found)
            found.flags = flags;
        return found || new WidgetBufferTile(flags);`;
const after = `        // Shale: do not reorder old caret buffers across retained frames.
        return new WidgetBufferTile(flags);`;
// Each chat message is a separate EditorView. Only the outer log can
// anchor their combined layout, even when the pointer is in the gutter.
// Sampling a short monospace line as the default shrinks every offscreen
// line at once. Use CM's own plain measuring line for the conversation log.
// Visible blocks still use their real geometry, including code and diagrams.
const sampleBefore = 'let lineMeasure = this.tile.blockTiles(tile => {';
const sampleAfter = 'let lineMeasure = this.view.dom.closest(".agent-log") ? null : this.tile.blockTiles(tile => {';
const anchorBefore = 'if ((diff > 1 || diff < -1) &&';
const anchorAfter = 'if (!scroll?.hasAttribute("data-agent-scroll-anchor") && (diff > 1 || diff < -1) &&';
// Like a selection outside the viewport, a mounted diagram needs only its
// own line. Replacing that line with a gap tears down its sandboxed SVG frame.
const viewportBefore = '        this.viewports = viewports.sort((a, b) => a.from - b.from);';
const viewportAfter = `        for (let set of this.stateDeco) {
            if (!set.shaleDiagramLines) continue;
            for (let pos of set.shaleDiagramLines) {
                if (pos < 0 || pos > this.state.doc.length) continue;
                if (viewports.some(({from, to}) => pos >= from && pos <= to)) continue;
                let block = this.lineBlockAt(pos);
                if (block.from === pos && block.to === this.state.doc.lineAt(pos).to)
                    viewports.push(new Viewport(block.from, block.to));
            }
        }
` + viewportBefore;
for (const name of ['dist/index.js', 'dist/index.cjs']) {
  const path = new URL(name, root), source = await readFile(path, 'utf8');
  let updated = source;
  for (const [from, to] of [[before, after], [sampleBefore, sampleAfter], [anchorBefore, anchorAfter], [viewportBefore, viewportAfter]]) {
    if (updated.includes(to)) continue;
    if (updated.split(from).length !== 2) throw new Error(`CodeMirror patch does not match ${name}`);
    updated = updated.replace(from, to);
  }
  if (updated !== source) await writeFile(path, updated);
}
console.log(`Applied CodeMirror ${version} iframe retention and agent scroll patches`);
