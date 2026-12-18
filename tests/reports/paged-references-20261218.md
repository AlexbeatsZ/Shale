# 分页原文引用 · macOS arm64 0.2.58

2026-12-18，PRD 1.171。

- 阅读工具栏及页上右键「引用页面」进入选页。复制整页、拖动后复制区域，或选择独立 PDF 位图复制图片引用。在笔记粘贴，点击画面打开原页。
- 三端类型检查、生产构建、177 个测试文件共 1188 项单元通过。覆盖提示词注入、只读权限、参数校验、流式及保存时片段放行、外部链接和不受支持嵌入拦截。
- Chrome arm64 运行 agent-visual、image-properties、presentation、pdf-toolbar、pdf-virtual-zoom 共 48 项通过。验证嵌入图片与内联位图的实际像素、PDF 区域、PPTX 反向拖选、复制文本、笔记回跳、Wiki 与两种 Markdown 图片、三种 PDF 引用实时预览和阅读模式。跨标签回归按实际恢复的第 5 页断言反色。
- 固定签名与标识通过 certificate leaf 及 deep/strict 核验。隔离仓库 desktop-paged-references 通过，使用保存的回答验证公式、PDF 位图、区域和打开对应页，目录中无新增图片，回读会话原文不变。目视复核选择器及回答截图。桌面演示文稿回归改为检查实际保存设置并等待面板关闭，PDF、PPT、PPTX 搜索、缩放、缩略图、反色和原件不变通过。desktop-webviewer 及 desktop-webviewer-lifecycle 后台通过，未测前台物理焦点和全屏。
- 本机从 0.2.57 正常退出原位更新。启动后 /healthz HTTP 200，用户设置、桌面配置与工作区 JSON 比较一致，9 个标签保持。
- 无外部推理请求。模型实际遵循频率未测。没有部署 Windows 或 Android。重排原件后页码、坐标和位图序号可能变化。
