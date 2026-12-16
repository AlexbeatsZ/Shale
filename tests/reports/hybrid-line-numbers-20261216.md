# Shale 0.2.22 混合行号

2026-12-16，PRD 1.130。

- 共 1006 项单元和 66 项浏览器测试通过。折叠第 3 至 5 行后，从首行按 7j 到第 10 行，当前行显示 10，上方首行显示 −7。7k 返回第 1 行。另覆盖表格、Callout、折行、增删行和视图切换。
- Mac arm64 正式包在隔离库从绝对切换到混合，重启后仍显示 −2、−1、3、+1、+2。五行到正文左边缘的间距均为 42 CSS px，折叠可点击。固定证书、identifier、certificate leaf 和 deep/strict 通过。日用更新前后 5 份文件保持一致，保留绝对行号，服务 HTTP 200，MCP 自动连通。
- Windows x64 NSIS 沿用无代码签名构建。OMEN 和 ROG 分别保留 6 和 2 份配置文件，隔离启动 HTTP 200，日用保持关闭。OMEN 验证切换、重启、折叠操作和行号对齐，最大垂直误差 2 CSS px。
- Android code 151，非调试 arm64 APK 通过 lintVitalRelease 和原生产签名 v3 验证。K70 和 Pad 6 Pro 原位升级，应用身份、首次安装时间、设置和工作区不变。两台休眠设备的就绪文件均与当前进程匹配。K70 曾返回 HTTP 200，复查时两台均超时，未验证触屏。
- 桌面 v0.2.22 为 Latest，共七项资产。Android 独立预发布含一个 APK。两标签与发布源码一致，公开更新清单与构建文件逐字节一致。

![Mac 正式包中的混合行号](hybrid-line-numbers-20261216.png)

![Windows 正式包中的混合行号](hybrid-line-numbers-win-20261216.png)
