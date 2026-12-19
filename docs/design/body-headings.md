# Native body-local headings

## Contract (2026-10-22)

`####### 标题` replaces the personal `> **标题**` convention recognized by
Shale Plus custom-heading references. Exactly seven hashes plus a space/tab
(or an empty title while typing) define a single-line body title. Eight hashes,
seven without a separator, code, HTML blocks, comments and YAML are not indexed
as titles. Inline Markdown and optional ATX closing hashes are supported.

Shale renders body headings with the ordinary body font size,
the existing bold weight, a neutral 3px text-color rule and 24px inline padding.
It has no H1–H6 label or larger structural-heading typography. Live editing,
reading, note embeds, Canvas and print all use MarkdownView. Editable title text
remains native CodeMirror content; only the hash markers are concealed away
from the active line. Reading never reveals them. Line spacing uses measured
padding rather than margins. The no-JavaScript public fallback uses the same
title classification and theme class.

## Parsing, formatting and references

- `markdown-core/bodyHeadings.ts` defines one `BodyHeading` Lezer extension for
  the shared source grammar and CodeMirror language support. It interrupts an
  ordinary paragraph and retains quote/list containers and source positions.
- Shared `extractMetadata` includes these titles with `level: 7, kind: body`.
  Seven is a metadata/section-boundary rank, not a structural Linter level.
  Existing catalog search, current-document heading search, `[[note#title]]`
  completion/navigation and `![[note#title]]` fragment embeds reuse this metadata.
  Body fragments end at the next body title or any H1–H6 title; normal heading
  fragments retain their existing section boundaries. Duplicate names and
  inline-title matching retain the normal heading behavior (first matching title).
- Linter's common structural-heading matcher explicitly accepts only H1–H6.
  Header Increment neither changes seven hashes nor feeds these titles into its
  level mapping. The writing AST gives them a distinct `bodyHeading` type, so
  AST heading visitors also exclude them. General whitespace/body formatting and
  user-authored custom regexes keep their configured scope.
- Catalog cache schema 3 invalidates older snapshots which did not index body
  titles, reusing the existing rebuild lifecycle rather than another index.
- SSR replaces only the seventh hash with an equal-length space in its temporary
  rendering input, selected from the shared grammar. Remark keeps inline markup
  and container structure, then emits a sanitized `div.body-heading` with
  `role=heading, aria-level=7`. Saved source is never rewritten for display.

## Usage and migration boundary

```markdown
####### B.O.近似
正文内容。

[[量子化学#B.O.近似]]
[[#B.O.近似]]
![[量子化学#B.O.近似]]
```

The editor format menu also inserts a body title. Existing `> **标题**`, legacy
Plus `#-...` links and block identifiers are preserved; this change does not
mass-convert the Vault or reinterpret arbitrary bold quotations. New titles
use normal heading fragments without a separate Plus reference registry.

## Verification boundary

Static verification only: isolated core/search/web/server types and production
web/server bundles; regression sources cover exact syntax, incremental edits,
literal exclusions, section boundaries, Linter mappings and SSR sanitization.
Core/search compilation, complete web/server types, regression source types,
production web and standalone server bundles, the relative-require guard and
generated server syntax checks passed on an isolated staged-source snapshot.
The web build retains its existing large-chunk warning; no runtime size/speed
acceptance is inferred. Those regression cases are prepared but not executed. No browser, Electron,
server or real Vault is opened or modified. User typing/IME, actual navigation,
visual parity and performance acceptance remain pending. No portable build.

## PRD 1.84/1.85 clarification (2026-11-29)

H7 retains the existing level-seven leaf rank and never participates in H1–H6
Header Increment or promote/demote. No extra chapter or numbering semantics are
introduced. `H1 → H7 → H2` and consecutive H7 retain their original hierarchy.

Heading metadata now checks whether the marker starts inside a protected range.
Inline math/code/HTML may be children of a legitimate heading and must not remove
the entire title from the outline. Fenced code, YAML, comments and heading-shaped
TeX inside display formulas remain excluded. Catalog schema 8 invalidates older
heading snapshots through the existing rebuild lifecycle, without migrating notes.

Executed validation supersedes the historical static-only boundary above: 20
focused unit cases, 27 distinct browser cases and renderer/server typechecks pass.
Actual typing, source/reading, undo/redo, save/reopen, folded sections, duplicate
H7 targets and late predecessor layout are covered; native package/device testing
remains with the coordinated release. See `tests/reports/outline-reliability-20261129.md`.

## PRD1.114 大纲视觉（2026-12-04）

共享OutlineNode保留Markdown标题level；level7标题文字前绘制2px正文前景竖线及短间距。只改变大纲外观，普通/连续文档共用，不增加编号或改变叶子层级、折叠及导航。跨项目复用前重新审查docs/design。

## PRD 1.166 正文内标题学术底线（2026-12-18）

H7（`.cm-body-heading` / `.body-heading`）不再沿用原 `> **标题**` 的 3px 左竖线与 24px 左缩进，改为与正文完全左对齐、保留正文同字号与加粗，并在标题下方绘制全宽 1px `var(--document-border)` 细灰底线。实时预览通过 `.cm-body-heading` 的实测上下内边距（`padding-top: var(--p-spacing)`、`padding-bottom: 0.52em`）及 `::after` 绝对定位底线实现，不引入行间 margin；位于引用或列表内部时，底线起点自动避开原生前缀宽度（`--cm-quote-prefix-width` + `--cm-list-prefix-width`）。`editorLineNumbers` 为 level 7 附加 `.cm-body-heading-number` 行号标记，与 `padding-top` 保持垂直对齐。大纲的 level 7 同步由 2px 左竖线改为同源全宽 1px `var(--document-border)` 细灰底线（`flex: 1; padding-bottom: 2px;`）。

## 2026-12-19 统一分隔线

H7 保留正文大小与字重。正文标题下划线与 Markdown 水平线共用 1px solid var(--document-border)，编辑、阅读及 HTML 预览一致。

跨项目复用前重新审查 docs/design/ 中的相关约定，不直接复制实现。
