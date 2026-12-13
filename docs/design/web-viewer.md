# 桌面网页浏览器

2026-11-01 的原生化重构一并移除了桌面 WebViewer 和用户脚本。2026-11-19 用户要求恢复并将它们列为持续维护的桌面功能。

## 键盘与拖放（2026-11-23）

2026-12-12：桌面宿主的原生撤销、重做只交给有焦点的可编辑文本控件。实包复现过焦点移到新建标签按钮后，Chromium 仍对上一个笔记的 DOM 回放旧编辑，误删公式定界符。非编辑控件消费未命中命令的撤销和重做键，避免原生默认行为。CodeMirror 会话、地址栏输入和网页访客继续各自处理历史。

2026-11-30 / PRD1.87：用户显式配置的非编辑器工作区命令可以覆盖网页的原生编辑组合（例如 Command+Shift+Z 切换侧栏）。`guestHotkeys()` 只为这种显式覆盖导出原生编辑键；未覆盖的复制、撤销等继续归网页。主进程先匹配已导出的工作区签名，再执行原生编辑回退。快捷键配置异步加载/热更新时同步签名，不能依赖网页再次触发 dom-ready/focus。

网页右键菜单由主进程的已附加 guest 创建，选择/输入的复制、剪切、粘贴、全选、撤销/重做直接调用该 guest 的原生编辑动作；不经 Markdown 编辑器或宿主选区。链接新标签沿已有 guestId/来源区域路由，地址仅接受现有 HTTP(S) 规则，图片复制使用实际右键坐标。菜单不注册 accelerator、不加网页权限或脚本授权。

- 2026-11-25 剪贴板补充：不向宿主转发标准编辑组合，还必须实际执行访客所属的原生编辑动作。菜单移除 role/accelerator 后，macOS 系统按键和访客 `sendInputEvent` 不会自动产生复制/粘贴；CDP 对宿主输入框的成功不覆盖这条路径。访客 `before-input-event` 直接执行所属 WebContents 的复制/粘贴/剪切/全选/撤销/重做；地址栏和宿主输入由 DOM 捕获在自定义命令未命中后补原生编辑动作。Markdown 撤销仍归共享历史，Windows Vim 普通模式 Control 键仍归 Vim。测试同时覆盖 Vim 开关、input/textarea/contenteditable、菜单、真实系统按键，所有隔离测试用 `--use-mock-keychain` 跳过真实钥匙串迁移。

- 用户反馈：选中网页后部分快捷键失效。原因是获得焦点的访客在自己的进程接收按键，宿主 `App` 的捕获 `keydown` 收不到。宿主在访客 dom-ready 和每次获得焦点时，把 `CommandManager.guestHotkeys()` 的签名发给主进程（`webContents.ipc` 的 `webviewer:hotkeys`）。主进程在访客 `before-input-event` 用与宿主同一份 `eventHotkey`/`hotkeySignature` 匹配，命中后 `preventDefault` 并把按键发回宿主，由同一个 `dispatchHotkey` 执行。只转发带 Ctrl/Command/Alt 的组合或 F 功能键；主修饰键加 C/V/X/A/Z、Shift+Z（Windows 另有 Y）、编辑器专属命令和普通字符仍归网页，输入法组合中的按键不转发。网页不能拦截或伪造该转发。
- 用户反馈：笔记拖到网页正文不触发替换。原因是访客吞掉宿主的 HTML5 拖放事件，只有工具栏能命中 `.editor-area` 的放置逻辑。`Workspace` 在应用内 `dragstart` 时给 body 加 `is-app-dragging`，拖动期间 `webview` 设为 `pointer-events: none`，`dragend`/`drop` 时移除。外部文件拖入网页不受影响。
- 原生回归 `tests/desktop-webviewer.mjs` 用访客 `sendInputEvent` 发送主快捷键打开命令面板，并把笔记标签拖到中央网页正文完成替换。拖放落点须按左右悬浮侧栏实际边界，在网页露出的左半区域内选择，并用 `elementFromPoint` 确认命中网页正文；固定25%坐标在Windows可能落到侧栏调整柄，最后一步才进入网页，尚无dragover即等待指示器。保留真实鼠标拖动、指示层、笔记替换和拖动状态清理的完整断言，不用派发合成drop代替。

## 行为

- 首页、侧栏空标签和命令面板提供「打开网页浏览器」。命令 ID 为 `webviewer:open`。中央主页打开网页时，网页原位接替顶部的 Homepage 标签。左右侧栏主页打开网页时，网页原位接替该侧的竖排 Homepage 标签。命令面板按操作前的活动区域打开。
- 网页地址支持 HTTP(S)，无协议地址补 HTTPS。内容区从前进、后退、刷新和地址栏开始。网页请求的 HTTP(S) 新窗口在来源区域创建标签。标签切换保留访客，关闭标签后销毁访客。布局保存地址和标题，重新加载应用后恢复当前地址。
- 空白浏览器标签激活时自动聚焦地址栏，聚焦不得滚动工作区。侧栏开始滑入时地址栏可能仍在视口外，使用 `focus({ preventScroll: true })` 避免正文和顶部标签栏被横向拖动。
- 设置中的「内置浏览器脚本」管理文件和 `.user.js` URL 导入、匹配、授权与更新。见 [用户脚本设计](browser-userscripts.md)。
- Android 保持原生笔记功能，笔记里的外部链接继续由操作系统处理。浏览器版应用及深链的产品边界见 [原生应用边界](native-only.md)。

## 隔离与所有权

选中的可见 WebViewer 复用工作区的活动栏位，将原有访客元素标记为 `shale-active-webviewer`，辅助功能名称为「当前网页内容」。切换到其他网页时移动标记，离开网页时清除标记。Dayweave 复用这个标记读取主文档的已提交网址和页面标题。Windows 在首次挂载网页访客时启用 Chromium UI Automation，macOS 使用现有原生辅助功能树。网页实例、导航和现有浏览器进程隔离保持原所有者。

主进程 `configureWebViewer` 持有网页访客的附加规则、独立 Chromium 会话、地址限制和弹窗路由。访客强制沙箱、上下文隔离、Web 安全和关闭 Node 集成。网页和脚本网络均经该会话，Shale 本地运行时端口经会话拦截。随包的专用 guest preload 只负责用户脚本，与应用主 frame 的 preload 各自打包。用户脚本 IPC 检查已登记的访客主 frame、文档 token 与已批准权限。

工作区在中央 `tabs` 保存 `webviewer://<uuid>` 身份及 `webUrl`，侧栏沿用 `rightTabs` 的 `webviewer` 类型和 `state.url`。两边都由同一个 WebViewer 组件挂载访客，网页导航使用各访客自己的历史。Windows、macOS 和 Linux 桌面可恢复两种位置的标签，Android 跳过浏览器标签。

Electron 的访客挂载会令主 WebContents 发出 `did-start-loading` 和子 frame 的 `did-start-navigation`。桌面关闭协调器只在主 frame 跨文档导航时清除保存握手的就绪标记。退出保存期间网页回调暂停写入标签布局，关闭取消时从访客同步当前位置。

## 重构验收

2026-11-25 起，Mac 默认后台运行生命周期与 WebViewer 实包回归（显式 `SHALE_TEST_BACKGROUND=0` 才运行前台全量检查）；其他平台可设 `SHALE_TEST_BACKGROUND=1` 后台运行。启动须同时提供独立 `--user-data-dir`、`--use-mock-keychain` 与 `--shale-test-background`，才会隐藏窗口并在 Mac 使用 accessory 策略；测试在开始与结束断言窗口未显示、未获得原生焦点。后台 WebViewer 明确排除访客原生焦点/`sendInputEvent` 与 Mac 原生全屏检查，正常模式保留完整检查；不能把后台 DOM 按键覆盖说成系统键盘/输入法验收。生命周期专项包含颜色分组、单页前台显示与连续首尾循环、分屏替换、复制后原访客身份/草稿/滚动/history 与加载计数。PRD1.66 新增直接向访客 WebContents 注入 Alt/Option+Shift+Z/X，观察实际 before-input-event 并断言宿主当前可见页面；此路径在隐藏窗口下也执行，但不代表物理键盘或原生焦点验收。

保留三处主页和命令面板入口、Homepage 标签原位替换、文件/URL 导入、定期检查和权限审阅。移除任何一项须先取得用户明确同意。用 `node tests/desktop-webviewer.mjs <打包应用可执行文件>` 测试原生宿主。测试使用本地 HTTP 夹具、隔离 Vault 与真实调度定时器，验证区域归属、原位替换、导航、弹窗、导入、执行、自动更新及扩权候选。

## 页面实例与标签移动（PRD 1.63）

Electron 的 webview 即使 React key 不变，移动其 DOM 祖先仍会断开访客并重新加载。中央和侧栏的网页宿主按不可变身份排列；标签排序只改变标签栏，主/副栏通过 CSS order 改变视觉位置。交换、排序、建立分屏、双击分隔条交换及暂存/恢复分屏均不得重新设置 src 或重挂载访客。关闭仍销毁对应网页。原生回归同时检查 webContents ID、页面随机实例、输入草稿、滚动、history.state 与服务器请求次数。

恢复暂存分屏时，等两个栏位就绪后一起提交方向和可见位置。网页从首次可见起即按已保存的分屏比例布局。原生回归记录浏览器窗格首次可见及稳定后的尺寸。

PRD 1.78 将中央分屏改为固定的网格轨道，布局提交时同时带入方向和设备保存的比例。即使另一栏尚未绘制，已显示的访客也保持属于自己的轨道。原生回归同时采样宿主和访客 resize，覆盖左右分屏及非等分的上下分屏。

## 内核与网页身份（2026-11-30，0.1.118）

ChatGPT 内嵌交互图（DIL 图形卡片）在 Shale 0.1.117 中被页面降级为纯 Markdown：同一篇对话在 Chrome 生成 SVG 和选择器，Shale 不生成图形节点并提示「当前所选项不可用」。CSP 报错来自 CDN 附加脚本，不是根因，不放宽 CSP。确切触发条件未取证；可做的先行修复两项：

- 桌面内核由 Electron 33（Chromium 130，已停止维护）升级到 Electron 45。网页按现行 Chrome 基线使用新 JS/CSS API，旧内核缺 API 时页面会走降级路径（此前 PDF 运行时已因 Chromium 130 缺 Map 新 API 需要补丁）。
- 网页访客会话的 User-Agent 去掉 Electron 默认附加的 `Shale/<版本>` 与 `Electron/<版本>` 标记，只呈现底层 Chromium 身份（`browserUserAgent`）。主窗口仍保留 `ShaleDesktop` 标记，用户脚本的 GM 请求经同一会话也使用同一身份。

- Electron 45 起，对宿主 WebContents 调用 cut/copy/paste/selectAll 等不再自动转到获得焦点的 `<webview>` 访客。菜单栏「编辑」动作先查询宿主当前焦点元素：是本窗口的网页访客则在该访客执行，否则仍作用于宿主（`nativeActions.ts`）。访客内按键仍由 `before-input-event` 直接执行，不经此路径。

不改变访客隔离、权限拒绝、地址限制和用户脚本授权。验收必须在真实已登录页面检查图形与选择器交互，单看本地夹具不算修复。2026-11-30 Mac 日用 0.1.118 验收：同一篇对话出现 `data-dil-response`、30 张 SVG、0 个「不可用」，轨道卡切换选项后图形更新。内核升级与 UA 清理同时交付，未单独区分哪一项起决定作用；回退任一项前须重新做这条验收。

## 新访客导航与重试（PRD 1.91）

首次地址用 `src` 创建访客。Electron 挂载中的第二次 `src` 写入可能被忽略，当前标签在挂载确认后才将最新待处理地址交给现有访客。标签只接受当前主框架的导航结果并跟随重定向。标题与地址随已提交页面同步。

地址栏显示打开状态，等待主文档超过 20 秒后给出可重试提示。初始挂载失败也有提示。刷新或重新提交同一地址可以重试初始加载，必要时仅重建这一页的未挂载访客。正常刷新、地址历史及其他已开访客继续沿用原实例。

## macOS 访客输入法失联与焦点往返（2026-12-04，Claude 会话）

现象：Shale 浏览器里打不了中文、切换中英无效，其他 App 正常；偶尔自行恢复。日用 0.2.5 实机记录：系统输入源一直是鼠须管，Shale 期间未调用 macism；访客输入框收到约 40 个按键，全部是 `insertText`，`compositionstart` 为 0；同一时段鼠须管几乎没有 `handleEvent`。即 Chromium 在访客重新获得焦点时没有把原生输入上下文接回（TextInputManager 指向过期视图），按键绕过输入法。上游修复 Chromium 497072295 / CL 8663947 只在 Chromium 160（Electron 46，2026-12-04 仍为 alpha，正式最新为 45.6.1）。

处理：`desktop/src/webViewerImeRefresh.ts`（由访客预加载安装，仅 macOS 主框架）在访客窗口获得焦点、且焦点在可编辑元素上时，令该元素失焦，等两帧后若焦点仍无人占用再重新聚焦。实机验证：在失联状态下做一次焦点往返（失焦→约 0.2 s→聚焦）后 0.15 s 即出现组字，此前 40 余键无组字。

约束：只在访客窗口获得焦点时做一次；点击在间隔内选中了别的元素就不再抢回；不读写页面内容。间隔内的按键会落到 body，所以等待保持在两帧。DOM 层面在宿主后台时重新聚焦无效（访客页面无焦点时 Chromium 不更新输入状态）。升级到含上游修复的正式 Electron 后，需在真实失联状态下复核是否还需要这个往返。


## PRD1.116 首个输入框焦点（2026-12-05）

只读核对OMEN已安装Obsidian1.15.0的app.js：WebViewer同样使用webview、did-attach/导航事件和访客before-input-event，没有发现其专用IME重置。Shale此前仅在window focus时已存在可编辑activeElement才修复，先聚焦网页body再点击输入框会漏掉。现在将修复意图保留到首个focusin，避免每个字段或每次按键重复重置；在编辑框真正持有页面焦点后执行既有两帧往返。保留文本/DOM选区，组合输入不触发，窗口失焦或间隔内其他点击使迟到回聚焦失效，帧等待有计时器上限。DOM回归只证明这条焦点时序，系统组字/实体Fn验收分别记录；不能据此宣称全部偶发输入故障已消失。复用其他项目代码前重新审查本项目docs/design，不直接复制。
