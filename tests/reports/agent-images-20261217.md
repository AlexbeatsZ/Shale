# Agent Page 图片验收

2026-12-17，Mac arm64，Shale 0.2.29，codex-plus 0.3.36。

- desktop、server、web 类型检查，1029 项单元和 5 项 file-defaults 浏览器回归通过。覆盖普通笔记粘贴、附件目录、图片格式和路径校验、字节预算、图片修改后重建摘要、两种 API 消息结构。
- 构建 App、ZIP、DMG。固定标识及 certificate leaf 验证、严格深度验签通过，未公证。
- 签名应用与 Rust Broker 测试服务联调。desktop-agent-plus.mjs 在临时笔记库用模拟剪贴板事件粘贴 PNG，验证选区替换、附件字节、显式引用、实际渲染和 Markdown 不含图像数据。第二轮移除新引用并保留代码中的示例，第三轮切换外部服务。上游逐次断言首轮图片内容，第二轮保持纯文字。
- desktop-agent-page、desktop-webviewer 与 desktop-webviewer-lifecycle 通过。手动技能、自动选择、历史压缩、图钉与切换服务无回归。
- 未使用真人账户调用模型，未验证生产上游识图质量、物理剪贴板或其他平台。
