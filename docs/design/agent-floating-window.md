# Agent 浮窗工作面

## 目标

浮窗用于“在当前内容上临时思考与追问”，同时与顶部标签栏保持统一的页面生命周期。用户可以从选区直接打开 Agent 浮窗、随时拖动位置、八向调整大小，在浮窗内继续提问与固定上下文，需要收纳或长期整理时直接拖到顶部标签栏（或一键收起/打开），并可按住 Command（Windows/Linux 为 Ctrl）将任意标签页拖出为浮窗。不设独立收纳栏。

## 架构与数据归属

- **窗口模型（`web/src/lib/floatingWindows.ts`）**：每个浮窗以 `FloatingWindow`（`id`、`path`、`title`、`x`、`y`、`width`、`height`、可选 `webUrl` 与颜色分组属性）保存在工作区 `floatingWindows` 数组，数组顺序即堆叠层级（末尾置顶）。
- **导航与视图身份**：浮窗使用 `float:<id>` 作为 `navigationId` 与 `viewKey`，与 `main`/`split`/`sidebar:<id>` 共享 `activeEditor`、`useActivePage`、`viewOptions` 与 `tabPositions`。
- **共享文档与对话会话**：浮窗内部直接复用 `WorkspaceDocumentTab` / `AgentPage` / `GraphView` / `WebViewerTab` / `WorkspaceLauncher`，不复制正文或对话状态。同一路径在标签页与浮窗之间转换时共用 `DocumentSession` 与 `conversation(doc)`，草稿、图钉、流式生成、工具记录和阅读位置均无损保持。
- **持久化与重命名**：`floatingWindows` 纳入 `uistate` 持久化并经 `restoreFloatingWindows` 校验；窗口缩放时按当前视口自动裁切边界。文件重命名/移动同步更新浮窗路径与标题，文件删除或 404 自动移除对应浮窗，应用退出前与 `saveLeavingDocument` 统一走保存闸门。

## 交互模型

- **划选内容在浮窗中问 Agent**：
  - 编辑器/阅读模式/Agent 回答选区右键菜单提供「在浮窗中问 Agent」（`editor:ask-agent-floating`），PDF 选区右键菜单提供 `pdf:ask-agent-floating`。
  - 在内存中创建临时对话，首次提问或主动保存时才写入目标学习目录。临时浮窗不加入工作区恢复列表。固定选区并聚焦输入框，浮窗优先贴近选区侧边打开，不打断原笔记阅读或分屏布局。
- **按住修饰键新建**。按住 Command（Windows 和 Linux 用 Ctrl）点击顶部加号或普通页面侧边加号，直接打开浮动主页。在浮动主页点「新建对话」时原窗显示对话。学习对话侧边的加号沿用当前文件夹，新对话只自动加入本目录的置顶任务，保留临时会话的保存规则。
- **其他入口**。文件树右键可选「在浮窗中打开」，标签页右键可选「转为浮窗」。命令面板保留 `agent:new-floating`、`agent:ask-floating`、`workspace:float-tab`、`workspace:dock-floating` 与 `workspace:dock-floating-open`。
- **移动与八向缩放**：标题栏用 Pointer Capture 拖动，四边与四角支持八向缩放，双击标题栏在工作区舒适尺寸与原尺寸间切换，拖动/缩放期间给 `webview`/`iframe` 加 `pointer-events: none` 避免丢事件，`Escape` 取消当前拖动。
- **浮窗 → 标签栏（收纳与打开）**：
  - 拖动浮窗标题栏到顶部 `.tab-bar` 区域时，标签栏高亮并标出插入位置；松手后按落点位置收起到标签栏（保留当前主页面不切换，并短时高亮新标签），同时记住该页面的浮窗位置与尺寸。
  - 标题栏按钮分别提供「收起到标签栏（不切换当前页面）」、「转为标签页并打开」与「关闭浮窗」（先执行 `saveLeavingDocument`，不删除 Vault 文件）。
- **标签页 → 浮窗（Command / Ctrl 拖拽）**：
  - 普通点击切换标签、Command/Ctrl 单击多选、普通拖拽交换/停留排序/拖入分屏均保持原语义不变。
  - 拖动中央或侧栏标签页时按住 Command（macOS）或 Ctrl（Windows/Linux），界面切换为浮窗落点预览；松手后将该标签转为浮窗（在工作区释放则落在指针处，在标签栏释放则恢复记忆位置/默认级联），并接续其 `viewOptions`、`tabPositions` 与分组颜色。
  - 鼠标按下时由具体标签捕获指针，移动达到 5 像素后把捕获转到稳定的标签栏。按下或松开修饰键时，即使指针静止也用最后坐标重算预览。最终落点和修饰键以松开鼠标时为准，即使中间没有收到移动事件也能完成拖出。先松开修饰键可恢复普通放置，Esc、失焦和丢失捕获取消拖动。触摸仍须长按。
  - 用实际鼠标与键盘事件验证这条路径。手工给每个 HTML 拖放事件填入相同的修饰键会掩盖快速松手和停住再按键的问题。跨项目复用前先检查各自 `docs/design/` 中的标签身份、分屏和网页事件归属。
- **引用跳转**：在浮窗 Agent Page 内点击同页引用直接页内定位；点击其他笔记引用在底层主工作区打开，保持浮窗对话不被替换。在浮窗 Agent Page 中隐藏重复路径栏与左侧对话切点栏，避免窄窗拥挤。

## 窄屏与多浮窗

- 点击或聚焦任意浮窗将其提升至顶层（`z-index: 40..54`，高于主区与桌面侧栏，低于命令面板、右键菜单与各类弹出面板）。
- 视口尺寸变化及移动端窄屏自动以 `clampFloatingBounds` 收敛宽高与边界，保证标题栏与操作按钮始终可达。
