# 双侧悬浮栏与视图归属

## 中央标签左右切换

快捷键目录中的 `workspace:central-tab-left` 和 `workspace:central-tab-right` 默认未绑定。即使焦点在侧栏，也按中央顶部标签栏的显示顺序首尾循环，不改变左右侧栏的标签、开合与排序。颜色组内切换和聚焦栏内翻页保留各自的命令。

`centralTabUnits` 同时为标签栏和这两个命令提供顺序。可见分屏和每个暂存分屏各占一个位置，以主栏标签身份定位，副栏在原始数组里更靠前也跳过。切换调用 `showTab` 暂存当前组或整组恢复目标并选中主栏，只有一个单元时不改焦点。

## 文件树与分屏关闭

单击文件替换当前标签，Option 或 Alt 单击在中央后台添加。关闭或删除分屏中的正文时，按同色分组顺序选取下一成员，跳过对侧页面和暂存分屏。学习对话同样遵守分组，不扫描未打开的文档内容。没有候选就原位显示主页，关闭主页或使用「取消分屏」才退出。复用其他项目代码前重新审查 docs/design/ 中的分屏身份和页面归属。

## 文件定位（PRD 1.165）

文件面板准星是一次性动作。每次点击都从当前导航视图解析文件，展开其祖先并居中闪烁对应行。无文件的页面不改变目录。切换页面不会自动展开目录，不存储定位开关。复用其他项目代码前应重新审查 docs/design/ 中的焦点与分屏约定。

## 侧栏页面移回中央（PRD 1.155）

侧栏的文件、学习对话、主页、图谱和网页可拖到中央。顶部标签栏接收独立标签，正文沿用中央页面落点与分屏规则。文件复用原会话，保留分组及视图设置。同路径的中央标签仍独立。网页按当前地址重新挂载，页面内临时状态和浏览历史不会迁移。侧栏专有面板留在侧栏。保存或目标准备失败时不移除来源标签。

## 页面分组导航（PRD 1.224）

中央、左侧栏、右侧栏分别管理各自的颜色组，分屏两边共用中央标签栏。圆点使用具体标签身份，同路径的多个标签独立。未分组标签按本栏顺序显示。学习对话不自动成组，切换页不再为了识别对话而预读其他文件。

每个颜色独立记录加入顺序，标签左边线分段显示全部颜色。右键设置分组时，整批已有该颜色则只移除这个颜色，否则为缺少它的成员追加此颜色。工作区读取旧单色记录时迁移到 `groups` 颜色与序号表。拖动彩色圆点只改对应组内顺序。左侧一次显示一组圆点。属于多组时，点击上方的「切换分组」按颜色菜单顺序循环切换，当前文档保持打开。各标签记住当前组，移出后回到剩余的首组。点击圆点和使用分组快捷键都沿用来源组，分屏关闭只在当前组寻找可用邻居。

圆点下方只保留一个加号，按钮名称和悬停文案统一为「新建」。点击后在所在栏新开标签，保留对侧分屏。当前为学习对话时在该文件的实际父目录新建对话，包括仓库根目录；其他页面打开主页。新标签只加入点选的组，未分组的加号保持未分组。主页打开文档保留分组。

按住 Command（Windows 和 Linux 用 Ctrl）点击顶部或页面侧边加号时，创建内容和目录与普通点击一致，直接在浮窗里显示。保留原标签、分屏和草稿。侧边新建的浮窗收回标签栏时保留新建时选中的颜色组。顶部加号始终打开未分组的主页。复用其他项目代码前重新审查 docs/design/ 中的布局和保存约束。

「问 Agent」在发起页所在栏追加新对话并与来源标签换位，一次更新布局。保留原笔记的阅读或编辑模式和另一分屏。新页只固定选区，不修改原文件。

## 具体标签页焦点高亮（PRD 1.113，2026-12-04）

- 中央横排标签只高亮实际聚焦的具体页面；单页与分屏成员使用同一活动背景。分屏外壳只组织布局和拖动，不使用活动背景或活动外角，暂存组同样保持中性。
- 焦点沿用命令/页面面板的 `useActivePage().viewId`；不得把非 split 的焦点一律回退到 main。侧栏持有焦点时中央成员不继续高亮；返回中央时高亮实际成员。
- `active`、`is-focused` 与 `aria-selected` 从同一判定产生，不再给可见分屏的两个成员同时标 active。颜色分组左边线及批选描线保持各自语义。
- 保留分屏图标、方向、组合拖动、暂存恢复及各标签身份，不把焦点外观改动扩展成工作区数据变更。
- 复用其他项目代码时须重新审查本目录设计，不能直接复制。本轮复用本项目既有焦点来源，没有引入其他标签模型。

## 侧栏与分屏共用调宽手势（PRD 1.112，2026-12-04）

- 依用户要求复用中央`PaneDivider`既有指针捕获逻辑，提取为`useResizeDrag`；侧栏与中央分隔线调用同一生命周期，宽度/比例/吸附/双击交换仍由各宿主处理。
- 同一次手势绑定`pointerId`，捕获指针以跨越网页/iframe及窗口边界；主按键已释放的移动只结束，不把悬停坐标当作最后尺寸。`pointerup`、`pointercancel`、捕获丢失、原生窗口失焦、页面隐藏/退出、上下文菜单与组件关闭/卸载统一释放监听、捕获和样式，只保存最后有效尺寸。内部元素失焦不取消窗口内拖动。
- 边界抓取区为10px，跨可见边框两侧；壳体允许抓取区伸出，内容继续由`dock-panel`和竖栏各自裁切。可见边线不加粗。
- 以驱动布局的CSS宽度为拖动起点，不能把扣掉边框的面板实测宽度写回同一CSS变量，否则每次开始拖动都会额外缩小。吸附也按同一宽度单位计算。
- 可变的侧栏宽度只在`:root`提供默认值；主题类不可再声明同名默认值，否则会遮蔽拖拽和持久化写入根节点的值。0.2.4正式包实测CSS变量已更新但两侧始终279/299px，正是该继承遮蔽所致。
- 研究参考：[react-resizable-panels iframe漏松手#688](https://github.com/bvaughn/react-resizable-panels/issues/688)、[指针移动处理](https://github.com/bvaughn/react-resizable-panels/blob/afcd60a8f3e0b96acb046a5a11a40f8e0e028911/lib/global/event-handlers/onDocumentPointerMove.ts)、[窗口失焦处理](https://github.com/bvaughn/react-resizable-panels/blob/afcd60a8f3e0b96acb046a5a11a40f8e0e028911/lib/global/event-handlers/onWindowBlur.ts)、[VS Code全局指针监控](https://github.com/microsoft/vscode/blob/main/src/vs/base/browser/globalPointerMoveMonitor.ts)。仅参考异常生命周期，不引入其布局或标签宿主。复用其他项目代码时须重新审查本目录设计，不能直接复制。

PRD1.87：中央新建「+」与标签文字共用 `--tab-top-inset` 的垂直布局。标签条顶部 5px 留白不能只加给标签，导致「+」中心比文字高 2.5px。保留按钮在滚动条之后与拖动空白之前的位置；验收同时检查水平间距与垂直中心，而非只检查按钮不越界。

## 文档与窗格（PRD 1.78）

- 中央两栏各持有同一结构的 Pane，包括路径、标签身份及导航历史。打开、替换、交换、保存屏障与恢复使用相同的内容判定和异步请求代次。恢复暂存分屏时两个栏位同次提交。工作区仍沿用原有存储字段。
- 中央分屏接受工作区支持的全部内容。连续文档按文档处理，文件树仍提供维护其物理目录和描述文件的动作。
- 文档会话按文件身份共享正文、未保存状态、保存和撤销。中央与侧栏的重复标签按各自标签身份维护光标、选区、折叠、显示模式和工具栏。普通文本视图在第一次显示后保留，分页与连续阅读在隐藏时释放解析资源，连续阅读状态按标签记忆。
- 三个标签栏共用选择、关闭、复制、分组、排序算法、文件菜单和文档未保存标记。同一栏关闭当前标签后优先选择紧邻的标签。侧栏固定入口与插件视图按其宿主管理。竖排拖动同样支持短停交换、停留插入和末尾放置。
- 命令保留触发时的目标。普通文档使用当前页路径，连续文档使用当前真实来源。没有文件或文件夹目标时，当前文件夹批量命令不执行。左右聚焦也适用 PDF、课件、媒体与网页。

## 颜色分组与复制（PRD 1.67，2026-11-25）

- Command 点击（非 Mac 为 Ctrl）依点击顺序多选，普通点击清空批选并激活页面。右键选中成员对整批设置颜色；右键未选中成员只作用于它。颜色为红/橙/黄/绿/蓝/紫/粉，左边界 3px 描线，另有独立的多选高亮；可从分组移出。颜色不折叠、不强制相邻。2026-12-10：在颜色菜单再次点已勾选的颜色即移出分组，不提供单独“移出分组”入口；整批同色时同样一起移出，混色批选则为缺少该颜色的成员加入这一组，保留其他颜色。中央、分屏成员与左右侧栏共用此动作。
- 每个标签栏（中央、左、右）的同色为一个组。首次加入按选择顺序追加；再次加入相同颜色保留编号，移出后再加入排到末尾。拖动标签栏和交换页面不改变组内加入顺序。Mac实体Control+Shift+Z/X 将活动标签的上一/下一成员显示到当前页面，首尾循环；零/单成员无动作。单页与把标签拖到正文相同，调用 `showTab`（暂存分屏成员也沿用拖放的整组恢复）。分屏调用当前栏的 `replacePane`，目标在另一栏时交换两栏，否则只替换当前栏并把旧页放回目标原标签位置。左右侧栏调用 `selectRightTab`，保持标签顺序。连续按键以新显示成员为起点，保留原命令 id 以兼容已保存绑定，菜单标题改为“显示分组内上/下一个标签页”。保持所有网页 DOM 宿主顺序不变。
- 用户发现Option键已用于聚焦左右窗格，明确改为Mac实体Control；同一Vault hotkeys.jsonc用platforms.mac保存PhysicalCtrl+Shift+Z/X，platforms.windows为空。命令移除Option/Alt默认键，未配置的新Vault不自动占用。分组命令声明workspace作用域，在Vim各模式均能执行；编辑器专属键和Vim原编辑键不改变。
- 0.1.95 的验收漏掉了单页，`swapTabs` 在此状态只重排标签导致正文不切换。回归必须直接断言正文/可见网页，而非只查顺序或内部状态；原生访客按键覆盖 `before-input-event` 转发，并核对实例、草稿、滚动、历史与请求次数。
- 中央 `Tab.id` 是可选独立身份（旧标签以 path 为身份），`activeTabId`/`splitTabId` 与暂存分屏 id 指定同路径的具体标签。文件路径继续是 DocumentSession、保存、重命名、命令和 API 的真实路径。复制不复制文件：新标签独立身份、紧邻原标签，网页创建新访客并打开当前 URL；原访客不能重载。同一笔记共用现有文档与撤销会话。复制默认未分组，用户可明确加入颜色。
- 持久化颜色、加入序号与具体活动身份；旧工作区兼容，恢复时过滤无效颜色、序号和重复身份。批选不持久化，关闭和远端恢复后去除失效选择。

## Android / touch (0.1.17)

`useIsMobile` and the matching responsive CSS now also select a coarse primary
pointer, covering Android tablets regardless of viewport width. There is still
one `mobileDrawer` and one App touch lifecycle, shared by both SidebarDock hosts.
Edge-in opens, drawer-out closes; vertical scrolling/multitouch/cancel/selection
and horizontally scrolling content cancel or bypass the gesture. No per-platform
drawer store, duplicate listener or backend notification is added. Detailed
thresholds, storage and device acceptance entry points are in android-runtime.md.

## 用户需求与视觉基准

- 2026-11-19 用户确认中央主页的打开和新建能力也应在侧栏主页提供。内容和标签跟随入口：中央用顶部横排标签，左右侧栏用各自竖排标签。文件列表、标签、大纲等固定面板沿用所在侧栏。已存在的中央与侧栏内容可并存。

- 删除原生日记创建动作、命令及入口；已有 Daily 文件继续作为普通笔记，不删除用户内容。
- 左竖栏顶部为文件、搜索；右竖栏顶部为反向链接、出链、标签、大纲四个固定入口。
- 中央、左栏和右栏的 + 只创建 Homepage 标签，不创建文件。左右下方是独立笔记、
  已注册插件视图。中键、Delete、
  标题关闭按钮和右键菜单关闭标签，方向键选择标签。2026-11-23 用户指出侧栏笔记页的顶部栏多余：
  笔记/文件与网页标签不再显示 `.sidebar-tab-header`，直接显示编辑器，由竖排标签负责标题和关闭；
  图谱、书签和插件视图仍保留该栏的标题与关闭按钮。
- 侧栏由应用内置样式定位，浮在正文之上，
  左面板默认 280px。不采用悬停自动隐藏。2026-11-22 用户要求删除侧栏阴影
  和右栏 opacity=.95 半透明，两侧现为不透明、只有内侧 1px 边线。页面、面板和列表的滚动条
  全局隐藏（仍可滚动），不要再给单个区域加回可见滚动条。
  两侧位于 32px 工作区标题栏下方，不覆盖原生窗口按钮；展开/收起不改变正文列宽。
- 原先用户提供的 Shale 参照采用单色细线图标、中性底色、紧凑菜单、勾选标记、
  胶囊形启动动作与带分组的设置导航。当前菜单、主页动作与设置使用共享
  [Material 样式](material-expressive.md)，界面配色和字体继续由应用主题提供。
- 删除右竖栏底部的命令、插件快捷入口、同步和主题工具组；设置放到左侧仓库底栏。
  底栏用双向小箭头和仓库名打开当前仓库勾选/切换菜单，移除钻石。切换菜单打开现有
  Vault 设置，不再造一套文件夹选择器。顶部标签使用 8px 上圆角、选中标签与正文连接的
  下角、非选中 hover、选中及 hover 可见的关闭按钮，保留 32px 标题行和原生拖拽安全区。

## 一份状态与生命周期

| 职责 | 唯一归属 | 复用方式 |
| --- | --- | --- |
| 两侧壳体、宽度和拖拽清理 | SidebarDock | side 参数决定方向；宽度设备本地保存 |
| 固定面板选择、动态条目和激活 id | 既有 store + uistate | 保留 rightTabs wire 名称，side 区分位置，leftActiveId/rightActiveId 分别激活 |
| 正文、历史、冲突及落盘 | DocumentRegistry/DocumentSession | 两侧直接使用 Editor path；不复制 content |
| 选区、光标、视图模式 | 各 Editor/MarkdownView 实例 | 同文件中央/左右共享会话，保持独立编辑视图 |
| 自定义视图的创建与清理 | WorkspaceLeaf + viewRegistry + Component | SidebarTabPanels 调用既有 mountView；Modal 和左右侧栏共享加载路径 |
| 全局编辑焦点 | activeEditor | 排除 hidden/aria-hidden，覆盖命令、模板、保存 |
| 标题、块、公式定位 | fragmentNavigation | 可指定 EditorView，避免同路径多实例跳错 |
| 图标路径 | lib/icons.ts | React Icon 与 Shale DOM getIcon 共用目录 |
| 右键、视图、搜索排序菜单行 | ContextMenu.MenuList | 共用图标列、标签列、勾选与键盘操作 |
| 空工作区与三处 Homepage | WorkspaceLauncher | 共用新建笔记、打开文件、网页和图谱动作，调用已有命令/选择器并带目标区域 |
| 左右动态栏的键盘、关闭和菜单 | SidebarTabRail | side 参数只影响位置，复用同一 store 保存/替换/关闭流程 |

rightTabs 只保存 `{id,type,state,title,icon,side?}`，不保存正文、DOM、事件或 guest id。
旧数据缺少 side 时仍归右侧；空标签迁移为 Homepage 标题/图标。中央 Homepage 使用
`home://<uuid>` 作为既有 tabs 的非文件身份，不进入最近文件，
不加载 DocumentSession。中央主页切到已有内容、恢复暂存组或接收拖入的内容时，移除被替换的主页，返回历史也不重新打开它。后台追加、另建主页、整组暂存和打开失败都保留原页。
中央和两侧 Homepage 打开笔记、文件、图谱或网页时，内容原位接替当前空标签。
中央目标已打开时激活现有标签并收起发起操作的空标签，沿用中央标签的路径去重。
网页弹窗新建来源区域的标签。中央和侧栏用相同的文件选择器及内容宿主，复用现有 Markdown、
分页文档、媒体和文件夹视图。
本体尚无数据库产品或创建动作，截图中的“新建数据库”未实现，不提供无效按钮。
同路径可以有多个稳定 id。恢复时校验形状并在桌面恢复网页视图，保留未知插件
视图 state，等待实际注册后重试。旧 leftPanel=tags/bookmarks 迁移到右侧；左侧回退文件。
关闭、替换和远端布局移除笔记前共用 saveLeavingSidebarTab；保存失败或保存期间又发生
修改时保留原标签。每个异步替换/关闭有代次，过期结果不能覆盖较新的选择。

左右笔记和插件视图首次选中才挂载；随后隐藏时保留实例，避免丢光标/滚动。
中央普通 Markdown 笔记也按标签身份在首次显示时创建编辑器；切到其他标签时隐藏，关闭标签时释放。
两个同路径标签共享 DocumentSession，分别保留滚动、光标、选区、折叠和视图内控件。
隐藏的中央笔记不参与活动编辑器和插件 Workspace 的栏位定位。再次显示时请求 CodeMirror 重新测量，
只把焦点交给所选栏。阅读状态下的正文支持程序聚焦，保持只读。
App 保留左侧 Sidebar 外壳，只用 open 控制可见固定面板和动态内容；不再收起就卸载宿主。
标签关闭才卸载。WorkspaceLeaf 串行化挂载、用代次取消过期结果；不重复调用 onOpen，
相同状态的 setState 不重复执行。React StrictMode cleanup 后可以安全重新挂载。
手动保存指向活动编辑器的路径；MarkdownView.save 指向自身 file，后台保存保留原含义。

## 中央分屏编辑（2026-11-01）

- 两个中央 Markdown 栏必须复用完整宿主链 `WorkspacePane → EditorPane → Editor → MarkdownView`，均显式传 `path` 和 `navigationId: main | split`；不是两个不同宿主各自调用 MarkdownView。删除副栏独有路径标题行、`.split-head` 和直接挂 Editor 的分支。两栏共用 `.pane` 布局与不占正文流的 overlay 关闭按钮；inset 分隔不扣除单栏正文宽度。Canvas 保持原中央能力，不代表支持双 Canvas。
- 不再强制分栏 `reading`。主栏即使显式传 path，仍使用既有持久化 workspace viewMode；仅侧栏及显式 path 的非 main 栏使用实例内 live/source/reading。选区、折叠与滚动继续归各 MarkdownView，不增加共享视图状态。
- 同文件复用同一 DocumentSession 的正文、历史、分析和 autosave；不同文件继续各自会话。Workspace Markdown/activeLeaf 通过注册 context.navigationId 定位 main/split/sidebar，删除 readOnly、同路径及 DOM 位置猜测。activeEditor 原 activate handler 同时处理 focusin/pointerdown，空白阅读页点击也能激活正确栏；保留 nearest-editor 过滤及对称清理，不强制 focus、不二次改 selection、不另建保存或键盘管线。
- `openToSide` 替换前和 `closeSplit` 关闭前统一等待 DocumentRegistry.saveLeaving。保存失败或保存期间再输入时保留分栏／草稿并报告错误；现有 splitGeneration 防止过期异步操作关闭或覆盖新分栏。远端布局应用也先保存原分栏，导航在打开失败后不继续定位到旧视图。
- 不新增输入时全文分析、索引构建或工作区序列化，不宣称性能提升。最终27项相关单元、25项浏览器通过；同笔记12组主题/模式/空白与富文本对照最大差0 CSS px，实际glyph字体一致。实际安装040资源零route覆盖复验通过。覆盖真实编辑落盘、独立模式/选区、共享Undo/Redo、关闭/替换屏障、507恢复及空白阅读页命令定位；报告 `tests/reports/split-editing-20261101.md`。
- 边界：Canvas 嵌入 Editor 尚未显式传 navigationId，默认 split 身份是待单独回归的静态风险；不因此恢复猜测分支。本轮不声称 Canvas、物理IME、其他平台或用户当前窗口验收。

## 平等分屏与分屏标签组（2026-11-01）

用户要求：两栏地位平等，不是一主一附；进入分屏时新侧打开 Homepage 而不是复制当前页；可以把标签拖进分栏。内部仍保留 `activePath`(main)/`splitPath`(split) 两个槽位和 navigationId，平等体现在行为上：

- `openToSide` 把副栏页面放进 `tabs`(紧跟当前主栏标签)。副栏原本是 Homepage 时，被打开的文件原位替换该 Homepage 标签，避免残留新标签页。旧 uistate 中不在 `tabs` 的 `splitPath` 仍可显示(组内临时合成标签)。
- 标签栏把 `activePath` 与 `splitPath` 两个标签合成 `.tab-split-group`(方向图标 + 两个同构 `.tab`)，副栏标签不在组外重复出现。组内点击只 `activateNavigation` 并聚焦编辑器。这取代了旧约定"主标签栏点击显式指定 main"。键盘左右按 `tabs` 顺序，通过 `data-tab-path` 定位焦点。
- 分屏组是一个整体标签(用户 2026-11-01 纠正：不能把组外标签塞进聚焦栏)。`showTab` 调用中央 `openFile`，保存当前两栏并加载目标后，在同一次提交中暂存分屏和显示组外标签。选中暂存组任一成员时，保存当前页并准备组内两栏，再同时发布两个标签身份、路径和分屏方向，聚焦所选成员。快速切换器等直接调用 `openFile` 的入口使用同一恢复路径；等待、保存失败或过期请求期间维持当前布局。PRD 1.105 起，`parkedSplits` 保存所有暂存组的成员标签身份、路径和各自方向。建立或恢复一组时保留其他组。旧工作区首次读取时原地迁移为数组。路径重命名或删除时更新或解散相关组。关闭暂存组成员 → 解散组；关闭当前标签后若下一个活动标签是暂存组成员则恢复整组。暂存组在标签栏以 `.is-parked`(细边框、无活动底色)渲染在 main 成员的位置。`workspace:next-tab` 等命令仍按聚焦栏选择具体页面。
- 中央新建标签页(+、`new-tab`)调用 `showTab(home://…)`：分屏时与点组外标签相同，暂存分屏组并单独显示新 Homepage，不替换组内任一栏(用户 2026-11-01 指出旧逻辑未改)。只有 `splitWithHomepage` 传 `openHomepage('split')` 在分屏内打开 Homepage。
- `closeTab`、正文关闭按钮、`workspace:close` 和 `WorkspaceLeaf.detach` 关闭可见页面时遵循上面的分屏替补规则。同文件的两个视图按标签身份区分。关闭缓冲主页后，另一栏保留自身视图模式和历史，成为单页。`closeSplit` 显式取消分屏，两页都保留为标签。
- 标签右键"向右/向下分屏"、命令 `split`/`split-down` 调 `splitWithHomepage`：保留该页在主栏，新侧 `openHomepage('split')` 并聚焦。文件树/书签/链接的"在右侧打开"仍打开指定文件。
- 拖拽：标签 `draggable`，数据类型 `TAB_DRAG_TYPE`，dragover 期间路径放在 `lib/tabDrag.ts`(dragover 读不到数据)。`.editor-area` 用 capture 阶段的 dragover/drop 并 stopPropagation，防止 CodeMirror 把标签当文本插入。分屏时落点为指针下的栏，交给 `replacePane(view, path)`：打开后在 `tabs` 中交换被拖标签与被替换页，使 [A,B],C 拖 C 到 B 得到 [A,C],B(用户 2026-11-01 指出旧行为让 C 原地不动、反直觉)；拖的是另一组员时交换两栏；可打开的工作区内容可进入任一中央栏。分屏组中可见成员的标签也是落点(`.is-drop-target` 高亮)，行为相同。未分屏时右半/下半区域建立 right/down 分屏，其余替换主栏。指示层 `.pane-drop-indicator` 相对 `.workspace` 绝对定位，`.editor-area` 不加定位以免影响子元素。

## 标签排序与交换（2026-11-22）

- 2026-12-04：中央拖动结束不能只依赖源标签的 React `onDragEnd`。真实拖放时源节点被
  卸载/重挂载后，Chromium可能不再发出该事件，48px末尾放置区会残留，静止「+」间距由2px变为52px。
  标签栏在window捕获drop和dragend；drop清理用下一任务执行，不能在正文/分屏处理器消费
  `tabDrag.path`之前清空来源，也不能用微任务假设整个原生事件已经传播完。延迟清理校验原拖动
  身份，不能取消之后开始的新拖动；下一次鼠标按下补清理漏掉结束事件的状态。卸载时释放计时器、
  全局监听、触摸监听和来源。正常拖动中保留末尾放置区，不用负边距掩盖残留。
  公共主题将标签条改成垂直居中时，末尾放置区必须stretch到标签条高度，否则空元素高度为0，
  真鼠标不能命中；紧凑居中布局的`--tab-top-inset`为0，标签与「+」不再继承旧布局的5px上边距。

- 2026-11-26 布局修正：`.tab-split-group` 的 `min-width` 为 `min-content`，容纳两个成员各自的最小宽度、图标、间距和内边距。不可设为 0，否则嵌套 flex 会把组压得比内部成员更窄，成员越过组边界，而后续标签与「+」仍按过小的组宽度排位。空间不足继续由 `.tab-scroll` 滚动，外侧「+」保持可点击；活动/暂存、左右/上下分屏共用同一规则。

用户要求：标签可以排序（把最后一个移到第一个，其他顺延），也可以交换（最后一个与第一个对调），停留排序时分屏组作为整体参与，快速交换始终只对单个页面；两种操作都是拖动，必须明确区分，触控也要能用。采用用户提出的方案：

- **快速松手 = 交换**：拖到另一个页面标签上立即显示单页紫色框选（`.is-drop-swap`），松手只交换源页面与目标页面。分屏另一页保持原位；绝不交换单页与整个分屏组。
- **停留 = 排序**：在同一目标上停留 `TAB_INSERT_DWELL_MS`(450ms) 后，目标及其后的标签让出空位 `.tab-drop-gap`，空位里显示被拖标签的虚影（宽度取被拖单位），松手插到目标之前。空位出现后目标右移，指针落在空位或目标上都保持插入状态，换到别的单位才重新计时。拖动期间末尾出现 48px 的 `.tab-drop-end`，停在那里插到最后。
- **分屏组**：组 `div` 是拖动单位 `data-tab-unit`，组员本身也 `draggable`，这样 HTML5 `dragstart` 的 target 就是组员（dragstart 的 target 是可拖元素本身而不是指针下的子元素），`tabDrag.path` 记录该组员供拖到正文栏使用；拖组的留白/图标时 `path` 为 null，只能停留排序，不能快速交换。普通标签快速放到可见组的组员上仍是 1.22 的"放入该栏"（`replacePane`，副栏拒收图谱/文件夹时不进行交换）；停留则插到组前。组员拖到同组另一组员上仍交换两栏。组员拖到组外标签时只交换所拖页面与该标签；暂存分屏先恢复后复用相同交换。`store.swapTabs` 统一路由单页交换，复用 `replacePane` 的保存屏障；`arrangeTabUnits` 拒绝涉及整组的交换，不允许回退成整组对调。
- **排列逻辑**唯一实现在 `lib/tabDrag.ts` 的 `arrangeTabUnits`（纯函数、有单元测试），由 store `arrangeTabs` 调用。单位划分与渲染一致：分屏组（可见或暂存）位于 main 页在 `tabs` 中的位置，主页不在 `tabs` 时位于末尾；移动时组的两页连在一起、main 在前。停留排序只改顺序，不打开页面。
- **鼠标**走 HTML5 DnD，与拖到正文栏共用 `TAB_DRAG_TYPE`/`tabDrag`。标签条必须同时取消 `dragenter` 和 `dragover`：否则空位插到指针下时 Chrome 只发 dragenter 而不再接受 dragover，松手不触发 drop。dragleave 用坐标判断是否离开标签条（Chrome 的 dragleave 常无 relatedTarget）。拖动开始时的 React 重渲染放到 rAF，避免 Chrome 中止拖动。
- **触控**（`pointerType !== 'mouse'`）：按住 `TAB_TOUCH_LIFT_MS`(350ms) 提起（`.is-lifted`、短振动），之后移动才是拖动，之前移动超过 8px 视为滚动标签条并放弃。提起后用非 passive `touchmove` 阻止滚动，`elementFromPoint` 做同样的命中判断。提起后不动松手才打开标签菜单（原生长按 contextmenu 在手势期间被拦下，松手时补发），拖动/菜单后吞掉随后的 click。移动端标签不设 `draggable`，桌面触摸屏的原生 dragstart 在触控手势中也被取消。触控暂不支持拖到正文栏（仍可用右键菜单分屏）。

## 分屏分隔线与侧栏吸附（2026-11-22）

- 两栏之间渲染 `.pane-divider`（1px 可见线、左右各 4px 透明抓取区、z-index 高于正文背景；旧的 inset box-shadow 会被子元素背景盖住，看不见边界）。DOM 位置在 main 之后、网页栏之前，`order:1`，副栏 `order:2`。
- 拖动调整比例：`lib/splitLayout.ts` 把比例（0.15–0.85）写成 `.editor-area` 的 `--split-main/--split-side`，只作用于 `.editor-area.is-split` 的两个 `[data-view-id]` 子元素（未分屏时不能用小于 1 的 flex-grow，否则主栏只占一半）。比例设备本地 `localStorage wo-split-ratio`，不进工作区持久化。键盘方向键调比例，Enter 交换。
- 双击/双触交换两页：自己在 pointerup 上识别 350ms 内两次轻点（`touch-action:none` 下移动端不保证 dblclick），调用既有 `replacePane('main', splitPath)`，标签顺序同步对调。
- 侧栏吸附：拖动 `SidebarDock` 内缘时，若左右分屏存在且内缘距分隔线 ≤14px，宽度取让内缘落在分隔线上的值（可超过自由拖动的 900px 上限）。吸附状态存 `wo-sidebar-width-snap` / `wo-right-sidebar-width-snap`。吸附时监听 `wo-split-layout` 事件（分屏打开/关闭/换向、拖分隔线时由 Workspace 发出）和窗口 resize，跟随分隔线；没有左右分屏时保持最后宽度，再次分屏时重新贴上。键盘调宽或拖离分隔线解除吸附。用途：侧栏盖住一侧页面，作为该侧的快速切换页面。

## 活动页面与命令路由（2026-11-01）

- `activeEditor` 同时保留瞬时 navigationId 与实际活动编辑器。中央 main/split 和 sidebar:<id> 宿主在 pointerdown/focus capture 激活显式身份；原编辑器 focusin/pointerdown 继续处理实际编辑目标。弹窗、标题输入、空白阅读页、加载/卸载编辑器不把身份重置成主栏。身份不持久化，也不在普通光标移动时写工作区。
- store 的 `currentViewId/currentPath` 校验页面仍存在且可见。`openFile/navigate/openWikilink` 默认使用这一目标(`openHomepage` 只在侧栏聚焦时进侧栏，中央新建标签页走 showTab，见分屏标签组)；初始 deep-link 和浏览器 URL 恢复显式指定 main；标签栏点击见“平等分屏与分屏标签组”。保存、收藏、移动、命令面板标题搜索、模板/命令上下文与插件 Workspace 使用同一解析。关闭页面后清理其历史并回到有效页面。
- 主栏保留原 history/histIndex 结构；副栏和侧栏按 navigationId 保存相同 NavigationLocation 栈。正文、选区定位、变更映射、恢复和代次取消仍调用 fragmentNavigation/DocumentSession；不同页面的返回/前进不互相消耗历史。重命名沿原路径映射同时更新全部栈。
- 右侧固定属性/引用/大纲/缩略图、底部字数和视图切换读取同一活动页面；缩略图显式传 viewId，避免同路径两个视图时跳到主栏。视图模式仍归各 MarkdownView，通过已有 mode callback 修改，不另存副本。
- 本修复不增加键盘事件管线、全文解析、索引或保存实现；焦点变化只通知实际订阅页面身份的 UI 和插件。

## 性能与简化

- 出链和大纲读取同一 DocumentSession.analysis 的共享 metadata。出链从已有本地
  MetadataCache 解析，传入源文件路径，删掉逐次正文正则和最多 200 个 resolve HTTP。
- 固定面板仅在可见时挂载；未访问的动态标签不创建编辑器/guest。
- 工作区保存监听比较 PERSIST_KEYS 的引用；真正持久化前再序列化。普通输入不再
  对完整 tabs/bookmarks 等结构做两次 JSON.stringify。
- 保留挂载的笔记/插件视图用 memo 避免其他标签的标题更新连带重渲染；指定 path 的
  Editor 不再订阅中央 activePath，侧栏也不订阅中央视图模式。
- 左侧重复 Tags/Bookmarks 宿主删除；标签命令指向右侧唯一 TagsPanel。
- 原生/插件菜单保留各自的调用与配置语义，复用图标目录和公共样式；不增加第二套菜单注册表。
- 删除 RibbonUtilities 的独立 Git 状态 15 秒轮询；原有 StatusBar 同步入口/轮询继续负责此能力。
  没有新增输入时的全文扫描或工作区序列化；未测量性能，不宣称速度改善比例。

## 保留标签的缓存优先切换（2026-12-26）

- 中央已有标签显式选择、暂存分屏恢复、分组圆点切换均复用 DocumentSession。没有会话或已知被删除的干净会话必须先成功读取；普通暖会话直接准备，5 秒龄后可在切换后合并并限频后台复核。文件事件、重连/前台恢复及 CAS 仍负责一致性；删除事件立即标记缓存，竞争读按磁盘 epoch 复核。
- 非破坏性切换前先准备目标，再确认离开页（包括暂存的两栏及虚拟文档已打开章节）的最新版本已正式保存或 AppData 恢复草稿返回成功；草稿失败、Vault 变更或路径锁定时保留当前布局。正式 autosave 不被切换重置、继续按原节奏保存和重试。并发编辑期间重试最新草稿，所有出发会话均满足条件后才原子提交两栏。罕见的保存中撤销回旧基线必须等正在进行的写入结算。
- 关闭、替换、转移、路径操作、退出仍使用既有强保存屏障。后台复核只更新同一会话，通过已有 reconcile/CAS 路径保留冲突草稿；不允许慢目标覆盖新切换。中央文字内容直接显示，不人为增加淡入等待。WebViewer guest 不卸载或重载。
- 目录查询沿 vault 相对路径逐层查询，索引随不可变子数组共享；标签成员未改变即保留原数组。Agent 历史列表在活动状态、滚动、光标等与历史无关的更新中复用，隐藏轮次轨不观测几何，保留跨消息选区、引用定位、编辑器与流式消息身份。暂不做消息虚拟化或隐藏页淘汰，首次大量消息初始化成本仍存在。

## 仓库切换

底栏菜单和设置共用现有 VaultSettings 与 `PUT /api/settings/`。路径仍经过现有 allowedRoots
和目录校验；客户端先保存 DocumentRegistry 的脏文档，再检查同一维护 blocker。所有含
vault.path 的 PUT 复用 withVaultMaintenance/drainFileUpdates，确认所有窗口的 dirty、conflict、
saving、Canvas、pending mutation 和可信原生插件状态，维护期间冻结输入和 HTTP/后台 Git 写入。
该请求本身不计入客户端 pendingMutations 或服务器 activeWrites，避免等自己的响应造成死锁。
普通非路径设置沿原有 updater，不另建切换 endpoint 或维护队列。

server/index 持有同一 watcher 引用：先停止旧监听并 drain，再更新设置、清空文件 stat、
经既有 rebuildFileIndexes/initSearch 更新唯一索引，恢复同一 watcher；失败尝试恢复先前设置、
索引和监听。uistate 在 DATA_DIR/workspaces 归档旧仓库布局，再选取新仓库布局，避免同名
路径套用另一仓库的标签/书签/最近文件。成功沿既有 vault-changed 使旧页面停止写入，发起页
重新加载。其他窗口保留原会话直到自行重新加载。没有改真实配置或实际执行切换。

原生菜单切库现分发 vault-switch，打开同一个 VaultSettings，不再只改启动提示后重启。
启动读取服务端有效 Vault，首次/恢复选择通过既有 initialVault 通路提交；取消不创建
默认目录。可信原生插件仍按维护 blocker 拒绝切换。完整原生行为未验收。

## Document lifecycle follow-up (2026-10-23)

DocumentRegistry owns one autosave debounce per session; central/sidebar exits
share saveLeaving. FileTree, FolderPicker, WorkspaceTabs and plugin Vault share
renamePath/removePath, covering directory descendants and saved session/history.
Markdown views/sidebar hosts retain stable session/tab identities. Canvas drafts
block path changes and defer external refresh. See architecture-optimization.md
for exact rules and deleted branches. Source/diff only; no runtime checks.

## 原生应用范围

桌面 WebViewer 于 2026-11-19 恢复，复用左右侧栏的标签身份、持久化及切换/关闭操作。
网页使用专用访客组件，详见 [桌面网页浏览器](web-viewer.md)。笔记与插件视图继续复用
SidebarDock、WorkspaceLeaf 和 DocumentSession 的生命周期。

## 2026-10-22 修改意见交付边界

本批遵循用户“不要验收”：仅源码阅读、修改和 Git diff 检查。没有执行类型检查、构建、
测试/fixture、浏览器、服务或原生程序，也未新增验收测试。没有打包或改 server/public/release、
真实 Vault、现有 profile。Homepage、左侧生命周期、切仓库及圆角标签均为源码完成、未验收。

## 先前实现的静态证据（不是本批结果）

本轮仅静态类型、回归源码类型和隔离生产/bundle 检查。新增 sidebarTabs.test.ts 与
tests/browser/sidebar.spec.ts 的 2 个纯状态与 4 个浏览器用例是待执行的回归源码，
不代表已运行通过。类型检查包含完整 web/server/desktop；独立生产 web、main/preload、
standalone server bundle 与相对 require/生成代码语法检查均通过。构建有既存依赖
浏览器兼容和大 chunk 提示。实际悬浮几何、
触摸/键盘、输入/保存、恢复、站点登录、新页面和长时间性能仍待用户验收。
不启动浏览器、Electron 或服务器，不改真实 Vault，不覆盖 server/public/release，不打包。

## 2026-10-23 settings and transition follow-up

Only the visible Homepage content heading was removed; launcher actions, central/
left/right + behavior and tab state remain. Both dock sides now use one shared
shell transform/visibility transition. Ribbon and content are children of that
shell; the old sidebar/right-sidebar width transition was removed. SidebarDock
retains content for the closing transition before releasing inactive fixed panels,
so the panel does not disappear while the rail moves. The caller's open flag is
still the sole expansion state; the short retention is presentation lifetime only.
The same shell works for floating desktop and narrow overlay layouts. Existing
retained note/guest views keep their previous close lifecycle. Source/diff review
only; no animation/UI/runtime acceptance or performance measurement.
# PRD1.115 侧栏临时状态（2026-12-05）

同一文档标签未关闭期间，各固定侧栏面板保留折叠/展开和滚动位置；隐藏/弹出侧栏、切换面板或切回仍打开的标签均恢复。关闭标签后允许丢弃，不写磁盘或用户配置。状态属于具体标签，重复同路径标签互不串扰；沿用工作区标签身份和已有文档生命周期，不增加长期索引。PDF/连续文档现有导航会话继续作为状态所有者。复用其他项目代码前重新审查本项目docs/design，不直接复制状态生命周期。

## PRD 1.161 新建和悬浮侧栏

新建普通笔记或学习对话后，只在已有文件树可见时定位文件，不打开关闭的侧栏，也不替换搜索或侧栏标签。显式定位文件和新建文件夹的重命名流程独立。浮动侧栏覆盖笔记与对话，不给页面增加左右边距。复用其他项目的代码时须重新审查 docs/design/ 的布局与焦点规则。

## 2026-12-19 页内导航与活动窗口

同一视图的当前文档范围跳转直接导航，不启动离开保存或竞争的位置恢复。跨页和指定分屏行为沿用现有流程。系统窗口标题随当前焦点标签更新，去掉 Markdown 扩展名并附加应用名。

跨项目复用前重新审查 docs/design/ 中的相关约定，不直接复制实现。
