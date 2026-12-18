# 链接快捷操作与后台标签

2026-12-18，Shale 0.2.46，Mac arm64。实包验收使用本地隔离工作区。

![设置中的链接操作与双平台默认键](link-hotkeys-20261218.png)

## 实包

- tests/desktop-link-hotkeys.mjs 在 A、C 分屏中依次 Command 点击同笔记标题、中键点击 B 的 Markdown 链接。中央标签顺序为 A、C、A、B。原编辑器仍有焦点，没有发生跳转或显示侧栏文档，C 继续可见。指针移到链接上按测试库分屏专用的 F8，再追加一个 A。
- 新侧栏动作初始未分配。在设置中实际录入 Option 加左键，点击后侧栏显示 B。切到第三个标签，首次定位到 End。切回原分屏没有带走原页位置，Shift 点击另一笔记在第二栏打开，原笔记文件未改。F8 和 Option 加左键仅用于测试。
- tests/desktop-hotkeys.mjs、desktop-webviewer.mjs、desktop-webviewer-lifecycle.mjs 均通过。网页用后台模式，未代验系统前台焦点和全屏。
- 前端、服务端和桌面类型检查、生产构建通过。172 个测试文件共 1161 项单元通过。
- Mac 使用 Local Development Code Signing，固定 io.github.alexbeatsz.shale，certificate leaf 与深度严格校验通过，未公证。日用从 0.2.45 正常退出并原位更新。新进程健康检查 HTTP 200，六个标签，所核对的配置、工作区、快捷键及恢复文件共五份逐字节一致，外部 MCP 已重新连接。其他平台未安装或实机验收。

## 浏览器复验与发布

Chrome 的 hotkey-platforms 和 navigation 中三项链接用例分批通过，覆盖双平台绑定、点击顺序和同笔记定位、分屏优先与移出、侧栏绑定及身份复用。当前环境加载测试页耗时较长，整项超时设为 220 秒。导航夹具中两个编辑器原先重叠，按两列排布后实际悬停，无强制点击。侧栏先核对 1 个中央标签与 1 个侧栏标签，再校验正文。

GitHub 预发布 agent-preview-v0.2.46（487819503），Mac arm64 ZIP 已上传，标签对应实包源码。未更改稳定版。
