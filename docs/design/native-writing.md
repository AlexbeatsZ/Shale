## PRD 1.168 标题加粗

文档格式化规则 remove-heading-bold 默认开启。仅去掉 ATX H1–H6 和 BodyHeading 中由 StrongEmphasis 拥有的 EmphasisMark，保留斜体、闭合公式、标题 ID 和正文。TeX 内的星号与下划线在识别标记前等长遮蔽，避免跨公式错配。沿用格式化器的忽略区域和链接保护。此规则只处理行内标记，H7 仍不参与结构层级调整。复用前重新审查本项目 docs/design 的格式化范围。

## PRD1.116 格式化边界与文末空行（2026-12-05）

正文规则及自定义替换统一保护wiki/Markdown引用的路径、别名/尺寸属性与HTML程序，禁止穿透引用改写来源。HTML附件即使列在additionalFileExtensions中也不使用Markdown格式化。原line-break-at-document-end规则默认开启，在其他排版与YAML规则之后统一收尾：非空文档末尾恰好一个空行（最后内容行后两个换行符），不把两个换行误当作两行空行。整篇忽略和显式关闭规则继续有效。表后续写箭头按用户追加要求移除，文末表格格式化后可直接输入正文；Enter离开表格的键盘路径保留。复用其他项目代码前重新审查本项目docs/design，不直接复制。

# Native writing tools

## Contract

LaTeX Suite 1.14.0 and Linter 1.31.2 supply the behavior baseline. Snippets,
formula input/presentation and document formatting are native features, sharing
the existing document session, source changes, syntax model and MathJax service.
The Vault enablement list controls the original plugins independently. Preserve
upstream MIT attribution for adapted source.

Keep the native snippet directory or an explicitly configured source authoritative.
Do not import app/plugin settings on startup. Conceal defaults off;
other retained visual/input features default on. Exclude matrix input shortcuts.
Native Vim and desktop input-method switching now follow vim-input-method.md
(PRD 1.55), superseding their previous exclusion. Matrix template snippets remain valid.
Normal IME composition handling remains necessary. Future Excalidraw formula
editors must consume these same native editing capabilities.

CodeMirror evaluates Facet.define's combine([]) immediately. Default settings now
depend on the pure concealMacros module, not editor extensions or math context;
MathMode belongs to mathbounds. This removes the previous initialization cycle
and its lazy-default workaround. Do not reintroduce runtime editor dependencies
into configuration parsing. Production-entry boot is covered by
tests/packaged-startup.mjs, beyond harness/type checking.

Body-local titles (`####### 标题`) are shared `BodyHeading` syntax, outside
structural H1–H6 formatting. The common heading matcher and AST heading visitors
exclude them; Header Increment must neither rewrite them nor use them to map
the following ordinary headings. General body/whitespace rules and explicit
custom regexes retain their configured scope. See body-headings.md.

The adapted Linter evaluates native rule settings, ordered custom regexes,
ignore paths and timestamp policy. Rules retain pre/regular/custom/post ordering.
Paste formatting is a separate entry point. Snippets and formatting share native
LaTeX Suite replacement semantics; runtime never imports old Linter settings or
converts legacy replacement strings implicitly.

## Replacement language and migration

`packages/markdown-core/src/replacement.ts` is the only template compiler and
evaluator. Snippets request tabstop positions; formatting takes the same output
text without interactive state. Matching remains native JavaScript RegExp with
its flags, lookarounds, named groups and Unicode support. No second regex engine
or reduction of matching capabilities is introduced.

| Template | Meaning |
| --- | --- |
| `[[0]]`, `[[1]]` | First, second capture (LaTeX Suite zero-based numbering) |
| `[[<name>]]` | Named capture; extension to the original template syntax |
| `$0`, `${0:default}` | Interactive snippet tabstop; formatting inserts its default or empty text |
| `${VISUAL}`, `${VISUAL_ORIGINAL}` | Selection content supplied by a visual snippet |
| `${MATCH}`, `${BEFORE}`, `${AFTER}` | Complete match, input before/after the match |
| `${DOLLAR}`, `${LBRACKET}` | Literal `$` or `[` when it would otherwise start a token |

Plain backslashes are literal. A template containing `\frac` inserts `\frac`;
template evaluation never turns `\f` or `\n` into control characters. The source
container still follows its own string grammar: JSON `"\n"` is a real newline,
JSON `"\\frac"` is the literal template `\frac`, as with a JavaScript snippet
string. Plain dollars remain literal except where `$digit` or `${...}` forms a
recognized template token; `${DOLLAR}1` explicitly inserts `$1`.

Captured/selected text is appended as data, so `$1` or `[[0]]` inside it cannot
create new tabstops or captures. Templates compile once with their settings.
Match-prefix/suffix strings are lazy, avoiding full-prefix copies for ordinary
snippet expansion and ordinary regex replacements.

2026-11-26 (PRD 1.71) deleted `legacyReplacement.ts`, the `markdown-core/migration`
entry and the `linter.replacementSyntax` marker: LaTeX Suite templates (`[[0]]`, `${MATCH}`)
are the only replacement language. The Linter fixture was converted once and stored in
the native syntax. `writing.jsonc` accepts only `version`/`latex`/`linter`/`hotkeys`. Old plugin/app
files remain untouched and are not startup configuration sources.

## Shared ownership

- Markdown core owns source ranges and formula regions. Formula-local TeX
  parsing is cached and reused by editing/presentation; no second Markdown
  parser is installed by the writing tools.
- DocumentSession owns text history, source preservation and saves. Formatting
  commits one change group; snippet state follows history/position mapping.
- Manual save formats once before persistence. Autosave, navigation saves,
  plugin writes and external changes do not trigger whole-document formatting.
- The active view's reading mode does not bypass manual-save formatting. A
  readonly presentation can save the same writable document session through the
  shared format action; session locks and conflicts still reject changes.
- The timestamp rule's opt-in delayed update changes only timestamps, through
  one debouncer per session. Its default setting is `never`; background autosave
  itself still only persists. File-change formatting follows its explicit option.
- Format on a working copy, reject stale results and report errors before
  committing. Honor document conflicts and ignore settings.
- MathJax owns conversion, cancellation and output reuse for all formula hosts.
  Presentation never writes Unicode or preview markers into source.
  Native package selection and preamble configuration now use the same lifecycle;
  see native-math.md for configuration candidates, context state and command metadata.
- Settings, commands and file events use the existing host services. Preserve
  code/HTML/public-share execution boundaries.

## Formula editing presentation (2026-10-22 opinion changes)

`mathPresentation.ts` owns the shared source-visible and edit-preview policy used
by Live Preview, native TeX overlays and previews. Dollar edges are inclusive for
preview; snippet context still uses the formula body boundaries. Readonly views
always render. A caret or selection in a formula reveals its source, and the
shared formula source entry selects the body without its dollar delimiters.
Formula/table entries use the common selection/focus lifecycle to restore output;
they do not create another persistent visibility switch.

Empty `$$$$` is one closed display formula with an empty body. It remains in the
shared math-region cache before the first ordinary character is typed, so `dm`
snippet expansion, TeX highlighting and preview update immediately without Enter.
No placeholder is inserted into source. Five or more contiguous dollars remain
invalid, and the four-dollar pair cannot consume following prose or formulas.

Dollar closers are searched like MathJax's own delimiter search: a candidate
inside unescaped TeX braces belongs to an argument, so inline
`$\ce{A <=>[$k_1$][$k_{-1}$] B}$` is one formula (display already was). When no
depth-0 closer exists, the first ordinary closer is used, so a stray `{` cannot
swallow the rest of the line or document. Brace edits invalidate the incremental
region mapping. Formatter custom replacements are plain regexes over delimiters
and are not formula-excluded; while they run, dollars inside closed formula
bodies are temporarily masked (`protectFormulaDollars`) so user delimiter rules
such as `\$ *([^$]+?) *\$` cannot pair or trim mhchem internals.

Display and multiline formulas preview within the document below their source.
Only inline formulas use a tooltip. Both hosts call `mathPreviewTex` and the same
`renderMath` queue with source-order definition context and transient output.
Selections, IME, delimiter edges, command names, unbraced arguments and opaque
literal/chemistry/unit contexts use normal TeX when a cursor cannot be placed
reliably. Preview markup never changes note source. Bracket highlighting shares
the same safety gate. Unknown or incomplete TeX is still rendered normally by
MathJax instead of inventing a cursor inside a control word.

Multiline dollar formulas belong to the direct block decoration field even when
their opening delimiter shares a line with TeX; they must not become multiline
replacements in a ViewPlugin. The shared blockModel derives those ranges and the
remaining inline groups from the same mathRegions result. Markdown tree/regex
decoration skips formula content so TeX underscores, links or highlight-like text
cannot claim a partial replacement before the formula renderer.

For emphasis/strong/strikethrough, ownership is also checked on the node's own
Markdown delimiter tokens. A node can cross several formulas (for example, the
two `^*` markers in `$\boldsymbol{\alpha}^*$` and a later inline formula), so
checking only whether the whole node lies inside one formula is insufficient.
If any of its delimiters belong to dollar math, skip that node's styling and
concealment while still visiting children. Delimiters outside formulas continue
to support legitimate Markdown emphasis around formulas. This uses the existing
cached math ranges and leaves math parsing, source visibility and MathJax intact.

The inline tooltip is derived directly in its StateField. No extra update effect,
microtask dispatch or second preview state machine is needed. Native safe visuals
are installed once by MarkdownView independently of user snippets/plugin execution.
Private writing settings retain their existing configuration facet/hot reload.
The settings page exposes syntax highlighting, edit previews, display previews,
bracket highlights and the preview cursor through the existing LaTeX settings.
`mathPreviewLivePreviewDisplay` now controls the document preview, with a true
default; an explicitly stored false remains respected.

### LaTeX 括号着色

“括号着色”开启时，仅在公式源码可见处标记括号。最外层为金色，后续依次为紫、蓝、
绿、橙、青，第七层回到金色。同对括号的两端同色，兄弟配对使用相同深度的颜色。
未闭合、多余或类型不匹配的括号标红并加波浪下划线，不占颜色层级。

复用公式局部 TeX 树。裸花括号限定 TeX 分组，普通括号在所属分组内配对。
`\left`、`\right` 按显式定界符匹配，点号可作为任一侧的不可见定界符。
配对结果也供光标高亮和自动放大使用。评论及文本参数里的普通标点不会参与数学括号配对。
括号标记只装饰源码，预览、阅读和导出继续由 MathJax 处理。

### Formula measurement and width feedback (2026-10-23)

`WidgetType.toDOM` runs before CodeMirror inserts the widget, so nothing there may
convert a formula or read its metrics. `MathWidget` and the inline tooltip both
start `renderMath` from `view.requestMeasure`, after the host is connected, and
read metrics only from that attached container. `readMathMetrics` is the one
metrics reader used by conversion and CM hosts; the hosts pass its snapshot to
the existing conversion queue/cache, so starting conversion in the write phase
does not read layout again.

That snapshot also carries the effective body font family, read from the same
computed style as its size. Formula text inheritance, conversion/pending cache
keys and existing widget/tooltip metric comparisons consume that one value;
see native-math.md, Text fonts and code fallback. Text/Chinese use the same
document font source, while code retains its own Cascadia Code/Noto Sans SC stack.

Width must not flow back into the editor's own width:

- A display formula keeps `width: 100%`/`min-width: 0`/`max-width: 100%`; its inner
  `.cm-math-body` scrolls horizontally. The conversion container is that inner
  body, not the content element, so a wide intrinsic SVG cannot widen `.cm-content`.
  `.cm-content` itself keeps `min-width: 0` inside the flex document column.
- An inline formula converts against the content box of `view.contentDOM` (padding
  subtracted once). Its inline-block root contains all inner SVG fragments in one
  CM widget rectangle, so MathJax's internal wrapping does not introduce anonymous
  inline breaks with an undeclared `WidgetType.lineBreaks` count. The shared
  source-line rule in `lists.css` stops inherited Q/L indent for every inline
  presentation; the root has no formula-specific indent reset and keeps the
  column-width limit. The host retains
  the surrounding text line-height and native baseline. Only its direct MathJax
  SVG container has `line-height: 0`, so a MathJax font-size adjustment cannot
  introduce a second, scaled text strut. SVG height and negative vertical-align
  still contribute the formula's actual ascent/descent: small inline formulas
  fit the normal text line; genuinely tall formulas may expand it. Pending/error
  source text keeps the host's natural text line-height. This is a persistent
  layout rule shared by Live/Reading MarkdownView, without per-toggle spacing,
  height memory, clipping or changes to display formulas. The 2026-10-23 inline
  spacing correction initially had source/diff review only; its remaining source
  font-metric mismatch is now measured and fixed below. See rendering-unification.md for the B2 click investigation
  and its unverified runtime boundary. The inline tooltip keeps CodeMirror's
  default fixed positioning, sizes to `max-content` with a bounded width, and scrolls inside its
  own body. Restoring absolute positioning or a shrink-to-fit root inside the
  editable DOM risks coupling width and position again. This is a source-supported
  feedback risk, not a confirmed runtime explanation for either reported jitter.
- Raw TeX source inherits the surrounding font style, as well as its font family,
  size and line-height. Do not apply blanket italic styling to `.cm-math`:
  the bundled MathJax_Main italic face has different baseline metrics from the
  normal face. At 18px / 1.5, mixing these two faces made a 27px text line grow to
  28px on source reveal even with the same computed 27px line-height. Removing
  that style restores the normal text metrics without offsets or compensation;
  formula-local token colors and explicit concealment styles remain owned by
  their existing syntax/concealment extensions. A tall rendered SVG and wrapped
  source still take their natural height. The 2026-10-24 isolated renderer tests
  now verify source reveal/restoration, mouse clicks, scrolling, 16/18/24px,
  light/dark, list/quote contexts and Live/Source/Reading modes. This establishes
  the reproduced 1px source-font cause; the previous output-container reset
  alone did not fix it. See tests/reports/inline-math-20261024.md for evidence.
- `livePreviewPlugin` coalesces initial mounts, `docViewUpdate` and geometry
  changes into one keyed `requestMeasure` per view. It reads only mounted formula
  roots belonging to that view, excluding nested fragment editors. Each DOM-owned
  mount compares effective container width and `em` against its last request.
  Unchanged metrics reuse the current or pending SVG conversion. Changed metrics
  abort the old subscriber and use the original queue/cache with the new snapshot;
  configuration invalidation still forces conversion at the same dimensions.
- Completion requests one further measure (scrollbar/height). That measure can
  read metrics again but cannot restart conversion when they are unchanged. No
  timer or per-formula ResizeObserver is added. Hidden zero-width hosts wait for
  their next geometry update rather than converting at the fallback width.
- The inline tooltip uses its existing mount/update hooks and keyed request to
  compare the same metrics on geometry changes, keeping CM's root/arrow and the
  existing transient conversion/disposal behavior.

Window and split resizing now invalidate the mounted output when the effective
conversion width changes, without recreating the widget or changing the note.
This is source implementation only: no tests, typechecks, builds, probes or
app/server/browser acceptance were performed. Actual TeX reflow, jitter behavior
and performance remain unverified; no single runtime root cause is claimed.


Syntax colors come from the existing formula-local Lezer tree, including control
sequences, numbers, operators, delimiters, environments, literal text and comments.
Only visible source formulas need marks. Positioned trees are cached by immutable
MarkdownModel, body range and configured math languages, so selection-only states
reuse the same tree and token marks. The existing bounded source-tree cache and
MathJax cache remain authoritative; no second parser or macro cache is introduced.

The user explicitly prohibited acceptance/tests for this opinion batch. Only
source and Git diff inspection were performed; no new tests were authored and no
typecheck, build, fixture, application, server or browser was run. UI, rendering,
IME and performance behavior for these changes remain unverified.

## Module map

- Core `math`, `syntax`, `tables`, `properties` and `source`: shared formula
  regions, parser fragments, table/YAML reuse and minimal source patches.
- Client `writing/config`, `extensions`, `matching`, `editing`: one configuration
  lifecycle, native CM extensions, bounded trigger matching and session history.
- Client `writing/format`, `analysis`, `commands`: rule orchestration and the
  positional adapter over the existing Markdown model, with native commands.
- Server `services/writing` and `routes/writing`: native Vault JSONC persistence
  and explicit empty snippet-file creation through shared VaultConfiguration IO.

The adapted upstream rule/TeX algorithms keep their MIT attribution and are
isolated from plugin lifecycle/UI implementations. The 65 Linter rules are
available, including the snapshot's 29 enabled rules and 46 custom regexes.
Large spelling data loads only when correction is enabled. Native settings own
formula/snippet options and formatting rule categories.
Post-format commands can call plugins. Direct save commands and their aliases
remain excluded to prevent recursive saves.

## Acceptance boundary

Current verification is static only: types, source review and isolated builds.
Do not start browser/Electron/server or modify the live Vault, server/public or
existing release packages. Prepare regression cases without executing runtime
tests. UI, actual input, IME and performance remain user acceptance.

Regressions: current mk/dm/chemistry/function/visual snippets; nested/synchronized
tabstops and undo/redo; manual versus automatic saves; formatting idempotence at
fixed time; all imported regexes and escapes; YAML comments and unknown values;
Callout/list/table/code exclusions; mhchem internal dollars; conflict/stale
results; independent split selections; ignored paths and no duplicate plugins.

2026-10-22 static evidence: core/server/web/desktop types and isolated production
web/server bundles passed. Regression cases were prepared for all 46 imported
replacements, dollar/backslash/capture semantics, source patches, shared formula
regions and history; they were not executed. Adapted legacy algorithms retain
`@ts-nocheck`; new host boundaries and the shared template compiler are type
checked. No actual typing/IME, UI, migration execution or performance acceptance
is claimed, and no new desktop executable was built.

## 2026-10-23 configuration file settings

Advanced writing settings now use the current Vault's
`.shale/writing.jsonc` through the existing VaultConfiguration IO.
The file owns version/migration/latex/linter/hotkeys; `/api/writing` returns its
source/revision along with the existing effective math profile. Missing native
files use native defaults; the former app/plugin fallback has been removed.
Opening Settings does not create the native file; an explicit save/create action
writes it exclusively, and subsequent UI saves carry the source revision and Vault
token. External edits reject stale saves rather than overwriting them. Invalid
JSONC/schema keeps the client's previous compiled settings through the existing
refresh failure path. Native replacementSyntax stays latex-suite-v1; no runtime
legacy replacement conversion is performed.

The same watcher/configuration notification now recognizes writing.jsonc and uses
refreshWriting. There is no added watcher, settings store, snippet compiler or
editor hot-path work. Ordinary toggles/formatter row controls still call
updateWriting; complex arrays/regexes/JS/JSON are edited externally. The old
JsonEditor and rule-specific nested details/cards are removed. Formula/format
behavior, rule ordering and source-range patches are unchanged by this UI change.
This batch has source/diff review only, without types/build/tests/runtime.

## Native snippet directory (2026-10-23 follow-up)

The application owns `.shale/snippets/` under its existing native
configuration root. The default source is this directory, with zero snippets when
it is absent. Startup neither creates the directory nor copies upstream examples
or the user's old personal library. The unused upstream example corpus was removed.
The variables parser and snippet compiler remain the same authoritative engines.

`writing.jsonc` is the sole active writing configuration. Its absence no longer
triggers LaTeX Suite/Linter/plugin hotkey reads, app-settings migration or app writes.
Existing explicit source paths (including supported desktop absolute paths) and
inline definitions in that native file remain user choices; no bulk rewrite occurs.
Clearing the path field restores the native directory. A deliberate empty-file
create action creates only `snippets/snippets.js` with `export default [];` through
VaultConfiguration's existing Vault token, create-only and revision safeguards.
An existing file is returned unchanged; normal file open never creates content.
The existing native configuration watcher handles edits; no extra watcher/index,
path service or parser is added. Explicit missing external paths still report errors.

Old personal/plugin/app files are never moved, deleted, overwritten or converted.
Any future import must be explicit; the old mandatory importer is deleted rather
than retained as a dormant fallback. This follow-up is source/Git/document review
only, with no tests/types/build/probe/app/server/browser/UI acceptance or new package.

## TeX completion and headings (2026-11-21)

The STEM snippet file expands `mk` to `\($0\)` and `dm` to a three-line
`\[` / `$0` / `\]` block. `$0` is the caret position. These are ordinary
configured snippets and use the shared formula bounds from the first keypress.
Use `replacement: "\\($0\\)"` and `replacement: "\\[\n$0\n\\]"` in JavaScript
snippet files. Both delimiter families are valid input and survive default formatting.

Intentionally removed personal rules (do not restore as "missing"): the
`$?$0$` form of `mk` with its two `$?` cleanup regexes (0.1.79, replaced by
`\\(…\\)`), and the `@ n m ` equation-number pair (`\\text{(n-m)}式` / `\\tag{n-m}`,
2026-11-21) because formulas are now numbered through `^eq` anchors and `eqref`.

The core and the CodeMirror language share the grammar extension that disables
Setext headings. `---` retains thematic break, table delimiter and YAML roles.
`===` under prose stays text. Outlines, fragments, folding, heading commands and
the formatter follow the same core heading syntax as live and reading views.

## Formula tag cleanup (PRD 1.62, 2026-11-25)

The default-enabled `remove-math-tags` Content rule and independently controlled
`remove-math-tags-on-paste` Paste rule share markdown-core `removeMathTags`.
Only closed dollar/TeX-delimited formula bodies are scanned. Balanced arguments,
starred tags, escaped characters, TeX comments, quote prefixes and line breaks
are retained correctly; code/math fences, prose, YAML and incomplete commands
remain unchanged. Cleanup leaves `\label`, `\notag` and `\nonumber` intact.
Explicit false settings and normal formatter ignore/disabled-rule policy apply.

The user requested incoming paste cleanup only. Copy and cut output retain the
original text and identity payload. ContentClipboard owns all Markdown text
paste paths, including native events and menu/physical-Control actions; there
is no duplicate text-paste handler in nativeWritingExtensions. External text
uses paste rules; internal payloads apply identity remapping/movement first and
only formula cleanup afterward. Both remain one source transaction/undo step.

## PRD 1.84 公式结构与粘贴（2026-11-29）

`writing/mathLayout.ts` 复用原生 `mathRegions`，只在已闭合、非空展示公式上做源码插入。
手动“数学块标记独占一行”规则与粘贴共用它：粘贴只整理原本含换行的公式，手动规则可整理
单行展示公式。保留 `$$` / `\[ \]` 家族、公式正文、`\\`、`&`、化学式、标签和 ID；
不补缺失定界符、不猜下标或正负号、不为未声明的裸 TeX 推断公式边界。

在定界符边界插入换行时复制原 quote/list 续行前缀，闭合公式范围内缺少的引用续行由该公式的
已知引用深度补齐。已有前缀/空白不删除；正文中的 TeX 不通过 Markdown 重新序列化。
粘贴的上下文只采纳光标前纯结构前缀；普通正文或未闭合公式前文不会被拿来格式化再截断。
代码、HTML 源码、frontmatter、忽略路径保留既有排除；仍由 ContentClipboard 用一个事务
完成插入、末尾光标、身份重映射和 Undo。内部内容粘贴保留身份策略，再做 tag/多行布局整理。

`contentClipboard` 只传递可选 HTML MIME，`MarkdownView` 在排除源码上下文后调用
`mathClipboardText`。它在 detached HTML 中提取完整的 `alr-math[data-alr-tex]`、TeX
annotation、MathJax source script 或已知源属性，用现有 Turndown 转换外围结构并原样回填 TeX。
不把可见 glyph、辅助 MathML 或 accessibility 文本拼进 TeX；无可信来源时保留纯文本。
此输入边界不改变 MathWidget 从原生源码模型取公式的合同，也不新增渲染器或依赖。
实现参考 [Joplin Turndown 的 MathJax/MathML 源提取规则](https://github.com/laurent22/joplin/blob/dev/packages/turndown/src/commonmark-rules.js)，
使用本项目现有 Turndown 依赖，没有复制其实现或另建 Markdown parser。

专项与限制见 `tests/reports/math-paste-20261129.md`。复用其他项目代码时必须重新审查本项目
`docs/design/`，不能直接复制格式化/复制规则。

## PRD 1.95 展示公式压成单行（2026-12-01）

- 格式化文档和粘贴均默认将闭合的独立展示公式折为一行。手动保存沿用 Vault 的保存时格式化设置。旧版粘贴默认插入定界符换行。原样例与目标保存在 `tests/fixtures/split-display-matrix.json`。
- 用原生 `mathRegions` 及其源码段拼接公式正文。保留外层引用/列表前缀、定界符家族、显式的 TeX 行分隔符、块 ID 和公式外内容。包含 TeX 注释或 `\verb` 的公式保留物理行。
- 复制文本中的多余 Markdown 反斜杠形态是行尾单个反斜杠，随后至少一条仅含单个反斜杠的行，之后已有 TeX 行分隔符。只删掉前两部分，保留后面的 TeX。普通换行以空格连接，避免合并 TeX 命令名。
- 「展示公式压成单行」默认开启。显式启用「格式化 Latex 块标记」时，该设置负责独立放置定界符，对两个规则都启用的配置采用相同优先顺序。粘贴沿用实际命中的结构规则，粘贴未闭合公式或代码时保留字面文本。

## TeX completion history and dropdown (PRD 1.99, 2026-12-01)

Automatic snippets run before the final key reaches the document. Their temporary
keypress transaction must be recorded as typing by DocumentSession, followed by
one distinct snippet group. CodeMirror isolateHistory annotations alone cannot
control session history. Explicit writing/snippet groups take precedence over Vim
Insert groups. Undo restores the complete trigger and selection; redo restores the
expansion and tabstops without running the snippet again.

Use the existing @codemirror/autocomplete picker and native snippet engine.
`latex.texCompletionEnabled` defaults true; settings hot reload removes/reinstalls
the picker without changing automatic snippets. In math (excluding text/opaque
arguments), a backslash prefix offers command names from the active MathJax
profile. The same command list is available with Ctrl+Space at an empty input
position. Configured snippets use their original automatic or manual triggers.
Plain text input with no keydown can still run automatic snippets, including
an `@a` trigger delivered as one input. Expansion uses the current prose or
math context and the existing snippet history.

Arrow keys navigate; Enter/Tab accepts; Escape dismisses; Ctrl+Space explicitly
opens the picker. These bindings only claim keys while applicable. IME, readonly,
Vim Normal/Visual and multiple selections do not offer this picker. Acceptance is
one native session history group and retains existing placeholder navigation.

## 2026-12-02 正文和 TeX 共用括号配对

- 原生 Markdown 编辑器直接启用 CodeMirror `@codemirror/autocomplete` 的 `closeBrackets`，独立于 TeX 片段开关。正文、行内与展示公式共用配对、选区包裹、已自动插入右括号的越过行为及共享历史。
- 配对范围为 `()`、`[]`、`{}`、`（）`、`【】`、`「」`、`『』`、`《》`、`〈〉`、`〔〕`、`［］`、`｛｝`。空配对在 Backspace/Delete 时整体删除。公式定界符及中文标点可紧接新括号。
- 奇数反斜杠后的括号保留字面输入，包括手写 TeX 定界符。粘贴的多字符内容和组合输入沿用原生输入路径。TeX 用户片段先处理按键，保留 VISUAL 包裹与占位符行为；不重复创建右括号，也不更改 Tab 语义。
- 复用 CodeMirror 的公开 API，没有另建括号扫描器或增加依赖。今后调整 TeX 片段优先级时同时回归普通正文配对和中文标点。

## Rule identity in native settings

The formatter registry caches rules by constructor identity, never constructor
name. Multiple adapted YAML rules use `RuleTemplate`, and production minification
can reuse class names. A name-keyed cache made format/sort YAML arrays resolve to
the deduplication rule and rendered duplicate preferences. The formatter inventory
must have unique aliases, including dedupe, format and sort array rules.

## PRD1.114 多行行内公式（2026-12-04）

默认开启独立的collapse-inline-math规则，格式化/粘贴共用现有mathRegions的multilineInline候选模式，合并已闭合行内公式中的换行与空行。普通实时解析仍按原单行边界，避免未完成公式吞入后文；格式化候选不能越过代码/HTML/注释/YAML保护区。保留定界符家族、TeX显式换行与分组；注释/verb保留物理行，显式禁用与文档排除仍生效。引用前缀由共享segments剔除。复用其他项目代码前重新审查docs/design，不直接复制格式化规则。

## 2026-12-19 结构排版

linter.noteTypography 可按库启用，遵从文件禁用与 note-typography 排除项。配合上游中日韩与英文间距、展示公式独占行和库内半角替换。格式化时将 Markdown 模型识别的代码、公式、链接等独立处理，按引用深度补块间空行和前缀，不把引用符号带进公式或代码。列表项间不强加空行，保留锚点，省略结构性尾标点。粗体、斜体和高亮的尾标点一律外置，整句无例外。公式框沿用单独的 TeX 规则。该规则不处理 Agent 消息的段落。宏中每次换行保留嵌套引用前缀，显示公式和 align 在个人片段文件中设置。

跨项目复用前重新审查 docs/design/ 中的相关约定，不直接复制实现。

## PRD 1.178（2026-12-19）

普通正文换行或分段可省略句号，保留作者选择。粗体、斜体、高亮末尾的逗号、句号、分号、冒号、问叹号、顿号与省略号移到闭合标记外。间距规则保护嵌套强调时只替换互不重叠的外层范围，避免原坐标切断临时占位内容。

正文中显式引用按组留空行，不按引用目标类型分支。紧邻引用、空格分隔的同排图以及其尾部 ID 一起保留，引用容器内补同深度空行。表格、标题和列表内的行内结构不拆，普通隐式链接不拆。

复用其他项目代码前须重新审查本项目 docs/design/ 的约定，不直接复制。

## 2026-12-19 列表续行和消息保护

Lezer 的嵌套 ListItem 起点可落在父级已消耗的缩进之后，仍早于实际项目符号。格式化适配层用直属 ListMark 的位置替换符号，避免把残留的空格写成第二个短横线。排版在折叠公式和围栏前用原始列表范围记录续行，保留跨段归属、缩进和同项引用。完整学习对话另见 agent-page.md 的格式 3 保护规则。复用其他项目代码时须重新审查 docs/design/ 中的结构和排版约定。
