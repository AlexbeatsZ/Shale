# macOS 网页输入法切换调查 — 2026-12-02

## 状态与用户反馈

**尚未修复，不作为实体 Fn 或真实 ChatGPT 中文输入验收通过。**

用户报告：Shale 内嵌网页中，正常应在输入框光标旁显示的“中/A”有时消失，改成屏幕中央的切换器，且实际输入法没有正确切换。用户补充：以前在 Chrome 的 ChatGPT 中也出现过类似问题。需要优先调查 macOS / Chromium 共性，不能把全部现象归于 Shale 的 Vim。

本机回读：macOS 26.6.2 / 25G83；日用 Shale 0.1.128，Electron 45.5.0 / Chromium 156.0.8078.109；Chrome 158.0.8127.89；Squirrel CFBundleVersion 1.1.2。本次未替换日用安装，未改输入法配置、快捷键、代理、用户脚本或真实笔记。

## 上次做到哪里

仓库 `tests/reports/bug-followup-20261130.md` 明确保留 Fn / 实际网页组合输入待验收。0.1.120 修复的是网页获得原生焦点后，迟到的 Markdown Vim Normal 请求仍强制英文的问题。该问题在 0.1.119 正式包可复现；它不等于本次完整故障已修复。

## Apple 反馈核查

1. Apple Community，2025-02-06，macOS 15.3：同一输入源切换提示会出现在菜单栏、光标旁、屏幕中央三处。与“提示位置变化”相似，但该帖子没有证明持续切换失败，也不是 Apple 工程团队确认的缺陷。
   - https://discussions.apple.com/thread/255959445
   - 直接打开在本次访问中重定向至 Apple Support 首页；搜索索引仍提供帖子全文。不能把重定向后的首页当作内容证据。
2. Apple Developer Forums，2026-08，标题含 FB24297598：Control+Space 同时松键后输入源先切换、约 100–500 ms 后切回。报告明确称 Globe/Fn 不受影响，故不能直接套用到本次 Fn 症状。当前回读为用户报告及另一用户回复，未见 Apple 工程师确认。
   - https://developer.apple.com/forums/thread/841799
3. Apple 官方 AppKit 文档确认，光标旁语言标志属于系统文本光标 accessory；其位置和生命周期与 NSTextInputClient、插入光标和 first responder 集成有关。这说明调查原生输入上下文有依据，但不能仅由“标志消失”推断具体根因。
   - https://developer.apple.com/documentation/appkit/adopting-the-system-text-cursor-in-custom-text-views

**没有找到 Apple 官方确认与用户完整症状完全一致、且已给出修复版本的公开结论。**

## Chromium / 输入法上游核查

- Chromium 536066714：2026-07-18 报告，macOS Chrome 在刚打开或聚焦 ChatGPT 输入框后，用 Globe/Fn 切换输入源并立即键入会卡住数秒。Chrome 团队在 2026-07-29 的评论 11 中复现。调用栈涉及 TUICursorAccessoryAssertion、NSTextInputContext 和字符/光标矩形查询。公开记录仍为 New，未列出 Fixed By。其主要症状是短暂卡顿，尚不能等同于本次持续无法切换。
  - https://issues.chromium.org/issues/536066714
- Chromium 497072295 的后续修复 8663947：2026-11-12 合入 `Update TextInputManager::active_view_ when focused view changes`，处理 iframe / webview 重新获得焦点、DOM 输入元素没有改变时可能不再发送 TextInputState 更新的问题。属于相关机制，不能直接认定为本次根因。
  - https://issues.chromium.org/issues/497072295
  - https://chromium-review.googlesource.com/c/chromium/src/+/8663947
- 本次直接读取 Electron DEPS 与 Chromium 对应 tag 源码：45.5.0 / 156.0.8078.109、45.6.0 / 156.0.8078.114 均没有 `SyncActiveViewWithFocus`；46.0.0-alpha.15 / 160.0.8172.0 有该实现。小版本升级 45.6.0 不能宣称包含这项修复。
- Squirrel 1140：Tahoe 中其他进程调用 TISSelectInputSource 切走时，deactivateServer 不触发、候选框残留。它与程序化切换有关，但不是本次 Fn 中央切换器的完整匹配。相关 InputSourcePro PR105 已关闭但未合并，不能当成已交付修复。
  - https://github.com/rime/squirrel/issues/1140
  - https://github.com/runjuu/InputSourcePro/pull/105

## 本机隔离诊断

使用隔离 Vault / profile、本地合成网页与固定证书签名的临时原生探针，不接触真实 ChatGPT 会话。探针在 Electron 主进程读取 keyWindow.firstResponder、inputContext、currentInputContext；网页记录焦点、按键和组合事件。系统注入使用 CGEvent；源 ID 与实际 composition 分开检查。

- 日用 0.1.128 的普通独立 BrowserWindow：最终有效对照中原生输入上下文存在，系统按键提交“你好”，记录 8 个 composition 事件。
- 同一应用的内嵌 webview：可构造 `getFocusedWebContents` 指向访客、DOM 输入框已聚焦，但 root RenderWidgetHostViewCocoa 的 inputContext 为空的状态；同组系统按键没有产生访客组合事件。
- 对这个构造状态，DOM blur/refocus、原生 first responder 重置、host/guest WebContents 重新聚焦均未恢复。
- 临时 Electron 46.0.0-alpha.15 / Chromium 160.0.8172.0 包按固定证书、固定 preview identifier 签名并通过 deep/strict 校验。包含上述上游代码，但仍观察到该构造状态，因此**预览内核升级没有被证明有效，不部署日用**。

诊断边界：这个状态来自自动化焦点与系统注入组合，尚未证明等同于用户实体 Fn 故障。合成 Fn 不作为物理按键验收；早期合成 Fn 可能留下系统选择器，最终独立窗口正对照在取消系统弹层后重跑。测试有原生前台焦点丢失和临时预览启动错误，失败轮次不当作验收通过。不能把本机空 inputContext、上游缺陷单和用户故障直接串成已证实的因果链。

临时证据位于 **Mac** `/tmp/.agents/shale-macos-ime-20261202/`：`diagnose.mjs`、`probe.mm` / `keys.swift`，以及 `diagnosis-156-guest.json`、`diagnosis-156-toplevel.json`、`diagnosis-160-guest.json` 和相应日志。临时预览运行时和下载包已清理。所有本次测试进程已退出。

## 继续工作需要的现场证据

1. 用户确认：故障是否几秒后自行恢复，还是必须切到 Markdown / 其他输入框后才恢复。这区分 Chromium 536066714 的短暂卡顿与持续的输入上下文失联。
2. 在真实故障发生时，同时记录输入源变化、实际网页组合事件、原生前台/键盘焦点、切换器位置；必要时采样主线程，判断是否命中已公开的光标矩形查询等待栈。记录事件类型和时序，不收集用户输入内容。
3. 用同一输入法/按键在 Shale、Chrome 和系统原生文本框对照。实体 Fn 与实际中文组合成功才可关闭问题；不能只验收源 ID。

本次交付仅为调查记录，无运行代码修复、无新版本、无修复完成声明。
