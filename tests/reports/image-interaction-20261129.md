# 图片交互专项（PRD 1.84，2026-11-29）

## 范围与结果

当前批次完成异步附件粘贴选区修复；自由缩放尚未实施。未改变版本号、Release、安装、真实 Vault 或代理。

## 根因与实现

`captureAttachmentInsertion.insert` 原来只有 `changes`，CodeMirror 默认把空选区映射到插入前，非空选区不会自动收起。补充两个断言后，修改前分别得到 `head=6`（应 19）和 `empty=false`（应 true），复现原始反馈。

上传时已捕获来源会话和 source range；现同时捕获选区，并通过会话变更映射。只有当前选区仍是该映射选区时，使用同一文档事务显式定位整批插入末尾。用户上传期间的新选择不被抢回；不主动焦点，只有当前聚焦视图请求跟随滚动。闭合视图/来源切换、写锁与冲突闸门保持。

上传原生 API 仍为 `api.upload` → POST `/api/files/upload`，不需要服务端或文件格式变化。实际上传和附件保存测试使用模拟 HTTP，不代表生产设备上传已验收。

## 已执行

- `npm run build:core` 通过。
- `npx vitest run web/src/lib/attachmentInsertion.test.ts web/src/lib/contentClipboard.test.ts`：33/33，通过。覆盖后续点击+输入映射、捕获选区替换、多图、并发逆序完成、失败附件保留、投影偏移、关闭视图、锁/只读和原始 BOM/CRLF。
- `RENDER_TEST_SKIP_CORE_BUILD=1 RENDER_TEST_BROWSER=/tmp/.agents/shale-editor-20261129/images/chrome-arm64 RENDER_TEST_PORT=5185 ... npx playwright test tests/browser/image-paste.spec.ts tests/browser/content-clipboard.spec.ts --project=render`：7/7，通过。
- 浏览器通过真实 MarkdownView ClipboardEvent → `insertImageFiles` → upload API 路径，实际键入 `X` 验证落点；多图替换一个历史步骤、undo/redo、session.save、重新加载并打开读取保存结果。
- `npm --workspace web run typecheck`：通过。
- 初次 universal Chrome 在 harness 初始化前超时；用仓库已有经验的 arm64 包装后正常。新增测试最初误用生产 `.main-pane` 包装定位，改为 harness 的 `.workspace` 后完整通过。应用逻辑没有为两类测试初始化问题作修改。

## 未完成与跨方向接口

- 拖动当前只有左右拉手，40px 最小值和正文宽度上限，有 `#height` 时不缩放高度。待用户确认宽高比/Shift 与自动 `#full` 后才实施相应交互。
- 图片模型、尺寸重写、标题和编号接口本批次均未改变；编号方向可以沿用 `ImageEmbed`、`rewriteImageAttribute`。
- 自由拖动、尺寸写回、wiki/Markdown/reference 图片、callout/表格/连续章节的尺寸往返仍待下一批。
- 原生实包、触摸设备、真实剪贴板位图、真实服务端字节写入本批次未验收。过期的 `tests/desktop-image-properties.mjs` 由总协调接手，最终统一实包回归/发布。

浏览器 trace 位于本机 `/tmp/.agents/shale-editor-20261129/images/paste-browser-arm64/`；无真实笔记副本。
