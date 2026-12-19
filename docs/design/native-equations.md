# PRD1.85 当前编号合同（2026-11-29）

## PRD1.118 编号输入补全（2026-12-06）

编号搜索按正在输入的前缀匹配，`6-1`同时列出`6-1`、`6-10`、`6-11`等；不要求提前输入完整编号。当前文档、指定文件及全库入口保持相同规则，已有ID与未有ID公式均参与，筛选仍先于结果上限。只在接受候选时创建或复用稳定身份，浏览不修改来源。复用其他项目代码前重新审查本项目docs/design，不直接复制外部搜索或编号约定。

## PRD1.115 公式显示方式（2026-12-05）

PRD1.116替代原公式转换按钮：行内公式没有按钮，独立公式保留引用/源码工具但移除转换按钮；命令面板提供光标所在公式切换，可在快捷键设置绑定。公式设置提供默认开启的定界括号成对替换，只有明确选中并替换一个TeX定界括号时触发，普通正文括号、删除和IME组合不触发。沿现有数学范围、格式化与来源编辑事务处理定界符，保留原定界符家族。已有eq稳定身份的独立行公式暂不允许转行内，提示先处理引用，不静默丢失身份/引用。物理换行包含TeX注释或原样文本时必须保留其语义，无法安全单行化则提示先编辑源码。投影片、打印及只读/嵌入片段不获得新写能力。复用其他项目代码前重新审查本项目docs/design，不直接复制语法和编号规则。

本节覆盖下方历史计数/显示说明：所有真实 H1 按源码顺序占章节，第一条 H1 前（或无 H1）是 0-x。
公式/图片/表格和各实际 Callout 类型独立计数；H7不影响章节。公式本体仍显示 (a-b)，
无alias引用显示 Eq. (a-b)，不附加来源文件名。空alias与~都取ID首个连字符之后全文。
显式\tag与豁免计数、嵌入实例投影及稳定eq-ID保留原有所有者；重排不改ID。
PRD1.85实现阶段进度与验收见 editor-reliability.md，核心通过不代表UI/迁移/设备完成。

复用其他项目代码前必须重新审查本项目 docs/design，不直接复制外部计数或语法规则。

# Native equation numbers and block references

## 学习对话

流式预览从已保存整页末尾接续 H1 和计数，含标签、豁免和章节重置。本轮引用按最近前置同名定义显示并定位，首次定义之前的引用仍按全库解析。保存时先保留本轮所有原名，仅对冲突定义从 -2 起避让，连同属于它的后续链接一起改名。重名后想再次指向旧目标时须在新定义处另取名字。代码示例和历史原文不参与替换。

已保存回答的可引用公式没有显式锚点时，依据消息和公式原文生成只读身份，见 content-references.md。公式解析和索引使用同一身份，显式实例仍按所在笔记编号。行内公式可在回答中复制原始定界符和内容，不参与编号。复用其他项目代码前重新审查 docs/design/ 下的编号和引用约定。

## Source contract

Formula references use the `eq-` block-ID namespace and ordinary wiki links:

Formula identities use `[[^eq-ID]]` and `![[^eq-ID]]` only. They share full
source-document numbering; global duplicates remain unresolved. Scoped typed
spellings such as `[[#^eq-ID]]` and `[[file#^eq-ID]]` are rejected at runtime and
must be converted by the offline migration tool. See `content-references.md` for
catalog lookup, migration, copying/moving identities and Session ownership.

```markdown
$$
E = mc^2
$$ ^eq-mass-energy

由 [[^eq-mass-energy]] 可得……
```

The source name on the equation and in the link must visibly match. The three
display forms are distinct:

| Source | Display |
| --- | --- |
| `[[^eq-migrated17]]` | Current equation label, e.g. `Eq. (1-17)` |
| `[[^eq-migrated17\|]]` | `migrated17`, the text after `eq-` |
| `[[^eq-migrated17\|energy]]` | `energy`, the explicit alias |

Whitespace-only aliases count as empty. `equationReferenceName` owns the allowed
namespace, `equationReferenceLabel` owns this display rule, and `equationTarget`
resolves only canonical IDs. Generated names use `eq-` plus a short random token,
checked against **all** block IDs in the target document.
The name is assigned once; changing the formula never regenerates a content hash.
Duplicate IDs are ambiguous, including duplicates on ordinary blocks.

Typing `[[~^eq` or `[[note.md^eq` in the existing link suggester lists referenceable
display formulas, whether or not they have IDs. Search includes number, name,
TeX and H1 context. The selected candidate alone uses the shared MathJax preview;
the list does not convert every formula. Results use the existing 20-item limit;
searching narrows the complete candidate set. Formula-mode completion contains
only referenceable formulas with a canonical ID or no ID yet; it never mixes in
ordinary blocks. Selecting a formula reuses its canonical name or adds an ID at
its closing delimiter and writes a global reference. Browsing never modifies source. Generic `#^` completion
continues to serve ordinary block links. A noncanonical formula ID must be
normalized explicitly; the application does not rename IDs or revive old formats.

The candidate retains the exact source model used to show it. Selection rejects
a changed model, a conflicting target session and an ambiguous target file.
Same-document ID/reference changes are one CodeMirror transaction and session
history group. Cross-document insertion edits the target DocumentSession then
inserts the reference and saves the target through its normal writer; it does
not claim a cross-file atomic undo. Save errors leave the target draft available
and are reported. Existing aliases and opaque original bytes are preserved.

## Numbering and ownership

`markdown-core/equations.ts` derives formula identity, source ranges and display
numbers from the shared `mathRegions`, metadata and table analysis. Closed dollar
display formulas participate; inline math and ordinary code are not numbered.
Table formulas and formulas ending in the legacy `{{}}` exemption, or containing
`\notag` / `\nonumber`, have no automatic number. Explicit `\tag` values retain
their own presentation and remain readable. All actual H1 headings consume a chapter number, even without formulas. Before
the first H1, or with no H1, the chapter is 0. H2–H7 do not reset the count.

Counters walk ordered formulas/headings/tables once. The result is cached by
immutable MarkdownModel; caret/viewport changes do not recalculate it. Numeric
position lookup uses binary search. New references never use the current number
as identity, so insertion/deletion/movement does not rewrite reference source.

An existing ID is associated only with a formula's closing line or its immediately
following ID-only line in the same quote container. Distant IDs and ordinary
paragraph IDs are not reclassified based on their names. The shared fragment
resolver selects the exact formula and marker, rather than guessing a paragraph.
The existing link opening path now consumes the fragment and locates headings,
ordinary blocks and formulas through the same view registration.

Source dependencies are one-way: syntax owns comment/literal facts; math owns
formula boundaries; metadata consumes both and excludes formula bodies from
block-ID/link/tag extraction; equations consumes those results; fragments owns
selection. `fragmentRange` moved from metadata into `fragments.ts`, still exported
from the package root. No equations -> metadata -> equations recursion exists.

## Rendering and contexts

Display formulas retain intrinsic width, including overflow beyond the document
column. The MathWidget host grows with its SVG and automatic label; its three-column
grid centers short formulas and puts the label after long formulas with a real gap.
Do not restore absolute-positioned labels, fixed horizontal reservation, SVG
max-width, or a separately scrolling formula body. The editor scroller owns
horizontal navigation. Explicit TeX tags remain MathJax-owned.

MathWidget measures the parent source line, not its expanding body, for conversion
metrics. This prevents output width from feeding back into repeated conversions.
The existing queue/cache/cancellation and view-local lifetime remain authoritative.
The 2026-10-25 feedback regression covers automatic/explicit labels, source previews,
reading, print DOM, nested contexts, resize and cancellation. Browser evidence is
not installed-package or OS-print acceptance; see
`tests/reports/feedback-equation-number-20261025.md`.

The existing MathWidget displays automatic numbers as a separate label. Numeric
changes do not enter the TeX cache key. MathJax stays configured with `tags:none`;
its conversion order, viewport, duplicate views and print copies do not own
numbering. Explicit source tags remain inside TeX and never receive a second
automatic label. Mixed handwritten tags retain their literal values, including
any manually chosen duplicate display numbers.

EquationContext carries absolute source positions, source revision and computed
numbers. Editor, MarkdownFragment, note embeds, Canvas and print use the same
widget. A fragment receives the original note's complete semantic context rather
than counting from one. Embed invalidation includes the context revision even
when the selected source slice is unchanged.

### Instances and references (PRD 1.35)

Three concepts are separate:

1. Canonical object: the formula with its `^eq-ID`, the global identity.
2. Explicit instance (`EquationOccurrence`): the original formula and every formula
   an embed shows — `![[^eq-ID]]`, and each formula inside a heading, range, Callout
   or whole-note embed (PRD 1.36). Each instance takes a number from its own position
   in the containing note; formulas and embedded formulas share one counter (same H1
   rules, embeds in tables or code take none). Embedded formulas are numbered like real
   formulas of the host, never with the original's number.
3. Implicit reference `[[^eq-ID]]`: owns no number. Display order: `|` alias;
   else the nearest explicit instance of that ID that starts before the reference
   in the same note; else the original's number prefixed by its file stem,
   e.g. `笔记名/Eq. (1-1)`. This includes forward references in the original note.

`equations.ts` computes formulas and occurrences in one cached pass
(`equationOccurrences`, `EquationContext.occurrences`); `equationOccurrenceBefore`
binary-searches per ID, `equationReferenceText` owns the display rule and
`equationInstanceNumber` the label an embedded instance shows.

Host numbering stays synchronous, so what an embed contains arrives as data:
each `NoteEmbedWidget`, once its fragment resolves (and on every source change),
reports `embeddedFormulas(sourceContext, from, to)` — position, ID and whether it
counts — through the `setEmbeddedFormulas` effect into the host's
`embeddedFormulasField`, keyed by `wikiDestination(target)`. `equationsOf` passes that
map to `equationContext(model, 0, embedded)`; the result is cached per (model, map)
and its revision changes with the map, and the effect triggers decoration rebuilds.
Before a report arrives a formula embed counts as one numbered formula and a section
embed as none, so a section embed renumbers the host once after it loads. A reported
`\notag`/`{{}}` formula takes no number; a `\tag` formula takes one but shows its tag
(the same rules as real formulas). Only the first embed level is reported: formula
embeds nested inside an embedded section count, deeper section embeds keep the
numbering of the note that contains them.

`embedEquationContext(sourceContext, instances, fragment)` gives the fragment the host
numbers by source position (or by ID for an unresolved formula embed); its revision
includes numbers and positions so an edit that shifts the source re-renders. Edit mode
recomputes its context from the source session and re-applies the same projection
through `FragmentOptions.projectEquations`. The widget compares number/position/ID of
its instances; a change goes through `updateDOM` and re-renders only its fragment, so
an active edit is not torn down, and the report is deferred to a microtask because
`updateDOM` runs inside a view update. Wikilink widgets compare the resolved local
number, not its position, so typing above does not recreate every reference.

Every canonical formula link, including links with empty/custom aliases, exposes
a rendered hover preview. The existing CodeMirror hoverTooltip owns positioning
and lifetime. `mathTooltip.ts` shares the render/measurement/configuration-change/
abort lifecycle with inline cursor previews; both call the existing MathJax
queue/cache. Reference previews use the target's complete model and absolute
formula position for macro definitions. Widget-owned weak DOM metadata is only
read on hover; no source scan, MathJax conversion or new watcher runs per mouse
move or ordinary text input. Local labels participate in normal widget equality;
hover reads the current semantic model lazily, so an unrelated document revision
does not recreate every link or restart cross-note subscriptions. Unmount clears
metadata/subscriptions. Loading or
render failure uses a status message; no TeX source is written into `title`.

Table cells compare preceding macro definitions and equation reference display
data, not the whole source revision. Their existing table source/position checks
still cover cell edits and movement. Unrelated paragraph input therefore keeps
cell hosts alive; renumbering or a changed earlier macro refreshes their context.
Only tables containing wiki-link syntax depend on equation-reference display data.

MathJax configuration remains owned by `mathjax.ts` and the coordinated math
feature. Widgets subscribe to its configuration invalidation, cancel stale
renders and pass sourcePath / ordered preceding definitions. Private fragments
carry an in-memory original source model for these definitions. No second
MathJax runtime, output cache, DOM observer or formula-source fallback is added.

## Legacy and migration

The application has no `#=(number)` / occurrence-suffixed formula resolver,
tag-to-reference index, arbitrary-ID formula-reference branch or unused numbering
prefix. Legacy source interpretation belongs exclusively to the offline migration
script. Generic Markdown links, headings and ordinary block navigation remain
their own existing capabilities. Explicit TeX `\tag` is still ordinary formula
presentation, independent of link identity. The application never migrates a
Vault or changes external plugin files/configuration on startup.

Cross-file formula discovery reads only the selected target through the existing
resolver and DocumentRegistry. There is no extra full-Vault equation index,
catalog cache schema, watcher, database or API endpoint.

### Explicit offline migration (2026-10-24)

`scripts/migrate-equations.mts` provides an opt-in, offline vault migration;
[usage and recovery](../examples/equation-migration.md) document its CLI. It imports
current markdown-core source through the existing project-local tsx dependency,
reusing SourceDocument, mathRegions, equations/equationAnchor,
metadata, comments and TargetIndex. No application startup, automatic migration,
second Markdown parser, watcher, render engine or live editing path is added.
The removed legacy tag/occurrence lookup now lives only in this offline script.
Noncanonical formula block IDs are renamed into the `eq-` namespace and their
incoming block links are updated in the same migration plan.

The planner allocates stable IDs for legacy tagged formulas, resolves references
against the original snapshot before removing numeric tags, then applies source
range patches. Existing untagged formulas are already native and are untouched.
Wiki links/embeds, independent inline number references and parser-owned Markdown
URL ranges migrate together; file selection includes inbound links from other
notes. Custom aliases remain literal unless removal of matching numeric aliases
is explicitly requested. Custom tags and numbering exemptions remain explicit.

Preview is the default and outputs original/result copies, a diff, a report and
a self-contained HTML source comparison outside the source Vault. Explicit apply
requires zero unresolved issues and a still-current whole-Vault snapshot. It
backs up all original bytes before any per-file atomic replacement. Restore
checks current bytes against original/result copies and refuses to overwrite
later edits; journal states support recovery after an interrupted partial apply.
The CLI requires a new output directory and rejects symlinks and invalid UTF-8.
Unresolvable references/duplicate IDs/unsafe formula closings are reported rather
than guessed. There is no claim that arbitrary damaged old notes can be fully
migrated automatically. Live execution requires explicit user authorization;
application/UI/MathJax acceptance is separate.

### Reviewed global migration (2026-10-29)

`--global-references` extends the same planner to Vault-global typed identities.
It reuses the core heading/legacy-subheading, fragment and content-target owners,
not a second Markdown parser or runtime index. Heading links, equation links,
embeds and Markdown URLs retain their existing labels and alias separators.
IDs are allocated against all existing Vault block IDs; unique canonical IDs are
reused. Unreferenced unsafe table/trailing-text formulas may be retained in this
mode, but any actual unresolved reference still blocks apply.

`--review` records exact source repairs, old-to-current paths and manually checked
reference/target pairs with reasons. Repairs run before immutable model analysis;
stale/nonunique repairs or targets and unused decisions reject the plan. Explicit
Callout/range targets reuse `createContentTarget`, with one ID shared by links and
embeds. Math-bearing headings omitted by the current metadata owner can use an
explicit reviewed complete-section range without rewriting title TeX.

Cached core analysis remains authoritative; mutable migration heading lists are
copies, not mutations of cached metadata. The final model must preserve formula
membership and each assigned identity, and every generated global reference must
resolve uniquely to the reviewed file. No editor/session/rendering contract changes.

With explicit authorization, the full STEM writeback completed on 2026-10-29:
386 notes scanned, 155 modified, 496 references converted, 63 exact target
decisions, 19 exact repairs and zero unresolved migration references. Original
tags were retained. Rehearsal write/restore, 24 migration tests, targeted types,
exact final-byte comparisons and a zero-change repeat check pass. Eight unrelated
preexisting typed-anchor errors remain unchanged. See
`tests/reports/reference-migration-20261029.md`; no application build, restart or
visual/native UI acceptance is inferred from this offline migration.

## Verification boundary

2026-10-24 canonical-reference/hover follow-up is source/diff review only under
the existing no-acceptance boundary: no tests, typechecks, builds, application,
server or browser launches. Existing unit sources were updated for the canonical
namespace and the three alias states but were not executed. The earlier migration
script's 14 executed checks predate this follow-up and do not verify it.

Earlier regression sources cover identity after renumbering, H1 rules,
literal/comment/table exclusions, mhchem internal dollars, explicit tags, exact
fragments, duplicate IDs, ordinary-block collision, Callout segments and exact
BOM/CRLF undo. They are prepared and type-checked, **not executed**.

Browser/Electron/server startup, actual completion/typing/IME/navigation, visual
and performance acceptance, cross-file saves and public-share behavior remain
unverified. Running resources, live Vaults and existing portable packages stay
untouched; no new package is requested.

2026-10-22 evidence: own-source core/search compilation, web/server/desktop types,
eight prepared regression source cases, production web and standalone-server
bundles passed. The standalone relative-require guard and generated JavaScript
syntax check passed. Production retains the existing large-chunk and mixed
static/dynamic-import warnings; no runtime or performance result is inferred.


## 选区成对括号命令（2026-12-06，PRD1.119）

用户最终选择显式快捷命令：Option/Alt+[、Option/Alt+(（实体Alt+Shift+9）、Option/Alt+{（实体Alt+Shift+[）、Option/Alt+-。命令统一注册到快捷键设置；编辑器作用域在Vim普通/插入/可视模式均生效，不绑定网页访客或设置输入框。

PRD 1.131（2026-12-16）无选区时，仅检查当前可编辑范围内光标紧左侧的一个字符。左右括号均可定位原命令的目标对。文首、空格、换行、反斜杠、TeX 命令字母等静默忽略，不向前搜索。仅命中测试使用该字符范围，实际光标保持折叠并随修改映射。

从源码左到右找选区所覆盖的第一个括号token，可选中反斜杠、整个命令或跨多个字符；该token是右括号时同样找其左侧匹配项。只修改这一对，匹配项可以在选区外，不逐个转换选区的其他括号；最左括号无匹配项时提示，不跳到后面的括号。正文沿用autoBracketPairs，TeX内部复用现有Lezer解析及findFormulaBrackets的普通/分组/left-right配对，外围沿用mathRegions，不另猜一套TeX范围。

命令是源码括号操作：保留内容、换行、编号源属性和其他字符，不调用格式化。外围\(…\)与\[…\]保留反斜杠，删除时同时删除两个完整定界token；内部left/right替换保留命令，花括号按TeX转义，删除时去掉两端完整命令。一次编辑事务、一次撤销，映射保留选区方向。片段编辑必须两端都在当前可写范围。它不依赖普通键入的自动配对；此前只通过人工附加扩展、insertText路径的测试不足以证明日用Vim选区行为。验收须走生产命令注册及原生按键，不额外注入命令或扩展。

复用其他项目代码前重新审查本项目docs/design，不直接复制括号或公式身份规则。
