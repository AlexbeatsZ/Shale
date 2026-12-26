# 源码展开时的语法颜色

## 行内结束标记后的中文组字（PRD 1.175）

在 `` `内容`|`` 处，Chromium 会把预编辑字母追加到右反引号所在的文本节点。若只保留向右映射的光标，实时预览会在首个字母后用隐藏装饰替换两个反引号。复现中第一帧“内容”从 DOM 消失，下一次候选变化时原文也丢失。单测最终撤销无法发现这一点。

组字期间，行内代码、强调和删除线额外保留原空光标左侧紧邻的结束标记。右侧公式继续使用原有的向右映射。组字结束时即使选区没变也重新计算装饰。禁止通过重写预编辑内容或手工移动真实光标修补。验收须逐帧检查可见文字、文档、取消、提交和撤销重做。复用其他项目代码时重新审查 docs/design/ 中的输入法与装饰约束。

## 引用和未完成的组字（PRD 1.126）

引用命令与手打共用标记规则。光标在裸 `>` 后显示标记，在分隔空格后隐藏标记，分隔空格用正文颜色，防止 Chromium 把预编辑文字接到透明节点上。组字行暂用原缩进。Callout 标题尾端的空光标若落在控件间，仅在未组字且源码位置相同时移到标题文本尾端。

不能把每次输入都会变化的块结束偏移写入 BlockWrapper 属性。CodeMirror 比较属性后会替换外层节点，导致预编辑失去原文本节点。复现时要跨帧依次输入 n、ni、nihao，检查每一步原文和提交后的撤销。若丢失 compositionend，等普通字符键、普通 insertText 或确认失焦才清除残留状态。清理事件不触发片段，不根据经过的时间截断候选。复用其他项目代码时须重新审查 docs/design/，不要直接复制。

## 组合输入与公式边界（2026-12-12）

输入法组字时继续冻结用于显示源码的选区。空光标处插入预编辑文字时，冻结光标随右侧原文移动
（`EditorSelection.map(changes, 1)`）。纯选区移动仍冻结，组合结束再采用实际选区。正文和撤销历史仍由原会话持有。

旧逻辑把空光标留在插入文字左侧。在独立行 `\[...\]` 前组字时，定界符已右移，公式会提前折回渲染态。
Chromium 正在组合的文本节点和 CodeMirror 更新后的视图结构可能失配，随后测量或撤销抛出
`TilePointer.advance` 的 `parents.pop()` 异常，工作区可能被卸载。只发 `compositionstart` 或普通字符无法覆盖。
`tests/browser/ime-undo.spec.ts` 用 Chromium 的 IME 预编辑和提交，跨绘制帧检查异常、正文、撤销、重做和两视图。

## 标题行的选区与光标一致（PRD 1.113，2026-12-04）

标题使用整行 `selectionTouches`，而非仅检查 `#` 标记或空选区：光标在行内，或非空选区与行正文交叠时，均显示淡色原始标题标记。H1–H6、H7正文标题及引用内标题遵守同一规则，保留标题正文排版。反向选择、跨行选择、鼠标拖选和Shift扩选不使标记重新隐藏；只贴到标题行开头的相邻选区不展开该行，阅读态始终隐藏。

该生产逻辑已包含在上一批未发布的PRD1.111 `lineActive`/`selectionTouches` 中；本批补齐实际标题交互回归，避免重复实现或改变选择范围。块ID按所属对象激活显示的反馈仅讨论，不在本批改动其显隐。复用其他项目代码时须重新审查本目录设计，不能直接复制。

## 规则(2026-11-05 用户要求)

学 Shale:实时预览里能被渲染、但因为光标在上面而显示为源码的语法字符，统一用
`^id`(`.cm-blockid`)同款的 `var(--text-faint)` 灰色;语法所包裹的、渲染后仍会显示的
内容保持正文颜色。光标离开后重新渲染，灰色标记随之消失。

统一的类名是 `cm-formatting cm-formatting-<kind>`,CSS 只有一处:
`.cm-s-shale .cm-formatting { color: var(--text-faint) }`,并让其中嵌套的语法高亮
(HTML 标签、任务框的 ͼ 类)继承这个颜色。各处只在“光标展开”时加标记，显式打开的
源码区域(`</>`)和源码模式不加。

| 语法 | 灰色部分 | 正文色 | 位置 |
|---|---|---|---|
| `**` `*` `~~` `` ` `` | 定界符 | 包裹的文字 | livePreview 强调分支 |
| `==` `## ` `%%` `^id` `> ` `1.` | 原本就是灰色 | — | 既有 |
| `[[x]]` `![[x]]` | `[[`/`![[`、`]]`;有别名时连同 `目标|` | 显示文字/别名 | livePreview wikilink |
| `![alt](url)` | `![`、`](url)` | alt | livePreview 图片 |
| `[text](url)` `<url>` `[a][r]` | 括号与目标 | 链接文字 | semanticDecorations |
| `[r]: url` 链接定义 | 整段 | — | semanticDecorations |
| `[^1]` / 脚注定义 `[^1]:` | `[^`、`]` / 整个标记 | 编号 | semanticDecorations |
| `<u>` `<br>` `&amp;` | 标签与实体 | 标签内文字 | inlineHtml |
| `- ` `- [ ] ` | 列表/任务标记 | 条目文字 | livePreview 列表 |
| `\*` 转义 | 反斜杠 | 被转义字符 | livePreview 转义 |
| `> [!tip]` | `>`、`[!tip]`(含折叠号与分隔空格) | 自定义标题 | livePreview callout |
| `$` `$$` `\(` `\[` | 定界符(`.cm-tex-delimiter`) | 公式内部保留 LaTeX 高亮 | math_highlight + CSS |

`#tag` 在 Shale 实时预览里展开时仍是标签样式，这里也保持紫色标签，不算“可渲染的源码”。

## Callout 标题源码态

光标落在 `[!type]` 标记上时(与图标 widget 换回源码同一个判定),标题行加
`cm-callout-source`:去掉类型色、粗体、标题竖线(只把边框设为透明，宽度不变)和折叠
箭头;本行的 `>` 同时显示为灰色。仅光标碰到 `>` 不展开类型标记，这一既有独立性不变。

PRD 1.84（2026-11-29）：独立 `.cm-callout-type` 标签与图标共用现有 token replacement；光标进入
类型 token 时一起还原源码，光标退出时一起恢复。嵌套 callout 的删除、Undo/Redo、真实文档末尾按键
与保存重开已专项验证。本批复现到的“内容消失”根因是失效折叠 override，不代表已复现或修复所有
历史“卡在源码”的操作；显式 sourceRegion、公式前缀问题继续由原模块及公式方向负责。

2026-11-29 后续复现：删除文末 Callout 最后一个标题字后，光标落在 `markerFrom..titleFrom`
的闭区间末端，且文档没有可移出的后续位置。原 Escape/blur 仅退出显式 `sourceRegion`，
此处由光标隐式展开，因而无法结束。统一的 sourceControls 退出入口应从已有 blockModel
取得该标题标记，发送现有 `renderSourceRegion`，不修改源码、不移动光标、不追加空行。
只在实时预览、单一空选区且输入法未组合时处理；下一次文档/选区变化按原规则重新展开。
源码模式、阅读模式与普通正文不因此拦截 Escape，不添加第二份解析或持久状态。
40相关浏览器及Mac/Windows正式包中的真实Backspace→Escape→保存均通过，已随0.1.116交付。

## 验证

`tests/browser/source-syntax.spec.ts` 按表逐项把光标放进语法，比较灰色与 `.cm-blockid`
颜色;`callout-styles.spec.ts` 覆盖 callout 标题源码态。


## 从标题可见开头复制（2026-11-29）

渲染标题的隐藏标记不占可见字宽，鼠标从首个可见文字拖选到后续行时，CM选区可能从`# `
之后开始。contentClipboard在实时/阅读渲染模式下，仅当跨行选区起点恰好位于真实标题标记后，
按共享heading元数据补入该行标题标记（H1–H7）。不扩张标题中的部分文字或显式源码选区。
复制和剪切使用同一个规范化范围，剪切删除范围必须与写入剪贴板相同，避免残留#。
身份MIME仍由ContentClipboardPolicy从同一范围构造；不从DOM innerText序列化Markdown。
验证包括真实鼠标拖选/Command+C、Command+X/Undo、阅读模式、部分标题和源码模式。

## 显式源码范围退出（PRD 1.91）

显式源码在选区离开时随同一编辑器事务收起。若光标移到了行内源码的起止边界并与同一行的外部文字相邻，同一事务强制恢复该范围的渲染，避免常规光标检测立刻再展开。整行源码首尾仍可编辑。输入换行离开末行时，新增行归外层 Markdown。输入法组合继续使用固定选区，Escape 和失焦仍是主动退出入口。


## 实时预览导航与选区问题（2026-12-04研究，实施见PRD1.111）

用户确认本次公式“按下跳过”指↓，并追加`^eq-…`难以看到/选择。真实按键复现：
多行公式↑/↓越过整块；ID在Shift选中一个字符时反而消失，逻辑选区和复制处理仍含该字符。
根因分别是整行block replacement的可视导航，以及caretTouches只接受空选区；
公式mathSourceVisible已有范围交叠判断，Mermaid/HTML/语义隐藏路径尚不统一。

已只读对照OMEN Obsidian1.15.0的app.js/app.css：其高优先级方向键及Vim findPosV比较
默认移动与相邻源码行候选；选区交叠能展开公式；blockid保留淡色可选token。
隔离导航原型验证可进入公式/Mermaid源码，但Shift下Mermaid/HTML仍需修显隐，
因此不能只为公式增加一个按键拦截器就宣布解决。

建议编辑态保留全部块ID淡色源码、阅读态隐藏，并统一可编辑隐藏内容的导航/选择规则。
研究阶段仅记录结论与候选行为；后续已按下节PRD1.111实现并验收Mac包。原始样本、偏移、验证范围见
`tests/reports/live-preview-navigation-research-20261204.md`。
后续复用其他项目实现前必须重新审查本项目docs/design，不直接复制参考程序代码或设计。


## PRD1.111 实施合同（2026-12-04，用户已确认方案）

- 普通↑/↓、Shift选择与Vim的行导航共用源码候选。仅当相邻源码行被明确支持自动源码展开的
  block replacement完整覆盖、且候选比CodeMirror默认落点更近时接管；普通可视行、自动换行、
  PageUp/Down、显式折叠和表格单元格编辑保持既有语义。公式/Mermaid/HTML、已注册代码渲染器
  和多行隐藏注释通过装饰spec明确加入；候选来自当前装饰，不新建解析器或范围缓存。
- 隐藏语法的源码判定共用selectionTouches：空光标含边界，非空选区按严格范围交叠；选区仅贴边
  不展开旁边内容。继续使用compositionSelection，输入法组合期间不执行导航修正。
- 实时预览全部普通块ID保留cm-blockid淡色可选文本，阅读态继续隐藏；不改身份、编号、引用或文档源码。
  range边界沿原有语法显隐，但非空选区接触时可见。代码/HTML字面量内的伪ID不注册为块ID。
- 生产实现以现有源码、公开CodeMirror接口和Obsidian行为研究为依据，不复制闭源参考程序。
  后续复用其他项目代码时重新审查本项目docs/design内容。

实现入口：`sourceNavigation.ts`的相邻行候选/普通键位、`nativeVim.ts`按编辑器实例安装并释放的
findPosV适配、markdown-core的selectionTouches。块ID只从共享metadata登记，在semanticDecorations
统一标色/阅读隐藏；删除livePreview里重复的公式ID/结构ID隐藏和逐行正则标色，避免多处互相覆盖。
最终验证与已确认的旧测试差异见`tests/reports/source-navigation-20261204.md`。

## PRD 1.129 行号与 Vim

明确支持选区展开的公式、注释等保留其逻辑行。关闭的折叠保留首行，交互表格和属性面板的隐藏源码由各自编辑器处理。相对行号和 Vim 多行计数共用上述范围。普通方向键和 gj/gk 继续按屏幕行移动。详见 editor-line-numbers.md 与 vim-input-method.md。

## 表格和渲染图的光标（PRD 1.161）

用实际替换装饰判断是否渲染。实时预览、阅读、学习对话从上方进入左上格，从下方进入末行首格。上下先移动格内显示行，再换同列相邻格。左右先按字符移动，再换同排相邻格。普通模式 hjkl 和方向键共用，插入模式只接方向键，组合输入和选择文字保留原操作。离开格子先提交草稿，再按行列重新定位新挂载的编辑器。Esc 保留草稿并回到格内普通模式。只读视图不挂载编辑器输入态。显式源码逐行移动。渲染的 SVG、Mermaid 和 HTML 整块跳过，公式保留原展开规则。笔记原生带计数移动沿用相对行号语义。

仅在表格矩形选区获得焦点时，Backspace 清空内容。Delete 删除完整行或列，部分选区只清空，全选删除表格。包含表头的完整行被删后将首个保留行升为表头，沿用对齐分隔行。一次撤销恢复整个操作。复用其他项目代码时须重新审查 docs/design/ 中的源码坐标与视图生命周期。

## 2026-12-19 编辑时显隐

实时预览仅在光标或选择触及所在行、或显式打开源码时显示块 ID。阅读视图继续隐藏。移动未改内容的公式沿用已有挂载。mhchem 对光子下标报错时仅在渲染副本尝试内嵌数学表达式，保留原有文本。

跨项目复用前重新审查 docs/design/ 中的相关约定，不直接复制实现。

## PRD 1.178（2026-12-19）

独占行的块 ID 连同引用前缀使用整行零高度替换。光标或选择进入时恢复编辑，其他真实空行不删。已有标题文字的 Callout 将折叠和自身操作控件锚定到行首，视觉上箭头仍跟随标题。2026-12-25 明确 `</>` 只展开该 Callout，内部独立公式保留各自右上角源码按钮。首个组字落在不可编辑缓冲时只在同一源码位置校正折叠光标。空标题则要保留类型标记之后的插入边界。

复用其他项目代码前须重新审查本项目 docs/design/ 的约定，不直接复制。

## 指针选区冻结与整块渲染图保持（PRD 1.203，2026-12-26）

为解决跨 HTML/SVG/Mermaid 渲染块 Shift 点击或拖动时因同步展开大段源码而破坏坐标映射、引起页面跳动与选区截断的问题（详见 `shale-selection-research-2026-12-26.md`）：

- **手势边界呈现冻结**：新增编辑器实例级 `pointerRevealSelection` 与统一读取函数 `selectionForReveal(state)`（优先级：IME `compositionSelection` > 指针手势 `pointerRevealSelection` > 真实 `state.selection`）。主键鼠标在正文内 `mousedown` 至 `mouseup`（或 `pointercancel`/`dragstart`/`blur`）期间，冻结自动源码显隐，放行 CodeMirror 计算真实选区与自动滚动；松手后微任务解除冻结并刷新装饰。
- **整块覆盖保持渲染（更新 PRD 1.111）**：对于渲染图块（`html`/`svg`/`mermaid` 围栏、原生 HTML 块、图片/HTML/分页/笔记嵌入、展示公式），统一使用 `selectionPartiallyTouches`：非空选区完整覆盖整个范围（`selection.from <= span.from && selection.to >= span.to`）时保持图块渲染不展开源码（复制/剪切/删除仍操作完整底层 Markdown）；仅在空光标进入、非空选区部分交叠或显式点击 `</>` 时展开源码。行内格式标记（粗体/斜体/行内公式等）继续沿用 `selectionTouches`。
- **长 HTML 嵌入几何稳定**：移除 `BlockWrapper.attributes` 中的易变 `data-source-from`（Callout 指针动作改由 `posAtDOM` 定位），并为已渲染 `html` 围栏跳过外层 `.md-code` 包装，避免在上方输入字符时重建包裹 DOM 导致 `<iframe>` 重载；`HtmlAttachmentWidget` 与 `HtmlPreviewWidget` 统一使用持久高度缓存与 `estimatedHeight`，并在 `.cm-s-shale .cm-scroller` 设置 `overflow-anchor: none` 避免浏览器原生滚动锚定与 CodeMirror 冲突。
