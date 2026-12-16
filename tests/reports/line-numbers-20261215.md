# Shale 0.2.21 行号与 Vim 计数

2026-12-15，PRD 1.129。0.2.20 为未发版的过渡包，标题控件顺序由本版修正。

- Mac 与 OMEN 正式包使用隔离笔记库，从设置切换绝对、相对，重启后再次读取相对模式。鼠标悬停和点击验证标题控件。五行数字右侧到正文起点均为 42 CSS px，包含 36 px 的标题控件位置。行号与正文垂直中心偏差 Mac 至多 1 px、Windows 至多 2 px。两张截图仅含自建示例。
- 按相同的闭合范围对照本机 Vim，折叠第 3–5 行时第一行按 7j 到第 10 行。旧适配器用屏幕行估算隐藏行数，混入折行会跳到第 8 行。修正后混合折行、嵌套折叠、交互表格、公式源码、空行、7gj、7gk 和 :normal 7k 的浏览器键盘用例通过。未把 :7k 映射为移动。
- 1006 单元、66 浏览器、Web 与服务构建、桌面类型通过。Mac 固定 identifier、Local Development Code Signing、certificate leaf、deep/strict 通过。Windows NSIS 沿用无代码签名构建。Android code 150 arm64 非调试 APK、lintVitalRelease 和生产证书 v3 验证通过。
- Mac 原位更新，替换前后 5 份文件保持，保留日用绝对行号。服务 805 ms 就绪，健康 200。读取已存密钥等待约 69 秒，随后隧道自动连接，控制面成功。OMEN、ROG 分别核对 6、2 份文件，隔离健康 200，日用未启动。
- K70 与 Pad 6 Pro 均使用原签名原位更新，UID、首次安装时间、设置及工作区保持。休眠时就绪文件进程匹配，HTTP 超时，未代验触屏。

![Mac 行号与标题](line-numbers-20261215.png)

![Windows 行号与标题](line-numbers-win-20261215.png)
