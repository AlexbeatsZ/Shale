# 阅读视图消息标题与引用 · 2026-12-19

Mac arm64 0.2.67，PRD 1.181。

- Web、Server、Desktop 类型检查，生产构建和 1211 项单元通过。agent-message-headers、content-references 和 academic-references 共 29 项浏览器测试通过。首轮发现代码框割裂回答，调整 BlockWrapper 提供顺序后验证每条消息只有一个框，嵌套代码与公式均在框内。
- Mac 使用 Local Development Code Signing，io.github.alexbeatsz.shale，designated requirement 含 certificate leaf，deep strict 校验通过。未做 Apple 公证。
- desktop-agent-message-headers 使用隔离示例库，分别以浅色和深色从对话切换到阅读、源码并回到对话。检查两轮标题、参数、同文件引用、标题与正文字体及字号相同、标题字重 600、色点与文字同色、背景透明、440px 窗口无标题横向溢出。源文件逐字节保持。未请求真实模型。
- desktop-agent-reading 覆盖原有对话中的公式、代码、图表、表格、Callout、剪贴板和跨文件跳转。旧测试把 Mermaid、SVG 仍断言为 code，按既有命名空间校正后通过。后台 desktop-webviewer 与 desktop-webviewer-lifecycle 通过，未覆盖实体焦点和全屏。Windows 和 Android 未验收。
- 首次指定主题时隔离配置未提供 Vault 路径，启动未完成。补充测试库路径后两种主题分别通过。Mac 从 0.2.66 原位升级至 0.2.67，签名验证通过，healthz 200。10 个中央标签、活动文件、分屏路径、左右栏显隐、右侧标签、视图模式、设置和桌面配置在退出及重启前后保持。
