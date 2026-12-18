# 快捷键

## 场景操作与摘抄（2026-12-18，PRD 1.158）

快捷键和右键菜单从 contextActions 取得链接、公式、图片、Callout、标签和摘抄动作。保留已公开的菜单 ID 和快捷键 ID。指针动作需有对应对象，选文动作固定要求有选区、中央分屏、另一栏可编辑。使用场景可加分屏和有选区或无选区限定。先查分屏精确选区、分屏不限选区，再查普通场景精确选区和不限选区。同层用户绑定优先，平级冲突拒绝执行。菜单隐藏不取消绑定。标签中键关闭也由同一目录分发。

摘抄默认 Command + Option + J，非 Mac 为 Ctrl + Alt + J。读取实际来源的选文，笔记与学习对话的具体提取规则见下。目标限同一中央分屏的另一栏完整编辑器，检查可见页面、会话、版本、光标、锁定、冲突和组字状态。按主光标 head 插入，不覆盖目标选区，不加换行。目标光标移至插入末尾，可单次撤销，保留来源选区方向和焦点。无剪贴板中转。不写入对话输入框、回答、网页、侧栏、隐藏页面或只读文件。

### 摘抄源码（PRD 1.160）

- 快捷键和菜单共用同一来源。源码视图按实际范围截取。实时预览和阅读态取当前编辑器的 Markdown，含未落盘内容。只读选区按 DOM Range 两端映射到本地源码。链接、公式等替换控件按父节点边界取整个对象。完整选中的强调、行内代码、高亮、标题、引用、列表和围栏代码保留隐藏标记，部分普通文本保持局部范围。
- 学习对话跨消息只拼接正文，间隔一个空行。角色行、消息标识、过程和按钮不进入笔记。原文内显式块 ID 跟随原文，摘抄不会重命名或重写引用。
- PDF、PPT 和 PPTX 只接收同一阅读区域文字层内的选区。无可选择文字的页面不做 OCR。内置网页见 web-viewer.md。
- 复用其他项目代码时须重新审查 docs/design/ 中的焦点、文档会话、选区和菜单条件，不可直接复制。

## 链接上的操作（2026-12-18，PRD 1.157）

- 设置按「指针在链接上」和「分屏时指针在链接上」筛选。对象由已渲染的链接提供，点击取事件目标，按键取此刻实际悬停的链接。普通点击、中键、修饰键配合鼠标、键盘组合及功能键共用四种打开方式。悬停本身不导航，已有预览、右键菜单、外部网址与脚注编辑语义保留。
- 默认左键当前页，Command（其他平台 Ctrl）加左键和中键在中央末尾后台打开，Shift 加左键在另一分屏打开，新侧栏标签保留菜单入口且无默认绑定。焦点在链接上时原生键盘激活仍可用。按键不接管输入框、弹窗、组字、Vim 保留键或网页访客。
- 命令目录中的 `pointer:link:*` 和 `pointer:splitLink:*` 只供有指针目标的场景使用，不向命令面板或网页注入无目标的动作。沿用 hotkeys.jsonc 的键名（鼠标为 MouseLeft 和 MouseMiddle）、平台继承和同步。先查分屏精确组合，再查普通链接，再交回键盘原分发。同场景显式绑定优先，平级冲突不执行。移除分屏绑定后，相同组合重新沿用普通链接配置。
- 后台按点击顺序排队解析，每次独立分配标签身份。原页、历史、分屏和侧栏保持，片段或行号随标签保存，首次显示时交给现有导航定位。与当前页相同的笔记也使用独立视图，仍共享文档会话。菜单的 link:tab 继续代表新侧栏，link:background 用于后台追加。
- 复用其他项目代码时须重新审查本目录的设计约束，不能直接复制。本次沿用 Shale 的快捷键和工作区实现。

## 正文全选（2026-12-02，PRD 1.100）

Markdown 的 Command/Ctrl+A、右键全选与桌面菜单全选共用
`selectDocumentBody`，从当前完整语法模型的 frontmatter 结束位置选到文末。
不依赖可见 DOM、图表是否已挂载或原生异步 selectionchange；重复全选不扩大到
属性区。实时预览、源码与阅读模式一致，无 YAML 时选择完整内容，空正文保持
空选区。属性输入框、搜索框、网页地址与网页访客继续在自身字段内全选。
用户显式快捷键绑定仍先执行。共享撤销/重做、剪贴板内容策略与 Vim 保留原所有者；
Mac 实体 Control 的 Vim 命令仍由 Vim 处理，Command 全选在各模式可用。

PRD1.67：`workspace:swap-group-previous/next` 保留原id，默认不分配键；用户Vault的platforms.mac显式绑定PhysicalCtrl+Shift+Z/X，platforms.windows为[]，原Option左右窗格绑定保留。标题为“显示分组内上/下一个标签页”。目标直接进入当前页面，单页、当前分屏栏及左右侧栏均按固定加入顺序连续循环；见 workspace-sidebars.md。

## Portable modifiers and one synchronized file (2026-11-22, PRD 1.53)

This supersedes the 2026-11-06 literal-Control policy.
- `.shale/hotkeys.jsonc` is authoritative and uses the existing revision-checked
  Vault writer, watcher and native file synchronization. No per-device rewritten files.
- `Ctrl` and `Mod` mean the primary modifier: Command on Mac, Ctrl elsewhere.
  `PhysicalCtrl` (also accepted as `Control`) means the physical Control key on every platform;
  `Meta`/`Command` means literal Command/Windows. Event capture preserves physical identity.
- `bindings` stores portable overrides; optional `platforms.windows` and `platforms.mac` store
  per-command overrides. Windows also covers Linux/Android keyboards. Mac entries missing from the map inherit the Windows override, then portable bindings and defaults;
  `[]` disables, and clearing an override restores inheritance. Both columns are editable on
  any host through recording or textual combinations. Platform edits never rewrite the other map.
- Inherited portable bindings that hit macOS reserved Hide, Hide Others, Minimize, Quit,
  application switcher or Spotlight combinations use PhysicalCtrl instead (superseded by PRD 1.54 below for app-owned menu combinations). Explicit Mac overrides
  are literal choices and remain visible, including a warning for a reserved system combination.
  Ordinary editor Command shortcuts retain CodeMirror's native platform behavior.
  PRD 1.54 removes the native Close Window binding too; Command+W belongs to the configurable tab command.
- Existing local settings/Shale hotkeys/writing imports seed the file only when absent;
  once present, the file wins on every read, reload and synchronization. Invalid bytes fail closed.
  Concurrent writes use the current revision and serialize locally; stale callers receive 409.
- Settings and command palette use the same platform resolution as dispatch; conflict detection
  is per platform. File change notifications refresh the hotkey snapshot without reindexing notes.
- Shared DocumentSession owns primary-modifier undo/redo. Command clipboard operations continue
  through ContentClipboard's typed metadata, readonly and stale-selection rules. Legacy physical
  Control editor aliases remain for compatibility alongside native Command keys.
- Option-generated symbols/Dead keys still use KeyboardEvent.code for shortcut matching;
  composition and AltGraph stay excluded.

Example (one file on both devices):
```json
{
  "version": 1,
  "bindings": { "save": [{ "modifiers": ["Ctrl"], "key": "S" }] },
  "platforms": {
    "windows": { "editor:toggle-bold": [{ "modifiers": ["Ctrl"], "key": "B" }] },
    "mac": { "editor:toggle-bold": [{ "modifiers": ["PhysicalCtrl"], "key": "B" }] }
  }
}
```

## Native menu actions without hidden defaults (2026-11-22, PRD 1.54)

- Every app-owned desktop menu item has `accelerator: ''`. Electron 33.4.11's
  `menu.ts` only falls back to the role accelerator when the value is nullish;
  an empty string disables that fallback. Do not use undefined/null for this.
- Native maintenance/window/application actions share `desktopActions` with the
  renderer catalog. They have no assigned bindings. Menu clicks dispatch through
  the same command path; guarded main-frame IPC performs only the enumerated action.
  Normal editor undo/redo and standard clipboard behavior keep their existing owners;
  there is no second native-menu shortcut dispatch bypassing configured bindings.
- Reload/force reload reuse saveWorkspaceBeforeExit to persist all document sessions
  and workspace layout, rejecting pending edits, mutations or failed writes. Exit/close use the existing close gate.
- Mac Command+H/M/Q and Option+Command+H are freed from app-owned menu defaults;
  inherited Ctrl therefore becomes Command for these too. True system shortcuts
  Command+Tab/Space/backtick remain physical-Control fallbacks. Explicit Mac choices
  remain user-owned. No system/global keyboard preferences are changed.
- Personal configuration change authorized by the user: move retains Ctrl+M and
  drops its Ctrl+Shift+M alternative; Mac settings uses PhysicalCtrl+backtick.
  Existing left-sidebar Ctrl+Shift+Z stays, so default redo loses to it in app dispatch;
  native menu redo can no longer steal it. Undo Ctrl/Command+Z is unchanged.

## Vault identity follow-up (2026-10-23)

Hotkeys uses Vault.vaultPathKey with native features/configuration/workspace.
Equivalent historical Windows hotkey keys merge only when overlapping command
values agree; conflicts preserve stored state and report errors.
Linux casing and existing token/file encodings remain. Format menus call the
same editorCommands using their captured view. Source/diff evidence only.

## 唯一命令目录

`CommandManager` 是快捷键、命令面板和设置页共用的目录来源：原生 `NativeCommand` 与运行中
插件注册的命令合并为同一列表，默认按键随命令一起提供（`NativeCommand.hotkeys`）。
`hotkeyCatalog()` 额外列出已迁移但当前能力/插件不存在的命令，标记为不可用，只读展示，
不注册空命令。

命令 ID 的重命名集中在新版 `@shale/search-core` 的 `hotkeyCommandId`（旧
Fuzzy/编辑命令/标题移位/插件 ID → 本体命令）。`writing/commands.ts` 原有的
`writingCommandId` 别名表与 `runWritingHotkey` 已删除，写入快捷键不再有第二套匹配实现。

## 分发语义

PRD1.87：网页的标准编辑键仅在没有显式非编辑器绑定时保留给原生网页编辑。用户配置的工作区覆盖优先，与宿主现有 custom 优先规则一致；编辑器专属覆盖不转发。网页 hotkey 签名在同一配置通知刷新，避免初次异步加载和外部修改后仍使用旧签名。

`App` 只在捕获阶段挂一个 `keydown`：命中即 `preventDefault` 并停止继续分发，未命中则交回
原编辑器/输入法。规则：

- 输入法组合（`isComposing`/`AltGraph`）、已 `defaultPrevented` 的事件不处理；
- 焦点在弹窗、命令面板、设置浮层或快捷键录入框内时不处理；普通输入框内只响应带修饰键的组合；
- `hotkeyScope: 'editor'` 的命令只在 CodeMirror 内响应，正文外的同名按键不触发；`workspace`的显式工作区动作（分组前后显示）也可在Vim Normal/Visual执行，并可由网页访客转发；
- 用户显式绑定优先于默认值；`[]` 表示禁用默认按键，并在编辑器内阻止该键落到原生编辑动作；
- 同优先级的多个命令不按注册顺序择一执行，改为提示冲突并列出命令名，由用户在设置页调整；
- 索引按配置对象、插件 revision 与原生命令数组缓存，普通字符输入不解析配置或重建列表。
- 桌面网页访客获得焦点时按键不经过宿主 DOM。`guestHotkeys()` 从同一索引导出非编辑器专属、带修饰键或 F 键的签名（排除复制/粘贴/剪切/全选/撤销/重做），主进程匹配后转回 `dispatchHotkey`，见 web-viewer.md。

## 配置与迁移

按 Vault 存储在 `.shale/hotkeys.jsonc`，`GET/PUT /api/settings/hotkeys`
只做窄字段读写，沿用既有 Vault 身份/revision/串行写入检查。文件缺失即内置默认值，读取不写文件；
文件只允许 `version`/`bindings`/`platforms`，其他字段报错。2026-11-26（PRD 1.71）删除全部旧格式兼容：不再从 `.shale/hotkeys.json`、
旧 `settings.hotkeys`、`search.chinese.shortcuts` 或写作快捷键导入，也不再把第三方插件命令 ID（Fuzzy Pinyin、
Heading Shifter、Templater、Linter、LaTeX Suite、Plus 附件清理）映射到原生命令；只保留插件 API 使用的 Obsidian 核心命令 ID 别名。
用户编辑只改对应平台/通用 `bindings`；`null` 删除覆盖以
恢复默认，`[]` 保留为显式禁用。

## 设置界面

`HotkeySettings` 由设置页“快捷键”分区挂载，提供名称/ID/按键搜索、已分配/未分配/自定义/
冲突/不可用筛选、按命令录入组合键、移除单组、恢复默认。录入使用 `eventHotkey`（布局字符
优先，Shift+数字/标点取基础键），拒绝无修饰的普通字符并保留功能键；保存串行，失败显示
错误。命令面板的“配置快捷键”通过 `hotkeys-settings-open`/`search-settings-open` 事件跳到
该命令。

## 2026-10-23 目录接线修正

- 命令弹窗只从 `CommandManager.getHotkeys` 读取有效绑定，显示全部组合，显式空列表不回退到旧
  `search.chinese.shortcuts` 或弹窗私有默认表。跳转配置页先保存 pending command，设置挂载后消费；
  初始化只读 pending，避免 React StrictMode 重复 initializer 消耗目标 ID。
- `refreshSearch` 分别接受 catalog、搜索设置与快捷键请求结果，单项失败保留该项最后有效快照，
  不丢弃其他成功结果；快捷键错误显示在设置页。快捷键写入在排队和成功时递增独立 generation，
  先前/写入中开始的 GET 不得在 PUT 完成后覆盖绑定。
- `CommandManager` 的平台 signature 索引对同一命令去重。Windows 的 Mod/Ctrl 或 macOS 的
  Mod/Meta 同义绑定不会制造与自身的冲突；不同命令之间的同优先级冲突规则保持不变。
- 模式切换由已挂载 MarkdownView 注册回调，回调读取该视图最新 mode/onModeChange；原生命令
  先调用当前编辑器对应的回调。侧栏笔记保留自己的模式状态，没有 mode handler 的只读视图
  不会把操作重定向到中央。视图销毁时解除注册；无活跃编辑器时才沿用工作区模式入口。
- 缩进规则由列表 owner 接到同一 `indentMarkdown`，Tab 与目录命令不再分别实现缩进算法。

本修正只做源码/调用关系/Git diff 检查，未运行 tests、类型检查、构建、应用、服务、浏览器或
真实键盘/IME/性能验收；无新测试或打包，原始 Vault/config/profile 保持不变。

## 交付边界

2026-10-23 早先收尾：修复 `HotkeySettings` 的 React 事件类型错误，删除被统一目录取代的
`runWritingHotkey`/`writingCommandId`。已做全仓 `typecheck`；未运行 tests、构建、应用、
服务、浏览器、真实键盘/IME 或性能验收，未写真实 Vault 快捷键文件。

## 2026-11-22 validation

See `tests/reports/portable-hotkeys-20261122.md` for actual unit, Chromium, native sync
and packaged application evidence. Earlier static-only validation boundaries above
refer to the historical 2026-10-23 task, not this implementation.
