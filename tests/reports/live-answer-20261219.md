# 流式写入与回答引用验收

2026-12-19，Mac arm64，Shale 0.2.69，PRD 1.183。生产构建、三端类型检查、1227 项单元测试通过。首轮 IPC 测试仍指定旧接口，改为验证迁移接口权限后全量通过。系统 Chrome 默认启动的两项渲染测试超时，指定 arm64 后消息标题、内容引用和学术引用共 29 项通过。

## 签名实包

使用 Local Development Code Signing，应用标识 io.github.alexbeatsz.shale。已检查 certificate leaf 和 deep strict 签名。未做 Apple 公证。使用隔离配置和模拟模型，无真实订阅请求。

- desktop-agent-page 在回答未结束时把 Mermaid 和 SVG 的显式引用插进另一分屏的笔记，两张图均出现。停止后嵌入保留，重开原对话仍能读图和上轮用量。首轮测试发现中断消息导致用量匹配失败，改为按最近完成的消息读取后通过。
- desktop-agent-references 在生成中检查源文件及 SVG 显式和隐式剪贴板，追加 100 条公式，重名重绑、后续链接、停止、重载、跨半条公式续写、同一回答身份、重试保留原文与摘录通过。核心测试补充图后补名、重名和不安全片段隔离。
- desktop-agent-stream-end 覆盖长回答、命令过程、流末尾与未完整结束，从原文件恢复且无新恢复文件。desktop-agent-reading、desktop-agent-outline 通过。
- desktop-agent-message-headers 深色实包切换对话、阅读和源码，目视检查源码中名称、参数和 ID 同正文，无彩色背景和侧线，公式高亮不受影响。阅读标题和原文件保持。
- desktop-quit-recovery、desktop-webviewer、desktop-webviewer-lifecycle 后台通过。未覆盖实体焦点、全屏、强制断电、跨设备同时写入和真实旧片段导入。仅交付 Mac arm64。

## 原位更新

Mac 从 0.2.68 正常退出后换入发布包。启动 healthz 200，签名和运行版本通过。退出前、退出后与启动后的 11 个标签、活动页、分屏、侧栏、视图、设置和桌面配置均一致。旧恢复目录内的一份文件在本机学习目录未找到匹配问题，保持原样。
