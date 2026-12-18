# 学习工具实包验收

2026-12-17，PRD 1.142，Mac arm64 0.2.35 预览。隔离笔记库、模拟模型和临时 MCP 服务。联网验证只使用公开检索词和 Electron 文档，未将日用笔记提交给模型。

![分屏中的计划与用户选择](agent-visual-20261217.png)

## 结果

- 166 个测试文件，1088 项单元测试通过。桌面、服务端与 Web 类型检查、生产构建通过。新增测试覆盖工具发现、主窗口提问归属与取消、分档授权、终端交互、补丁回滚、技能目录、视觉内容与网页访问。
- tests/browser/agent-visual.spec.ts 验证 PDF.js 文字搜索、纯图页无文字和红色色块。tests/desktop-agent-page.mjs 在签名包及安装路径隔离运行，选择「原图和扫描页」后检查真实请求，原图为 PNG、PDF 第 2 页为 JPEG，解码指定像素为红色。页码、用户选择均正确，图片数据不在文本和保存的 Markdown 中。验证到模型输入，未以真实付费模型识别图像。
- 同一脚本验证对话输入、自动和手动技能、项目和记忆、草稿恢复、零缓存和无报告、长上下文、未打开笔记、图形成品。完全访问下先发现扩展，再应用补丁、执行命令、取 MCP 统计结果、发布 CSV，测试替身禁止弹出确认。
- 隔离 Electron 验证 Bing 中英文查询、打开、查找与跟随链接。最终包在 SHALE_AGENT_WEB=1 时实际检索 Electron、打开公开文档，验证回答中有可点击的来源链接。网页不执行脚本，服务限制、验证码和动态内容会影响结果。
- codex-plus 合成订阅池测试 shale_stateless 及独立 CLI 合成账号通过。当前运行服务支持图片，未宣告 functionTools，继续用当轮文本协议。磁盘入口已升级到 0.3.37，未重启在用的服务。未验证真实账号推理、续期或额度。
- 签名为 Local Development Code Signing，io.github.alexbeatsz.shale，certificate leaf 与 deep strict 验证通过。Mac 已原位安装，healthz 为 200，9 个标签、活动页、分屏和设置保持，原生同步空闲且待收发与冲突均为零，MCP 控制面已连通。未公证，其他平台未打包。
- desktop-webviewer.mjs 后台通过。独立 desktop-webviewer-lifecycle.mjs 在首个候选包通过，最终包两次及安装路径后台均在第 124 行切换网页标签超时。0.2.33 和 0.2.34 已有相同现象，本次未改动该快捷键。
