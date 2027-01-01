# Native JavaScript blocks

## PRD1.115（2026-12-05）

HTML是独立内容类型：附件、HTML围栏及原生HTML使用html身份、HTML编号与引用名称，不使用fig。既有属性语法控制附件容器宽度与同行排列，不缩放正文文字；未指定height时高度随内容，显式height控制可滚动视口。框内正文、标题与控件（含自定义元素）采用宿主正文/标题预设。源程序或明确watch依赖变化才重执行；主题/尺寸/控件操作更新现有实例，不因无关祖先class变化重发主题或销毁图表。转换动作保留现有异步上传、来源映射、并发保护及单次撤销，只在宿主已有块控件组注册入口，不由iframe运行时另造悬浮按钮。

PRD1.116：图片/HTML共用四条完整边缘和四角的拖动范围；默认按当前容器比例调整，Shift自由改变宽高。HTML提交width/height，宽度重排、字体不随宽度缩放。源码ID在独立可读的行内范围显示，不参与压缩HTML可用宽度。格式化只修改当前Markdown文档的正文；嵌入路径/属性和HTML/脚本字节受保护，不递归格式化来源文件。复用其他项目实现前须重新审查本项目docs/design，不能直接复制。

SVG投影必须保留portable原图声明的宽高/行布局，不能将行内小图一律改成width:100%。真实顺磁性样本使用44%宽度，但旧portable player把外层span和SVG的CSS宽度都改成100%；需从SVG原width属性恢复外层声明宽度。行内图被拉满后会把相邻文字压成一列，并把300px视口变成空白图形区域。验收须检查首个实际文本进入视口及截图，不能只用DOM存在/字号正确判定通过。

CodeMirror6.43.0的边界WidgetBuffer按LIFO复用，会在LineTile.sync中先removeChild仍需保留的HTML节点，再插回同一节点，iframe因断连重新加载。仅WidgetType.eq/updateDOM保留同一节点不足。scripts/patch-codemirror-view.mjs在npm postinstall精确校验版本/源码后让边界缓冲节点新建，保留原有光标边界语义和实际框架连接；不修改用户笔记或全局DOM原型。升级CodeMirror须重新审查补丁，不能静默跳过。HTML附件实例按映射后的源码身份复用，不能仅凭同附件路径交换两个框架。

复制隐式引用后，隐藏的块 ID 可能将同一行切成多个可见区间。实时预览的整行处理按行号去重，避免重复添加行装饰触发整行重建。回归时检查同行另一个附件的 iframe 身份与按钮交互状态。

复用其他项目代码前重新审查本项目docs/design，不直接复制外部引用、能力或字体约定。

## Source protection (2026-12-02, PRD 1.100)

Paste prose rules preserve fenced/indented code, inline code, HTML and YAML.
The reported DIL payload had JS spread `...` changed to `…` and decimal SVG
coordinates removed by a footnote cleanup rule. Protect the entire literal span
through the prose pass, then apply the existing list/quote insertion context.
Custom full-note regex replacements also exclude code and HTML. Never repair
arbitrary user JavaScript by replacing punctuation at execution time. Recover
known damaged embedded resources only as a local review proposal.

The chart's narrow file/command selector bridge uses Command on Mac and Ctrl
elsewhere, ignoring composition/AltGraph. It retains the same two capabilities.

## Explicit HTML file export (2026-12-01, PRD 1.96)

User-requested interactive diagrams call `setHtmlExport(provider)` inside the
existing opaque chart frame. The provider returns `{ html, filename }` and runs
only after the user clicks the host-owned file icon. Registration never writes.
The private MessageChannel obtains one snapshot for that click; the host uploads
the bounded HTML through the existing attachment API, which owns the configured
folder and filename collision handling. Only after success does the original
code block become `![[attachment/path.html]]` in one undoable document edit.
Mapping follows edits outside the block; edits within it cancel replacement and
retain both the original and the already-saved attachment with an explicit error.
Printing/public/restricted contexts have no provider or HTML execution capability.

HTML attachment references and directly-opened HTML files render in opaque
`sandbox="allow-scripts"` frames. They cannot access the app or native bridge.
The dedicated HTML preview response applies its own offline CSP and sandbox; the app CSP is unchanged. A source-checked resize message adjusts the embed. The portable file itself has
an offline CSP and no network dependencies. Note chart CSP/Worker restrictions
are unchanged; its runtime remains within the chart frame.

Copy Fix provides the original DIL program, constants and current state. It stays
in its independent repository, outside Shale. When reusing code from another
project, re-review its docs/design instead of copying capabilities or assumptions.

## Isolated charts and OpenAI controls (2026-11-14)

The owner now limits note JavaScript to embedded visualizations. This supersedes
the original trusted execution and full-app-access decision below. Note source
executes only inside `sandbox="allow-scripts"` frames, with an opaque origin and
a restrictive CSP. The iframe's DOM belongs to that chart. Parent/top DOM,
application globals, native bridges, Vault mutation and direct network requests
are unavailable. The original pasted example's undeclared `root` must produce a
block-local error while the application's `#root` and sibling editors survive.

Bundle one standalone IIFE runtime and its CSS through Vite. Load that fixed
local asset as a classic script in srcdoc, using a narrow CORP exception for the
public runtime asset. Keep parent CSP unchanged. Apply the frame CSP through both
the iframe csp attribute and a meta policy. The script source is passed as data
over a private MessageChannel, never concatenated into HTML. Hosts reject
opaque-origin API calls. Desktop preload capabilities are main-frame-only.

The frame owns ECharts, DOM controls, timers, chart cleanup and React roots.
The host owns removal, dependency invalidation and generated Markdown fragments.
Its message dispatcher exposes only watch, non-executing renderMarkdown and the
five existing read-only widgets. Ctrl+O/P can open the file/command selector while
a chart has focus, through these two explicitly allowed commands. Folder-tag configuration uses the existing
data-only legacy parser. No JavaScript from config notes executes in the host.
Value helpers return element, current value and setValue. Built-in widget output
continues through the native Markdown renderer, alongside the isolated chart.
Generated native output has layout/style/paint containment so note-provided
HTML classes cannot create fixed overlays outside the block.

OpenAI Apps SDK UI 0.2.2 supplies actual Slider, Button, Switch and
SegmentedControl components, exposed as ui.slider/button/toggle/segmented.
Tailwind 4 and the official CSS live entirely in the frame. Chart defaults use
the official palette and semantic tokens. ECharts 6 setTheme updates existing
instances when the native theme changes, preserving user options. The public
UI library establishes reusable controls and tokens. The implementation of
ChatGPT's internal curve renderer remains unconfirmed.

Both widget fence names use CodeMirror's existing JavaScript language loader.
Fenced line styles and code wrappers survive shared source-control expansion.
Explicitly revealed source keeps literal fences. Caret-revealed fences retain
the existing faint syntax color.

Regression checks include the original pasted script, corrected canvas output,
parent DOM/native/API denial, controls, theme changes, source transitions and
native built-in compatibility. This task authorizes runtime checks and native
packaging, superseding the historical static-only verification below. Iframe
isolation provides a capability boundary. CPU and memory exhaustion can still
affect the renderer process.

Sources are https://github.com/openai/apps-sdk-ui and
https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe.


## Configured table fragment sources (2026-11-15)

Vault-owned block definitions can pass the original TableCell span as the third
argument to `block.renderMarkdown(markdown, element, sourceRange)`. The host
validates the span against the current block and exact source text, then passes
the existing full model, offset and equation context into the shared fragment.
This retains image instance numbering and escaped Wiki aliases in generated
cells. The owning block captures image context menus and submits changes through
its parent editor transaction. Read-only parents retain their existing boundary.
The two-argument configured-block API continues to render generated text. The
isolated note chart dispatcher retains its existing capability set.

## Fragment failure settlement (2026-10-25)

JavascriptRun.renderMarkdown forwards the shared fragment's onError and rejects
the awaiting script instead of leaving the block pending until disposal. Success,
failure and abort settle once and detach the abort listener, including synchronous
mount exceptions. Late readiness after failure/disposal does not request layout.
This stays in the existing JavascriptRun Module used by scripts and block effects;
callers keep the same Interface and no additional rendering Adapter is introduced.

## Render lifetime follow-up (2026-10-23)

JavascriptRun inherits terminal RenderLifetime with existing code-block and
postprocessor owners. Abort/late-child/cleanup guards live there; public Component
remains reloadable. DocumentRegistry synchronizes disk before Vault events, so
JavascriptRun only subscribes/invalidates dependencies. Its special disk refresh
is deleted. See architecture-optimization.md; source/diff evidence only.

## Accepted scope (2026-10-22)

Ordinary `js` / `javascript` stays in CodeMirror, including highlighting. The
dedicated `js-widget` / `javascript-widget` names execute automatically. Preserve
the first-nonempty-line `// @obsidian-js` convention for existing notes without
rewriting their source. Interactive JS 0.1.0 is the migration reference at
`C:/Users/Meta/Project/Scripts/TypeScript/obsidian-interactive-js/src`.

The user originally chose trusted execution with DOM and full existing `app`
access, including Vault writes. Private reading views allow these interactive
blocks: text readOnly does not sandbox trusted JS. Restricted contexts, public
shares and print do not execute scripts. Keep HTML's iframe execution separate.

## Chart presentation correction (2026-10-23)

The user treats these blocks as automatically rendered charts and controls. The
block supplies no run/retry/stop/status toolbar. Keep only the shared host's `</>`
source entry; leaving source remounts the rendered output. Initial mounting and
source changes execute automatically. Preserve mapped instance identity during
ordinary cursor motion and unrelated edits, and keep declared watch dependencies
responsive through the existing JavascriptRun. User-authored chart/control DOM
is separate from application-provided block tools.

This correction removes the former JavascriptBlock button/toolbar and its CSS,
without changing the shared host, compiler, cache, source lifecycle or widgets.
That follow-up used source/Git diff inspection only.

## Ownership and dependency direction

- The existing `shale/markdown.ts` code-block host owns selection, decoration,
  mounting, source controls and destruction for native and plugin processors.
  Native registration has a predicate so ordinary JS never takes a replacement
  or a second highlighting path. One registry, no second parser or watcher.
- Startup passes the existing app into the native JS installer. JS modules may
  import app types, never the app singleton/runtime as a value.
- `javascript/execute.ts` is the shared strict AsyncFunction compiler for note
  blocks and the concurrently implemented user-command/template entry points.
  It has no DOM/chart/lifecycle dependency; each caller owns its run resources.
- `javascript/runtime.ts` owns one controller per mounted block. Its run is
  `JavascriptRun` from `javascript/lifetime.ts`, also used by Vault-defined block
  effects. This extraction preserves one implementation of abort, late cleanup,
  dependency subscriptions and non-executing Markdown mounts without bringing
  widgets/chart installation into effects. Source and declared dependency changes
  replace a run; returning from source creates a fresh mounted block.
  Disposal aborts helpers, detaches old output and releases owned resources.
- `javascript/charts.ts` loads in a dynamic chunk before the first script runs.
  Share one loading promise and retain synchronous chart/echarts interfaces.
- `javascript/widgets.ts` retains the five personal views. Reuse DocumentSession
  analysis and the existing file tree/events. UpTimer's domain parsing remains
  local. Do not create a Vault-wide body cache, index, registry or generic host.

## Identity, data and resource rules

Map existing decorated block spans through source changes and reuse identity only
for matching source/language/processor/context. Equal-source siblings stay
independent. Prefix edits update source controls and lazy section information
without recreating output. DOM-owned cleanup uses a WeakMap, not WidgetType
instance fields (equal replacement widgets can share the existing DOM).

Open-document reads use their current session and cached analysis; other widget
targets enter the existing registry on demand. Deduplicate watched paths per run;
reuse Vault modify/create/delete/rename events and session version notifications.
Directory queries walk the relevant TFolder subtree, not all Vault bodies.

Callout output uses target-note context for relative links/media. Nested output
disables executable blocks, including through embeds, to avoid recursive runs.
Custom `> **subheadings**` and their duplicate-label targets remain supported;
ordinary headings share core metadata. Do not rewrite original Markdown to add
anchors. Shared syntax-derived results are keyed by immutable MarkdownModel.

Per-run Component registration owns chart observers, mounted fragments, event
subscriptions and user cleanup callbacks. Late registrations dispose immediately.
Arbitrary trusted code can still create unmanaged global side effects or block
the main thread; a Promise timeout cannot preempt synchronous JS. No sandbox or
automatic cleanup of arbitrary user globals is claimed. Offscreen virtual widget
unmounts and source-mode transitions dispose output; there is no global retained
DOM/control-state cache.

## Verification and concurrent work

The original integration used types and isolated production bundles, with runtime
acceptance and packaging deferred. Preserve unrelated changes in shared files.

Checks must cover inert fences, directive placement, equal-source siblings, prefix
position mapping, source controls, dependency refresh/unmount during async work, late cleanup,
dependency create/delete/rename, unsaved target reads, target-relative Callouts,
nested execution suppression and share/print capability denial. Actual UI,
compatibility and performance acceptance remain unverified until user testing.

## Historical implementation evidence (2026-10-22)

Fresh core/search compilation, web/server/desktop types, prepared regression-source
types, isolated production web and standalone server static guard/syntax checks
passed. ECharts is emitted as its own dynamically loaded chunk, with no CDN.
Vite reports its usual large-chunk warning (the full ECharts chunk is about
1.14 MB uncompressed); preserving the complete synchronous echarts interface is
intentional. No measured speedup or runtime compatibility is claimed.

## PRD1.114 嵌入排版与尺寸（2026-12-04）

HTML附件与原生JS隔离框共用framePresentation：宿主仅提供实际容器的字体/前景、既有页面角色、固定打包字体的二进制和有界原生公式排版。隔离框以FontFace(ArrayBuffer)加载，避免opaque-origin向loopback读取字体被Chromium地址空间策略拦截；不新增HTTP资产豁免或CSP网络能力。数学请求携带原始TeX，消费现有renderMath，不建立另一引擎。

外层html/body透明、height:auto/min-height:0，ResizeObserver以body真实边界测高，可缩小，不使用documentElement.scrollHeight（它至少等于iframe旧高度，会留下尾部）。父级只在高度变化时requestMeasure。样式/宽度/主题/数学配置/字体就绪更新走已有实例，不因上方插空行重建源程序。

旧导出播放器仍产生SVG data图片时，在保留播放器拥有的原img节点旁投影原生SVG；src改变移除旧投影，保留currentColor和字体继承。新便携播放器直接输出原生SVG；不能重写真实笔记内已保存程序。默认文字/轴线使用前景，明确的青色/橙色等图形语义色保留。复用到其他项目时重新审查docs/design，不直接复制此消息协议与能力边界。
