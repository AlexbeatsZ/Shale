# 展示公式压成单行验收（2026-12-01）

- 用户原始三行源码及逐字符目标保存在 `tests/fixtures/split-display-matrix.json`。在 0.1.122 的格式化入口先复现失败，输出仍有三行。
- 修复后 850 项单元、Web/桌面/服务端类型及 Web 生产构建通过。41 项相关 Chromium 测试通过，包含相邻 Callout/表格改动、真实剪贴板粘贴、原样落盘、单次撤销与两个 MathJax 矩阵行。
- Mac arm64 和 Windows x64 正式包以实际命令面板格式化、粘贴和手动保存，回读源文等于期望，且矩阵仍渲染两行。验证公式规则默认开启、旧格式化开关的优先级、引用/列表、块 ID、TeX 注释、代码及 CRLF。
- Mac 构建通过固定证书签名、identifier 和 deep/strict 校验。
