# 整合用户脚本双复制验收 — 2026-12-03

用户要求展示公式提供两个复制按钮，分别带外层定界符及纯源码；其他浏览器可安装同一整合版，Shale 只保留整合版。

## 实现与发布

- 独立仓库 `AlexbeatsZ/chatgpt-advanced-latex-renderer` 的 `v0.3.9`（运行源码 `3422dfb`）已公开，七项资产均 uploaded，非草稿、非预发布。
- 展示公式右上角并排显示复制图标和 `</>` 图标，提示分别为“复制公式（带定界符）”和“复制纯 TeX 源码”。前者输出 `\[...\]`，后者仅内部 TeX。原生 KaTeX、增强 MathJax 和流式更新共用实现；行内无按钮。Alt+单击、正文和选区复制继续带定界符。
- 沿用同一整合脚本的公式渲染、回复/选区 Markdown、表格和图表导出功能，身份及固定更新 URL 不变，无新增权限。
- Release 工作流 `47144265453` 成功：273 项单元、20 项扩展 e2e、12 项油猴 e2e、类型、扩展构建及双范围同源码产物均通过。Mac 初轮本地 e2e 有一处旧按钮名称未更新，已修正；最终发布工作流为 12/12。
- ChatGPT 范围固定安装地址：`https://github.com/AlexbeatsZ/chatgpt-advanced-latex-renderer/releases/latest/download/chatgpt-advanced-latex-renderer.chatgpt.user.js`。实际下载为 0.3.9，与本机验收产物 `cmp` 相同。

## Shale 实包

- 使用已安装 Mac Shale 的正式可执行文件、隔离 profile 和显式外部脚本，未把脚本打包到 Shale。
- `tests/desktop-userscript-formula.mjs` 验证同一 aligned/mhchem 展示公式两个按钮的真实系统剪贴板内容：带定界符输出完整 `\[...\]`，纯源码无外层标识；Alt+单击继续带定界符。
- 页面 `navigator.clipboard.writeText` 确实返回 `NotAllowedError` 时，两个按钮均经原生 copy 回退成功；无残留 textarea。段落 + 表格 + 段落的回复复制保持 Markdown 边界。
- Markdown 宿主没有 `alr-math`、运行时标记或 GM API，隔离保持。隔离 profile 已由测试清理。

## Mac 日用安装

- 从 Shale 设置页使用原 metadata 更新器将 Renderer 0.3.8 更新至 0.3.9，启用及自动更新均保持开启，全局检查仍为 24 小时。
- 按用户要求卸载已停用的独立 Copy Fix 3.5.0-local；卸载前其 GM 值为空。持久脚本列表现只有 Renderer 一项。
- 回读原 ID `userscript-84cde1a9`、两条 ChatGPT matches、既有 9 grants（含原已批准的 unsafeWindow）及 5 项 GM 字形缓存值仍在。
- 关闭设置并刷新当前空输入框的 ChatGPT 网页，在真实“讲解电化学动力学”对话中观察到公式右上角两个不重叠图标。没有改动笔记内容。
- 本轮更新对象是外部用户脚本，未发布 Shale 二进制；其他浏览器安装由用户自行执行，未声称其安装验收完成。
