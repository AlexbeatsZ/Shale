# H7 与大纲专项验收（2026-11-29）

## 范围与原始证据

- PRD1.84 大纲确定缺陷，沿用 PRD1.85 已确认的 H7 规则：H7 保留既有 level7 叶子身份，始终排除 H1–H6 自动层级压缩；不新增章节或编号规则。
- 已只读查看 `/Users/meta/Documents/Shale/STEM/05附件/Pasted image 20261129054045.png`，标题逐项对应 `01项目/物理化学 草稿.md`（考虑 HCl、Nernst–Planck 方程、电极反应等）。`01项目/Bug.md` 包含此截图及用户反馈。未改写真实笔记、配置或工作区。
- 未改图片/编号逻辑、代理、暂停中的 OMEN 同步；无版本号/Release/设备安装。

## 根因与实现

1. OutlineTree 的按钮没有清除 UA 默认 appearance/background/border，产生截图中的灰底白框。共用样式现显式重置这些属性，保留 hover、focus、当前项与折叠。
2. `extractMetadata` 对标题整条范围应用保护区相交检查，标题内合法的公式/inline code 会使整项缺失。现仅检查 marker 起点是否在受保护区域内，仍屏蔽代码/YAML/注释/展示公式中的标题形文本。catalog schema 7→8 使旧磁盘标题索引重建；没有笔记格式变更或兼容读取。
3. 普通大纲已有真实 `{from,to}`；连续大纲只发送标题文字，第二处同名项会命中第一处。`markdownOutline` 回调新增同名零基序号，连续文档用 `ReadingTarget.headingOccurrence` + 精确 metadata.text + 真来源 path 解析目标范围。原 wiki 标题链接首次匹配规则不变。
4. 连续文档直接发滚动事务，没有现有导航入口的 fold/unfold/reveal。现复用 `navigateTo`，内部高度复测不聚焦、不重复加入历史；聚合锚点与源会话继续归原实现。

## 已运行

所有构建/测试串行持有共享写锁，core 构建完成后才运行消费者；浏览器运行时不修改源码。

| 检查 | 结果 |
| --- | --- |
| `npm run build:core` | 通过 |
| `npx vitest run packages/markdown-core/src/bodyHeadings.test.ts web/src/lib/headingLevels.test.ts web/src/lib/writing/bodyHeadings.test.ts web/src/components/OutlineTree.test.ts --testTimeout=30000` | 4 文件、20 项通过 |
| `npm --workspace web run typecheck` / `npm --workspace server run typecheck` | 均通过 |
| `outline-reliability.spec.ts` | 最终 4 项通过，6.9 秒 |
| `navigation.spec.ts`、`virtual-documents.spec.ts`、`virtual-navigation.spec.ts` | 23 项通过，37.6 秒 |

浏览器共 27 个不同用例；专项四项在加入普通文档重复标题断言后完整重跑。使用已有 arm64 Chrome 入口 `/tmp/.agents/shale-editor-20261129/images/chrome-arm64`，`RENDER_TEST_SKIP_CORE_BUILD=1`、独立端口 5187，无安装环境或修改代理。

专项实际交互与判定：

- H7：真实键入含公式/脚注/标签的标题，源码→阅读、Undo/Redo、保存并从保存文本重开，七个井号和正文不变。
- 普通文档实时预览/阅读：折叠 H1 后点击第二个同名 H7，检查 CodeMirror 真实选区等于第二处源坐标，目标标题及 MathJax 位于视口，重开后再次点击可定位；导航没有写文件。
- 连续文档：点选第二个同名 H7，源选区精确命中；释放延迟的长前章，目标及正文仍在视口，待布局稳定后再次检查；折叠目标章再点选也可展开定位，源字节和写请求保持不变。
- 单元：H1→H7→H2、连续H7与叶子/同名序号；行内公式/code/脚注/标签标题；代码/HTML/YAML/注释与公式保护；Header Increment 幂等和 H7 排除；普通含公式标题仍参与 marker-only promote/demote。
- 既有回归覆盖源身份、历史、脚注导航、MD/PDF/PPT、目录/大纲折叠、缩略图、长章异步高度、独立章节保存与撤销。

## 视觉证据与限制

已查阅连续文档截图：第二处 H7 与 `second body` 位于正文视口内；大纲灰底白框消失，当前悬停/选中效果仍显示。原始截图的默认框原因与样式修复对应。

本机证据目录（不提交临时二进制）：

- `/tmp/.agents/shale-editor-20261129/h7-outline/browser-final/results/`：最终普通实时预览/阅读与连续大纲截图。
- `/tmp/.agents/shale-editor-20261129/h7-outline/browser-b/results/`：已有导航/连续阅读截图及测量附件。

未在正式包、Windows/Android 真机、物理键盘/IME/触摸或用户真实编辑会话中验收；统一整合、签名、发布与设备更新由总协调执行。本次源级与浏览器结果不能代替这些验收。

## 引用阶段接口

- `Heading` metadata 形状不变，含 inline math/code 的合法标题现在会进入 metadata，编号阶段应消费正确标题列表。
- `CATALOG_SCHEMA_VERSION=8`，沿用现有缓存重建；后续若再改缓存语义，从该值继续递增。
- `ReadingTarget.headingOccurrence?: number` 仅用于明确大纲项，不影响 H1 章序、对象 ID 或计数。未提供时保持原 fragment 行为。
- `markdownOutline` target 回调第二参数为精确标签同名序号，已有只接收第一个参数的调用兼容。
- 复杂逻辑沿用既有 Lezer 源范围与 CodeMirror 公共导航/折叠机制；参考 [EditorView.scrollIntoView](https://github.com/codemirror/view/blob/main/src/editorview.ts) 和 [Markdown foldService](https://github.com/codemirror/lang-markdown/blob/main/src/markdown.ts)，未复制新依赖代码。复用其他项目代码前重新审查本项目 `docs/design/`，不能直接复制设计。
