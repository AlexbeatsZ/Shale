# PRD1.85 当前核心合同（2026-11-29）

固定结构ID前缀为fig/eq/table/heading/code/html/range；Callout使用实际原始type，非显示label。
类型配置可含连字符/中文，结构识别从实际块校验；名称总是第一个连字符后全部文字。
编号和caption由academicBlocks/imageEmbeds/equations消费同一源码模型，类型与号不写入真实标题。
表格前 [|标题] 是独立 TableCaption 语法节点，可紧贴表格；前部保留AnyBlock指令。
[|]保留编号，[|~]只取table-ID名称；表格ID沿用表后空行独立行的结构绑定。
ContentTarget新增figure/number/type/caption/captionRange，contentReferenceLabel/contentCaption为显示入口。
旧callout-ID不是新格式兼容入口，真实Vault迁移须离线审阅计划，尚未执行。

PRD1.85源码与专项现已包含UI/三入口搜索/任意文字范围/改型事务/MCP及离线迁移工具。
真实Vault迁移、正式包和设备验收仍由总协调执行；下方历史规则以本节及末尾实现合同为准。
复用其他项目代码前须重新审查 docs/design，不直接复制外部规则。

# 稳定内容引用

## 目标与所有者

引用身份与文件路径、标题文字分离。`[[^heading-ID]]` 链接和
`![[^heading-ID]]` 嵌入指向 Vault 内唯一目标；普通文件、标题、非类型块和脚注仍是有效语法。
真实 Vault 不自动迁移，不因查询缺失内容目标而创建文件。

2026-10-30 清理：运行时不再将 `> **文字**` 解释为特殊小标题，也不再通过
`#-文字` 查找这类目标。原生正文标题 `#######` 和全库类型身份是替代实现；
JS 大纲直接使用统一 headings 元数据。旧小标题的识别和范围解析仅从独立
`markdown-core/migration` 入口提供给离线迁移/恢复。普通文件、标题、
非类型块链接和脚注仍是有效语法，不因“旧”而删除。

使用入口：命令面板的“复制稳定内容引用”“复制可编辑内容嵌入”在当前标题、公式、
代码或 Callout 上复用/创建身份并复制语法；选中完整块后用“将选中完整块创建为范围引用”。
输入 `[[^` 或 `![[^` 可按 ID、标题和文件查找已定义的全库目标。
已知来源文件时，输入 `[[文件名^` 只列出该 Markdown 文件中已定义身份的目标；
在 `^` 后继续输入标题、公式标签或 ID 筛选，例如 `[[热力学^eq-`。嵌入使用 `![[热力学^`。
同名文件请使用带文件夹的路径，如 `[[物化/热力学^`；文件缺失或歧义时不回退全库候选。
用上下键选择、Enter 确认后，自动写入 `[[^类型-ID]]`（嵌入保留 `!`）。
文件名前缀只是查找范围，不保存成路径约束，因此后续改名或移动仍然有效。
尚未有 ID 的内容需先在源内容使用“复制稳定内容引用”，不会仅因浏览候选而修改笔记。
嵌入悬停时右上角控件组依次为：铅笔（进入内容编辑）、复制显式引用、复制隐式引用、“打开链接”和 `</>`（展开 `![[…]]` 链接源码，与其他块的 `</>` 相同）。
铅笔不再单独放在左上角，所有嵌入控件只有一组。复制按钮只在嵌入目标是类型身份（`^eq-…`、`^heading-…` 等）时出现，
复制的是原始对象的 `![[^id]]`/`[[^id]]`，不新建身份、不改任何笔记；普通 `![[笔记#标题]]` 嵌入没有复制按钮。
内容编辑与 `</>` 一致：没有“完成”按钮，焦点离开嵌入或按 Esc 即回到渲染；外部点击要等指针松开后再切换，
否则 CodeMirror 在 mouseup 按新布局重算光标会落到错误位置。编辑挂载完成时不得把已聚焦的编辑器节点暂时移出 DOM，
否则会被当成失焦。窗口切换不退出编辑。编辑是增量写入，退出只卸载编辑视图，不保存旧片段覆盖原文。

- markdown-core 的内容目标解析拥有 ID、类型、边界与创建编辑；沿用现有语法模型。
- VaultCatalog 拥有已保存目标索引，复用现有更新、移除和重建生命周期。
- DocumentRegistry 中的未保存会话覆盖磁盘索引；干净但过期的缓存会话不能遮蔽磁盘上的移动或冲突。
- DocumentSession 仍是正文、历史和保存的唯一所有者；嵌入只投影视图。
- 现有导航、补全、预览和 MarkdownView 消费同一目标；不增加独立解析器或保存管理器。

## 语法和边界

- `heading-`：标题末尾 ID；跳转聚焦标题，嵌入覆盖到下一个同级或更高级标题。
- `eq-`：沿用公式的严格锚点绑定；历史公式名称不隐式重写。
- `code-`：完整围栏代码块，不按相邻段落缩进推断。
- `callout-`：完整 Callout 语法容器；其结构仍受 Markdown 引用前缀影响。
- `table-`：表格后空一行、同一引用容器前缀下的独立 ID 行。紧贴表格的行会被 GFM 当作表格行，不能挂 ID。
- `html-`：HTML 块后空一行的独立 ID 行。HTML 块延续到空行为止，紧贴的 ID 行会被吞进 HTML 块。
- `range-`：独立行 `^range-ID:start` 和 `^range-ID:end` 明确包围完整块。

种类名单只在 markdown-core `links.ts` 的 `CONTENT_TARGET_NAMESPACES` 定义，链接识别、片段解析和
目标校验都引用它；不在各处重复写正则。

## 块角落按钮

公式、表格、代码块（含 Mermaid 与 HTML 预览）、Callout 和 HTML 块悬停时，右上角在 `</>` 前显示：
剪贴板复制显式引用 `![[^id]]`，link 复制隐式引用 `[[^id]]`。与命令面板“复制稳定内容引用/复制可编辑内容嵌入”
共用 `contentReferenceCommands.ts` 的 `copyContentReference(view, range, embed, kind)`：已有身份直接复制，
没有则用 `createContentTarget` 创建一次（一个事务，可撤销）。只读视图只复制已有身份，需要新建时提示。
片段/嵌入视图不显示按钮（身份属于源笔记）。表格内公式、闭合行后还有正文的公式不能引用，不显示按钮。

按钮组 `.cm-block-controls` 由 `blockControls.ts` 统一创建，`</>` 仍由 `sourceControls.ts` 提供并放进同一组；
复制会用到 store，而 store 的导航链依赖 sourceControls，所以按钮组不能放进 sourceControls（会形成导入环）。
与 `</>` 一样只在悬停对应块时出现：整块 widget（公式、表格、Mermaid、HTML）悬停整块即显示；
代码块和 Callout 仍是可编辑文本行，按钮挂在首行行尾，由 `.md-code`/`.md-callout` 块包装器的悬停显示，
Callout 的按钮与标题行的公式 `</>` 共用同一个控件。代码块和 Callout 的按钮在点击时按自身 DOM 位置找所属块，
上方编辑不会重建它们。按钮只在创建 DOM 时生成，点击时才计算身份，不增加每次输入的工作。
窄表格上按钮组以不透明底色盖在表头右上角：表格上方是列拖动手柄，右侧是加列按钮，都不能占用。

范围允许完整嵌套，禁止交叉、缺失配对和切断结构；代码等字面量里的标记不生效。
重复、错误类型或无效范围必须失败关闭，不能选第一个或退回普通块推断。
移动保留身份，复制需要新身份并重映射副本内引用。

## 编辑与性能

嵌入编辑按源会话版本映射局部增量；不得失焦时以旧整段覆盖原文。
光标、选择和滚动为视图私有，撤销归源会话。身份标记和范围边界受到保护；
目标消失、结构无效或编辑版本变化时停止写入。执行受限预览和打印不能获得写能力。
循环嵌入沿用已有递归保护。普通展示保持轻量，用户明确进入编辑后才挂载编辑视图。
解析按不可变模型缓存，索引随文件更新，不按每次光标移动重建全库。

创建范围时标记与内容用空行分开，边界必须能被核心识别成独立块。
复制/剪切通过编辑器共享剪贴板策略处理，只有完整目标定义才重映射身份；代码字面量不替换。
普通外部文本粘贴保留原文，重复身份进入冲突状态，不静默改变来源不明的引用。
旧笔记的批量迁移不自动执行：歧义目标必须由人确认后才能重写。

## AI 引用(MCP)

AI 通过 `shale_find_targets` 查询真实 ID 后写 `[[^id]]`/`![[^id]]`,不猜 ID。新公式可直接写语义 ID
(`$$ ^eq-mass-energy`),无需随机串;提议修改时服务端校验新 ID 全库唯一且挂在对应结构上。详见 native-mcp.md。

## 验证边界

源码回归使用隔离测试笔记。真实 Vault、安装版本与发布包的交付状态分别记录，不能由源码测试推定。
目标验证包括同名标题、改名和移动、重复 ID、错误范围、未保存覆盖、跨文件链接与嵌入、
编辑同步、撤销、边界保护和循环限制。具体结果记录在 tests/reports/content-references-20261026.md。
块角落按钮的当前源码回归结果见 tests/reports/block-reference-buttons-20261102.md。

## 2026-11-29 引用可靠性

创建/复用 ID 必须先确定选中的最内层结构，再检查它自己的身份。已编号外层 Callout
不能遮蔽内部尚无 ID 或 ID 无效的公式、标题、代码、表格和子 Callout；显式请求外层种类
时仍可复用该父块。补全排序同时消费 `detail`，保留服务端按公式正文找到的候选。
这是现有结构和索引的修正，PRD1.85 计数/前缀/任意文字范围变更另批实现。
复用其他项目实现时须重新审查本设计和关联 docs/design，不能直接复制。

## PRD1.85 渲染、入口与任意文字范围（2026-11-29）

Callout渲染遵循已批准的“类型标签 编号 真实标题”，标签由可编辑配置解析；标题源码保持原文。
图/表/Callout引用共用contentReferenceLabel，公式沿用嵌入实例的编号投影，均不加来源文件名。
[[^全库、[[file.md^指定文件、[[~^当前文档都在接受候选后写入全局稳定身份。
脚注[^补全保留；搜索摘要detail不丢失。MCP发现接口新增figure种类和同样英文标签/配置label。

任意文字range用配对的行内注释标记：%%^range-name:start%%文字%%^range-name:end%%。
完整块仍可用独立行配对边界；两者是不同粒度的有效range，不是旧ID兼容。
范围本身不扩大所选文字，切断代码/公式/身份或改变标题列表结构时可见报错，不能改坏语法。
内容索引和fragment消费同一模型；格式化保留边界。复制完整行内定义会重映射两端ID，
不复制周围正文；不完整身份不重映射。只有源DocumentSession可写/Undo/保存。

共享动作copySourceContentReference({session,model,range,kind?},embed):Promise<string>验证确切
session.analysis、conflict/locked，然后复用或建立ID，走Session保存及剪贴板，返回引用字符串。
适用于未挂载连续章节；不使用当前activeEditor代替传入来源。失败抛错，调用方需可见提示。

AnyBlock多指令用逗号分隔：[one,two|标题]，竖线只分隔caption；单指令[exTable|标题]、
无指令[|]/[|~]保持。带指令的marker仍归BlockEffectMark，TableCaption只识别空指令形式；
academicBlocks同时消费两种节点，因此原生表格与脚本生成表格使用同一标题、编号、ID。
旧[one|two]多指令由离线迁移改写，运行时不会把竖线后的标题继续当作指令。

## Callout改型与离线迁移（2026-11-29）

Session记录上次稳定模型。光标仍在[!type]内部时不查全库、不自动保存瞬态类型；离开标记、
失焦或显式保存后，由synchronizeCalloutReferences处理。Undo/Redo同样走此入口，
改配置label不改ID。类型可以含连字符或与eq/fig等结构前缀相同，识别须依据真实块，
不能靠前缀猜种类；Undo已恢复的确切ID优先保留，不能不断把类型文字并入名称。

core提供retypedCalloutIds、renameDefinition、rewriteContentLinks。只改语法拥有的定义、
wiki/嵌入、Markdown URL和链接定义，保留别名及其他正文；注释/代码样本不参与。
候选来源复用catalog的真实links和已打开Session，/api/content-reference-files仅返回候选路径，
并不另建索引。所有参与者以最新analysis/version预检查，冲突/移动锁/重复或目标ID碰撞先失败。
租约部分读取失败也须释放已成功部分。DocumentSession.editTogether预校验全部补丁，
延迟通知直到所有内存模型完成；来源ID补丁加入原输入Undo组，后续Undo反向更新引用。

各触及来源先保存完整草稿，再经各Session既有CAS写入器保存；保存期间冻结编辑，失败保留
草稿和待重试批次并显示原因。这是统一内存提交加逐文件CAS，不宣称磁盘跨文件原子事务；
异常中断可能留下部分已保存文件，原文草稿供恢复。不得以读取的旧整篇覆盖脏Session。

类型身份只接受[[^id]]/![[^id]]。旧[[#^eq-id]]、[[file#^heading-id]]等格式在解析器中可供
离线定位，运行时解析/导航拒绝；普通#^block、标题和脚注保留。公式无ID候选仍可用
[[~^eq或[[file.md^eq查找，接受时创建或复用eq-ID并写全局引用，选中候选才渲染预览。

离线工具为scripts/migrate-academic-references.mjs，先构建core：

```sh
npm run build:core
node scripts/migrate-academic-references.mjs --vault /absolute/vault --out /tmp/.agents/new-preview
node scripts/migrate-academic-references.mjs --apply-plan /tmp/.agents/new-preview/plan.json
node scripts/migrate-academic-references.mjs --restore-plan /tmp/.agents/new-preview/plan.json
```

第一条迁移命令只读Vault并生成权限受限、含完整原文的plan.json，不自动执行后两条。
执行前停止应用和其他写入者，审阅issues/renames/entries；任何issue阻止应用。实际绑定的
callout-ID改为rawtype-ID名称；唯一有效结构身份的路径#^引用改为全局引用（包括range）。
旧管道指令只在真实绑定marker、且每个token均为当前配置的已知指令时改为逗号；未知指令、
可能的标题及未解析旧身份列为阻塞，不改字面量或[|]/[|~]。无旧格式运行时兼容读取。
应用/恢复均先逐文件核对确切原文、再原子替换单文件并记录journal，拒绝覆盖后续编辑；
已到目标状态的文件可跳过，BOM/换行/权限保留。真实库计划和执行交总协调，不随浏览器渲染写库。


## boxed 变量表（2026-11-29）

右侧固定“变量表”入口及同名命令（默认不占快捷键）消费既有 equations 索引，
仅筛选真实 TeX boxed 命令的展示公式。hasBoxedCommand 跳过注释、转义和 verb 字面量；
不扫描行内数学、不推断定义、不新增索引或符号词典。普通笔记取全文，连续文档取当前分组
全部 Markdown 来源，包含未挂载章节，排除其他分组及 PDF。

面板沿 DocumentRegistry 取得来源租约，最多三个读取并发；切来源、切分组或卸载时取消
迟到结果、解除订阅并释放租约。跳转不创建ID；两种引用使用共享 copySourceContentReference
操作，按最新模型创建/复用一次、保存成功后复制。冲突、锁定、读取和保存错误显示路径/原因，
保留源会话草稿和旧剪贴板。

预览沿现有 renderMath、定义上下文与配置通知，进入附近视口才渲染，复用正常输出缓存；
不使用用于短暂光标预览的 transient。行身份用 Session.subscribeChanges 的精确补丁映射，
不以源码偏移、自动创建的 ID 或 TeX 文本充当 React 身份；两条相同公式不会交换操作状态。
普通正文修改不重挂载未变的公式，定义、配置、实际 TeX 和宽度改变仍刷新。
三个动作按钮窄屏可换行，粗指针最小44px，不仅依赖悬停。

专项：22相关单元（13筛选、9原公式）、Web类型和11浏览器交互通过；包含真实剪贴板、
离屏来源创建/保存、实际正文落点、分组切换、失败草稿保留、宏与配置刷新、重复TeX稳定身份
以及CDP触控。正式包/物理设备由统一整合验收，报告见 boxed-equations-20261129.md。


### 真实库迁移边界跟进（2026-11-29）

真实库dry-run发现标题行、块中间及公式末尾的旧callout-ID。迁移工具只在语法模型给出
唯一Callout所有者、该所有者仅一条旧ID时修复标题/中间锚点：移到同一块结尾的引用空行后，
保留原正文/标题、换行编码，使用实际type-名称；多个ID或无法归属时继续阻止应用。
应用计划生成前再次验证每条迁移ID是可解析的Callout目标。计划显式记录anchorRepairs。

公式末尾的proof-/tip-等身份属于Callout，不因邻接数学被当成eq身份；calloutAnchors只排除
真正eq-ID的公式。已有末尾公式的Callout改型因此仍能发现并同步。
2026-11-29真实STEM dry-run：235篇Markdown，29个文件、324个Callout重命名、8处锚点归位，
issues=0，尚未写入真实库。隔离夹具apply/restore与后来编辑保护通过。

## 原生表格标题宽度（2026-11-29）

实包截图复核发现单列短单元格会把caption压成一字多行。caption按固有文字宽度起排，最大宽度由当前源正文右边界和滚动视口共同约束；复用CodeMirror requestMeasure读写阶段，在挂载及几何变化时测量，不在输入事务里读布局，不新建每表观察器。引用/Callout缩进与长标题换行、窗口收窄重测均覆盖；不写Markdown或改变宽表允许横向溢出的规则。外部项目复用前仍须重新审查本项目docs/design。
