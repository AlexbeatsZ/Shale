# 场景操作与分屏摘抄

2026-12-18，Shale 0.2.47，Mac arm64。

![链接、分屏、有选区场景下的菜单设置](scene-actions-20261218.png)

## 签名包验收

- tests/desktop-scene-actions.mjs 在学习对话中鼠标拖选「第一段文字」，用 Command + Option + J 和右键菜单连续插入到「甲乙丙」中间。目标的反向选区保留文字，主光标从 1 移到 6、11，来源仍选中相同文字。没有调用剪贴板写入，目标一次撤销只撤回最后一次插入。原对话文件未改。
- 同一测试在内置网页中通过访客按键和原生菜单连续摘抄，网页选区保留。初测发现网页已有焦点时工作区仍可能短暂记录上一栏，改为核对实际焦点、访客和目标身份。测试用本地 HTTP 页面，菜单弹出由隔离进程拦截，实际执行菜单回调。未登录外部 AI 服务。
- 从右侧可编辑笔记向左摘抄，来源反向选区和焦点保持。菜单打开后移动目标光标，旧操作拒绝写入。无选区、目标为学习对话时均不提供摘抄。中键关闭标签通过。
- 公式、Callout 悬停复制通过。分屏链接无选区时隐藏侧栏操作、上移复制链接，实际菜单同步变化。有选区时保留原菜单，从菜单页进入快捷键页录入 F6，指向链接按 F6 仅在有选区时复制。F6、F7、F8 只在隔离库测试。图片、复杂导入规则、同文件双栏摘抄和移动端触摸未逐项实测。
- desktop-link-hotkeys、desktop-hotkeys、desktop-agent-reading 和 desktop-split-focus 均通过。包含中央后台追加、侧栏绑定、原生撤销、消息只读与 18 组分屏焦点。desktop-webviewer 和 desktop-webviewer-lifecycle 通过，覆盖脚本导入、自动更新、原生编辑和访客生命周期。Mac 后台模式未代验前台系统焦点和全屏。
- Web、服务端和桌面类型及生产构建通过。174 个文件共 1165 项单元通过。Mac 固定证书 Local Development Code Signing、标识 io.github.alexbeatsz.shale、certificate leaf 与深度严格校验通过，未公证。
- Mac 日用从 0.2.46 正常退出，原位更新到 0.2.47。新进程 healthz HTTP 200，六标签，desktop-config、settings、uistate 和热键文件逐字节一致，未创建日用菜单规则。仅交付 Mac arm64 预览。
