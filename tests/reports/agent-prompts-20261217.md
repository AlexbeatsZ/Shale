# 学习目录和可编辑提示词验收

2026-12-17，PRD 1.135，Mac arm64 桌面 0.2.27。

- npm run typecheck、npm --workspace desktop run typecheck、npm run build 通过。npm run test:unit 通过 156 个测试文件的 1025 项测试，覆盖超限、空内容、跨库、符号链接、重读和摘要失效。
- Chrome 实测 file-defaults.spec.ts 五项通过。检查保存、重开、重载、数字和空格目录、重名避让、显式文件夹、普通笔记与附件位置。查看了默认位置截图。
- 固定本地证书签名，主应用 identifier 为 io.github.alexbeatsz.shale，指定要求含 certificate leaf，安装前后 deep strict 均通过。未做 Apple 公证。
- desktop-agent-page.mjs 实包连接回环服务，断言实际请求使用两版学习指令、压缩预算替换，52 条原文保持，摘要缓存复用，选区、图钉、切号、公式、停止与重启恢复通过。目录创建自动展开文件树，窄分屏测试显式收起左栏后点击图钉。
- desktop-agent-codex.mjs 通过本机 CLI 合成认证。desktop-agent-plus.mjs 与 codex-plus 的 shale_stateless 测试联调通过，合成账号两次订阅回答再切外部 API，验证上游历史长度和页面绑定。另以已安装包和临时空 Vault 连接实际本机服务，识别自动调度和六个订阅模型，未发送问题。
- 桌面 WebViewer 后台回归通过。生命周期分组快捷键首次超时，单独重跑通过。旧 host-lifecycle 脚本硬编码了 0.1.67，临时指定本次实包与版本后通过启动、关窗、恢复和正常退出。未测物理输入焦点与全屏。
- Mac 日用正常退出后原位更新，重启健康检查成功，工作区保持，重建索引可解析目标，文件同步无积压和冲突，MCP 重新连接。未部署 Windows 和 Android。
