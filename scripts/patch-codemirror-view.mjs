import { readFile, writeFile } from 'node:fs/promises';

// CodeMirror 6.43's LIFO buffer reuse can remove a live iframe before reusing
// its widget DOM. Fresh zero-width buffers preserve source/selection semantics
// while allowing the existing widget to stay connected. Review on upgrades.
const root = new URL('../node_modules/@codemirror/view/', import.meta.url);
const { version } = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));
if (version !== '6.43.0') throw new Error(`Review the CodeMirror iframe-retention patch for ${version}`);
const before = `        let found = this.cache.find(WidgetBufferTile, undefined, 1 /* Reused.Full */);
        if (found)
            found.flags = flags;
        return found || new WidgetBufferTile(flags);`;
const after = `        // Shale: do not reorder old caret buffers across retained frames.
        return new WidgetBufferTile(flags);`;
for (const name of ['dist/index.js', 'dist/index.cjs']) {
  const path = new URL(name, root), source = await readFile(path, 'utf8');
  if (source.includes(after)) continue;
  if (source.split(before).length !== 2) throw new Error(`CodeMirror patch does not match ${name}`);
  await writeFile(path, source.replace(before, after));
}
console.log(`Applied CodeMirror ${version} iframe retention patch`);
