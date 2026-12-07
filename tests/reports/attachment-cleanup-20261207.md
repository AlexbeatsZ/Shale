# 附件清理误阻塞与状态提示修复

日期：2026-12-07（America/Los_Angeles）。源码与验证在 Mac `/Users/meta/Developer/Shale` 当前 `main` 完成。本任务不打版本、不发布、不部署；统一 0.2.11 交付由原对话负责。公共 PRD、IMPLEMENTATION_PLAN、AGENTS 与 docs/log 均未在本任务修改。

## 复现与根因

真实笔记 `01项目/物理化学 草稿 电化学动力学.md` 共 218,935 字节，包含 `js-widget` 和内嵌播放器字符串。将修改前的 `references.ts` 与修复后的收集器分别作用于同一只读文本，旧实现稳定产生两项 blocking：

- `dynamic-reference`：播放器字符串中的 `<script>`、JavaScript 的 `onmessage=` 被当成可加载本地附件的 HTML。
- `css-syntax`：播放器的 JavaScript `image(t)` 方法被当成 CSS `image()`；字符串内容也被重复当作 CSS 解析。

修复后同一笔记的 blocking 为 0。证据见 [sample-reproduction.json](attachment-cleanup-20261207/sample-reproduction.json)，不包含笔记正文。

另一个误报来自通知控制流：扫描已拒绝、尚未发出 execute 请求时也落入“失败或状态未知，请检查回收站”的统一 catch。文件列表刷新失败也会覆盖已经收到的成功/部分结果。请求计数中 scan/execute 原本已排除，本次没有将真正的写请求移出计数；维护确认会立即取到短暂的 UI/自动保存请求，现加入有上限的等待后再读取最新状态。

## 实现

- `references.ts` 复用共享 Markdown 的代码块和 HTML 源码范围。TeX 比较式与普通文字不会进入 HTML 解析器；`js-widget` 播放器字符串不会进入 HTML/CSS 资源表达式扫描。
- 独立 `markup.ts` 使用 parse5 和 postcss-value-parser。支持实际属性、实体、嵌套 srcdoc、SVG paint、CSS url/import、转义和静态 image-set；真正的未闭合/未知资源表达式继续阻止清理。
- HTML 离线资源限制按实际 meta 位置与 CSP 指令解析，支持合法的属性顺序、引号和大小写。弱化策略、策略前脚本、未受离线策略限制的动态 HTML 继续阻止清理。
- 独立 `sandbox.ts` 使用 Babel 解析 JavaScript，不执行用户脚本。沙箱不能直接访问 Vault，但宿主 renderMarkdown 可以生成本地引用，因此只收集字面参数、无插值模板和不变/不逃逸的固定标签数组；动态参数、桥接别名、eval、外层 arguments、写入/逃逸/解构修改、getter、未知语法继续阻止清理。
- `vaultMaintenance.ts` 最多等待 750 ms 让已有请求完成，再确认当前文档与写入状态。超时、未保存、冲突、未知客户端仍阻止操作。命令在等待前占用运行标志，避免重复快捷键并发扫描。
- `service.ts` 只在尚未尝试 trash 时为 execute 拒绝附加 `CLEANUP_NOT_STARTED`，路由传回该明确状态。前端区分未执行、收到执行结果、执行响应丢失三种情况；收到结果后的列表刷新失败保留已移动计数。

新增依赖均为 server 项目依赖，未改全局环境：parse5 7.3.0、postcss-value-parser 4.2.0、@babel/parser 7.29.7。HTML/JavaScript 解析包 parse5 和 Babel 原已存在于锁文件的其他依赖链，现显式声明运行时所有权。设计边界已同步到 `docs/design/attachment-cleanup.md`；复用其他项目实现前须重新审查本项目 docs/design，不能直接复制假设。

## 独立专项检查

28/28 项通过，文件为 `server/src/services/attachment-cleanup/{references,service}.test.ts`、`web/src/lib/attachments/commands.test.ts`、`web/src/lib/vaultMaintenance.test.ts`。

隔离 Vault 实际验证：

- 引用 HTML 及其 image-set/url 图片受保护，孤立 PNG/HTML 才进入候选。
- 执行前新增未保存状态会拒绝操作，回收站尚未创建，错误明确认证未执行。
- 清理成功后两个孤立附件实际位于隔离库 `.trash`，保留的笔记、HTML、两张图片逐字节不变。
- 真实移动后模拟维护许可释放失败，错误不带未执行认证；附件确实仍位于隔离回收站。
- PNG 扩展名动态保护、无范围动态引用、脚本解析失败、未闭合的交互/资源代码块、弱化/迟到 CSP、Dataview、未保存/超时写入等继续受到保护。未闭合代码块的最后一行仍会扫描，不能因共享展示模型的 body 截取而漏掉动态调用。

## 浏览器展示检查

4/4 Chromium 用例通过。运行真实应用界面、请求包装器与 toast，scan/execute 使用受控响应，不冒充实包端到端维护租约验收。截图已逐张目视审阅：

| 场景 | 实际展示 | 截图 |
| --- | --- | --- |
| 扫描不完整，未发 execute | 未清理：引用扫描不完整：引用无法确认：note.md | [scan-blocked.png](attachment-cleanup-20261207/scan-blocked.png) |
| 服务端认证移动前拒绝 | 未清理：引用已变化 | [not-started.png](attachment-cleanup-20261207/not-started.png) |
| execute 响应丢失 | 附件清理状态未知…请检查回收站后重试 | [execute-response-lost.png](attachment-cleanup-20261207/execute-response-lost.png) |
| 已收到成功结果 | 已将 1 个未引用附件移入回收站，可随时恢复 | [completed.png](attachment-cleanup-20261207/completed.png) |

首轮浏览器失败来自测试夹具缺少正确的 automation 配置和预期错误数组跨用例复用，修正夹具后四项全部通过；未用放宽产品断言掩盖失败。

## 真实库只读扫描检查

直接读取 Mac `/Users/meta/Documents/Shale/STEM`，用现有 `VaultCatalog`/`parseNote` 建立仅内存的独立目录，然后调用修复后的 `AttachmentCleanupService.preview`。settings 只读取 Vault/trash 路径；trash 和执行租约都替换成抛错实现，从测试入口禁止真实库执行。没有调用日用应用 API、连接其窗口或停止临时服务。

- 目录条目：6,627；引用源：764。
- blocking：0；独立预览 `canExecute: true`。
- 候选：4,930 个，89,833,963 字节。它们只是本次只读预览结果，没有移动或删除。
- 保护记录：1,552；仍保留 missing 1,400、ambiguous 4、hidden-data 13、unknown-config 14 项非阻塞提示。同名歧义继续保护全部目标。
- 最终扫描约 3.4 秒；这只是单次检查耗时，不作为性能基准。

完整统计见 [readonly-vault.json](attachment-cleanup-20261207/readonly-vault.json)。独立扫描没有检查日用窗口当前草稿/写入状态或持有生产维护租约，所以不能将 `canExecute: true` 当成可直接执行真实库清理的许可。**真实附件移动次数为 0。**

## 全量与交付边界

- `npx vitest run --testTimeout=30000`：142 个文件、935/935 项通过。
- `npm --workspace server run typecheck`、`npm --workspace web run typecheck`：通过。
- 浏览器命令：`RENDER_TEST_SKIP_CORE_BUILD=1 RENDER_TEST_PORT=5193 RENDER_TEST_BROWSER='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' npx playwright test tests/browser/attachment-cleanup.spec.ts --project=render`。
- 汇总见 [verification.json](attachment-cleanup-20261207/verification.json)。本任务没有构建/更新日用应用；正式包验证、签名、Release 与设备部署由原对话统一完成。

供统一交付日志使用的条目标题：`fix(attachments): 修复交互内容误阻塞与清理状态提示`。本提交只含附件清理实现、测试、独立设计文档和本报告，不包含并行任务的其他变更。
