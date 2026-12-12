# Shale 问题、交互一致性与架构审查

日期：2026-12-10（America/Los_Angeles）

基线：Mac `/Users/meta/Developer/Shale`，main，`92ea310c127b21b23fc76f3c1c24f6962a5e8b8b`；最近交付记录为 0.2.12 / PRD1.121–1.122。

**仅审查，未修复。** 未改应用源码、项目文档、偏好、笔记库或设备，未提交、推送、构建正式包、发布或安装。隔离探针及产物仅在当前聊天的 work/outputs；测试短暂持有项目约定的锁，已释放。复核结束 `git status --porcelain` 为空，HEAD 不变。

## 结果与证据范围

发现 **13 组问题**：F01–F11 经隔离复现，F12–F13 为代码路径与现行文档对照确认，尚无完整应用 UI 复现。另列 3 个产品/架构取舍，不能与已证实 bug 混算。

- 5 个隔离 Vitest 文件，12 个用例全部复现预期缺陷。这些用例断言的是当前错误行为，**通过不表示产品正确**。直接导入源码；FileTree/Git/文件路由的私有函数由 TypeScript AST 原样提取执行，不手工重写算法。外部网络、真实 Git 仓库、磁盘错误及竞态用受控依赖模拟。
- 1 个真实 Chrome 无头实例，运行实际 `reviewExtension`、CodeMirror 和候选 Widget，复现按钮旧位置问题。用合成审阅源替代应用业务依赖；不是完整 Electron 或真实笔记库验收。
- 没有运行全仓回归、正式包测试、Android 触屏、物理 IME 或真实同步/网络故障注入；没有据此声称全仓已审完或没有其他问题。
- 笔记 MCP 连接器返回 429，本轮未取得当前 Bug.md 实时正文。历史对照来自项目设计、月日志、验收报告、已同步任务记录及会话检索，不能代表 Bug.md 最新状态。

优先级：P1 表示可能覆盖用户内容、破坏版本/文件身份或误处理冲突；P2 表示阻塞操作、保存体验或错误状态语义。这里只给处置优先级，不推断真实用户事故发生频率。

## F01 · P1 · 差异审阅按钮在正文移动后仍使用旧位置

**触发。** 笔记出现磁盘/同步差异；在差异前面插入一段不重叠的文字；点击该差异的“接受”。

**观察。** 实际 Widget DOM 被复用，点击事件仍引用旧 hunk。隔离浏览器输入：

```text
原文：Intro\n\nold line\n\nTail\n
新增：在开头插入 Added prefix\n\n
应得：Added prefix\n\nIntro\n\nnew line\n\nTail\n
实得：Added pnew line\ntro\n\nold line\n\nTail\n
```

旧 hunk 仍为 `[7,16)`，按钮覆盖新增前缀及部分正文，原来的 `old line` 没被替换。

**归因。** `web/src/lib/review/view.ts:45–59`，`CandidateWidget.eq()` 只比较 proposal、hunk ID、insert、busy，不比较映射后的范围；`toDOM` 的事件闭包持有旧 `this.hunk`。同文件后半段已正确映射 hunk，DOM 动作却没有跟随。`review/disk.ts:91–95`、`review/sync.ts` 的逐块接受直接使用传入坐标。

**设计关系。** 违背 `editor-disk-conflict.md` 与 `content-references.md` 所要求的最新源码、局部变更及保留其他编辑。与 2026-10-23 的 Widget DOM/实例归属问题属于同类遗漏，但不是声称旧 bug 从未修复。MCP 的决策主要按 hunk ID 发到服务端，本轮不扩大成所有 MCP 操作均会错写。

**方向。** 由当前 Review state 按稳定 ID 重新取得最新范围并校验预期文本；或使 DOM 回调随正确的 Widget 更新。必须覆盖“前置插入/删除→逐块接受”，不能只测静态审阅。

## F02 · P1 · “创建副本”绕过统一复制能力，会覆盖已有副本

**触发。** `a.md` 与已经独立编辑的 `a copy.md` 同时存在，再对 `a.md` 选择“创建副本”。

**观察。** 已有副本被直接覆盖成源文件内容，没有重名确认、独占创建或自动递增文件名。实际 FileTree 回调加实际 `writeTextFile` 的临时文件复现通过。

**同一路径的其他异常。**

- 对 PNG/PDF 等二进制附件执行同一菜单：`api.read` 拒绝，`.catch(() => null)` 吞错，界面无反馈且不创建副本；隔离复现通过。
- 无扩展名文件 `notes.v1/README`：用整个路径的最后一个点分割扩展名，副本写到 `notes copy.v1/README`，不是原文件夹；隔离复现通过。
- 内容从磁盘读，不先刷新/保存当前 DocumentSession。未保存的新编辑不会自动包含在副本中；这是源码明确的行为，但“副本应以缓冲还是磁盘为准”仍值得产品确认。

**位置。** `web/src/components/FileTree.tsx:217–225,328`；`web/src/lib/api.ts:132–151`；`server/src/services/textFile.ts:33–52`。`api.write` 不传 revision/createOnly 时允许替换目标。

**复用机会。** 同一个 FileTree 的复制粘贴已使用 `uniqueChildName` 和 `api.copy`（256–264）；服务端 `vault.copy` 已有禁止覆盖的复制路径。应收敛“命名、来源内容、排他创建、错误反馈”的策略，入口不应各自拼路径/直接 PUT。

## F03 · P1 · Callout 改型会修改已打开的普通代码文件

**触发。** 打开 `example.py`，内容为 `label = "[[^proof-energy]]"`；在另一篇 Markdown 中将带该 ID 的 Callout 从 proof 改成 tip 并保存。

**观察。** Python 文件变为 `label = "[[^tip-energy]]"`，且调用写入器保存。它本应只是普通字符串。

**位置。** `web/src/lib/calloutReferenceTransactions.ts:62–79` 把 `documents.snapshots()` 的全部路径加入参与者；`applyCalloutReferenceRenames` 对全部模型执行 Markdown 引用改写。`web/src/lib/tags/folderSession.ts` 的非 Markdown 保存早退发生在调用同步改型之外，阻止不了被其他 Markdown 会话改写。

**设计关系。** `text-files.md` 明确普通代码字面编辑，Markdown 专属行为不进入。此处是扩大文本支持后留下的跨模块边界漏洞。现有测试只用 Markdown 参与者，未覆盖语言字符串。

**方向。** 会话的保存/历史可共享，但 Markdown 引用参与资格必须显式筛选；不要把“可以作为文本打开”当作“属于 Markdown 引用图”。

## F04 · P1 · 迟到的磁盘协调读取会回滚刚保存成功的编辑器内容

**触发顺序。** 已在冲突审阅中 → 发起一次延迟的 `reconcile` 读取 → 完成审阅并成功保存本机版本 → 旧读取才返回。

**观察。** 探针中磁盘仍为 `mine`，编辑器却变成 `theirs`，并且 `dirty=false`、revision 回到旧值。`acceptExternal` 还会清空本地撤销/重做历史。这里没有声称磁盘在这一步已被覆盖；直接证据是缓冲与磁盘分离且错误标记为干净。

**位置。** `web/src/lib/documents.ts:75–110`。`reconcile` 只在读取前 `whenSaved()`，返回后只校验 session identity；没有像同文件 `refresh():203–209` 那样在读后等待当前写入并检查 revision。

**设计关系与复用。** `architecture-optimization.md` 已明确“旧读不能回滚已确认写入”。同一注册表的两条读路径保护不一致，应该复用同一套读取代次/基线核验，保留不同的冲突处理政策。

## F05 · P1 · 进入冲突后的继续编辑不更新恢复草稿

**触发。** 初次冲突时备份 `mine`；保持审阅未结束，继续编辑成 `mine plus critical new edits`。

**观察。** 虚拟推进 30 秒后恢复草稿仍是 `mine`，没有包含新编辑。

**位置。** `documents.ts:96–100` 初次协调调用 `backUp`；订阅回调 `164–173` 在 conflict 时取消自动保存，只在 false→true 变化时启动协调；没有给冲突状态下的新版本安排草稿保存。

**影响。** 正常退出仍有冲突闸门，但应用崩溃/Android 进程被杀时，进入冲突之后的新内容不在承诺的草稿里。

**方向。** 扩展已有文档保存调度器，分别跟踪“已写入正式文件的版本”和“已确认写入恢复草稿的版本”；不要再建独立文档状态。测试应覆盖审阅期间继续输入、撤销和进程终止前的草稿版本。

## F06 · P1 · 备份失败仍提示“已备份”，并允许关闭标签

**触发。** 磁盘内容产生真实冲突，但保存恢复草稿失败（如磁盘满、写权限错误或服务不可达）。

**观察。** `saveDraft` 被模拟为拒绝，备份数量为 0；通知仍包含“已暂存并备份”，`saveLeaving` 仍成功返回。

**位置。** `documents.ts:99–100,116–122,225–231`；`review/disk.ts:81` 的审阅条也无条件写“内容已备份”。`backUp` 吞掉错误，只重置内部版本号。

**设计关系。** 不满足 `editor-disk-conflict.md` 的未保存内容落盘保障。保留内存不等于备份成功。

**方向。** 区分备份 pending/succeeded/failed，并显示真实状态与恢复动作。是否允许“未备份仍离开标签”可以由用户决定，不能以错误的成功提示代替该决定。

## F07 · P2 · 无关文档的冲突会阻止当前 Callout 改型保存

**触发。** 打开无关 `unrelated.md`，使其存在磁盘冲突；该文件没有任何目标引用。另一篇文档修改 Callout 类型并保存。

**观察。** 同步改型因无关文档“存在冲突”而拒绝，来源 ID 仍是旧前缀。

**位置。** `calloutReferenceTransactions.ts:62–79` 收进全部已加载会话；`20–28` 在算出实际补丁之前拒绝任何 conflict/locked 参与者。

**设计关系。** 正式设计要求实际参与者一致，不能将其扩大成“整个已访问会话集必须全部健康”。这也放大了会话长期驻留的影响。

**方向。** 先在最新模型上确定实际修改集合，再对真正参与者执行全量前置校验、备份与逐文件 CAS；不得因此削弱真实引用文档的冲突保护。

## F08 · P1 · 精确文件读取混入链接解析，可把另一个文件绑定到旧标签

**触发。** 根目录 `a.md` 被外部删除/移动，库中仍有唯一的 `new/a.md`；旧文档会话再次读取 `a.md`。

**观察。** 实际 GET 路由函数使用真实 `TargetIndex` 回退到 `new/a.md`；实际客户端 `api.read('a.md')` 接受 `{path:'new/a.md',content:'DIFFERENT FILE'}`。探针覆盖这两层。注册表将请求路径而非响应路径作为 session ID，是进一步的源码依据。

**位置。** `server/src/routes/files.ts:62–66,81–82`；`web/src/lib/api.ts:120–130` 只核对 Vault，不核对文件路径；`documents.ts:159–160` 以传入 path 建立会话。

**影响。** 旧标签可能显示另一篇同名文件的内容，随后保存仍面向旧路径。未在真实库执行删除/重建。

**方向。** 链接/嵌入先显式解析目标；文档会话读取必须精确匹配身份。共享 IO 不能意味着把链接搜索的 fallback 语义用于文件读取。

## F09 · P1 · Git 状态查询也会按“超过 15 秒”删除仍被持有的锁

**位置与触发。** `server/src/services/git.ts:52–95`：`status()` 同样进入 `withGitLock`，在操作前执行 `clearStaleLocks()`；仅凭 mtime≥15 秒删除 index.lock、HEAD.lock、config.lock。

**观察。** 临时 `.git/index.lock` 的文件句柄仍打开，仅把时间设为 20 秒前；执行真实清理函数后该锁路径已被删除。测试使用 Node 持有句柄，不声称复现了真实 Git 索引损坏。

**风险。** 外部 Git、大仓库或较慢过滤器可能仍在工作；应用内部 Promise 队列只串行化自己的请求，不能证明其他进程已结束。单纯刷新状态不应擅自破坏外部互斥。

**方向。** 状态读取不兼任破坏性恢复。无法证明锁已废弃时报告占用并提供显式恢复，不把锁龄当进程存活证明。

## F10 · P1 · Git 把用户配置/脚本也当生成噪声，冲突时直接选择本机

**触发。** 未启用原生文件同步、使用 Git 传输模式时，`.shale/snippets/custom.js`、`.shale/callouts.jsonc` 等在两端都被修改并产生冲突。

**观察。** `resolveNoiseConflicts()` 对两文件执行 `checkout --ours`、add，并返回全部已解决。受控 Git client 精确捕获了命令。

**位置。** `server/src/services/git.ts:505–523` 对整个 `.shale/` 前缀处理为噪声；`547–569` 的同步流使用它。

**设计关系。** 当前 `settings-interface.md`、`editor-reliability.md` 已把 `.shale` 中多种文件定义为用户维护的源码/配置；“整个目录是机器生成 UI 状态”的旧假设失效。本项不宣称原生文件同步模式也会调用 Git pull。

**方向。** 只按明确名单处理真正可重建的生成文件；用户编写的配置、CSS、片段与菜单走保留双方/冲突审阅。不能因路径隐藏就自动丢弃远端修改。

## F11 · P2 · 普通 Git pull 失败会被报告为“自动解决成功”

**触发。** `pullImpl` 因认证、网络或其他非合并冲突原因抛错；仓库没有 conflicted 文件；之后 push 成功。

**观察。** 同步返回 `ok:true`，日志是 `Pulled (auto-resolved generated-file conflicts)`，然后 `Pushed`；实际从未成功拉取。

**位置。** `git.ts:558–564` 捕获所有错误，调用 `resolveNoiseConflicts`；该函数在无冲突时直接返回 true（509–510），于是把普通失败当作冲突已解决。

**方向。** 区分传输失败、真正冲突与恢复成功；以实际完成的阶段构造结果。若后续 push 也失败，虽然最终 ok=false，拉取阶段日志仍然失真。

## F12 · P2 · 设置自动保存只统一了部分页面

**静态确认，未做完整 UI 复现。** 当前 `settings-interface.md` 约定文本/数值输入 600ms 后保存，页面离开/关闭时 flush，失败草稿可重试/放弃。

`WritingSettings.tsx:61–62,73–75` 的格式化文本/数值及片段路径仍使用 `defaultValue + onBlur`；没有 `onChange` 草稿和 600ms 队列。`updateWriting` 有自己的串行持久化，但输入尚未 blur 时根本没进入它。已 blur 的网络请求会走共享 mutation accounting，不能把它误说成完全不受关闭保护。

**用户差异。** 外观、Git、文件位置等在输入停止后保存，公式/片段的某些字段却一直等失焦；失败草稿也不具有同一套重试/放弃状态。键盘关闭/系统退出前没有失焦的输入存在未提交窗口，需浏览器及原生关闭专项进一步验证。

**方向。** 复用现有 `SettingsAutosave` 的生命周期、草稿和错误外壳；写作的校验/编译/配置 revision 继续由 `updateWriting` 负责，不建立第二偏好仓库。

## F13 · P2 · 审阅全部选择后的最终保存失败缺少重试入口

**静态确认，未做完整 UI 复现。** `review/disk.ts:43–51,71–84` 先把所有 hunk 标为已决定，再执行最终备份/保存；若磁盘备份失败，保留 entry 并显示错误，但 left 已为 0，两个按钮都不渲染。`review/sync.ts` 有相同结构，最终 resolve 失败后也会进入该形状。

磁盘冲突仍在时，普通保存又被 `DocumentSession.save()` 的 conflict 分支拒绝。重新挂载相同 key 的候选不会自动恢复 pending 选择，也没有明确的“重试完成审阅”按钮。不要把它夸大为数据已经丢失；当前问题是可恢复失败失去正常界面出口。

**方向。** 决策完成和最终提交成功是两种状态；保留已选结果，提供只重试提交的入口。两种审阅应共用这一小段生命周期，但保留各自的落盘/同步协议。

## 可复用的逻辑与架构优化次序

| 顺序 | 当前分叉及后果 | 建议归属与边界 |
| --- | --- | --- |
| 1 | Review 视觉坐标已映射，DOM 回调仍保留旧 hunk（F01）；disk/sync 复制同一收尾逻辑（F13） | 在现有 review 模块统一“按 ID 查最新 hunk、范围校验、决策→提交→失败重试”。disk/sync/MCP 仍使用各自协议，不造通用工作流引擎。 |
| 2 | refresh 有读后 revision 核验，reconcile 没有（F04）；草稿更新/错误/清理分散（F05/F06） | DocumentRegistry 继续唯一调度。复用读后核验、记录正式文件和草稿各自已确认版本；API 返回真实持久化状态。 |
| 3 | FileTree 副本私有文本写入，粘贴及插件各调用 api.copy（F02）；精确读取混入解析（F08） | 扩展现有 workspaceFileActions 和服务端 vault/textFile：统一副本策略与身份；链接解析与精确 IO 保持显式边界。 |
| 4 | `documents → tags/folderSession → calloutReferenceTransactions → documents` 为直接循环；Markdown 变换进入所有文本会话（F03/F07） | Session 的通用职责保持为文本、历史、保存；Markdown 特有保存准备步骤由工作区显式组合，声明真实依赖文件。无需为每种文件建立新 store。 |
| 5 | 各设置页混合 useAutosave、onBlur、私有 busy/error、独立串行队列（F12） | 统一草稿/flush/错误 UI 契约，复用每种配置既有验证与持久化。视觉 SettingRow 的统一不能代替行为统一。 |
| 6 | Git 同一流程混合状态读取、锁恢复、生成文件策略及传输结果（F09–F11） | 在现有 Git 服务内分离查询、显式恢复、备份、传输阶段；错误结果带阶段，恢复只处理可证明适用的情况。 |
| 7 | 普通 open 永久 pin 会话；全部会话又参与回前台刷新与改型候选扫描 | 先明确关闭后历史保留规则，再给 clean/closed 会话设置释放/有界缓存。dirty/conflict/active/lease 会话不可驱逐。 |
| 8 | `updateMarkdown()` 每次改文档全文解析；普通 TextDocument 也初始化 Markdown model | 先避免普通代码参与 Markdown 派生工作，测量同一版本模型是否重复计算。不要直接回滚 12月1日为正确性做的全文重算；重新引入增量必须证明语法开闭、撤销、多视图均正确。 |

`livePreview.ts` 2610 行、`store.ts` 1291 行、`Settings.tsx` 978 行只是结构信号，**不作为 bug 证据**。可按 TableWidget/NoteEmbed/命令绑定等实际职责拆分以便检查，但不要把每个函数拆成薄转发模块。优先消除不同入口使用不同语义，而不是先追求文件行数。

性能方面，本轮没有端到端耗时或内存基准，不承诺提速百分比。源码可以确认会话留存、广泛遍历和全文分析存在；其对真实大库的幅度需要另测。

## 需要用户判断的设计取舍

1. **关闭标签后，撤销历史保留多久？** `DocumentRegistry.open()` 会永久 pin；关闭普通标签没有对应 unpin。即使不再显示，内容与历史仍驻留，App 回前台/重连会遍历这些会话。目前不能直接把它作为泄漏删除，因为可能承载你希望“重开继续撤销”的体验。建议明确选择：本次运行全部保留，还是只保留最近若干个已关闭的干净文档；未保存/冲突者始终保留。
2. **恢复草稿需要应用内找回吗？** 草稿路由只有 POST/DELETE，没有 GET/list 或启动恢复入口；DocumentRegistry.open 只读正式文件。当前草稿可供人工从应用数据目录找回，但不能称为自动恢复。建议启动/重新打开时提示存在较新的未完成草稿，让用户选择，不能自动覆盖正文。
3. **“创建副本”应复制当前编辑内容还是最后落盘内容？** 当前入口取磁盘。建议默认当前内容（必要时先保存/校验）；也可以保留明确的“复制已保存版本”，需要名称区分。无论选择哪一种，覆盖已有副本、二进制静默失败及目录误判都属于独立实现缺陷，不依赖这个答案。

## 与过去反馈的关联，以及没有重新报错的设计

| 历史反馈/设计 | 本轮查到的同类遗漏或边界 |
| --- | --- |
| 2026-10-23 Widget DOM 复用与实例清理归属错误 | 本轮 F01 是 DOM 复用后事件坐标陈旧；不是重新报告已经处理的 cleanup 泄漏。 |
| 2026-10-23 迟到读取覆盖新配置；后续明确旧文件读不能回滚保存 | F04 在 reconcile 分支仍缺 refresh 已有的保护。 |
| 2026-11-28 保存冲突不能成为死路、要有草稿 | F05/F06 是继续编辑和备份失败边界；F13 是最终提交失败的出口。 |
| 2026-11-29 Callout 改型须更新 ID 与所有真实引用 | 保留既定自动改型规则；问题是参与者过宽（F03/F07），不是建议撤销自动改型功能。 |
| 2026-12-06 任意文本文件可编辑 | F03 的引用遍历仍按“所有会话都是 Markdown”处理；应补能力边界。 |
| 2026-12-10 设置按项自动保存 | F12 找到未接入统一生命周期的老字段。 |
| 连续撤销白屏、输入时页面滚动、实际中文输入法 | 本轮未对原现场复现，不能把 F01/F04 当作它们已被证明的根因，也不能因为单元通过而宣称已解决。 |

已经明确的设计不作为问题：保留用户选定的 Tab 行为、H7 排除普通标题重排、类型 ID 与显示编号分离、带稳定 ID 的公式不直接转行内、图片默认等比/Shift 自由缩放、源码共享但各视图选区独立、原生同步与 Git 备份协议分工。

## 文档本身需要澄清的地方（本轮未修改）

- `PRD.md:488–489` 仍写 Git 备份显式包含 `sync.jsonc`；较新的 `file-sync.md` 与 `git.ts:101–116` 则明确排除含凭据的 `sync.jsonc/git.jsonc`。这是会影响数据处理决策的直接矛盾，应先统一规则，不能照 PRD 旧段落把当前排除逻辑删掉。

- `architecture-optimization.md` 历史段还称独占创建依赖硬链接且不回退；当前 `textFile.ts` 已有 Android FUSE 无硬链接时的回退，AGENTS 也记录了。后续不能照旧段落把 Android 修复删掉。
- `product-direction.md` 的热路径原则写“普通输入不重复全篇解析”，但 PRD1.93 / `current-source-render-20261201.md` 明确为正确性恢复全文重算。后续优化应把旧原则当目标，不能误当当前实现承诺。
- AGENTS 的 Current State 同时保留多轮旧版本/待交付状态，下面某些“Remaining”已被上方新版本覆盖；继续任务容易把历史 pending 当当前阻塞。建议只留最新基线和真实未结事项，历史移到月日志。

已读和重点对照：AGENTS.md、CLAUDE.md、IMPLEMENTATION_PLAN.md 当前进度、PRD 的当前变更及架构/编辑/配置要求；architecture-optimization、product-direction、ux-principles、settings-interface、editor-disk-conflict、editor-reliability、content-references、text-files、file-sync、attachment-cleanup、host-lifecycle、performance、rendering-unification、workspace-sidebars；2026-12 月日志及相关历史验收。并非宣称每份设计全文与每个模块都穷尽审查。

## 后续若决定修复，建议批次

先处理 **F01/F02/F03/F04/F08** 的写错位置、覆盖、语义与身份风险；再补 **F05/F06/F13** 的恢复闭环；Git **F09–F11** 单独一批；随后处理 **F07/F12** 及有用户决定支撑的会话生命周期优化。每批从本轮失败形状补真正用户操作回归，不能仅把缺陷断言改成“通过”。本轮没有开始这些修复。
