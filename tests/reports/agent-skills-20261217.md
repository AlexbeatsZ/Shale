# Shale 学习技能验收

2026-12-17，Mac arm64，0.2.28，PRD 1.136。

- npm run typecheck、npm --workspace desktop run typecheck、npm run build、npm run test:unit 通过。156 份测试文件共 1026 项。验证手动、自动、仅手动、仅自动、停用、错误配置、未知 ID、空结果与上下文上限。
- 桌面签名固定为 Local Development Code Signing 和 io.github.alexbeatsz.shale。指定要求包含 certificate leaf。deep strict 验证通过。
- desktop-agent-page.mjs 在打包应用中新建技能并使用 @ 菜单。检查分屏截图、自动选择请求的输入与主回答的实际系统消息。仅自动候选简介和当前问题用于选择。跨账号手动指定技能时未额外选择，关闭自动选择后只使用基础学习提示词。压缩未带技能正文，切换技能不破坏摘要缓存，原始历史保留。
- desktop-agent-plus.mjs 通过 codex-plus 合成账号的订阅池和外部 API 切换测试。desktop-agent-codex.mjs 本机 CLI 通过合成登录和回环后端验证。未发送真实问题或评估在线选择质量。Skill 仅提供文本指令。
