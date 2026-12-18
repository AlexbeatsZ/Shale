# 学习对话引用、项目技能与中断恢复

Mac arm64 0.2.43。使用隔离笔记库和本地模拟模型，不消耗订阅额度。示例为回答在公式中间停止后重载页面。

![未完成的回答下可继续写、重试或复制内容](agent-resume-20261218.png)

## 引用与恢复

- tests/desktop-agent-references.mjs 验证已保存页面编号、外部笔记链接、同名定义前后不同的引用、标签跳转、表格、HTML、SVG、Python 代码及 Callout。流式 HTML 无可执行 iframe，历史对话与外部笔记原文不变。保存后的最终名称出现在下一轮历史中。
- 模拟服务追加 100 个公式及各自链接，每次 5 个，间隔约 95 毫秒。此轮渲染线程的 PerformanceObserver 未记录到 50 毫秒以上长任务。仅代表该机器与该样本，不保证任意正文长度、渲染复杂度和硬件下的延迟。
- 从半截公式停止，重载页面后继续写。请求包含原问题和已有片段，未附加 Shale 工具。完整公式与链接一致变为 eq-energy-5，问题和回答各保存一次。已保存消息重新回答后旧内容不变，最新回答可另起一轮继续。再次中断后从头重试只发送原问题。模型实际接续质量取决于服务与上下文。
- tests/desktop-agent-reading.mjs、desktop-agent-page.mjs、desktop-agent-switch.mjs 通过，覆盖既有只读嵌入、复制、切页、对话恢复与技能选择。桌面、服务端、前端类型检查和生产构建通过，172 个单元测试文件共 1145 项通过。项目策略单元验证自动候选双向覆盖、菜单、选择输入、手动调用、总开关和无描述技能。
- STEM 学习目录保留原有公式与绘图偏好，System.md 加入交叉引用规则，确认实际加载。补写 Tasks/Continuation.md 与 Tasks/Retry.md 缺失模板及 README 示例。未添加示例技能或修改项目的实际启用策略。

## 更新及边界

- desktop-webviewer.mjs 后台通过。desktop-webviewer-lifecycle.mjs 第 124 行快速连按分组快捷键在新版超时，独立复测仍可复现，旧版 0.2.42 同样复现。仅在内存中给 guestKey 加入 180 毫秒按键间隔后，0.2.43 全流程通过。未修改原测试或网页行为，快速切页问题仍开放。
- Mac 日用从 0.2.42 正常退出后原位替换，使用 Local Development Code Signing，固定 io.github.alexbeatsz.shale，确认 certificate leaf 与 deep strict 通过。未公证。新版子进程 healthz 为 200。桌面配置、设置、工作区及加密恢复文件与更新前逐字节一致，保留 6 个标签。用户真实对话没有重新发送。Windows、Android 未更新或验收。
