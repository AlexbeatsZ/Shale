# Tab 行为与 Markdown 语法开关

PRD 1.88（2026-11-30）增加可临时关闭的 Markdown 语法开关（首例：缩进代码块）；同时引入的上下文 Tab 已于 PRD 1.97 按用户要求回退。修改 `editorCommands.ts` 的 `indentMarkdown`、`packages/markdown-core/src/syntax.ts` 或 `server/src/services/markdownSyntax.ts` 之前先读本文。

## Tab / Shift+Tab（PRD 1.97 回退为原版）

2026-12-01 用户使用 PRD 1.88 的上下文 Tab 后认为别扭，明确要求恢复原版行为。不要再改 Tab 语义，除非用户明确要求。

入口为 `editorCommands.ts` 的 `indentMarkdown`，挂在编辑器 Tab 键位和 `editor:indent-list` / `editor:unindent-list` 命令上（命令在返回 `false` 时退回 `indentMore`/`indentLess`）。自动补全弹窗打开时，Tab 仍归补全。

- 选区覆盖的每一行（光标所在行）在行首插入一个缩进单位；Shift+Tab 去掉一个缩进单位。列表项连同其子项一起移动。
- 引用（含 Callout）前缀保持原位，只改前缀后的缩进。
- 围栏/缩进代码块、行内代码、YAML 头内返回 `false`，交给 CodeMirror 默认处理。
- 实时预览表格的单元格编辑器不接管 Tab。

已撤销的方案（PRD 1.88）：按光标位置区分列表同级规则、段落行中插入、行首/标题不改动、表格源码与单元格编辑器跳格并在末格新增行。实现文件 `markdownTab.ts` 及其测试已删除。

## Markdown 语法开关

- 文件：Vault 内 `.shale/markdown.jsonc`，随文件同步到其他设备。目前只有 `indentedCode`（默认 `true`，符合 CommonMark）。缺失的键取默认值；读取不会创建文件。示例：`{ "indentedCode": false }`。
- Setext 标题在 `nativeMarkdownExtensions` 中始终移除，不是开关。只有完全由 Lezer 语法树决定的结构才适合做开关；表格之外的 HTML 块等还有渲染器独立扫描，关闭语法树规则会造成两边不一致，暂不提供。
- 单一事实来源：`@shale/markdown-core` 持有进程级语法设置（`configureMarkdownSyntax`）。`analyzeMarkdown`、`updateMarkdown` 和编辑器的 CodeMirror Markdown 语言都通过它取规则。每次源文变化都按当前规则从完整源码建立共享语法树。
- 服务端：启动时在建立索引、读取搜索缓存之前加载；切换 Vault 后重新加载；监听到该文件变化或经设置接口保存时先应用、再广播，语法改变时后台重建文件索引与搜索。搜索缓存写入 `syntax` 签名，不一致时整库重建。文件无效时保留当前语法并通过接口的 `error` 显示原因，不回退默认、不改写文件。
- 界面：`main.tsx` 渲染应用前向服务端取当前生效的语法（8 秒超时后按默认语法显示并常驻提示）。设置 › 编辑器 › Markdown 语法保存时先保存工作区，再写文件并重新加载窗口。其他设备或外部编辑导致的变化只显示常驻提示，提示执行「重新加载应用」，不自动重载打断输入。
- 已知边界：写作格式化（Linter）使用独立的 mdast 解析，关闭缩进代码块后仍把缩进 4 格的段落视为代码而跳过格式化。这只会少格式化，不改写内容。

## 在表格后继续编辑（PRD 1.91）

实时预览表格底部提供「在表格后继续编辑」。外层编辑器的光标到达表格末端时，Enter 走同一条路径。GFM 表格可吸收紧随的普通行，所以保留真正的空白分隔行，在分隔行之后继续输入。已有空行可复用。表格的独立 ID 行随表格保留，正文从 ID 之后开始。新增正文在 Callout、引用或嵌套列表的当前前缀内，换行沿用文档。表格内容和标题保留，已有的单元格编辑先完成提交。
