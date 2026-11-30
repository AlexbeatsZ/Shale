# Callout configuration — 2026-11-29

PRD1.85 当前阶段；Mac主检出，独立RenderHarness和临时Vault。没有真实笔记/配置写入，没有正式包
构建、发布或设备安装。前一批删除可靠性修复不在这里重复实现。

## 实现

- 独立 `.shale/callouts.jsonc`，types键对应实际Callout类型，每项可编辑label/color/icon。
  新类型不是固定名单；label不改变type、源码标题、ID或引用。创建样例仅列已有类型，未添加学术分类。
- core共享JSONC解析/标签解析，server只读API与显式创建API，沿用Vault配置路径、身份、revision及
  不覆盖创建机制。外观设置提供外部编辑入口。未指定颜色/图标时继续使用现有CSS主题/片段。
- 复用现有watcher/WS配置事件，一个Vault快照热更新所有视图；错误配置保留本Vault最后有效结果并
  报错，修复文件后恢复。删除文件使用缺省定义；切Vault清空旧定义，异步结果受generation/sequence保护。
- 原标签widget沿用源码范围、原生标题和透明前缀，equality新增label，更新定义不写正文、不制造保存。
  共享schema/服务入口供后续引用和索引使用；编号/ID迁移事务仍属于引用阶段。

## 验证

- `npm run build:core`：通过。
- `npx vitest run packages/markdown-core/src/calloutConfiguration.test.ts server/src/services/calloutConfiguration.test.ts --testTimeout=30000`：**16/16通过**。
  覆盖JSONC/BOM/注释/尾逗号、自定义/Unicode/原型名称键、未知和重复字段、大小写碰撞、行号诊断；
  临时Vault读取不创建、显式创建不覆盖、外部编辑重读、错误文件原字节保留、跨Vault拒绝、符号链接拒绝。
- `npm --workspace web run typecheck` 和 `npm --workspace server run typecheck`：通过。
- 浏览器三套 `callout-configuration`、`callout-styles`、`callout-reliability`：**11/11通过**。
  用原RenderHarness挂载现有Markdown编辑器和阅读器；配置通知后即时更新已有类型标签、颜色/图标，
  新自定义类型无需重编译，CSS未覆盖字段继续生效，CSS var求值与SVG净化仍有效；无效配置报告后保留
  上次结果，修正后恢复、切Vault清空；精确源码未变，save没有新写入。既有删除、Undo/Redo、源码退出、
  嵌套公式、保存重开继续通过。
- 最初浏览器收集遇到包仅有ESM import export而测试runner走require；测试改用同一core源码路径后
  正常运行。另一次故意400格式错误被通用“无静默错误”夹具捕获，现仅该用例显式列为预期错误，
  断言配置错误显示、旧标签保留及恢复均通过。这两次不作为应用回归证据。

命令环境：`RENDER_TEST_BROWSER=/tmp/.agents/shale-editor-20261129/callouts/chrome-arm64.sh`，
`RENDER_TEST_SKIP_CORE_BUILD=1`，`RENDER_TEST_PORT=5181`，
`RENDER_TEST_OUTPUT_DIR=/tmp/.agents/shale-editor-20261129/callouts/configuration-final`；core构建先完成，
浏览器运行期间源码/dist保持稳定。只做本方向专项，没有广泛整合或原生焦点测试。

## 真实渲染图与审阅

实际Shale RenderHarness截图，目视检查有标题Proof、无标题Tip、Note嵌套Proof、行内和展示公式，
包含原生MathJax/字体和现有CSS。没有AI生图、假DOM标题或伪造未来Callout编号。
展示公式仍带现有编号，不代表PRD1.85编号核心已实现。

- 浅色：`/tmp/.agents/shale-editor-20261129/callouts/callout-preview-light.png`
- 深色：`/tmp/.agents/shale-editor-20261129/callouts/callout-preview-dark.png`

完整输出位于同机 task temp 中的 configuration-final/results。图片已交总协调供用户决定是否采用；
截图不等于用户已批准样式。本批源码/隔离预览可审阅，日用安装未变。

## 交接和未验证

`markdown-core`：CALLOUT_CONFIGURATION_PATH、CalloutConfiguration、parseCalloutConfiguration、
calloutTypeDefinition(configuration,type)；`server/services/calloutConfiguration.ts`：
readCalloutConfiguration(expectedVault?)。类型原键与展示label分离，默认slot表仅作外观回退，不作
ID命名空间白名单。配置API/设置来源使用同一source对象，不依赖渲染器内部store。

用户已答改型后自动同步ID与全部引用，由引用阶段实现；本批不触发真实Vault迁移。不改caption/别名、
编号、变量表、图片缩放和H7接口。Windows/Android、正式包启动、自然文件系统watcher→WS全程、
物理IME/触屏与跨方向引用label更新留总协调统一验收。浏览器专项直接触发了同一配置通知事件；
服务单元以真实临时文件验证读取/创建，不将其宣称为全原生watcher验收。
