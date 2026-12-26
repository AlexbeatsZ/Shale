# Native MathJax packages and preambles

## Ownership

MathJax 4.1.3 owns TeX expansion, MathML construction and SVG layout. The existing
`mathjax.ts` owns loading, configuration candidates, conversion scheduling,
pending-request deduplication, the 256-entry output cache and output adoption.
All hosts use `renderMath`; no package owns a second renderer or cache.

The pure `markdown-core/mathPackages.ts` directory is shared by runtime,
persistence, asset build and editor argument metadata. A package declares its
native MathJax component, dependencies, conflicts, optional command information
and any structured-cloneable context state outside TeX's macro namespace.
MathJax remains pinned; its component constructors and command-map enumeration
are localized behind the adapter in `mathjax.ts` and reviewed on upgrades.

Keep three distinct responsibilities: MarkdownModel/MathRegion locate formulas;
the formula-local Lezer tree handles incomplete editor input; MathJax interprets
and typesets completed TeX. Do not merge these parsers or derive source from DOM.

## TeX inside GFM tables (PRD 1.204)

`tableSyntax.ts` replaces only the GFM table leaf parser. The same source-offset
separator scanner is used by table models and cell editing. A closed same-line
TeX pair (`$`, `$$`, `\(`, `\[`) owns internal pipes, including mhchem phase
boundaries. Outside complete TeX pairs, ordinary GFM pipe escaping remains; code
spans do not activate TeX. Incomplete streamed rows never claim subsequent lines,
and the next parse restores cells when the pair closes. Preserve source bytes
and render the full formulas, not a rewritten `\|` (which means a double
vertical bar in TeX). The Markdown extension is shared by CommonMark-based
CodeMirror and the core model; retain editor-specific syntax and folding. Other
GFM-only editors may still require explicit source escapes when exporting.

## User configuration

`/api/writing` includes the effective math configuration and its Vault JSONC
source/revision. The source is `.shale/math.jsonc`. The existing
Vault-configuration/text-file implementation supplies JSONC handling, create-only
writes, compare-and-swap revisions, path confinement and Vault identity checks.
No second settings store, file watcher or command manager is added.
The existing watcher traverses only `.shale` within the otherwise
ignored Shale directory. Its `vault-configuration-changed` notification bypasses
note indexing and tree refresh, and is available to other native configuration
consumers. Preamble files outside hidden directories use existing file events;
hidden preambles should live under `.shale` for automatic refresh.

The source contains package choices/options, one Vault-relative preamble path
and optional inline TeX definitions. File definitions run first, inline definitions
second. TeX commands control explicit redefinitions; source is never rewritten.
The settings draft does not take effect until a candidate parses successfully.
Saving retains JSONC comments and unknown syntax data subject to the schema.

When no native file exists, reading returns the built-in defaults and writes nothing.
2026-11-26 (PRD 1.71) removed the import from Local LaTeX Renderer (`mathJaxPreamble`) and
Extended MathJax (`preamblePath`) plugin data, and the `migration` field; `math.jsonc`
accepts only `version`/`packages`/`packageOptions`/`preambleFile`/`preamble`.
The explicit Save action creates the native configuration. Original files stay
intact. Local LaTeX Renderer's `compilerPreamble`, LuaLaTeX/dvisvgm execution and
code-block processors remain separate. Its duplicated `initializeMathJaxPreamble`
is bypassed, with a feature check, while the original Extended MathJax plugin is
marked built-in. Changing the old plugin's macro textbox no longer changes
native math; use native math settings.

## Configuration lifecycle

1. Read settings and the selected preamble using the existing Vault adapter.
2. Load selected native components and construct a candidate TeX context.
3. Apply labeled preamble segments. TeX errors reject the candidate; diagnostics
   include the source and a line when supplied by MathJax's parser.
4. Prepare editor metadata/snippets if their inputs changed. Linter-only changes
   do not rerun snippet modules; math changes do not recompile Linter rules.
5. Persist an explicit save with its original revision, then publish the candidate.
   File refreshes do not persist. A newer file event invalidates an older save's
   candidate and forces a fresh read before publication.
6. Advance the effective revision, clear output cache and notify mounted formula
   hosts. Failed candidates preserve the previous effective configuration.

Candidates which lose the generation race or fail persistence are disposed.
Pending conversions verify the effective revision before caching/applying output.
Package checkboxes display the last successfully applied configuration. Enabling
Physics while Braket is enabled rejects the candidate before persistence; Physics
therefore remains off. A rejection is an attempted-save diagnostic, not evidence
that the displayed effective profile contains both packages. Users explicitly
disable a conflicting package before enabling its alternative; no automatic
package removal occurs.

The writing configuration store owns the single save/reload error lifecycle.
MathSettings and WritingSettings do not retain separate failure messages. A
successful save or external reload clears the same error; an obsolete failed
save cannot overwrite a newer generation's result. Failed external loads retain
the last applied settings and identify the unapplied configuration in the message.
The MathJax 4 Promise conversion already serializes its document work; the one
application queue adds cancellation-before-start and an 8ms inter-formula budget.
It cannot preempt a synchronous long conversion.

## Formula state and previews

Formula boundaries come from the current Markdown source and grammar on every
edit. For example, typing a letter between the two adjacent backslashes in
`\(\\)` immediately makes the closing `\)` available, even though the edit
only inserts a letter. Inline, display, fenced and HTML math follow the same
source model in editing, reading and fragments. Formula-local TeX trees and
concealment use the current formula context. Repeated reads of an unchanged
source snapshot can share its analysis.

Code/fonts load once. Ordinary formulas reuse the baseline configuration context.
The existing mathRegions model derives earlier definition formulas in source
order. Only distinct definition prefixes need additional contexts, bounded to
16; they do not depend on scrolling, virtual mounting or conversion order.
Hosts with fragments pass their full-source `mathSource` projection. There is
no extra whole-Vault body cache.
Table-cell host equality uses these definition prefixes and referenced-equation
presentation data, so a plain paragraph edit does not rebuild every table.

A display formula closes at the first unescaped `$$` outside TeX braces. A dollar
that just closed a formula does not block the next opener, so back-to-back
`$$a$$$$b$$` is two formulas, matching Shale. The empty snippet `$$$$` at an
opener stays one empty display. Notes should still put each display formula on
its own line; only a standalone closing line can carry an `^eq-` ID.

A formula is first converted from the original TeX. Only when MathJax reports an
`merror` does the renderer retry known malformed single-letter font commands
and bare photon subscripts inside mhchem reactions using the formula-local
reset. Valid TeX and saved Markdown are left unchanged.

Each conversion starts a MathJax `begingroupSandbox`; macro/global definitions
cannot escape into the next conversion. Packages may also keep state outside
the macro namespace. Their declared option/data fields are checkpointed after
the preamble/prefix and restored before each conversion. `siunitx` restores its
options and unit maps; `color` restores its model's user-color Map without
cloning or replacing the ColorModel prototype. New packages must declare their
own relevant state, or use a different explicitly reviewed reset implementation.
The descriptor is not a sandbox for arbitrary JavaScript.

`mathtoolsset` can mutate handler configuration in addition to options, so it is
disabled in formula input. Use `packageOptions.mathtools` instead. The existing
begingroup sandbox restores normal macro definitions; a generic clone of the
whole parser is deliberately avoided.

`transient` avoids long-lived preview-output caching. It shares the same reset
rules, so cursor previews do not commit definitions, options, labels or counters.
MathJax tags remain `none`; native equation numbering/reference semantics belong
to the document/source module, independently of the SVG cache.
The boxed sidebar is a persistent projection of the source equation index and uses
the normal output cache, source definitions and the same configuration revision.
Its row identity follows exact Session edits; unrelated prose and creating IDs
do not discard already rendered SVG or copy-action state.

The source-order effects scanner recognizes native definitions and package
`stateCommands`; it is conservative and is not a TeX expansion parser. Definitions
intended for broad reuse should live in the preamble. An arbitrary alias hiding
a state-setting command is not inferred as a cross-formula declaration.

## Editing and output

PRD1.86范围纠正（2026-11-29）：用户明确指出复制按钮与选择反馈属于浏览器油猴脚本。
撤销PRD1.84误加到MathWidget的mathCopyButton、cm-math-selected及相应CSS，保留此前
展示公式的编号/引用和源码控件。脚本执行仍只接WebViewer guest，不接Markdown宿主，
独立源码与发布位于chatgpt-advanced-latex-renderer和tampermonkey-scripts。

### Text fonts and code fallback (2026-10-24)

The historical font reference used `MathJax_Main, MathJax_Math,
Noto Serif SC, serif`. The existing `--font-text` remains the only native
document-font source. Formula Chinese and ordinary text, including explicit
tags, use that same fallback; mathematical symbols/variants retain MathJax's
mathematical typesetting. Native equation numbers remain ordinary inheriting DOM.

The shared SVG output enables MathJax's `mtextInheritFont` and
`merrorInheritFont`; `unknownFamily` consumes `var(--font-text)` instead of an
independent `serif` default. Direct Unicode Chinese and `\text{...}` therefore
reach the same bundled Noto Serif SC as external prose. No SVG glyph rewriting,
font-specific postprocessing or second renderer is added.

`readMathMetrics` reads the attached body's effective family with the same
computed-style read used for its size. The existing conversion receives it via
MathJax's official `family` option, and the existing output/pending key includes
that family. MathWidget and shared tooltip comparisons also include it. Thus
two hosts with equal TeX/size/width but different text families cannot reuse the
wrong SVG metrics. Existing geometry/mount/config lifecycles remain responsible
for invalidation; this does not introduce a stylesheet watcher or a new live-CSS
reload feature. Live/Reading/fragments, previews and print call the same service.

Code stays independent through `--font-mono`: Cascadia Code first, bundled
Noto Sans SC for Chinese, then existing monospace fallbacks. The official Google
Fonts variable TTF and OFL are project assets, not installed system fonts.
Inline code and fenced/quoted code in both views use that same stack. Prose and
formula Chinese continue using Noto Serif SC.

Actual platform-font, monospace-width, two-view/preview/number/print and family
cache regressions are documented in tests/reports/text-fonts-20261024.md.

References: [MathJax output font options](https://docs.mathjax.org/en/latest/options/output/index.html),
[Google Fonts Noto Sans SC](https://github.com/google/fonts/tree/main/ofl/notosanssc).

The MathJax context supplies its command names once during configuration
construction. This replaces the old MathJax 3.2 command-name snapshot. Each
snippet compilation receives its own `ALL_MACROS` compatibility array, so `.push`
cannot pollute future reloads. New snippets can use `hasMacroPrefix`.
Shared argument metadata protects literal, chemical and unit arguments from
ordinary math snippets. Unicode conceal remains optional editor presentation;
it never substitutes source text or implements a package's semantic algorithm.
Cursor decoration also checks the effective command Set; disabling the HTML
package keeps the raw preview instead of injecting an unavailable `class` command.

Core source segments provide tooltip offsets and quote-prefix removal. The code
context consumes core blockContainers/MathBounds rather than splitting fences
again. `forceMathLanguages` remains an editor-input option: it does not silently
turn full `latex`/`tex` local-compilation blocks into MathJax formulas.

SVG glyph IDs are rewritten per clone, including print documents. Styles travel
with the selected output document. Public sharing has been removed from the
personal local-only runtime, including the unused server-side shared math profile
projection. Local configuration, read-only rendering and print continue to use
the existing MathJax profile lifecycle.

## Packages and extension work

### Contour integrals and diagonal dots

TeX Live's `esint.sty` declares `\oiint` as an operator backed by the ESINT
font. The `unicode-math-table.tex` route uses U+222F and U+2230 for `\oiint`
and `\oiiint`, and U+22F0 and U+22F1 for the ascending and descending dots
(`\adots` and `\ddots` in Unicode TeX). Shale uses MathJax's existing control
sequence maps, where the ascending dots are spelled `\iddots`.

The main `mathjax-tex` SVG family has no paths for U+222F, U+2230, or U+22F0.
The asset build selects the four paths and metrics from the pinned official
`@mathjax/mathjax-newcm-font` tables generated from New Computer Modern Math.
The two integrals carry separate text and display variants, including upstream
italic corrections. The paired diagonal dots use the same mathematical metrics.
The pinned runtime adapter registers the paths when creating each SVG output
instance, including the isolated plugin output. MathJax applies the same
operator spacing, script styles and limit placement it uses for other integrals.

These symbols need no entry in `.shale/math.jsonc`. That file configures optional
packages, their options, and personal preambles for the current Vault. A
deliberate personal macro can still override a built-in command. The STEM
migration removes just the three previously imported approximations of
`\oiint`, `\oiiint` and `\iddots` from the Vault profile at delivery.

### Upright differential and named operators

The default Shale TeX input predefines `\dd` as the zero-argument upright
differential used by TeX Live's `ou-tma.sty`. Its math-mode body combines the
empty operator, negative thin space and upright d, preserving the operator's
left spacing and leaving the next token to the surrounding formula. For
example, `\dd[\ce{M1}]` retains the brackets, and `\dd^{2}{x}` retains the usual
superscript and separate operand.

`\sech`, `\csch` and `\arccot` use the AMS operator implementation, matching
the declarations in the `notrig` branch of TeX Live's `physics.sty`. MathJax's
AMS adapter maps `\DeclareMathOperator` to the same `\operatorname` expansion.
These definitions live in the engine defaults and the usual Vault and
document preamble rules still allow deliberate overrides. When a Vault
explicitly enables Physics, its extension supplies the four commands, including
its own argument-taking differential.

### Chemistry transition-state symbol

The TeX Live `chemmacros` symbol module defines `\transitionstatesymbol`
as an ordinary box with .1ex side bearings, a .05ex by 1.3ex upright rule
offset .6ex from the left bearing, and two 1.3ex by .05ex horizontal rules
at .4ex and .85ex above the baseline. Shale ports those measurements using
the existing MathJax overlap, raise and MathML space primitives. The rules
inherit the formula's ink and scale with its math style.

STEM's former `\TS` is a Vault shorthand for the double-dagger glyph.
Existing math source moves to the canonical `\transitionstatesymbol` through
the note review workflow. Each Vault's exact old shorthand can be removed
after the converted source is present on that device. The other four exact
old definitions are removed after their equal-layout checks.

### Optional packages

The local component set includes mhchem, mathtools, bussproofs and other selected
MathJax extensions. Physics is opt-in and conflicts with braket and siunitx.
Physics supplies a differential that reads the following optional order and
operand when selected.

The already shipped bbm/bboldx/dsfont font extensions have package-directory
entries and are selected by default, so the explicit require allowlist retains
their earlier supported commands. Profile/preamble validation throws contextual
TeX errors; normal note formulas use MathJax's merror output rather than aborting
the SVG conversion. Both paths keep the same engine, queue and local assets.

siunitx-pcc is vendored at a pinned upstream revision with its Apache-2.0 license.
It is a partial implementation. Its two old global parser-patch imports are
disabled because 4.1.3 already implements those methods. The component links
to the host's MathJax exports and is loaded only when enabled. See its README
and `docs/examples/math-packages.md` for update and extension guidance.

Not included: package marketplace, arbitrary Vault JavaScript extension loading,
folder/note profile selection, TikZ/chemfig backends, complete TeX compilation,
or a new automatic-numbering mechanism. These do not change the package contract.

## Verification

2026-10-22 update: runtime acceptance was explicitly authorized. Core/unit tests,
browser formula/source/MathJax regressions, and the real packaged production
entry with formula references now execute successfully. A copied-Vault browser
run also displays numbered formulas and quoted TeX. This does not cover every
macro/package option, profile hot reload, native guests, OS print or long-run
performance; the original static-only record below describes the initial pass.

Static-only: scoped source types, isolated core/server/web/desktop compilation,
production web build and standalone-server bundle checks. Regression sources are
prepared without execution. Actual macro migration, rendering, package output,
hot reload, IME, split views, public share, printing and performance remain user
acceptance. No real Vault writes, app/server/browser launch or portable package.

## 2026-10-23 settings simplification

The native settings page now saves package toggles through the same updateWriting
candidate pipeline. It no longer owns a MathConfiguration draft, macro textarea
or package-options JSON editor. math.jsonc and an optional preamble path open in
an external editor; missing files are created only by an explicit save/create
button. Source/revision handling, package dependencies/conflicts and MathJax's
single queue/cache/profile lifecycle stay in their existing owners. No runtime,
types, build or test validation was performed for this settings change.

## TeX 风格定界符 `\( \)` / `\[ \]`(2026-11-05)

为方便粘贴 AI 输出，公式模型(markdown-core `mathRegions`)把 `\( … \)` 识别为行内公式、
`\[ … \]` 识别为展示公式，`kind` 仍为 `'dollar'`,渲染、编号、LaTeX Suite、源码切换全部
复用 `$`/`$$` 路径;`delimiter: 'paren' | 'bracket'` 标出来源,`openFrom` 是开定界符起点
(LaTeX Suite 的 outer_start 和定界符高亮改用它，不再按 `$` 宽度推算)。

- 只有闭合的一对才是公式。行内 `\(` 不跨行，`\[` 遇空行即停，空模板的单个输入行除外。
- 独占一行的 `\[x\]` 和多行 `\[…\]` 都算展示公式。嵌在正文同一行中的 `\[…\]` 须含 TeX 特征字符
  (`\ ^ _ { } =`)，以保留 `\[吕九\]`、`\[1\]` 这类普通引用文本。
- 空 TeX 定界符保留编辑范围与 TeX 高亮，供片段在首个字符上判断 math mode；正文有内容后才渲染和编号。
- 链接目标里的 `\(`(`[a](file\(x\).md)`)、代码、注释、HTML 块中的不算。
- 增量模型复用：在反斜杠后输入/删除括号时放弃复用并重新扫描。

格式化规则 `convert-tex-math-delimiters`(默认关闭，可在格式化设置中开启)在“数学块标记
独占一行”之前运行，把 `\(…\)` 转为 `$…$`(去掉首尾空格;闭合后紧跟数字时保留原样，
否则 `$` 不能闭合)、`\[…\]` 转为 `$$…$$`。它用同一个公式模型定位，因此不会改动转义方括号
和代码。粘贴不转换(粘贴后照常渲染)。


## 增量公式边界失效（2026-11-29）

mathRegions复用前序公式范围前，除了字符/字面量/HTML与frontmatter，还须比较语法拥有的
URL/LinkLabel和Markdown注释范围。普通括号、空格或文本修改也可能创建/取消链接或拆开%%，
改变既有TeX定界符是否被排除；仅检查修改字符是否包含反斜杠/美元符会漏掉这类变化，
产生必须删开头再输入才刷新的状态。比较使用前序映射后的绝对范围，不依靠DOM或强制全量刷新。

实际复现：`[a](file\(x\).md)`删掉首个`[`后公式仍不显示；`%% \(x\) %%`在两个开头%之间
插入空格后仍不显示。修复后增量结果与从同一文本新建的完整模型一致。源码按字符完成闭合、
空对填入内容、实际剪贴板粘贴、Undo及保存重开均有浏览器覆盖；不宣称复现所有历史偶发现象。


## 中文实际字号换算（2026-11-29）

readMathMetrics原先ex=em/2只是估计，CSS的SVG ex长度与MathJax继承中文的内部字号换算因此
不一致，默认18px正文的两个中文字宽36px，旧公式约31.03px。现在给真实宿主预置
data-math-font-metrics，以零宽、绝对定位的::after高度1ex读取真实字体ex，不新增逐公式
测量DOM或缓存；原有measure批次/缓存key复用ex并比较其变化。Tooltip/侧栏/补全沿同一
renderMath服务使用该指标。伪元素不参与行高、不可选择且无可见内容。

相同“电极”分别为原生正文、直接中文、text、mathrm及mhchem；16/18/24/32px和live/reading
均比较实际SVG文本绘制宽高，不能以font-size属性相等代替。保留TeX上下标原生缩放，不任意
给整个公式乘经验比例。复用其他项目代码前重新审查本项目docs/design。

英文同家族纠正：默认正文MathJax_Main/MathJax_Math对应旧TeX家族，因此SVG使用官方
@mathjax/mathjax-tex-font 4.1.3，保持数学正体/斜体语义。排除NewCM与旧正文混用。SVG忽略
MathItem scale，使用其官方output.options.scale，在既有串行转换内按实际CSS ex和字体x_height
换算并finally恢复；传入的ex与该输出比例一致，数学em与继承中文同时等于正文em。
不改glyph路径、SVG坐标或TeX文本。新增正体E实际宽度/墨迹基线与正文E对比。
