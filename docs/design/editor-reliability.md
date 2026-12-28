# 编辑器可靠性与学术写作

## 中断后续写与保存队列（2026-12-27）

续写前会先保存已经落盘的提问和部分回答。此时若内容与磁盘一致，且没有在途写入或磁盘审阅，`DocumentSession.save` 可直接返回。已有写入时仍要登记下一轮保存，即使本地内容恰好恢复到先前的磁盘版本。

保存队列在调用 `persist` 前发布共享 Promise。无更改或写入器同步抛错时，`persist` 可以在第一次 await 前进入 finally。如果先调用它再登记 pending，已完成的 Promise 会卡住后续写入，窗口看得到的续写也会缺失在文件中。回归需核对实际磁盘上的完整回答和问题数量，并保留原有版本校验与冲突审阅。

## 表格侧边添加行列（2026-12-10）

表格底部与右侧的 `+` 按钮须一次点击完成添加，即使当前单元格仍在编辑。
交互参考 Obsidian 的侧边添加行列（[1.5.3 更新说明](https://obsidian.md/changelog/2023-12-26-desktop-v1.5.3/)）；
成熟实现对照 [Milkdown 表格动作](https://github.com/Milkdown/milkdown/blob/main/packages/components/src/table-block/view/operation.ts)，
继续由当前编辑器状态与已有结构命令产生事务，不另建表格数据或草稿所有者。

`livePreview.ts` 的 `TableWidget` 原先在 `mousedown` 阻止默认焦点变化，同时在 `click` 发现
`contenteditable=true` 时直接放弃动作，因此编辑单元格期间反复点击按钮也不会提交或添加。
现在保留按下时的焦点保护，在 `click` 主动让当前单元格失焦；等待现有
`MarkdownFragment` 的 blur microtask 提交后，重新取得 `blockModel` 中对应位置的最新表格，
再调用 `changeTable`。不能直接对挂载时的旧 `TableModel` 生成补丁，也不能在草稿未提交前
销毁片段。只读、过期来源、关闭的编辑器继续拒绝写入。

单元格提交与添加动作分别保留既有撤销事务：第一次撤销只移除新增行列，再次撤销可恢复单元格。
标题、独立 ID、未编辑单元格及表后正文沿原来源保留。鼠标、触摸生成的标准 click 与
键盘 Space/Enter 使用同一按钮动作，不在 pointerdown 重复执行。验证见
`tests/browser/table-add-actions.spec.ts` 与 `tests/desktop-material.mjs` 的正式包路径。
复用其他项目实现前须重新审查本项目 `docs/design/`，不能直接复制交互和状态管理代码。

## 范围与状态

当前交付：2026-11-29，六方向与追加修复均已实现；0.1.116已安装Mac/OMEN/ROG/K70/平板。40项Callout源码退出相关回归和两端原生编辑器通过；实际移动引用迁移及安装保持已回读，锁屏下服务健康/物理触控未完成。桌面latest与Android预发布APK均已公开。后文分阶段的“待实现/待迁移/待审阅”是当时接口交接记录，最终交付以tests/reports/editor-integration-20261129.md为准。

2026-11-29 用户集中反馈，要求实际修复，并明确要求归纳成不同方向派发不同对话。起点为 Mac 主检出 `/Users/meta/Developer/Shale`、`main`，最近发布 0.1.113。本文为 PRD 1.84 缺陷修复与 PRD 1.85 已确认规则的协作入口；专项源码通过不等于正式包或设备验收。

用户随后明确要求：**“有问题就问我，不要自己瞎猜。”** 可复现的缺陷先修复；遇到无法从原文、现有实现或用户已有明确规则中确定的产品语义，先向用户提出具体问题，等待回答后再实现依赖该答案的部分。下节记录随后收到的原文规则，覆盖此前建议与待答描述；尚未回答的补问单独列出。

用户进一步要求：**“需要我确认的问题集中在这里问我，修好后统一测试、发布和更新设备。”**
所有产品问题集中交由总协调对话 `01a22848-b26d-7372-b55a-d6a9ed946b74` 提问，各方向不再直接
向用户重复询问。各方向继续必要复现与自检；广泛整合回归、正式包测试、版本发布和已有设备更新
由总协调统一执行，不单独发布安装。

用户为节省额度要求分阶段推进，随后允许**最多三个实施方向并行准备**。Callout 配置、图片、H7、编号引用C及boxed侧栏源码专项已完成；现在交总协调整合。写入、构建与测试仍依次持锁，其他方向不自动争锁；总协调统一阶段安排与最终整合测试、发布和设备更新。

用户明确要求本任务续办显式使用 **“订阅 · gpt-6.1-sol”**，模型键
`cp-pool-Z3B0LTYuMS1zb2w`；不得省略model或换成账号/API的同名gpt-6.1-sol。
已完成方向保持空闲，不因续办唤醒。此项是模型选择规则，不以工具未显示提供方推定已核验。

## 用户确认规则（PRD 1.85，2026-11-29）

1. Callout：只需把类型定义独立到可编辑文件，修改无需重新编译；有标题仍显示 `proof` 等类型。具体样式须经真实渲染图审阅；用户已批准采用“Proof 1-1 标题”，实际编号 UI 仍由引用方向实施。不要凭此前“小类”探索批量新增学术分类或改写真实笔记。
2. 编号：第一条 H1 前为 `0-x`，有 H1 后按实际 H1 次序 `a-b`；没有该种对象的 H1 仍占章号。不同对象类型分别计数，每个 Callout 实际类型独立计数，不能沿用“仅含内容的 H1 才占章号”。H7 不改变 H1 计数。
3. Caption：图片下方、表格上方，使用英文 `Fig. a-b 标题` / `Table a-b 标题`。用户最新更正：永远不自动显示图片文件名；无标题或显式空标题只保留编号。非空普通标题按原文显示，`~` 显示块 ID 中第一个连字符后的完整名称（不是文件名）。表格前 `[|]` 的标题为空，`[|~]` 显示 ID 名称；竖线前保留给 AnyBlock 指令。
4. 变量表：暂时只自动收录包含真实 `\\boxed` 命令的公式，不自动收录定义 Callout；位于右侧栏，提供跳转、显式嵌入 `![[^id]]` 与隐式引用 `[[^id]]` 按钮。不是猜测符号含义的自动词典。
5. 任意内容引用：选中文字后可用快捷键命令或右键上下文菜单，自动建立 range 引用；不以要求用户先选完整块代替任意文字需求。
6. 图片：默认保持比例，Shift 自由拉宽高，允许超正文并自动写现有 `#full`；未显式指定 fit 时，Shift 非等比拖动直接拉伸像素并回写 `#fit=fill`，保留已有显式 contain/cover；继续回写正式 width/height/scale 属性与共享历史。
7. H7：始终排除 H1–H6 自动格式化层级调整，例如 H1→H3 会压缩 H3 为 H2，但 H7 不变。不增加未经要求的 H7 专属章节/编号模型。

### 用户给定的引用语法与显示

| 输入前缀 | 搜索范围 |
| --- | --- |
| `[[^` | 全部块 ID |
| `[[xxx.md^` | 指定文件 xxx.md 的块 ID |
| `[[~^` | 当前文档的块 ID |

| 无别名引用的对象 | 显示示例 |
| --- | --- |
| 图片 | `Fig. 1-1` |
| 公式 | `Eq. (1-1)` |
| 表格 | `Table 1-1` |
| Callout | 实际类型标签加编号，例如 `Proof 1-1` |

ID 形态为 `^类型-名称`；Callout 不以 callout 作为独立类型，而以 tip/proof 等实际类型作为前缀。名称允许含连字符。稳定身份与显示编号继续分离，重排不能靠编号作为 ID。

- `[[^id|别名]]`：只显示别名。
- `[[^id|]]`：显示名称。
- `[[^id|~]]`：所有对象统一显示 ID 的名称部分，包括图片；不显示图片文件名。例如 `[[^fig-energy-balance|~]]` 显示 `energy-balance`。
- 以上引用显示与图片嵌入 caption 的空别名规则是不同上下文，不能混为同一个 fallback。

### 用户补充确认与剩余问题

- 固定结构前缀已确认采用 fig/eq/table/heading/code/html/range；名称为第一个连字符后的完整文字，例如 proof-energy-balance 的名称为 energy-balance。
- 表格标题源码由用户改为表格前的 `[|真正的标题]`，竖线前保留给 AnyBlock 指令；`[|]` 为空标题，`[|~]` 使用块 ID 的名称部分。图片及表格的标题、引用均不得回退为图片文件名；此前文件名显示规则已被本次更正覆盖。
- 变量表不收录行内公式；普通笔记取全文，连续文档取当前分组的全部 Markdown 来源（包括未挂载章节），不跨其他分组。源码专项已完成，入口与生命周期见 content-references.md。
- AnyBlock 多指令已由用户确认以后用逗号分隔：`[指令一,指令二|标题]`；单指令 `[exTable|标题]`，无指令 `[|]` / `[|~]` 不变。原管道分隔的多指令须在正式数据迁移中改写，不增加旧格式兼容读取。
- Callout 改型策略已确认：例如已有 `^proof-energy-balance` 的块改为 tip，自动同步修改 ID 和全部引用。该跨文档事务由后续引用阶段实现，本阶段类型定义配置不触发笔记改型。

既有 Vault 中实际存在 callout- ID 及其引用。迁移须从正式解析模型生成 dry-run 映射、检查重复/歧义与所有定义/引用，不能全局文本替换代码样本，不保留旧格式运行时兼容。正式数据迁移由总协调与应用版本更新一起执行，保护未保存会话和暂停的 OMEN 冲突现场；各方向只准备迁移工具/证据，不擅自写真实 Vault。

## 六个方向

### callout 编辑与类型

- 删除时偶发删不掉，或者一直停在源码状态不恢复渲染。必须用真实按键复现，检查选择、源码显隐、结构解析和事务，不靠强制刷新掩盖问题。
- 用户最终明确只要求类型定义独立可编辑，避免必须重编译；不把此前“小类”讨论推断成一批强制内置分类。
- 即使有自定义标题，也必须显示 callout 类型。写 proof 就应明确显示 Proof/证明，不被标题覆盖。类型列表及语义由此方向负责，自动编号由下一方向负责。

2026-11-29 确定缺陷批次已完成：删除 callout 后清理失效折叠 override，有自定义标题仍显示类型。
PRD1.85 当前阶段已实现 `.shale/callouts.jsonc`，可外部编辑 label/icon/color，保存通过既有配置事件
热更新。默认沿用已有类型/主题，不新造分类。设置 → 外观 → Callout 类型提供创建、打开和重载；
读取不落盘，配置无效保留本 Vault 最后有效结果并显示错误，切 Vault 清空。

共享接口：core `CalloutConfiguration`、`parseCalloutConfiguration(content)`、
`calloutTypeDefinition(configuration, type)`，server `readCalloutConfiguration(expectedVault?)`
返回 `{source, configuration}`，供索引与引用阶段共用；内置外观slot表不是类型/ID白名单。
原类型键与可编辑label分离，改label不改type/ID。

标题扩展接口：`CalloutHeadWidget` 只替换 `markerFrom..titleFrom`，其中
`.cm-callout-type[data-callout-type="<规范化原始类型>"]` 显示解析后的label；有自定义标题时，真实标题
仍是widget后的原生 `.cm-callout-title` mark。编号方向在此标签旁增加独立编号，沿用core
BlockContainer源码范围和实际type身份，不能把类型/编号写入真实标题或以label充当ID前缀。
`.cm-callout-heading` 继续拥有icon/type/title布局，折叠按钮跟随原生标题末尾，引用/公式controls
仍在标题行末。透明 `>` 和sourceLinePrefix坐标契约保持，公式前缀修复见公式方向。

本阶段16单元、11浏览器及前后端类型通过，未做广泛整合/实包/设备。真实浅/深图位于Mac：
`/tmp/.agents/shale-editor-20261129/callouts/callout-preview-light.png`、`callout-preview-dark.png`，
包含有标题/无标题、嵌套与公式，用户随后已批准采用，目标排版为“Proof 1-1 标题”。图中未伪造未来Callout编号，展示公式
仍用当时既有编号；实际Callout编号UI由引用方向接续，样式批准不代表编号UI已完成。
设计 `callout-styles.md`；报告 `tests/reports/callout-configuration-20261129.md`（上一批删除专项为
`tests/reports/callout-reliability-20261129.md`）。正式数据改型/迁移、编号与发布/设备由总协调接续。

### 编号、引用、图表标题与变量表

第二批已接渲染/三入口/别名/MCP和任意文字range，新增共享copySourceContentReference
供boxed侧栏使用；API精确签名见content-references.md。16主专项浏览器与3图片/API跟进通过，
核心/剪贴板/引用/格式化/catalog专项通过。AnyBlock无指令[|]/[|~]可用，
B2当时保留非表格[one|two]组合；用户随后已确认多指令改用逗号，C接入[one,two|标题]并迁移旧语法。
引用C已实现Callout稳定改型/全部语法引用同步、共享Session批量内存提交与Undo/Redo，
旧callout-ID、路径#^类型引用和已知AnyBlock管道组合提供离线dry-run/apply/restore。
核心接口/保存边界/操作命令见content-references.md；真实库迁移与最终实包/设备仍未执行。

核心第一批：实际 H1 / 0-x 与独立类型计数、fig及实际Callout ID、TableCaption [|标题]语法、
统一别名/英文标签纯函数已实现。8专项核心用例与前后端类型通过。UI/全库改型事务/MCP/
迁移尚未完成，不发布；后续批次继续。ContentTarget新增figure/number/type/caption/captionRange；
academicBlocks(model)提供Callout/Table的type/number/caption与绝对源码范围，配置label不作为ID。

2026-11-29 可靠性批次已修：内层结构先于外层已有 ID 选择，公式正文 detail 参与补全。
40 单元、11 浏览器、Web 类型通过；此批不代表 PRD1.85 核心规则已实现。
共享 ContentTarget/createContentTarget 接口不变。报告 `tests/reports/reference-reliability-20261129.md`。

- callout 标题自动显示如 `Proof 1-1 关于xxx的证明`；用户只写真正标题。复用现有公式编号/内容引用体系，稳定 ID 与显示编号分离，引用示例为 `^proof-yyy`。
- 图和表支持论文式标题与自动编号；标题的具体排版先形成清晰方案，沿用现有图片正式属性，避免增加第二套图片格式。
- 提供“键入任意内容引用”的快捷入口：结合现有引用命令、选择范围和目标选择器，支持快捷键和上下文菜单，不限于公式。
- “变量表”暂只收 boxed 公式，右侧栏提供定位与显式/隐式引用按钮；行内范围补问见上文。
- 编号、类型、别名和三种搜索入口以 PRD1.85 用户确认规则为准，整合覆盖完整搜索→插入→呈现→跳转/嵌入链路。

### 公式、引用前缀与粘贴

2026-11-29 公式方向源码/专项已完成：批量 quote 不再跳过公式，粘贴和手动定界符布局共用
`writing/mathLayout.ts`（原生闭合范围、幂等、保留引用/列表）；ContentClipboard 的可选
HTML 交 MarkdownView 在非源码上下文恢复完整 TeX，MathWidget 提供源码复制及阅读选区反馈。
无数学语义推断；源码/渲染/保存重开、真实剪贴板/按键等见 `tests/reports/math-paste-20261129.md`。
callout 方向无需重复修复 `>`：已确定根因是通用选中行 helper 对所有展示公式做了排除，
新增类型标签 `.cm-callout-type` 和标题源码入口保持。编号/引用方向沿用原方程模型与 ID，
复制按钮的正文不包含编号/ID，clipboard 身份重映射先于公式布局。未改脚注/图片逻辑。

用户确认原错误复制发生在 Shale 内置 ChatGPT 且启用自己的公式油猴。实际 Mac 安装是
Copy Fix 3.4.11-local 与 Advanced LaTeX Renderer 0.2.1，后者 0.3.0 待审因多站点 matches
扩展。本轮两个拥有仓库源码已经修复：`tampermonkey-scripts` 976cc0f（完整 alr 源提取）；
`chatgpt-advanced-latex-renderer` d75647f/f6ad7fa（复制按钮、实际拖选反馈），95af751 增加
同源码 `--site chatgpt` 窄资产构建。未升版本/Release/安装，须总协调统一执行，不能直接
批准旧多站 candidate。原 name/namespace/grants/connect/两条 ChatGPT matches 保留，窄资产
使用 `.chatgpt.user.js/.chatgpt.meta.js` 的固定更新 URL，默认多站构建保留且 payload 相同。

- 用户选中一系列公式和正文插入 `>`，再在前面加一行 `>` 作为 callout 首行；输入 tip 后公式前面的 `>` 消失。检查所有相关格式化、引用命令和多行公式路径。
- 多行公式从复制粘贴开始自动压成一行，文档格式化采用同一规则。保留真实 TeX 矩阵分行、原定界符、引用层级和块 ID。原始矩阵样例和保护规则见 `docs/design/native-writing.md` 的 PRD 1.95。
- 浏览器网页渲染公式的选中反馈和复制按钮由独立油猴脚本实现，经源码仓库/metadata更新器交付。不得把此需求加入Markdown原生公式；原误加实现已按用户纠正撤回。Markdown粘贴仍恢复HTML/MathML/TeX的真实源。
- 用户提供的错误复制样本（外围是展示公式分隔符）：

```latex
\begin{aligned}
\Delta G=t_-\big[
&\mu_{\ce{H+}}
+\mu_{\ce{Cl-}}\\
&-\mu_{\ce{H+}}
-\mu_{\ce{Cl-}}
\big]
\end{aligned}
```

- 截图：Vault `05附件/Pasted image 20261129054857.png`。须先查找真实图片和相关原文，不能凭样本反推用户本意中的正负号。

### 脚注交互

- 用户反馈目前不如原版好用。检查已有脚注的创建、编辑、预览、连续引用、点击到定义、返回正文、编号、重复引用、键盘和触屏交互。
- 对照成熟实现与现有设计，优先修复能复现的缺陷，提供直接可用的交互，不自行删除既有能力。未明确的新体验写出依据及取舍。

### H7 与大纲

- H7 的语义是“必然为最底层标题”，不是要求 Hn 到 H(n-1) 之间必须有正文。
- 仍独立于会自动调整的 H1–H6，不能被自动格式化重排成普通层级。
- 修复大纲异常显示与点击无法准确跳转；覆盖单篇与连续文档、包含行内公式的标题、异步高度变化和折叠。
- 截图：Vault `05附件/Pasted image 20261129054045.png`。先查阅图片和对应笔记定位具体显示问题。

2026-11-29 H7/大纲确定缺陷已实现并完成专项自检。原截图标题逐项对应真实 `01项目/物理化学 草稿.md`；灰底白框来自大纲按钮缺少原生样式重置。标题保护区检查现改为检查 marker 起点，保留合法 inline math/code/HTML 标题；catalog schema 8 重建旧缓存。H7 继续使用既有 level7 叶子层级，Header Increment / promote / demote 保持排除，不增加章节编号语义。

跨方向接口：`markdownOutline` 的 target 回调新增第二参数 `occurrence`（精确 metadata.text 同名项的零基序号）；连续文档传为 `ReadingTarget.headingOccurrence`，与真实 path/fragment 一起解析来源内范围。它只区分明确点击的同名项，不改变 wiki 标题链接原首次匹配、不改变 Heading 元数据形状或任何对象编号。连续文档复用 `navigateTo` 展开目标所在折叠区并恢复渲染，内部高度复测不抢焦点、不反复加入历史；原生源路径/会话与聚合锚点保持。
专项：20 单元、27 不同浏览器及 web/server 类型通过，含普通/连续第二个同名H7、折叠、异步前章和真实正文视口。报告 `tests/reports/outline-reliability-20261129.md`；正式包/设备由总协调统一验收。

### 图片交互

跨方向接口：新增 core `rewriteImageAttributes(model, from, values)` 产生单个 SourceChange，单属性入口保持；`imageResize` 通过 `captureImageEdit` 执行原编辑器的来源校验和事务。未改 ImageEmbed 编号/caption/alias 语义；引用阶段改图片模型时保留多属性写回与引用式 altRange。只读表格委托只用于确切 sourceRange，不能传播为任意只读片段写权限。

2026-11-29 图片方向第一批：已修复 `attachmentInsertion` 的结束选区（10 附件单元 + 23 剪贴板单元、7 浏览器通过），不修改图片模型/编号接口。普通文本 Wiki/Markdown 引用继续使用 `contentClipboard` 的 `changeByRange`。用户随后已确定默认等比、Shift自由宽高、允许超正文并自动 #full；第二批已实现正式尺寸回写、四角/边缘拉手、表格父来源委托、引用式图片以及取消/卸载清理。45相关单元、23图片浏览器和Web类型通过；真实超正文显示与连续来源保存/重挂载/重开已验证。第三批按用户答案补齐未显式fit时Shift像素拉伸及fill正式值；9相关core/12浏览器/Web类型通过，尺寸与fit同事务、Undo/Redo/保存重开及实际像素已验证。未单独发布。专项见 `tests/reports/image-interaction-20261129.md`。

- 图片允许自由缩放，交互结束后把缩放参数写回现有正式图片引用属性；撤销/重做和重新打开后保持。
- 图片粘贴后光标应在整个插入引用末尾，不能跑到 `[]` 前面。覆盖同步和异步附件写入、Markdown/wiki 图片和多项目粘贴。
- 图片标题和自动编号由编号方向统一负责，本方向只提供既有图片属性和尺寸回写的接口。

## 设计来源

修改前阅读对应已有设计：callout-styles/callout-lists/source-reveal、content-references/native-equations/reference-editor-layout、native-math/native-writing、body-headings/heading-level-commands、virtual-documents/document-navigation，以及 PRD 的图片属性约定。复杂逻辑先查成熟开源实现，保留许可和来源；复用其他项目代码前重新审查本项目 `docs/design/`，不能直接复制。

## 共享检出协作

2026-11-29 当前批次排队（本轮临时状态，后续由总协调更新）：callout 可靠性已完成
`3d614b6`、脚注 `1c0464a`、公式 `69772f4` 均完成源码批次，用户已答 PRD1.85 正式规则。
Callout图/配置阶段已完成并交给图片；H7源码批次已完成；图片fill/boxed及引用C源码专项已完成，总协调接手后续整合，写入/构建/测试仍依次持锁。未获恢复的方向不自动工作，等待总协调明确阶段安排。
未轮到者停止自动争锁等待器，收到明确交接后再原子 `mkdir`。Callout 样式已批准采用“Proof 1-1 标题”；未显式fit时Shift像素拉伸已获答并实现。其余新增问题仍集中总协调。

- 六个对话使用同一主检出，最多三个已恢复方向并行准备；其余暂停。写入与测试严格按明确顺序依次持锁，不创建或切换分支，不重置他人改动。使用独立临时文件名，临时文件统一在 `/tmp/.agents/shale-editor-20261129/`。
- 对仓库的任何修改、core 构建、浏览器/实包测试、提交和推送前，必须原子获取目录锁 `/tmp/.agents/shale-editor-20261129/repo-write-lock`（`mkdir` 成功才持有）。在锁内写入 owner 文本，标明对话方向和目的；完成当前完整修改/验证/提交批次后释放。不能删除别人持有的锁。未恢复的方向保持暂停；获准并行准备的方向只读或在独立临时目录准备，不自动争锁，收到前序明确交接后才原子获取。未取得锁不得改仓库或运行构建/测试。
- 初始 PRD 1.84 范围已建立。每个方向在持锁后更新自己对应的设计、计划勾选、当月日志与专项报告；跨方向接口变更写入本文，先检查其他方向已落地的接口。禁止通过整文件恢复或覆盖解决共享文件修改。
- 各方向提交自己的已验证改动并推送当前分支；提交前检查 status 和 staged diff，只包含本方向文件/片段，文档条目与 commit 标题对应。
- 各方向不单独提升版本、发布或更新日用设备；统一整合检查后由总协调对话执行最终构建、签名、发布、部署。这样落实项目“完成值得提交的更改后提交、构建新版本上传 release”的要求，避免六份未整合版本互相覆盖。
- 不修改代理，不修改真实 Vault 笔记来掩盖缺陷，不恢复已暂停的 OMEN 同步。截图和真实样本只读，测试使用隔离 Vault/profile。全局软件或环境修改仍须用户授权。

## 脚注方向接口（2026-11-29）

- 用户已答：重点是插入/编辑不好写，要求检查 Obsidian 程序。已只读比较 OMEN 1.15.0；本批
  增加原位编辑浮窗及 `[^` 复用/新建补全。脚注侧栏列为对照差异，未纳入本次工作区变更。
- `markdown-core` 的 `footnoteBody/changeFootnoteBody` 只处理既有 Footnote 的正文范围与容器
  缩进；`footnotes`、原 ID、显示编号、fragment 和公共内容引用接口不变。
- 渲染器 `footnoteEditor` 沿原 DocumentSession 编辑，供原生插入/编辑命令、菜单与预览调用；
  不使用局部草稿覆盖整篇文件。各方向调整 shared MarkdownView/suggest/linkPreview 时保留此入口。

## 验收

专项用例要包含本次原始复现和编辑→源码→渲染→保存→重开的往返，不仅断言 DOM 存在。共享编辑器变更最后统一运行类型、相关单元/浏览器、桌面 WebViewer/用户脚本、正式包原生交互回归。以实际运行结果标记完成，未验证的设备或交互明确保留。


## 总协调追加修复（2026-11-29）

用户确认偶发不渲染的是TeX行内定界符\(…\)，让直接检查代码；另反馈从首行标题开头
复制时漏#。已真实复现标题鼠标选区起点和公式链接/注释排除范围增量缓存两项缺陷，源码
修复并通过43相关单元、13浏览器/Web类型。其他Markdown标题/强调/链接/代码补全同路径
已检查，未观察到同类失效；不将这些结果夸大为所有历史操作已复现。报告
`tests/reports/incremental-render-clipboard-20261129.md`，正式包和设备仍统一验收。

## 统一交付（2026-11-29）

PRD1.84/1.85及追加增量/标题复制修复随0.1.114正式发布；813单元/151不同浏览器、Mac/Windows正式包编辑器与WebViewer通过，三桌面真实笔记已停写迁移并原位更新。Mac脚本已通过正式管理入口更新Copy Fix3.4.12-local和Renderer0.3.2原ChatGPT范围资产，GM/身份/权限保持。六个实施对话结束，不自动恢复；Android设备未连接，更新与真机回读继续留在计划。详见tests/reports/editor-integration-20261129.md，不能用源码专项或发布资产替代设备验收。

## PRD1.86纠正（2026-11-29）

用户指出截图中Markdown复制按钮越界，以及公式内中文实际字号不同。油猴隔离入口未改，
误加的是另一份原生UI，撤回这份UI；独立脚本0.3.3修复网页权限被拒绝的copy回退，不扩大
宿主或GM权限。Markdown修复实际ex测量，按字形几何验收。0.1.115旧候选仅含表标题，
尚未发布安装，统一重建含本次纠正的最终候选；已发布0.1.114保留历史资产。

## 2026-12-02 手写脚注点击编辑

- 实时预览的脚注上标普通点击直接打开原位编辑浮窗，浮窗锚定被点击的上标。正文光标和滚动位置保持；修饰键打开、阅读模式点击定位、脚注定义/回跳链接沿用导航。
- 手动输入 `[^id]` 时不要求先写文末定义。首次点击或从预览点“编辑脚注”时，通过当前完整笔记的 DocumentSession 查找最新身份；仅缺失定义时追加同 ID 的空定义，再编辑正文。已有定义不重复创建；重复定义继续禁止写入。
- 异步取得会话后重读完整源码，检查冲突/锁和片段范围；追加前用既有 Markdown 模型确认新定义确实可编辑，未闭合代码块等情况报错并保持原文。沿用共享撤销/重做与保存，引用 ID 不随显示编号改变。
- 缺失定义的悬停预览也提供编辑入口。此前仅为 resolved 脚注提供入口，导致用户只输入标记时始终看到“未找到链接目标”。
