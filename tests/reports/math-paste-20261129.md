# PRD 1.84 公式粘贴、引用前缀与复制专项

日期：2026-11-29，Mac 主检出 `/Users/meta/Developer/Shale`，起点为脚注批次后的 main `1c0464a`。
本方向持有共享 repo-write-lock 修改/自检/提交，不升版本、不发 Release、不更新日用程序或脚本。

## 根因与改动

- **引用缺失**：`selectedMarkdownLines` 把展示/多行公式排除，该 helper 也用于 quote。
  原始“选中正文和公式加 >，再输入 tip”中，公式在批量动作时就没有获得引用。
  quote 现在纳入选中的所有物理行；标题/列表对公式及代码的既有排除保留。
- **多行布局**：旧 Linter 的字符串拆分不了解原生公式前缀，删除该未再使用的实现；
  `mathLayout` 复用闭合公式范围插入定界符换行、quote/list 续行，保持数学正文和 delimiter 家族。
  粘贴只整理多行展示公式，手动规则仍可整理单行。只读截图/原笔记，不补写缺失数学内容。
- **原生粘贴**：ContentClipboard 原先只读取纯文本；现在可传 HTML，由 MarkdownView 在
  非代码/HTML/frontmatter 上下文提取真实 TeX，再用现有 Turndown 处理外围结构。支持
  alr 宿主、MathML TeX annotation、MathJax script/source 属性；无可靠源则纯文本回退。
  不拼 glyph/accessibility 内容；内部 payload 仍先身份重映射，插入/末尾光标/Undo 为同一事务。
- **原生复制/选择**：MathWidget 增加真实 TeX 正文复制按钮（含 Callout 内公式、只读视图），
  不复制自动编号/ID；编辑预览无按钮，避免临时 cursor markup。阅读视图选区显示公式宿主轮廓。
  编辑模式保持原生源码选择策略；MathJax 队列/缓存、mathSource 和 tooltip 生命周期保留。

## 浏览器复制拥有者

用户在本方向确认：出错来源是 Shale 内置网页中的 ChatGPT，使用自己的增强公式油猴。
只读检查 Mac Shale 的 userscript store：

| 脚本 | 当前安装 | 本轮拥有仓库源码 | 当前安装是否更新 |
| --- | --- | --- | --- |
| ChatGPT Copy Fix | 3.4.11-local，enabled，autoUpdate=false | `AlexbeatsZ/tampermonkey-scripts` 976cc0f | 否 |
| ChatGPT Advanced LaTeX Renderer | 0.2.1，enabled，0.3.0 approval-required | `AlexbeatsZ/chatgpt-advanced-latex-renderer` d75647f / f6ad7fa / 95af751 | 否 |

Copy Fix 原来不识别 `alr-math[data-alr-tex]`，可能读到局部 MathJax `data-latex` 或隐藏原公式；
现在直接读取完整宿主，并排除隐藏/辅助层。渲染器新增复制按钮和完整宿主选中反馈，透明可选
源码层代替原 1px 裁切，真实鼠标拖选可触发选区。截图中存在 ,1/,2 而错误样本缺失，不能靠
格式化恢复；测试源使用明确给出的完整 TeX，并逐字检查，不反推或修改真实笔记。

旧 0.3.0 待审是由原两条 ChatGPT matches 扩展到其他网站导致；grants/connect 未扩张。
本轮不批准它。已用同一构建器实现 `--site chatgpt`：

```sh
node tests/build-userscript-profiles.mjs
# 正式版本统一确定后：
pnpm build:userscript
node scripts/build-userscript.mjs --site chatgpt
```

窄资产位于 `dist-userscript/chatgpt-advanced-latex-renderer.chatgpt.user.js` 与 `.chatgpt.meta.js`；
固定 URL 为同仓库 Release 的 `releases/latest/download/chatgpt-advanced-latex-renderer.chatgpt.user.js`
及 `.chatgpt.meta.js`。name/namespace 与原脚本相同，保留 GM 身份；8 grants、2 connect、run-at、
noframes、原两条 matches 显式验证。默认资产不变、两个资产 payload 字节相同，无第二份源码分支。
正式升版/Release/通过 Shale 正式服务更新同身份脚本及安装后回读，由总协调统一执行。

## 已运行验证

- `npx vitest run web/src/lib/writing/mathLayout.test.ts web/src/lib/writing/format.test.ts web/src/lib/contentClipboard.test.ts --testTimeout=30000`：**42/42**。
- `npm --workspace web run typecheck`：通过。
- Shale 原生渲染器浏览器（arm64 Chrome，隔离 profile，未修改真实 Vault）：
  - 新 `math-paste.spec.ts` **5/5**：原始 quote→逐字键入 `[!tip]`、嵌套 quoted aligned、
    真实 Control+V/HTML ClipboardItem、末尾光标、一次 Undo/Redo、保存/重开、源码/Live/Reading
    往返、复制按钮实际读取 OS 剪贴板、MathML/script/HTML fallback 与代码字面量（只有 HTML 且无可信 TeX/纯文本时不删除选区）。
  - `writing-editor-options.spec.ts` **4/4**；`content-clipboard.spec.ts` **4/4**。
  - `math-transition.spec.ts` **15/15**：点击进入/退出、异步 SVG 保留、取消、配置/几何更新、
    source controls、BOM/CRLF/Undo。两轮重复的新5项不重复计数：**28 个不同浏览器用例**。
- 外部脚本：Copy Fix **17/17** 单元；渲染器类型 + **258/258** 单元；arm64 Chrome 油猴模拟页
  **9/9**（实际鼠标拖选、Command+C、按钮、两脚本共同运行的回复复制）。窄范围构建元数据/身份/
  权限/URL/default未变/payload相同检查通过。生成字体数据和清单无差异。

首轮 helper 测试中的4空格缩进被原生模型正确当作代码，纯 `\[a+b\]` 列表文本不符合公式
特征门槛，修正了测试预期；原生浏览器初轮宽泛 `svg` 选择器误计两枚引用按钮图标，改为 MathJax
SVG。MathJax-only source script 会被 DOMParser 放进 head，专项暴露后已纳入 detached 提取。
外部油猴初轮通用 Chrome 被选为 Rosetta，既有时序测试失败；arm64 wrapper 重跑全部通过。

证据（Mac）：`/tmp/.agents/shale-editor-20261129/math-paste/shale-math-lifetime/`、
`shale-browser-final-2/`、`shale-final-source-2/`、`userscript-tests-mouse/`。已目检截图：真实 TeX 中四项下标保留；
Shale 阅读公式宿主选中与复制按钮清晰；未把 DOM 存在当作复制/保存已成功。

## 未验证与交接

未运行正式包、完整 WebViewer/用户脚本/跨方向回归、真实 ChatGPT 原会话、Android 触摸/真实 IME、
Windows、正式版本构建发布或日用设备更新；这些由总协调统一完成。原笔记/截图只读，代理和暂停
OMEN 同步未改变。外部已有脚本并未更新，不能声称日用问题已部署修复。

跨方向接口：`ClipboardContent.html?`、`ClipboardOptions.format(..., html?, range?)`；MarkdownView 在
字面量排除后处理 HTML，range 可供每个选区独立读取引用/列表上下文。`formatPaste`/`formatMathPaste` 可选 `before` 只用纯结构前缀；原调用仍可用。
`mathLayout` 不改 core schema/ID/编号；`.cm-math-copy` 和 `.cm-math-selected` 是展示类。callout
源码入口留在原标题，编号/引用按钮共用原 block-controls。无新增待用户语义问题。
