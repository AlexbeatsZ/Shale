# Native Vim and input methods

## Requirement (2026-12-02, PRD 1.102; replaces PRD 1.55 restoration)

The owner requested native Vim with a bundled im-select equivalent: Normal,
Visual and Vim command-line entry use English. Insert entry leaves the current
input method unchanged; select Chinese manually when needed. No exit path
restores a previous input method, including blur, settings, disable and shutdown.
This removes the old Chinese restoration that could overlap the `i` used to
enter Insert. The independent terminal-ime program does not configure Shale.
This supersedes the earlier exclusion of Vim/automatic input-method switching in
native-writing.md. Vim defaults off; input-method automation defaults on when
Vim is enabled. Settings > Editor owns both options and an optional English source.

## Mac 左 Option

仅本机 Karabiner 配置引用 shale_vim_command 时，桌面主窗口向已安装的官方 CLI 传入 0 或 1。普通、可视模式和学习对话记录持有焦点时为 1，插入、替换、输入框、网页和窗口失焦时为 0。独立于自动切英文设置，不传递输入内容。映射还须以 Shale 前台标识为条件，隔离测试不修改真实变量。复用其他项目代码前须重新审查 docs/design/ 的焦点和宿主权限。

## Ownership

PRD 1.126 选英文前核对发起请求的编辑器实例。主窗口在前台且焦点仍在发起者的正文或 Vim 命令行才能继续。不同分屏的编辑器、阅读界面、其他控件和网页均不能承接旧请求。同一编辑器的快速 Esc+i 仍保留原本的切换语义，新的组字或手动切源优先。诊断按运行期网页编号区分网页，并记录栏位、模式和组字中断，不记录输入内容或页面地址。

PRD1.67: workspace-scoped group commands receive the configured physical Control+Shift+Z/X in Normal/Visual/Insert. The command manager checks scope after resolving user overrides; other Vim editing keys and editor-only scopes retain their previous behavior.

Use @replit/codemirror-vim, not a second editor. MarkdownView owns the extension,
mode events and its lifetime. DocumentSession still owns undo, redo, source edits
and persistence; Vim u, Ctrl-r and :w use existing document history/save actions.
Native snippets and editing shortcuts run in Insert only. Reading views are not
Vim editors. Application commands/search textboxes and WebViewer guests are separate contexts.
Vim’s own command-line panel retains English so :w and other Ex commands work.

2026-12-04: Vim status and command panels belong to their editor's stacking
context. CodeMirror's internal panel z-index must not put them above floating
sidebars; an open sidebar may cover the panel. Keep its existing position and
editor width, including split and sidebar editors.

Clipboard acceptance (2026-11-25): test both enabled and disabled Vim against
WebViewer input/textarea/contenteditable and the host address bar. Vim does not
own these fields. Native edit fallback must preserve Vim's Control combinations
in Normal/Visual on Windows and shared document undo/redo. Test macOS OS events
as well as CDP; successful CDP paste does not prove physical Command+V works.

## Cursor appearance (PRD 1.56)

The default Vim cursor uses the ordinary editor's `--text-normal` color: gray/black
in light themes and a light color in dark themes. Do not use the engine's fixed
cursor palette. Settings > Editor > Vim exposes independent light/dark color
pickers and reset buttons. Empty values follow the theme, and explicit values are
opaque six-digit hex colors stored in the existing UI settings. The same color
owns the Normal/Visual block and Insert caret. The block uses a translucent fill
with a visible outline so text underneath stays legible; the unfocused block
retains its outline. Color updates must not reconfigure the engine or acquire a
new input-method lease, reset modes, change selection, or edit document source.
Disabling Vim restores ordinary cursor styling. Theme changes apply immediately.

## Native selection restoration (PRD 1.59, 2026-11-24)

The pre-Vim baseline is 0.1.84 / 8651466. `editorSelection` owns the
browser-native primary caret/range and decorated secondary ranges. Do not install
`drawSelection` from the Vim host: it hides native selection even when Vim is off
and paints rectangles behind opaque callouts instead of selected text. Vim already
owns its Normal/Visual block cursor. Insert uses the native thin caret, with
optional Vim colors inherited through caret-color. Override the engine's native
selection suppression with the existing --text-selection background, including
nested syntax spans; selection must not paint an extra rectangle behind blocks.
File tree active/multiselected colors remain their pre-Vim theme variables.
Vim color changes preserve the engine/mode/history/IME lease. On deployment the
owner explicitly requested restoring defaults on every reachable daily device.

## Input-method contract

- Force English on Normal/Visual/Replace-normal or Vim command-line entry.
  Re-entering Insert leaves the input method alone. Never query/save/restore a
  previous state; delayed requests can only select English.
- Only a focused app editor may request switching. Blur, unmount, disabling Vim,
  a settings dialog, a native guest focus handoff or shutdown releases ownership
  without selecting an input source. Focus in Normal requests English again;
  background views cannot switch the active app's input.
- Serialize switches in the main process and track the latest focused-editor
  intent. PRD1.104: Insert in the same owner preserves a pending English switch;
  a different owner or release invalidates it before native work. A stale owner's
  release cannot cancel the current owner. Reuse source discovery within the
  service; refresh explicit listings and invalidate on failures. Recheck ownership,
  native foreground and native editor focus after async source discovery.
  An already-started native switch cannot be recalled, but it only selects English.
  Reject invalid requests and report switch failures so the next entry can retry.
- Native source IDs stay local. An empty English source auto-detects an enabled
  English layout, including custom layouts. No keyboard/input method is installed
  or enabled, and no keyboard shortcut, registry or system configuration is changed.
- IME composition is respected: Esc can cancel candidates before Vim receives
  the actual exit key. Mode changes, rather than an Esc-only listener, drive switching.

## Native helpers

PRD1.103 / user urgent steering 2026-12-02: macOS selection directly invokes the
existing working terminal tool `~/.local/bin/macism <source-id>`. Shale's bundled
helper only enumerates enabled sources; it no longer selects on this path. Do
not fall back silently to the old selector if macism fails. This personal Mac
already has the fixed-signed terminal tool; this change installs no global tool.
The user authorized immediate Mac update and will test actual input; do not gate
that update on unrelated multi-platform regression or publish a success claim
from source-ID readback alone.

Helpers are compiled from source during desktop build and packaged as resources.
macOS uses Text Input Source Services and adapts the focused-app TSM switch from
laishulu/macism (MIT; pinned source and attribution in desktop/native). It avoids
activating temporary windows. Windows uses foreground/focused HWND validation,
keyboard-layout switching and IME open/conversion state, without simulated keys.
A switch is bounded and checked. Linux/Android retain Vim but do not claim native
input-method automation. macOS binaries use the fixed Local Development Code
Signing certificate and stable identifiers.

## Verification

Cover English-only mode transitions, manual Chinese in Insert, rapid transitions, split/focus ownership,
blur, disable/unmount, IME composition, shared history, snippets, :w, default-off
settings and persistence. Native acceptance uses disposable Vaults/profiles,
restores the initial OS input source and serializes keyboard/focus tests. Preserve
and run desktop WebViewer regression after host changes.

## 撤销分组（PRD 1.63）

原先同一次 Insert 的修改不设时限合并，长时间写作会一次撤回过多。改为与普通键入一致的约 500ms 停顿分界，插入期间单独移动光标、失去焦点也开始新组；Esc 后的下一次编辑保持独立。Normal 编辑命令仍原子化，cw 的删除和紧接输入继续在同一组；原生片段按 PRD1.99 独立成组，点号重复与共享 DocumentSession 历史保留。

## 网页获得原生键盘焦点（PRD 1.91）

窗口获得焦点只说明 Shale 在前台。网页访客也能拥有同一窗口内的原生键盘焦点，因此原生输入法服务在执行已排队的 Markdown Normal 切换前复核实际焦点。PRD1.102 起焦点交给访客时仅释放 Markdown 输入法所有权，不恢复旧输入源；执行前复核访客仍持有焦点。Shale 网页采用宿主的正常输入法通道，系统 Fn 选源继续由 macOS 处理。

## Snippet undo and completion picker (PRD 1.99, 2026-12-01)

User-requested automatic expansion is a separate undo step even in Insert:
`dd → \dd → undo → dd`. Explicit snippet/format operation annotations take
precedence over the ordinary Vim insertion origin. The synthetic final character
joins typing; a second undo can remove the typed trigger. Redo restores text and
native tabstops. This supersedes the previous whole-insertion snippet grouping.

The TeX completion picker uses a highest-precedence DOM handler for its own key
scope, ahead of the Vim engine's DOM key handler. Escape closes an open picker
without leaving Insert; once closed, Escape follows Vim normally. Other keys
fall through when completion cannot handle them.

## Fast Insert re-entry (PRD1.104, 2026-12-03)

Reference implementations reviewed: hideakitai/obsidian-vim-im-control and
alonelur/vim-im-select-obsidian (main.ts). Both execute the English command from
vim-mode-change / InsertLeave. We reuse this event behavior, not restoration or
shell command configuration. On installed 0.1.131, immediate Escape+i during
async source discovery only spawned `im-select list`; the same owner's Insert
replaced the intent and prevented macism entirely. Preserving the same owner
across Insert is essential now that English switching is one-way. Different
editors, release, foreground and native guest focus still invalidate a switch.
Source-list caching removes a repeated helper process before every switch.

## Command focus bypasses the IME (2026-12-03, Claude session)

Physical-key reproduction (CGEvent through the real macOS TSM path, isolated
Vault/profile, packaged 0.1.132): with Squirrel active in Normal, `j` produced
`compositionstart` / `beforeinput:j` and opened the candidate window, because the
English switch is asynchronous (mode event → IPC → macism) and any key typed
before it lands goes to the CJK IME. The earlier "fast Escape+i" acceptance used
Playwright/CDP keys, which never pass through an input method, so it could not
see this race.

Chromium only gives an NSTextInputContext (macOS) / IME context (Windows) to an
editable focused element. Therefore, on desktop, Normal/Visual/operator-pending
set the content DOM `contenteditable=false` + `tabindex=-1` (marked
`data-vim-command-focus`). Same reproduction: plain `keydown:j`, no composition,
with Squirrel still selected. Insert/Replace restore the editor's own editable
facet before the next key. Rules:

- Apply the attribute synchronously in `vim-mode-change` and also through a
  `contentAttributes` function that reads the same mode, so CodeMirror's own
  attribute sync and DOM-mutation re-reads cannot revert it.
- Add `tabindex` before removing editability and remove it only after restoring
  it; otherwise Chromium drops focus at the non-focusable instant.
- Touch platforms (Android/iOS UA) keep the old editable Normal: a soft keyboard
  needs an editable target.
- CSS/logic that uses `[contenteditable=false]` to mean "reading mode" must
  exclude `[data-vim-command-focus]`.
- The English switch on Normal entry is kept (so Insert re-entry starts in
  English) but no longer guards command keys.

## Embedded fragments have no Vim engine (2026-12-03)

Table cells, footnote and other `mountMarkdownFragment` editors used to start a
second, independent Vim (beginning in Normal) while the cell's capture handler
consumed Escape as "discard". Fragments now add `nativeVimDisabled` and edit like
Insert. With Vim enabled, Escape in a table cell commits the draft (same path as
Enter/blur) and returns focus to the document editor in Normal; without Vim the
old Escape-discards behavior stays.

## Host focus check, not `getFocusedWebContents` (2026-12-03, Claude session)

- The main-process "editor owns focus" guard asks the host DOM right before
  switching: `document.hasFocus() && document.activeElement.tagName !== 'WEBVIEW'`
  via `mainWindow.webContents.executeJavaScript`.
- Never use `webContents.getFocusedWebContents()` or `guest.isFocused()` for this:
  a `<webview>` guest reports the root window's focus (Chromium
  `CrossProcessFrameConnector::HasFocus`), so once any WebViewer exists they name
  the guest even while the Markdown editor has focus. 0.2.1 silently dropped every
  Normal switch after the browser had been opened (live recording: 0 macism calls,
  `focusedWC=webview` on every request).
- A synchronous probe keeps the switch on the same microtask (unit tests depend on
  it); only an asynchronous probe adds an await, followed by an intent recheck.
- Acceptance: with a WebViewer tab open, click back into the editor, Insert under
  Squirrel, physical Esc → ABC; a stale Normal request while the guest input is
  focused keeps Squirrel.


## 实时预览垂直导航（PRD1.111，2026-12-04）

每个已启用的Vim适配器使用sourceNavigation的同一相邻源码行候选修正findPosV的line移动，
包含j/k、gj/gk、方向键、计数和Visual。页面移动继续原适配器路径；文档边缘保留hitSide。
实例卸载/关闭Vim时恢复自己的适配器函数，不改全局原型、不新建编辑器或维护第二份范围。
候选只有当前装饰明确标明能自动展开源码时才接管，表格和显式折叠保持既有路径。

## Mac 手动选源与待执行英文请求（PRD 1.125，2026-12-14）

同一编辑器快速 Esc+i 仍允许 Normal 请求完成。Mac 只在本次请求排队至执行前短暂比较真实输入源 ID，绝不用于恢复。已在目标布局时不重复调用 macism。组字开始、当前有 marked text 或源已改变时放弃未执行的请求，继续检查前台、访客和编辑器所有权。系统分布式选源通知可能晚到，限于诊断，不能据其到达时间撤销更新的命令。已经交给外部 macism 的动作不能撤销。

Insert/Replace 恢复 contenteditable 时即使未换 DOM 焦点也检查原生上下文，Normal/Visual 继续绕过输入法。共用网页设计文档中的原生检测和组字保护。只读检查不获取候选内容。macOS 构建使用当前 Node 自带的 Node-API 头文件和 Apple Clang，模块与应用都使用固定标识及证书。

## PRD 1.129 计数移动

codemirror-vim 6.4 的普通多行 j/k 在 findPosV 中一次传入计数，gj/gk 每次只请求一个屏幕行。按屏幕行迭代再和源码行号比较会漏算长行后面的折叠。多行计数和相对行号共用从 CodeMirror 折叠、Callout、交互表格及属性装饰推导的行范围。重叠的隐藏行只排除一次。保留单步可视行、可展开公式源码、页面移动与引擎原有 Ex 命令。升级 Vim 引擎时复核调用约定和 tests/browser/source-navigation.spec.ts。跨项目复用前重新审查 docs/design。

## PRD 1.161 Windows 按键映射

正式包默认配置下只有已聚焦的主窗口普通与可视模式在用户数据目录 vim-command 写入主进程 PID。失焦、导航、退出和插入态清除。AutoHotkey 必须同时核对前台程序名和 PID。Mac 使用独立 Karabiner 变量。单元格输入、提问框和网页访客不继承外层命令模式。跨项目复用时重新审查 docs/design/ 的宿主和焦点约束。

## 阅读视图与学习对话（PRD 1.165）

只读命令复用与可编辑笔记相同的 Vim 内核和默认语法，独立维护解析状态，复用共享寄存器。命令不能写入文档会话。删除和变更范围只复制，插入、替换字符、粘贴、撤销、重做、宏和写入命令不执行。屏幕移动从当前滚动容器读取，跨消息选择还原 Markdown。读取视图切换后将焦点交给当前页，输入控件、提问框和其他分屏除外。跨项目复用前重新审查 docs/design/ 中的焦点、只读和剪贴板边界。
