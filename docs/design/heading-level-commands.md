# Native heading level commands

The native registry exposes `editor:promote-headings` (提升标题层次) and
`editor:demote-headings` (降低标题层次), based on the user's corresponding
`07模板/Cmd-提升 标题层次.md` and `Cmd-降低 标题层次.md` templates.
Command palette, shortcut settings and configured-menu command actions use the
same two definitions; no template engine or duplicate command registry is required.

With a primary selection, adjust all included ATX H1–H6 markers by exactly one.
An H1 blocks the whole promotion; an H6 blocks the whole demotion, preserving
relative hierarchy rather than clamping individual headings. Without selection,
inspect only the cursor line. Partially selected hash markers and the line at an
exclusive selection end are not changed. Secondary selections map through the
same transaction but do not expand the primary operation's scope.

Reuse the view's full `syntaxModel`, core metadata exclusions and formula ranges.
Code, YAML, comments, HTML and formulas are protected. Underlined prose and the
independent seven-hash BodyHeading syntax do not participate. Valid ordinary
headings inside quote/list containers retain their existing container prefixes.
Tab-delimited ATX headings are recognized by the same shared grammar extension
used in CodeMirror and the source model; marker-only edits retain the tabs.
The native behavior deliberately avoids the templates' literal-regex changes to
examples inside code or metadata.

Only one hash is inserted or removed per target; indentation, title text,
inter-marker whitespace, closing hashes, BOM and source line endings are retained.
One CodeMirror transaction follows the existing DocumentSession history and
autosave path. Selection direction and positions map with the source changes.
The command does not invoke Linter or explicitly save/format the document. Normal
manual-save formatting still follows the user's independent Linter configuration.

Commands require a focused editable Markdown view, reject stale-Vault sessions
and document conflicts, and act on the focused split view rather than assuming
the main store's active file. There are no default shortcuts.

Validation remains static only: TypeScript, isolated bundles and prepared
`web/src/lib/headingLevels.test.ts` regression source. No unit/browser/server/
Electron execution, live-Vault edits or portable package is authorized by this task.

## Explicit body heading command (2026-11-22)

`editor:set-heading-7` exposes 设为 7 级标题（正文内标题） through the same native
catalog, palette, shortcut settings and configured menus as levels 0–6.
It calls the existing `toggleLineStyle(view, 7)` and sets `####### ` (level 0 removes it);
BodyHeading parsing/rendering already supports this syntax. Explicit level 0–6 commands
also accept an existing BodyHeading so it can be converted back to a paragraph or ordinary heading. The old
`obsidian-heading-shifter:apply-heading7` ID resolves to the new command so imported
bindings work too. Promote/demote still operate only on H1–H6.

## Inline formula prose (PRD 1.62, 2026-11-25)

Explicit level 0–7 commands and menu actions share `toggleLineStyle`. A line
containing single-line inline math remains editable prose, including
`Wigner 的 $2k+1$ 规则`; inserting/removing heading markers must retain its TeX.
The previous blanket formula-overlap exclusion incorrectly blocked such lines.
Standalone/display and multiline formula source remains protected, as do code
and YAML. Option/Alt digit resolution still uses the existing physical key-code
normalization and the user's bindings; no new default shortcuts are introduced.

## Executed H7/inline-title regression (2026-11-29)

H7 stays excluded from automatic hierarchy changes. Structural H1–H6 containing
inline math/code/footnotes/tags remain eligible after the shared heading metadata
fix; marker-only edits, protected code/formulas and shared undo still apply.
The previously prepared unit sources now run under PRD1.84: focused heading/body
suites pass (20 cases together with metadata/outline checks).

## 标题与列表互斥（PRD1.122，2026-12-10）

显式设置 H1–H7 与切换有序/无序列表复用 `toggleLineStyle`，转换时替换已有标题、项目符号、编号及任务框，不叠加两种样式。例如 `- [x] 内容` 设为H7得到 `####### 内容`；H7切到无序列表得到 `- 内容`。已有叠加标记在本次显式转换时一起归一，正文、行内公式、缩进和引用容器保留；代码/YAML/独立公式仍受保护。取消标题只去标题标记，不取消列表。操作为一次源事务，可一次撤销；不改用户默认快捷键。

跨项目复用前重新审查本目录设计，不能直接复制命令和保护边界。
