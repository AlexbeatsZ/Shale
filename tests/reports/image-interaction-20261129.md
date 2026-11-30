# 图片交互专项（PRD 1.84，2026-11-29）

## 范围与结果

第一批完成异步附件粘贴选区修复；第二批完成默认等比/Shift自由尺寸框与超正文原子回写。第三批依用户答案完成未显式fit时Shift像素拉伸及fill回写。未改变版本号、Release、安装、真实 Vault 或代理。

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

## 第一批完成时的边界（后续结果见第二批）

- 拖动当前只有左右拉手，40px 最小值和正文宽度上限，有 `#height` 时不缩放高度。待用户确认宽高比/Shift 与自动 `#full` 后才实施相应交互。
- 图片模型、尺寸重写、标题和编号接口本批次均未改变；编号方向可以沿用 `ImageEmbed`、`rewriteImageAttribute`。
- 自由拖动、尺寸写回、wiki/Markdown/reference 图片、callout/表格/连续章节的尺寸往返仍待下一批。
- 原生实包、触摸设备、真实剪贴板位图、真实服务端字节写入本批次未验收。过期的 `tests/desktop-image-properties.mjs` 由总协调接手，最终统一实包回归/发布。

浏览器 trace 位于本机 `/tmp/.agents/shale-editor-20261129/images/paste-browser-arm64/`；无真实笔记副本。

## 第二批：实际拖动与尺寸回写（PRD 1.85）

实现移除40px及正文硬上限，保留左右拉手并加入四角。Pointer Events 默认保持拖动开始时的显示矩形比例，Shift可独立改宽高；实际scale与父缩放参与位移换算。松开以一个SourceChange/文档事务回写width/height及需要的full，scale/未知参数/显式fit保留。只预览不保存每一帧，点击不拖动不生成更改。Escape/触控cancel/窗口blur/卸载取消，旧文档快照不覆盖新源。

原生GFM表格、配置生成表格都通过验证后的原文范围委托父编辑器。父/子sourcePath、sourceRange与当前字节一致才允许，真实只读父编辑器没有拉手。配置脚本的临时生成文本不获得写能力。引用式Markdown图片现在也走ImageWidget，回写仅改实例alt，不改共享链接定义或其他实例。

核心增加 `rewriteImageAttributes`，单属性入口委托它；未修改caption/编号/别名决策。参考Tiptap ResizableNodeView的预览/提交和事件清理设计（MIT），没有复制代码或引入新依赖。

### 本批最终验证

- `npm run build:core`：通过。
- `npx vitest run packages/markdown-core/src/images.test.ts web/src/lib/attachmentInsertion.test.ts web/src/lib/contentClipboard.test.ts`：45/45（11图片core、10附件、24剪贴板），通过。
- `npm --workspace web run typecheck`：通过。
- 图片属性完整浏览器 + 粘贴：23/23，通过（10既有属性、10新增缩放/历史/触控/连续文档、3粘贴）。
- Wiki/Markdown/reference：实际mouse拖动，参数从120×80/scale1.5写160×107，物理宽增加60px；保留dark/未知属性/标题和共享destination。save→undo→真实快捷键redo→重建视图读取确认。引用式图片定义仍逐字不变。
- Shift：实际拖动到170×140，显式cover保留且实际像素填满（截图已查看，红色区域触及图像上下边界）；后续拖过正文，断言实际显示宽度大于正文，不仅查full字符串。重开后实际宽仍大于正文。
- 嵌套callout/原生GFM表格：各自尺寸回写，表格转义与两列正文保留，父会话undo恢复表格尺寸。
- 配置exTable：两个相同图片单元格只修改第二个，history由父文档持有；读模式无新写入口。
- CDP真实触控事件：小屏拖动默认等比，自动full；touchCancel恢复预览与源码。不是合成MouseEvent冒充触控，但仍不代表Android真机验收。
- 连续文档：真实VirtualDocumentView/DocumentRegistry，只有Chapter-1.md产生保存请求；导航末章确认首章卸载，返回并重载页面后回读180×120。夹具初期误从query读取PUT路径，导致会话已更新但测试保存Map未更新；修正为真实API的JSON body后通过，应用保存逻辑未因夹具问题改动。
- 长图注：实际角落保持位于图片边界，与图注换行高度分离；只读图片不生成缩放拉手。

命令：`RENDER_TEST_SKIP_CORE_BUILD=1 RENDER_TEST_BROWSER=/tmp/.agents/shale-editor-20261129/images/chrome-arm64 RENDER_TEST_PORT=5185 RENDER_TEST_OUTPUT_DIR=/tmp/.agents/shale-editor-20261129/images/resize-final npx playwright test tests/browser/image-properties.spec.ts tests/browser/image-paste.spec.ts --project=render --max-failures=2`。

### 第二批当时的边界（Shift补问已在第三批闭合）

- 第二批保留默认contain和显式cover/contain，当时只验收自由尺寸框；用户随后明确选择无显式fit时直接拉伸，第三批已按此补齐。显式contain/cover继续保持原语义。
- 没有构建实包、更新日用软件、改真实笔记或设备配置。原生生产CSP/物理键鼠/Android触控真机、跨设备同步与正式包保存重开由总协调统一整合验收。
- 最终浏览器证据在Mac `/tmp/.agents/shale-editor-20261129/images/resize-final/`，含Shift cover实际像素截图；无真实Vault副本。

## 第三批：用户批准的 Shift 像素拉伸与 fill

用户明确选择“未指定显示方式时，Shift直接拉伸图片本身”，显式contain/cover保留。正式fit增加fill；只有无显式fit且Shift实际改变比例时预览fill，与width/height/full在同一事务回写。默认/按比例Shift轨迹不添加fill，取消恢复原contain和源文。菜单增加“拉伸填满”，复用属性模型。保持引用方向09b1fda的actual H1/figure ID/caption模型，不修改编号和别名实现。

验证：

- `npm run build:core`、Web类型：通过。
- images core受影响的属性/多参数/引用式/fill范围：9通过，3编号/别名用例未选中。
- 首次完整images core：9通过、3失败。这3条仍断言旧“只含图的H1章序”、中文图号/空别名文件名、无H1为1-x，与09b1fda的新编号模型不一致，已明确交引用B/C更新；本批未把失败藏为全套通过，也未回退编号/caption行为。
- 浏览器：12/12，通过。3种语法实际Shift拖动、scale保留、预览源码不提前写入、像素填满、尺寸与fit一次Undo/Redo、save回读及重建视图持久化；显式contain/cover均保留；等比例Shift和Escape取消不生成fill；菜单fill写回；既有默认等比三语法与超正文回归通过。
- 像素夹具240×160，左侧24px蓝条、右半红色。拖成170×140/scale1.5，在实际截图(7.5%,8%)与(90%,8%)分别读到纯蓝/纯红：contain会在顶部留白，cover会裁掉该位置蓝边，因此同时排除仅外框增大与裁切冒充拉伸。截图已人工查看。

命令：`npx vitest run packages/markdown-core/src/images.test.ts -t 'English image|invalid existing|edits only|patches Markdown|parses table|keeps escaped|rewrites a resize|resizes reference|supports explicit fill'`；浏览器沿用arm64包装/5185，`npx playwright test tests/browser/image-properties.spec.ts --project=render --grep 'Shift|drag resize|explicit dimensions|fit menu' --max-failures=1`。

证据：Mac `/tmp/.agents/shale-editor-20261129/images/fill-followup/`，三种语法各有shift-fill-pixels.png。仍未构建正式包或改日用设备，最终统一验收/发布由总协调执行。
