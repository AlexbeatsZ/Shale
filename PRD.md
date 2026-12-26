# PRD — Shale

> Changelog 1.204（表格公式分隔符）共享 Markdown 表格语法及单元格源码模型识别同一行内完整 TeX 定界范围，公式内裸竖线保持原义；单元格编辑仅转义公式外新增分隔符，不改写已有笔记或 AI 回答。未闭合公式不跨行吞并后文，闭合后即时重新解析。

> Changelog 1.203（保存同步可靠性、长 HTML 跳动与跨块选区、全面审查修复）① 隔离库外应用数据路由（`/api/uistate`、`/api/drafts`、状态查询）与只读请求不再被文件同步租约直接 409 拒绝或计入写阻塞，Git 仅在本地提交/合并期间持写锁，过滤 `.tmp-*`/`.DS_Store` 并消除自写回声与 `fileSyncEngine` 同进程锁自撞，接入桌面 `powerMonitor` 休眠唤醒宽限期与保存 `VAULT_BUSY` 静默重试；② 新增指针手势期间的 `pointerRevealSelection` 自动显隐冻结，并更新 PRD 1.111：非空选区完整覆盖整个渲染图块/展示公式时保持渲染不展开源码，移除 `BlockWrapper` 的易变 `data-source-from` 防止上方输入重载 iframe，补齐 HTML 嵌入高度缓存/`estimatedHeight` 与 `.cm-scroller` `overflow-anchor: none`；③ 修复浮窗聚焦 DOM 重排破坏 `<webview>`/`<iframe>`、浮窗 WebViewer 焦点/快捷键错位、视口裁剪及账户管理/Agent 插话竞态；④ 根治 `search-core` 拼音缓存与大库启动 OOM、未闭合 `$$` O(N²)、MathJax 空白竞态、`\right.` 误删与 PDF 缩放重排；⑤ 收口路径穿越/全库删除、Callout SVG 白名单、插件代理 SSRF、Git 参数注入、Android 锁屏 `healthz` 超时与 `spawn git EACCES` 循环。

> Changelog 1.202（Agent Page 保存与公式容错）最终回答优先原样写入；仅在消息边界被未闭合的代码围栏、展示公式或 HTML 块吞掉时尝试补齐结束符，仍无法区分消息边界才局部或整体使用纯文本围栏。公式源文不在存储阶段修补，渲染阶段仅在 MathJax 返回 merror 后重试已知的缺失花括号和 mhchem 光子下标模式。流式临时尾部隔离、续写恢复和消息身份核对保持不变。

> Changelog 1.201（Agent 浮窗正式接入）移除旧开发样机 `/__agent-floating-test`，在工作区原生落地浮窗层 `FloatingLayer`。支持从 Markdown/PDF 选区「在浮窗中问 Agent」、顶部入口/命令/文件树打开真实 Agent Page 或文档浮窗、标题栏自由拖动与八向缩放、拖到顶部标签栏精准收起（不打断当前页面）或一键转为标签页打开，以及按住 Command/Ctrl 拖动标签页转回浮窗；浮窗与标签页共享同一 `DocumentSession`、`conversation`、视图模式与阅读位置，并随工作区持久化和重命名同步。见 docs/design/agent-floating-window.md。

> Changelog 1.200（墨笺笔记阅读）沿用现有 `view_document` 工具，Mac 已授权的 `.mojian` 文件由墨笺原生引擎只读导出分页 PDF 字节，再复用信息、文本、检索和区域渲染。仓库限定权限不自动扩大到笔记库的隐藏资产；不新增 AI 工具，不创建笔记附件或修改原文。

> Changelog 1.199（原生 Context MCP 课件阅读）保留现有公开工具名称，PDF 阅读接口同时支持 Vault 内 PPT/PPTX 的元数据、大纲、文字、搜索及整页/区域渲染；新增 PDF 位图对象枚举与对象渲染。复用 Agent 的分页资源及引用，不扩大文件访问或修改权限。

> Changelog 1.198（桌面学习助手远程 MCP）用户需要多个网页账户共用 URL。独立启用的 HTTPS 入口经 OAuth 授权，只提供本机学习助手工具、已批准的扩展和选配的 codex-plus。按仓库与当前权限逐次校验，完全访问不追加本机确认。按连接撤销，原生审阅 MCP 和其他本地接口不经此入口公开。

> Changelog 1.197（对话恢复与回答详情）工具阶段失败仅重试，保留问题图钉和公开进度。历史摘要独立生成，预算不足先缩减旧工具结果，已产生的正文不得拼接新回答。回答末尾悬停显示提问时间、各次请求实际使用的账户（别名优先）、用量和工具次数。诊断只写脱敏指标。

> Changelog 1.196（模型指纹测试）桌面 Agent Page 底部「额度」旁新增「测试」。用户明确选择来源和模型后，交由本机 codex-plus 在后台采样，展示 Dubias 匹配和测试历史。

> Changelog 1.195（大库启动与搜索）大型笔记库优先开放目录和笔记读写，全文索引分批建立。跳过可能耗尽进程内存的整库 JSON 缓存，搜索范围和结果语义保持不变。

> Changelog 1.194（学习请求自动恢复）桌面学习对话遇到临时服务错误或断流时自动重试当前模型步骤，复用已完成的工具结果。显示重连进度并允许停止，失败保留可恢复片段。

> Changelog 1.193（学习回答元信息悬浮）每条新问题保存提问时间，回答保存实际使用的账户来源。学习对话中的回答标题悬停或键盘聚焦时显示这两项信息。旧消息缺失字段时保持原有标题和正文，不推测历史值。

> Changelog 1.192（对话移动与中断）插话保留本页公开处理过程，重试和续写保留可编辑的原引用。桌面长期记忆按来源问题当前目录核对，跨项目移动后停用旧范围的事实和受影响的自动摘要，不自动转移到新项目。

> Changelog 1.191（单设备同步一致性）同步开始前在本地同步锁内重新读取持久检查点。应用重启、热重载或本地服务交接时，旧内存状态不得把同一设备已经提交的内容误判为双向冲突。单设备持续联网编辑的验收要求为连续保存不产生同步冲突、待收或待发队列。

> Changelog 1.190（Agent 浮窗交互样机）学习对话增加一个独立的临时工作面方案。浮窗可在当前内容之上自由移动和缩放，保留同一会话继续追问，拖到顶部标签栏后转为标签页。标签页普通点击只切换，按住 Command 拖动并释放可转回浮窗。正式接入前先以开发样机验证窗口层级和两种形态互转的交互。

> Product Requirements Document
> 补充（2026-12-05 同步动画尺寸）：底部同步状态沿用现有几何形变动画，使用与紧凑状态栏匹配的16px容器，内部形状按相同比例缩放；通用/紧凑加载仍为48/28px。同步前后不改变底栏高度，不添加可见加载配字。平板本次获准原位更新，保留笔记、配置与工作区。
> Phiên bản: 1.202 · Cập nhật: 2026-12-26 · Trạng thái: Draft
> Changelog 1.189（Agent 后端可信本机与记忆可靠性）记忆按交换和候选事实过滤敏感内容，数学与代码事实可保存；完全访问下可访问选定的本机/局域网网页与模型服务，支持选定共享目录软链，MCP 工具包按实际启动配置识别格式变化，工作成品与目录规则允许正常本机流程，恢复完整目录工具与 128 KiB 提示词预算。
> Changelog 1.188（粘贴公式源码保护）删除会把逗号或句点后数字误判为残留脚注的粘贴规则。粘贴和格式化不得改写公式源码中的 `n_{A,0}` 等合法 TeX 内容。
> Changelog 1.186（恢复带图回答与打开本地成品）历史对话中因本地图片误包成代码的正文自动恢复阅读排版，原文件不变。新回答在流式和保存时直接展示本地图片。学习回答中的本机绝对路径、`file:` 和 `sandbox:` 文件链接由用户点击即可用系统默认程序打开。用户可将链接文件一键复制到当前笔记库并在 Shale 中打开，不因模型工作目录的隔离而阻断用户自己的文件操作。
> Changelog 1.185（阅读与生成文件）显式双链可打开 .shale-agent/outputs 下的对话成品。长草稿和问答双向滚动、流式保存与重载应保留阅读位置，图表引用应排版公式。
> Changelog 1.184（学习对话可靠性）手动上翻立即暂停底部跟随，重排只补偿内容位移，后续高度变化不得把阅读位置拉回底部。回答期间发生无冲突的外部文件重载时，仍以最新会话版本追加回答。工具阶段前已经展示的公开回答片段在失败后可直接继续写，私有思考不会进入草稿。草稿编辑器按真实对话路径解析附件和内容引用。
> Changelog 1.183（回答实时写入）正式回答分批原位保存到 Markdown，完整图表可在生成中引用，已发布身份不变。中断续写复用消息，重新回答保留原文。源码模式显示普通文本。
> Changelog 1.182（强调范围）粗体、斜体和高亮统一将尾标点置于结束标记外，整句也适用。保留句中标点。
> Changelog 1.181（消息阅读与引用）阅读视图以透明细框标出每条消息，左上色点和正文同字号的彩色粗体标题 Question n-1、Answer n-1，回答附服务名、加粗模型和首字母大写的强度与括号内详略。消息引用使用 Msg. (Q-n-1) 或 Msg. (A-n-1)，跨文件加文件名。对话视图与存储格式不变。
> Changelog 1.180（长期记忆）AI 按学习内容动态创建、复用与调整主题，保留每条事实的来源和日期。自动维护全局和当前项目各自的 memory_summary.md 与 MEMORY.md，支持查阅、手改、纠正与遗忘。遵守原有权限、审核与检索预算。
> Changelog 1.179（格式化与嵌入）格式化沿用列表项的实际标记位置及跨段范围。独占行图表在预览与源码中使用同一可用宽度。学习对话格式 3 使用独占行 @名称{键=值;键=值} ^msg-…，参数紧排。源码突出角色与参数，整行禁止格式化。保存须保留消息身份、图钉和既有引用。
> Changelog 1.178（引用与排版）显式实例在宿主独立计数，隐式链接取本笔记同一对象的最近前置实例，缺失则显示源文件名/原编号。独占行块 ID 隐藏时零高度。Callout 标题末尾可连续组字，已发送引用折叠仅保留标题栏。分段句号可选，加粗末尾标点外置。显式引用前后留空行，连续紧邻的多个嵌入视作同一组。
> Changelog 1.177（连续阅读与写作）普通大纲直接定位当前分屏，系统窗口跟随标签。流式回答局部隔离不完整内容，生成、继续与恢复不设应用层累计大小上限。实时预览光标进入时显示块 ID，编辑时复用移位公式。按写作配置处理引用、展示公式、结构空行和中英文标点。普通复制、剪切和粘贴不附带 Shale 格式数据，不改写引用身份。离屏保留已解析的独占行图表引用，H7 与水平线共用正文边框。每条已保存的回答可创建保留到此为止历史的独立分支。
> Changelog 1.176（组合输入）紧跟行内代码、强调和删除线结束标记输入中文，预编辑、确认或取消均不得隐藏或改写原有正文。提交后恢复正常的定界符显隐，撤销和重做只影响本次输入。
> Changelog 1.174（Mac 学习对话存储）学习对话的本机密文经固定签名钥匙串助手读取，旧值成功解密及验证后迁移。
> Changelog 1.173（学习对话指令与工作区缓冲）Agent Page 支持 `/compact`、`/rename` 和 `/dive`。`/compact` 标记下一轮发送前强制重建历史摘要，`/rename` 支持手动标题及 `/rename auto`，`/dive` 用当前 Agent Page 的整页引用创建新对话并替换当前标签。文件树单击替换当前页面，Option/Alt+单击在中央后台加入新标签而不切换当前页面。分屏关闭真实页面时先以主页作为缓冲，关闭主页才结束分屏。复制 Shale 引用时同时写入纯文本和独立的 `application/x-shale-reference` 剪贴板格式。
> Changelog 1.172（学习对话阅读位置）发送、重试和继续写保留用户发送前的阅读位置。只有原本已跟随底部时才继续跟随生成内容，阅读早期消息时不再因新一轮追加而跳到结尾。
> Changelog 1.171（原文可视引用）笔记与学习回答从原 PDF、PPT、PPTX 展示整页、矩形或 PDF 内嵌位图，阅读器可选页框选并复制引用，不另存图片。实时预览编辑图片或分页引用时保留渲染。回答须附原文引用。
> Changelog 1.170（页面底色复用与标签阅读位置持久化）PDF/PPT 与连续文档滚动区域复用页面基色（浅色/深色默认与自定义页面色），页面反色继续映射至该实际底色；工作区自动持久化当前已打开标签页（中央及左右侧栏的普通笔记、学习对话、连续文档、独立 PDF/PPT 与纯文本文件）的上次阅读位置，关闭标签页即清理，不向文档源码写入标记。
> Changelog 1.169（高亮框线与选区配对）行内高亮（`==…==` 与 `<mark>`）改为无底色纯实线框（复用 LaTeX `\boxed` 样式，深色纯白、浅色纯黑，随页面对比度自适应），并与粗体、斜体、删除线、代码、链接及行内公式嵌套连贯成框。选中文字后输入 `=` 在选区两侧包裹 `==`，输入 `$` 在选区两侧包裹 `$`。
> Changelog 1.168（嵌入表格与标题格式化）单表引用在只读展示时收起分隔行、锚点与加行预留空间。文档格式化默认移除 H1–H7 内重复的 Markdown 加粗标记，保留斜体、公式和正文。
> Changelog 1.167（图内公式与淡填充）静态 SVG 围栏和附件中的本地 use 实例按各自坐标排版定义内的公式。学习助手为 Mermaid 节点着色时以描边色作 8% 不透明度填充，文字随主题。
> Changelog 1.166（H7 与引用样式）正文内小标题（H7）改用完全左对齐与全宽 1px 细灰底线，大纲同源显示 1px 全宽底线，行号列同步顶部留白；普通引用（`>`）改用与 Callout 同源的中性灰框（深色 +7 / 浅色 −5）配内侧 3px 淡灰左缘，嵌套引用与引用内代码块、流程图、反色媒体进入内嵌层背景。
> Changelog 1.165（只读 Vim 与文件定位）阅读视图及学习对话共用 Vim 操作。支持计数、翻页、移动、搜索、标记、文本对象、可视选区及寄存器。剪切或替换范围的命令复制该范围，其他修改命令无效。提问框和可编辑笔记保持原有行为。文件面板定位改为单次动作，按当前聚焦页重复定位，不保存开关。
> Changelog 1.164（学习对话来源）上轮提示词与记忆显示短别名，点击打开对应原文件，省略全局和项目标签。
> Changelog 1.163（学习对话大纲）右侧大纲按轮次展示问题摘要，可收起本轮标题。点击轮次定位问题，点击标题定位消息正文中对应的标题。同名标题独立定位。
> Changelog 1.162（学习对话处理过程）同一问题多次调用工具时保留已向用户展示的进度。运行命令显示首行预览，展开可查看多行命令和工作目录。
> Changelog 1.161（页面与渲染表格导航）新建页面保持侧栏状态。学习对话沿用笔记的侧栏悬浮覆盖。退格清空所选单元格，Delete 删除完整行或列。实时预览、阅读、学习对话按格内显示行及列移动。插入模式方向键跨格编辑，普通模式用 hjkl。跳过渲染图，保留源码模式。Windows 普通与可视模式通知外部键位工具。
> Changelog 1.160（分屏摘抄源码）学习对话与笔记按选区插入原始 Markdown，保留公式、链接、代码和格式。PDF、PPT 使用文字层，网页按可获得的标记和公式源转成 Markdown。
> Changelog 1.159（学习对话 Vim）启用 Vim 时整条问答记录默认获得只读键盘焦点，可跨消息移动、翻页、选取并复制到共享寄存器及系统剪贴板。输入框保持普通编辑。Mac 笔记和对话的 Vim 普通、可视模式可向 Karabiner 报告按键归属，左 Option 保留原始组合。
> Changelog 1.158（场景操作与分屏摘抄）同一操作可由快捷键和右键菜单触发，必需对象与分屏条件固定，按场景配置。笔记、学习对话和内置网页选文可直接插入另一栏可编辑页面光标处，保留来源位置和焦点，目标原文不删除。
> Changelog 1.157（链接快捷操作）指针位于笔记内链时可用鼠标或组合键打开，分屏可单独绑定。Command/Ctrl 左键及中键按顺序在中央末尾后台追加，保留原页与分屏，初次显示时定位目标。新侧栏标签默认不绑定。
> Changelog 1.156（外部 MCP）桌面按设备开关，关闭后停止隧道、自动重连与 MCP 工具访问，保留配置和学习对话。Mac 钥匙串授权独立于主程序更新，拒绝后暂停自动重试。
> Changelog 1.155（侧栏拖回中央）可将左右侧栏的页面标签拖回顶部标签栏或中央页面，支持放入现有分屏及向右、向下分屏。
> Changelog 1.154（问 Agent）从笔记或对话选区新建学习对话，固定选段并与来源标签换位。
> Changelog 1.153（对话选区）在问题或回答中划选文字，原对话与新对话都能预览并固定该段。
> Changelog 1.152（学习对话导航）左侧切换和新建对话，右侧定位轮次。两组控件沿消息区的水平中线对齐。
> Changelog 1.151（局域技能与重试）一级项目 Prompts/Skills.md 按 ID 双向覆盖全局技能的自动候选资格。已中断回答可从片段续写或重新生成，历史回答重试保留原文和引用。
> Changelog 1.150（学习对话交叉引用）流式及找回预览延续整页编号，引用按最近的前置定义显示。正式追加前只为重名公式、表格、HTML、代码块和 Callout 分配数字后缀并更新本轮对应链接。命名与引用提示可编辑。
> Changelog 1.149（学习对话阅读）回答可选择和复制，按块复制 Markdown、显式嵌入及隐式链接，引用不写回原文。回答在对话和笔记嵌入中保持只读。
> Changelog 1.148（图内排版）学习对话和笔记中的 HTML、内嵌 SVG、独立 SVG 和 Mermaid 图形使用正文排版，数学标签复用仓库 MathJax。高分式按实际尺寸进入流程图布局，代码编辑保持等宽。
> Changelog 1.147（页面颜色）外观设置分别保存浅色和深色页面基色，自动生成文档层次并预览。SVG 图片读取原始内容，编辑器仍读取文本快照。
> Changelog 1.146（学习对话）闭合静态图即时显示，使用笔记页面色。长回答仅在持续无进展时超时。
> Changelog 1.145（长期记忆）保存回答后空闲提取，按来源整合、纠正和遗忘，分全局和一级项目按需检索。工具说明等模板放入 Prompts，设置可查看各阶段最近请求。任务提示词统一在 Prompts/Tasks，创建技能按需注入。对话左上显示相对路径，右侧加号同目录新建。每页保存推理强度，设置可指定新对话默认值。
> Changelog 1.144（学习对话）只接收原生工具调用，过程可展开回看，工具不可用时继续文字回答。
> Changelog 1.143（学习对话）右侧圆点按打开顺序收集对话，支持原位换页与拖动排序。
> Changelog 1.142（学习工具）精简通用工具，增加图片与 PDF 视觉阅读、联网搜索、计划与提问、按需发现本机扩展。
> Changelog 1.141（学习对话）发送后立即清空输入框，停止或失败可重试，区分未报告缓存与零复用。
> Changelog 1.140（对话绘图）支持内联静态和交互图形，按对话区分本机工作目录与跨设备成品。
> Changelog 1.139（学习对话）学习对话复用笔记编辑器，支持分级权限、本机工具、一级项目提示词、用量与轮次导航。
> Changelog 1.138（对话标题）首次有明确主题的问答完成后自动命名默认文件。
> Changelog 1.137（对话图片）粘贴图片时保存到附件目录，输入框可编辑图片引用。
> Changelog 1.136（学习技能）支持在学习目录内维护独立的 Markdown Skill，并在发送问题时按需加载。
> Changelog 1.135（学习目录）可单独指定对话目录，学习和压缩提示词支持直接编辑 Markdown。
> Changelog 1.134（共享推理）支持由 codex-plus 调度学习请求，独立选择推理强度和回答详略。
> Changelog 1.133（整页对话）默认携带整页消息，接近模型窗口时自动压缩较早历史，保留 Markdown 全文。
> Changelog 1.132（学习对话）在本地 Markdown 增加 Agent Page。授权仅用于用户选定的模型推理，保留现有个人 Vault、外部 MCP 和审阅边界。
> Changelog 1.131（括号快捷键）为免去单独选中括号的步骤，四个成对括号命令在无选区时只以光标紧左侧的括号字符定位，替换或删除匹配的一对。左侧没有括号时静默忽略。已有选区规则不变。
> Changelog 1.130（混合行号）原相对行号模式改为混合显示，光标行显示从 1 起算的源码绝对行号。其余行仍显示带方向的相对距离，折叠与 Vim 计数规则不变。
> Changelog 1.129（编辑行号）行号在正文左侧右对齐为一列，H1–H6 标记与折叠按钮保持在行号右边，紧贴标题，设置可切换从 1 起的绝对行号和以主光标行为 0 的相对行号。上方依次 −1、−2，下方依次 +1、+2。保留关闭选项，折行不增加计数。相对行号与 Vim 计数移动按可到达的逻辑行计算，关闭的折叠只计首行，交互表格与属性面板隐藏的源码不计。沿用 gj/gk 的屏幕行和原生 Ex 命令语义。
> Changelog 1.128（启动与引用）：桌面服务就绪后自动连接已配置的 MCP，失败退避重试，休眠恢复和异常断开后重查，退出取消。连接状态跟随真实轮询。全库引用补全中匹配的本笔记公式、图表等优先于其他笔记，保留指定文件范围。行号沿用现有编辑器设置。
> Changelog 1.127（MCP）：桌面手动连接将系统为 OpenAI 选择的回环 HTTP 代理仅用于隧道控制面。本地就绪不代替成功轮询；连接状态须同时检查控制面，失败不自动重试或改全局设置。
> 补充 1.126（引用与组合输入）：实时预览里手打及命令创建的引用在分隔空格后隐藏标记，正文和预编辑文字保持可见。组合结束事件丢失后，后续普通输入恢复补全和语法显隐。
> Changelog 1.126（分屏切页）：快捷键换页后键盘焦点跟随选定栏的目标网页，包含首次打开、保留的页面和两侧互换。保护新焦点及未完成的输入，诊断可区分运行中的网页实例。
> Changelog 1.125（Mac 中文输入）：网页与笔记在可编辑焦点下检查原生输入上下文，失联时保留选区并有界恢复，保护组字及用户新焦点。Vim 快速返回插入保留正常切英文，手动选源和新组字优先。仅本机内存保留有限状态事件，按需导出，不收集输入内容。
> 补充 1.124（界面排版）：主页、设置、菜单、侧栏、对话框、状态栏、审阅等处按文字用途共用应用字阶，窄屏沿用同一套字阶。笔记正文、审阅候选正文和其他内容视图保留对应阅读或渲染规则。先前变更日志中的具体字号、圆角、描边与动效参数记录当时的实现。详见 `docs/design/material-expressive.md`。
> Changelog 1.124（审阅界面与文件操作收敛）：替换组件或模式时，同次删除被替代实现、内部兼容分支、回退路径与旧模式开关，延续现有能力和仍受支持的外部契约。磁盘、原生同步、MCP 的正文审阅共用界面外壳和动作层级。没有预设答案的审阅选择应呈现同等权重，明确各自结果。仅待处理差异显示块数与相关图例，恢复草稿和最终写入各自显示状态及重试。工具条使用应用界面字体和主题语义色，候选正文保留阅读排版，移动键盘留白仅属于主编辑器。可在当前视图处理的故障只显示行内状态，后台或无行内入口时显示对应通知，同一会话与版本成功后清除该失败。文件树、目录页、书签和最近文件使用唯一的内部路径数组拖放协议。保存 Git 连接后可克隆至仅有应用连接配置与本机工作区快照的 Vault；现有仓库无 origin 时按已配置的远端修复首次备份，保留历史和自定义远端拓扑。
> Changelog 1.123（文件与保存可靠性）：文件树及标签的创建副本与复制粘贴共用磁盘复制，文本和附件保留原始字节，同名换名且排他创建。Callout改型更新Markdown的实际引用并校验参与文档的冲突及移动锁，重复ID仍阻止提交。文档会话按确切Vault相对路径读取，链接解析继续负责候选定位。差异按钮按当前块位置处理，迟到磁盘读取不能回滚已确认保存。冲突期间继续备份本机编辑，离开冲突标签时尝试刷新草稿，失败时保留当前会话及常驻提示。磁盘与同步审阅保留逐块选择，最终写入失败可单独重试。Git保留现有锁及用户配置冲突，分别报告拉取失败、真实冲突和已完成的操作。写作设置输入按600ms自动保存，离开时刷新，失败可重试。格式化规则详情显示说明的正文和样式，搜索使用同一说明的纯文本。
> Changelog 1.122（反馈合并）：手机 Git 状态准确区分缺少运行环境、未启用、未初始化与读取失败，不擅自改变 Git 配置；标题和列表的显式格式快捷命令互斥，列表切到 H1–H7 时移除项目符号/编号/任务框，标题切到列表时移除标题标记，保留正文与缩进及一次撤销；标签颜色再次选择当前色即解除分组，删除单独的取消分组动作；修复表格侧面加入行/列按钮的实际指针命中和响应。ChatGPT 纯布局层次图的复制由独立 AI Chat Enhancer/Copy Fix 脚本负责，复用完整程序导出，不改写用户旧笔记。
> Changelog 1.121（MD3复查修复）：用户审阅后决定操作提示改用Material inverse-surface/inverse-on-surface（暗色主题为浅底深字，撤销PRD1.109的不反色要求）。所有普通加载（PDF、分页文档、网页、附件、目录、公式列表、MCP、状态栏保存、文档内公式/图表/链接预览/查询块/脚注、桌面启动页与Android启动页）统一为无配字几何形变动画，短于阈值的等待不闪现，内容出现时淡入。弹窗、菜单、提示条、侧栏抽屉与遮罩、命令面板、手机设置分类↔详情及中央标签切换使用Material 3运动规范（emphasized/standard曲线、进出场与共享轴/淡入过渡），减少动态效果时立即完成。形状回到设计令牌刻度，对话框28px与文字按钮、Outlined文本框、10%按压状态层与3px焦点框，关系图谱开关与设置开关统一。设置统一为即时生效与行内错误反馈，单一主操作，设置搜索覆盖具体设置项，分类按任务重排且“关于”置底，插件设置入口与分类同构，删除手机设置标语，外观增加跟随系统深浅色并按颜色来源渐进显示控件。桌面紧凑尺寸、顶部标签形态与无阴影浮动侧栏保持不变。
> Changelog 1.120（附件清理与脚本更新交付）：按实际Markdown/HTML/CSS/JavaScript语法收集附件引用，交互播放器字符串不跨语言误扫；对真正动态附件路径、解析不完整及未保存内容仍保护，短暂写入等待后复核。清理通知区分尚未执行、已收到结果和执行响应丢失。同权限用户脚本手动检查后自动安装，手动检查不推迟自动周期，扩大权限仍待审阅。三项独立对话成果随0.2.11统一交付，不新增应用自身安装器或改动真实附件。
> Changelog 1.119（括号命令与退出可靠性）：Option/Alt+[、Option/Alt+(、Option/Alt+{ 将选区内最左侧括号及其匹配项替换为方/圆/花括号，Option/Alt+- 删除这一对；选区可跨多个字符或包含右括号，匹配项可在选区外，嵌套内容原样保留，操作一次可撤销。TeX外围定界符与正文、公式内部括号均支持，匹配不存在时不修改；通过统一命令及可编辑快捷键提供，Vim各模式一致。正常输入不再承担快捷替换需求。桌面退出只有窗口实际接受关闭后才停止本地服务，取消关闭保持页面可保存与切换。
> Changelog 1.118（编号搜索与内容缩放反馈）：公式引用补全按正在输入的编号前缀匹配，输入6-1继续显示6-10、6-11、6-12等，三个范围入口和已有/未有ID公式一致。HTML拖动直接调整可见内容边界，避免固定外层视口与内层卡片各自变高；保留宽度重排、八方向缩放、Shift自由调整与可撤销的来源属性。公式快速替换按实际输入路径核验并补齐。
> Changelog 1.117（文本与文件操作反馈）：普通文本与代码文件可直接打开编辑，包括HTML、Python、TXT及未知文本扩展名；复用文档会话、保存/撤销与冲突审阅，使用CodeMirror语言目录按文件名高亮，不运行Markdown格式化或代码。HTML保留隔离预览及源码切换，链接悬停不能误报不支持文本。文件树拖放使用有效目标目录、完整行命中、悬停展开与边缘滚动，落点和高亮一致；多选、自身/后代保护保留。底部原生同步与Git同步复用同尺寸图标容器与几何加载动画，Git使用分支标识。查明并修复网页交互图导出遗漏，实际样本和无法提取的边界分别记录。
> Changelog 1.116（开发笔记反馈）：格式化及粘贴保护HTML程序、引用路径和属性，不穿透嵌入修改来源。HTML字体沿正文预设，ID不能被全宽内容挤成竖列。删除公式转换按钮，行内公式不显示任何按钮；提供光标所在公式切换命令，并增加可关闭的TeX括号成对替换：选中一个定界括号替换为另一种时，同步更新另一端。带eq身份的独立公式仍禁止直接转行内。表格加列范围从表格表头开始，删除表后续写箭头；自动格式化将文档末尾统一为恰好一个空行，保证文末表格可以直接续写。图片与HTML的四边及四角均可缩放，默认保持容器比例，Shift自由调整宽高；HTML宽度变化重排文字，显式height控制视口高度并允许内容滚动，未指定高度仍自动测高。网页输入故障对照Obsidian及Electron焦点实现，修复须有实际原生输入证据。
> Changelog 1.115（HTML与编辑交互可靠性）所有HTML内容使用独立html类型、HTML章内编号与引用名称，不计入Fig.；附件、HTML围栏和原生HTML共用结构身份/引用。HTML嵌入复用已有属性语法调整容器宽度并排，内部重新排版、自动测高，正文及H1–H6字体大小沿用笔记预设。转换文件入口加入既有复制/链接/源码控件组，复用现有转换事务；检查同类控件与动作重复实现。表格工具与标题同行靠右，加列在右侧、加行在底部，保留单元格/拖动/引用操作。连续撤销不得造成渲染器白屏，粗体闭合边界回车不得拆开闭合标记；命令面板提供当前笔记删除并复用回收站动作。交互图表操作不得因宿主刷新丢失实例或状态。侧栏各面板折叠与滚动状态在所属文档标签关闭前临时保留，隐藏、切面板、切回未关闭标签均恢复，不写长期配置。用户语法文档交付至笔记库00管理，只记实际支持行为与示例。
> Changelog 1.114（公式、侧栏与HTML反馈）多行行内公式默认收拢为单行。变量表以“无标题”和实际H1为外层可折叠分组，顺序沿正文；每条右侧提供解除全部boxed包装的可撤销动作。H7大纲项使用前置竖线。渲染块角落与现有油猴工具按钮使用无框透明线条图标，代码和图片提供稳定块隐式引用。当前文档、指定文件与全库均可按编号搜索尚无ID公式，接受候选时创建稳定身份。HTML外层透明并继承实际页面字体/前景，数学沿用原生公式排版；修复导出高度尾部及上方编辑后的嵌入更新。现有未引用图片清理命令扩展至HTML，继续全库复核并移入回收站，不绑定格式化或保存。
> Changelog 1.113（具体标签页焦点高亮）中央标签以具体页面的实际焦点为高亮单位，分屏外壳不使用活动背景；分屏的两个成员只高亮聚焦的一页，暂存组不高亮。标题行被非空选区覆盖时与光标进入该行使用相同源码显示规则，保留H1–H7及引用内标题的标记。此轮只修改、验证及提交，不发布、不部署；块ID按所属对象激活显隐的建议仅讨论，不修改。
> Changelog 1.112（侧栏复用分屏拖拽）侧栏边界调宽复用中央分屏分隔线的拖拽生命周期，统一指针捕获、取消和清理。松手、捕获丢失、窗口失焦、关闭或卸载均结束拖动；遗漏松手事件时在下一次无按键移动结束，保留最后有效宽度。边界两侧均可抓取，原宽度限制、设备本地保存、分屏吸附和分隔线双击交换保留。
> Changelog 1.111（实时预览导航与源码选择）↑/↓进入公式、Mermaid和HTML等可编辑整块源码，保留普通正文可视行和自动换行导航；普通编辑与Vim共用相邻源码行候选。非空选区触及隐藏语法时保持源码可见，支持Shift与鼠标选择。实时预览保留淡色可选块ID，阅读态隐藏；表格保留单元格编辑、折叠保持显式控制。见`docs/design/source-reveal.md`。
> Changelog 1.110（标签拖动结束清理）静止时「+」紧跟最后一个真实标签。源标签在放下时卸载或重挂载，仍须清理拖动状态、末尾放置区与停留计时器。全局 drop 清理在当前事件处理完成后执行，正文和分屏 drop 仍能读取拖动来源；正常拖动到末尾、排序、交换和触摸行为保留。
> Changelog 1.109（操作提示、编辑器层级与变量表）操作提示使用当前主题的表面/文字配对色，暗色下不反转为浅底。Vim 模式和命令面板留在所属编辑器层内，悬浮侧栏可遮住它们。变量表跳转须定位原公式，三个动作复用既有打开链接、剪贴板、链接符号，文字保留在悬停说明中。
> Changelog 1.108（页面色与主题色）正文恢复原版中性页面色，与公共主题强调色分开；页面/Callout/内嵌层深色为#1e1e1e/#252525/#2c2c2c（RGB三通道每层+7），浅色为#ffffff/#fafafa/#f5f5f5（每层−5）。Callout类型色与其他内容角色沿用原版定义，交互强调继续使用官方主题角色配对。逐项检查内容配色，并验证反色将白色映射到图片所在实际背景。先实现与提交本方案，研究与验收见`docs/design/page-colors.md`。
> Changelog 1.107（主页入口）删除主页欢迎标语及说明。四个操作使用一致的按钮外观，保留现有功能与快捷键提示。桌面两列，窄屏及侧栏单列。
> Changelog 1.106（Material 前端与桌面 Vim）将已审阅的共享前端合入正式版。桌面保持紧凑，手机设置按分类进入独立详情，支持自定义、图片取色和系统主题色。普通等待使用无配字的几何动画。保留现行笔记宿主、多分屏、网页访客与用户脚本以及原位图片清理。Vim 桌面普通/可视命令焦点绕过系统输入法，插入恢复原编辑性；表格片段直接输入，Vim 开启时按 Esc 提交并返回正文普通模式。设计见 `docs/design/material-expressive.md` 和 `docs/design/vim-input-method.md`。
> Changelog 1.105（表格交互、TeX 命令与多分屏组）实时预览单元格支持右键结构菜单及矩形选择，删除行列和清空选区走既有 Markdown 表格补丁和撤销；操作按钮与列边对齐。TeX 下拉仅列当前渲染器的命令，个人片段仍按配置独立展开。标签栏同时保留多个独立分屏组，任一组的两页按各自方向恢复。
> Changelog 1.104（快速回插入仍完成切英文）参考 Obsidian Vim IM Control/Select 的模式事件执行方式，修复同一编辑器 Esc 后立即 i 使 Normal 请求在枚举输入源后被取消、根本未调用 macism 的可复现错误。同一 owner 返回 Insert 保留已请求的英文切换；切换其他 owner、失焦、访客或停用仍取消。英文源列表在进程内复用并在失败或显式列表刷新时失效，减少模式事件到命令执行的延迟。Mac 先紧急更新并以真实 OS 组合输入和快速切换验证；不恢复旧输入法。
> Changelog 1.103（复用终端输入法切换）用户反馈普通模式仍为中文，要求停止扩展排查并尽快直接复用终端已可用的macism，允许先更新Mac由用户实测。macOS切换直接调用用户终端现有`~/.local/bin/macism`，不再用Shale自写助手执行select；助手仅枚举输入源。保持普通/命令模式单向英文、插入不恢复和前台保护。此轮先快速更新Mac，不等待完整回归或多平台发布。
> Changelog 1.102（Vim 单向切英文）普通/可视模式与 Vim 命令行使用已启用的英文输入源；进入插入模式、退出命令行、失焦、关闭 Vim 或退出应用时不再恢复先前输入法。需要中文时在插入模式手动切换。取消输入法快照及恢复队列，新的插入/释放意图使尚未执行的英文切换失效；保留前台、网页访客与编辑器焦点保护。此规则取代 PRD1.55 的返回插入及离开编辑器恢复行为，设计见 docs/design/vim-input-method.md。
> Changelog 1.101（手写脚注编辑与正文括号）实时预览普通点击脚注上标直接打开原位编辑浮窗；手写 `[^id]` 缺少定义时按原 ID 补建。正文和 TeX 共用英文及常用中文括号配对、选区包裹、越过自动插入的右括号与空配对删除，保留 TeX 片段优先级和共享历史。设计见 docs/design/editor-reliability.md、native-writing.md。
> Changelog 1.100（图表源码保护与正文全选）粘贴和格式化的正文替换规则保护代码块、行内代码与 HTML 源码，禁止将 JavaScript 展开运算符或嵌入运行时改成排版字符。Markdown 的 Command/Ctrl+A、编辑菜单与右键全选统一选择 YAML 属性区之后的正文，重复全选仍保留属性；普通输入框保持字段全选。常用编辑键与共享历史、Vim、网页访客和图表焦点协作，Mac 图表内 Command+O/P 使用已有窄选择器桥。设计见 docs/design/native-javascript.md、hotkeys.md。
> Changelog 1.99（TeX 补全撤销与候选列表）自动片段撤销恢复完整触发文本（`dd → \dd → dd`），重做恢复补全结果；同样适用于 Vim Insert。公式设置提供默认开启、可热切换的 TeX 下拉补全：公式内输入命令前缀或片段前缀显示候选，上下选择、Enter/Tab 确认、Escape 关闭，Ctrl+Space 手动唤起。命令来自当前 MathJax 配置，字符串片段复用原有执行与占位符；正则片段保留自动展开，不推测其所有匹配。见 docs/design/native-writing.md。
> Changelog 1.98（回退 Tab 行为）用户使用后认为 PRD1.88 的上下文 Tab 很别扭，要求恢复原版：Tab/Shift+Tab 在列表与正文行首整行缩进/取消缩进一个单位（引用前缀保留，列表项连同子项），代码块/YAML 头交回 CodeMirror；实时预览表格单元格不再接管 Tab。`.shale/markdown.jsonc` 语法开关与表格后继续编辑保留。设计见 docs/design/editor-tab-and-syntax.md。
> Changelog 1.97（MCP PDF 工具）共享操作契约新增 PDF 指定页文本、页面图片、元数据/目录及分页全文检索。仅访问可见 Vault 相对 PDF，复用原生 PDF.js 资源、文本与渲染队列，经现有工作区请求桥执行；MCP 返回原生图片内容，不要求上传原件。页码从 1 开始，限制文本/图片/扫描预算并明确续查位置。更新现有 GPT 注册的工具目录，保留 Mac/Windows 各自 Tunnel 身份。设计见 docs/design/native-mcp.md。
> Changelog 1.96（交互图导出 HTML 文件）独立油猴脚本复制完整 DIL 交互组件到 js-widget；笔记内渲染保留控件、状态和绘图逻辑。图表可注册 HTML 导出提供器，宿主显示文件图标，由用户点击后才获取当前状态的完整 HTML 保存到现有附件目录，成功后原位替换为 `![[附件路径.html]]`，可撤销。HTML 附件引用和直接打开均在不透明隔离框中显示。保持 opaque iframe、网络/Worker/原生能力限制，不给笔记任意文件写入。设计见 docs/design/native-javascript.md。
> Changelog 1.95（展示公式压成单行）格式化当前文档、开启格式化的手动保存及粘贴时，将闭合的独立展示公式压成单行，保留数学内容、显式矩阵换行、原定界符家族、引用/列表层级和块 ID。复制时附加的独立 Markdown 换行反斜杠仅在已存在 TeX 行分隔符的确定模式中移除；需要物理换行的 TeX 注释保持原布局。显式启用「格式化 Latex 块标记」时按该规则独立放置开、闭标记。设计见 docs/design/native-writing.md。
> Changelog 1.94（Callout 标题与表格入口）换行标题的类型标签和编号对齐首行，图标仍居中于整个标题。表格源码及引用按钮与列拖柄分别占用独立区域。宽内容验收同时覆盖适宽图片和显式 #full 图片。
> Changelog 1.93（从当前源码判定渲染）Markdown 编辑、阅读及嵌入共用完整源码解析。源文变化时重新判定 Markdown 结构、公式范围与编辑器 TeX 语法，结果与直接打开同一份源文一致。
> Changelog 1.92（TeX 微分、数学算符与过渡态符号）Shale 内置 TeX 的直立微分 `\dd`、AMS 算符 `\sech`、`\csch`、`\arccot` 与 chemmacros 的 `\transitionstatesymbol`。微分保持现有无参数语义，后续括号与上下标留给公式本身。显式启用 Physics 时由该扩展提供它的同名命令。现有笔记的 `\TS` 经本地审阅改为正式命令，待新渲染验收及笔记保存后清理对应旧定义。设计见 docs/design/native-math.md。
> Changelog 1.91（表格后续写、源码退出和网页可靠性）实时预览可在表格后继续编辑，保留 Markdown 分隔空行、表格标识和引用容器。显式源码随光标离开或在块末另起一行恢复渲染。新网页访客在挂载后接收最新地址，超时或挂载失败可单页重试。在网页拥有原生键盘焦点时阻止旧的 Markdown Vim 输入法切换。
> Changelog 1.90（闭合积分与斜省略号）从 TeX Live 的 New Computer Modern 数学字体体系引入 `\oiint`、`\oiiint`、`\ddots`、`\iddots` 的独立字形和排版度量。积分沿用 MathJax 原生算符及上下标逻辑，斜点在行内、矩阵和上下标按数学样式缩放。四命令随应用离线可用，现有 STEM 配置仅移除覆盖这些内置命令的旧拼接定义。设计见 docs/design/native-math.md。
> Changelog 1.89（桌面内核升级与网页身份）ChatGPT 内嵌交互图（DIL 图形卡片）在 Electron 33 / Chromium 130 中被页面降级为纯 Markdown、选择器显示「当前所选项不可用」。桌面内核升级到 Electron 45（Chromium 156），网页访客会话 User-Agent 去掉 `Shale/` 与 `Electron/` 标记，只呈现 Chromium 身份；同一篇对话的轨道卡已生成 SVG 并可切换。适配 Electron 44 起主进程剪贴板异步化、45 起宿主编辑动作不再自动转给聚焦的网页访客（菜单编辑改为作用于聚焦访客）、`console-message` 事件对象。不改变访客隔离、权限拒绝、地址限制与用户脚本授权。macOS 最低版本随 Electron 44+ 提升到 13。设计见 docs/design/web-viewer.md。
> Changelog 1.88（Tab 按上下文缩进与 Markdown 语法开关）审查发现 Tab 在任何非代码位置都把整行缩进 4 格：普通段落/标题变成缩进代码块，列表首项被缩成代码块，表格源码行被拆断。改为按光标位置决定：列表项（含其续行）只有存在前一同级项时才连同子项缩进，Shift+Tab 只提升嵌套项；表格源码中 Tab/Shift+Tab 在单元格间移动并选中内容，最后一格 Tab 新增一行；普通段落仅在光标前已有文字时于光标处插入缩进，行首、标题和其他位置不改动；代码块与 YAML 头保留原缩进。Tab 在这些位置一律被编辑器吞掉，不把焦点移出编辑器；JSON 配置文件不套用 Markdown 规则。新增 Vault 级 `.shale/markdown.jsonc` 语法开关，首项为缩进代码块（默认开启，符合 CommonMark）；关闭后缩进文字按普通段落解析。服务端索引/附件引用与界面编辑/阅读共用同一份设置，切换后服务端重建索引、窗口保存工作区后重新加载；其他设备同步来的更改提示重新加载。Setext 标题保持永久关闭。设计见 docs/design/editor-tab-and-syntax.md。
> Changelog 1.87（Bug.md 新增反馈）修复网页焦点下显式工作区快捷键与网页原生编辑动作争用，并在配置刷新后同步有效按键；内置网页提供原生上下文菜单，复制/编辑操作归当前访客。顶部新建按钮与标签共享上边距，修正实际垂直偏移。输入导致页面持续下移及 ChatGPT 图形组件显示差异仍待定位；未复现或未验收的项目保持待办，不以更改浏览器权限或内置油猴替代修复。图形源码复制在独立 Copy Fix 仓库交付，明确复制当前 SVG，不冒充外层交互 JS。
> Changelog 1.86（纠正公式功能作用范围与中文字号）浏览器公式选择反馈和复制按钮属于独立油猴/扩展仓库，经metadata更新URL交付；不内置到Shale，也不加入Markdown公式。撤销PRD1.84实施时误加的原生复制/选择UI，保留原公式编号、引用与源码入口。修正Markdown实际字体ex换算，使公式内中文与正文同字号；用相同文字的实际绘制尺寸验收，不能只比较容器CSS字号。
> Changelog 1.85（用户确认的编号、引用与可编辑 Callout 规则，进行中）Callout 类型定义独立于编译源码且修改后无需重新构建；有标题仍显示类型，具体排版经真实渲染图审阅，用户已批准“Proof 1-1 标题”，真正编号 UI 由引用阶段接入。所有对象按实际 H1 顺序编号，各类型独立计数，第一条 H1 前为 0-x；图片下方 Fig.、表格上方 Table，公式引用 Eq. (a-b)，Callout 引用为类型与编号。图片标题与引用永不自动显示图片文件名；~ 统一显示块 ID 的名称，表格前 [|] 为空标题、[|~] 显示名称，自动编号保留；AnyBlock 多指令用逗号分隔，形式为 [指令一,指令二|标题]。区分缺省、显式空和 ~ 别名，块 ID 用“实际类型-名称”（名称可含连字符），Callout 使用 proof-/tip- 等实际类型。新增全库/指定文件/本文档块 ID 搜索语法、任意选中文字的 range 创建命令和菜单。右侧变量表暂只自动收录 boxed 公式并提供定位/显式嵌入/隐式引用。图片默认等比、Shift 自由宽高、可越过正文并回写 #full；无显式 fit 时 Shift 非等比拖动直接拉伸像素并回写 #fit=fill，显式 contain/cover 保留；H7 排除 H1–H6 自动层级调整。精确规则、待确认边界及迁移/验收要求见 docs/design/editor-reliability.md。
> Changelog 1.84（编辑器可靠性与学术写作，进行中）按用户反馈分六个方向推进：callout 删除/源码恢复及独立语义类型；callout/图/表自动标题编号、任意内容引用与重要定义/boxed 公式的变量表；多行公式、引用前缀与粘贴规范化、公式选择和复制；脚注交互；H7 最底层语义与大纲显示/定位；图片自由缩放回写和粘贴光标。详细原始需求、责任边界与共享检出协作规则见 docs/design/editor-reliability.md。尚未实现或验证的项目不得视为已交付。
> Changelog 1.83（图片清理不再被误判阻塞）真实 Vault 扫描显示三类误判会让整轮清理被拒：隐藏的 `.virtual-document.json` 被当作未入目录索引的未知文件，SVG 里的 `ns0:defs`、`rdf:RDF` 等带前缀元素被 Markdown 解析成自定义协议链接，原生 `query` 围栏被当成动态引用。现隐藏清单作为引用源扫描（仍永不作为候选），SVG/HTML 不再按 Markdown 解析，`query` 围栏只列出其他笔记内容故不阻塞（Dataview/Templater/脚本仍阻塞）。写入请求仍在途时等待并重试，阻塞原因按条目归并并带样例路径。
> Changelog 1.81（保存永不拒绝，磁盘版本不同进入 diff 审阅）审查墨笺同类事故后：保存冲突原因分类，只有磁盘内容与基线不同才暂停保存；同步维护租约等瞬时 409 自动退避重试，不再锁死会话。磁盘版本不同时，本机未保存内容与磁盘版本进入与同步冲突相同的逐块审阅，替换前备份被替换的版本；文件被删则保留本机内容并重建。未保存内容在保存失败时写入应用数据草稿。已打开笔记在 add/change 事件、重连和回到前台时刷新。Ctrl+S 的格式化失败不再阻止保存；同步在 HyperOS 的 mtime/ctime 回跳下不再长期判为写入中。设计见 docs/design/editor-disk-conflict.md。
> Changelog 1.80（同步协议 v2，参照 Syncthing）文件夹成为同步条目：空文件夹、新建、删除和改名都会同步，取代 1.79 的删除后清理空父目录。只改大小写的改名按改名同步，接收端用改名而不是先删后建。符号链接、Syncthing 子文件夹、非常规文件、其他设备存不下的名称和本机大小写重名都只作为单项失败显示，其他文件照常同步。超过 2 万项自动分批上传。Shale 只在打开时同步，所以打开应用和手动点同步时完整扫描一次；回到前台、解锁或切换应用不扫描，也不额外同步。服务器先升级到 0.6.0（内核 0.4.0），各设备一起升级，不保留旧格式兼容。
> Changelog 1.79（同步状态可见与空文件夹清理）远端删除或文件夹改名后，接收端删除因此变空的父文件夹（不动本机独有空文件夹和 Vault 根）。扫描或落盘时仍在写入的单个文件只推迟到下一轮，其他文件继续双向同步。同步失败、待恢复和推迟原因都带出具体文件，在状态栏常驻显示并弹出提示，不再只放在鼠标悬停里。移动/平板布局显示完整状态栏，窄屏横向滚动而不隐藏任何项；设置导航的分组标题同样保留。
> Changelog 1.78（工作区文档行为统一）两个中央窗格共用内容许可、打开/替换/关闭、错误恢复与导航状态。中央和侧栏文档标签按标签身份选中、排序和保存独立视图，通过文件身份共用草稿、撤销与审阅。写作和标签命令以聚焦页面及真实章节为目标；分页章节沿用搜索、跳页与工具栏，所有文档大纲共用树交互。最后修复网页切回分屏时短暂全宽，首帧按保存的分屏比例布局，并从 Electron 访客内记录尺寸。
> Changelog 1.77（标签切换与分屏恢复）中央普通笔记切回时保留滚动位置、光标、选区和折叠，每个标签独立。切回暂存的分屏组时两个栏位一起显示，网页从首次可见起使用分屏尺寸，并保留原访客实例。
> Changelog 1.76（合并标签组布局）分屏标签组的最小宽度须容纳图标和两个成员标签，空间不足时由整个标签条横向滚动，防止成员越过组边界、挤占后续标签与新建「+」的位置。适用于左右/上下分屏和暂存分屏组。用户撤回多分组需求，每个标签仍只属于一个颜色组。
> Changelog 1.75（服务器数据生命周期）正式状态、有限同步历史、独立灾难恢复快照和短期升级回滚点各自管理。服务器提供状态、dry-run、清理、验证恢复和自动日周月轮换；GC 与同步提交协调，保护活跃和新上传内容。普通代码更新只保留旧程序及必要配置。原 Git 归档改用 gitBackup 配置，独立于 backup 灾难恢复策略。
> Changelog 1.74（query 搜索 callout 标记）内置 query 支持 `[!question]` 等完整 callout 标记及标签组合；全文搜索使用已有索引筛选候选，再按选定字段核对完整原文，保留方括号和感叹号，避免普通 question、近似词和其他标记误命中。沿用既有结果上限、刷新和取消机制。
> Changelog 1.73（独立文件组优先落盘）本机已有有效附件时先应用就绪组；其他文件并行有限下载，单个慢流仍在传输时，无关联小文档可落盘。沿用持久检查点、按依赖组更新与脏编辑保护。
> Changelog 1.72（增量文件同步）首次连接分页读取固定快照，后续只读版本增量。分页与大附件传输可中断续传，编辑中的文档和冲突各按关联路径等待；旧服务继续按 v1 全清单工作。
> Changelog 1.71 (删除全部旧格式兼容) 用户要求删除所有兼容代码。删除 Obsidian 插件时代的一次性导入（中文搜索、用户脚本、快捷键、公式导言区、标签、自动化、文件夹标签规则笔记）、迁移字段（各配置的 `migration`/`imported`、`replacementSyntax`）、Linter 旧替换语法转换、旧 Interactive JS 标题、Templater `tp.*` 别名、第三方插件命令 ID 映射、旧图片尺寸 `|300` 与目标片段 `#dark`、旧 PDF 反色列表/图谱单位/书签与标签面板状态、旧 `SHALE_PLATFORM` 环境变量、Android 旧应用内 Vault 入口，以及 webobsidian→Shale 身份迁移（profile、设置、`.obsidian`、浏览器存储、macOS 钥匙串）。迁移现有数据：STEM 41 篇笔记 344 处图片改写为正式属性（解析器逐图核对等价），hotkeys/writing 配置删除旧字段；math.jsonc 的 `migration` 字段须在安装含此改动的版本时同时删除（当前已装 0.1.99 仍要求该字段）。保留：Obsidian 插件运行时（含原生替代守卫与适配）、插件 API 使用的 Obsidian 核心命令 ID、用户脚本 GM 旧式 API、搜索语法、凭据防误提交的 Git 清理、同步协议（另一会话负责）。
> Changelog 1.70 (删除虚拟文档旧格式兼容) 用户要求格式变更时不保留旧格式兼容。`.virtual-document.json` 只接受 `title` + `streams`（分组 `title` + `pattern`/`files`），出现 `version` 或分组 `id` 即报配置无效；运行时投影也不再保留与标题重复的分组 `id`，界面状态以分组标题为键。现有配置须迁移，今后格式变更同样迁移文件，确需兼容先询问用户。
> Changelog 1.69 (连续文档 PPT 来源) 用户要求课件文件夹中的 `.ppt` / `.pptx` 进入连续阅读。来源类型扩展为 Markdown/PDF/PPT，PPT 章节复用现有 PDF/PPT 共用分页会话、文件标题、大纲（幻灯片标题）、缩略图、缩放与反色，不另建阅读器。默认启用写入 MD/PDF/PPT 三个自动分组，空分组隐藏、新文件到来后自动出现；课件模板主线/补充资料匹配 `pdf|pptx?`，按命名自然排序与 PDF 交错。链接预览同时支持 PDF 与 PPT。
> Changelog 1.68 (虚拟文档自动分组) 保留 `.virtual-document.json`，配置简化为 `title` + `streams`；每个分组用 `pattern`（正则筛选文件夹内相对路径，运行时按现有自然排序计算，不保存结果）或 `files`（显式列表）二选一，可混用，分组以标题为身份。旧 `version`/分组 `id` 只兼容读取。课件文件夹迁移为主线/补充资料/MD 自动分组，教材保持手动列表；PPT 不属于连续文档来源。聚合改名只改写手动列表，自动成员改名后不匹配任何分组时拒绝。见 docs/design/virtual-documents.md。
> Changelog 1.67 (分组快捷键使用实体Control) 用户将分组前后切换改为Mac实体Control+Shift+Z/X，Windows暂不绑定。两动作默认不再占用Option/Alt，个人Vault的同一份hotkeys.jsonc明确保存Mac PhysicalCtrl与Windows空绑定；原Option+Shift+Z/X聚焦左右窗格保留。分组切换是工作区动作，在Vim Normal/Visual/Insert均可执行，Vim自己的编辑组合仍归Vim。验收使用包含原聚焦绑定的实际配置形状，检查Mac实体Control生效、Command/Option不误触发分组、Windows未绑定。
> Changelog 1.66 (分组页面进入前台) 修正 1.65 只交换标签位置的遗漏：Option+Shift+Z/X 必须把同组上/下一个成员直接显示在当前页面，连续按键以刚显示的成员继续，按加入顺序首尾循环。单页复用拖到正文的 showTab；分屏复用 replacePane，只替换当前聚焦栏，目标在另一栏时交换两栏；侧栏直接选中目标。保持网页访客与页面状态，不重新加载。验收必须包含单页正文、左右分屏与侧栏的可见内容，以及网页访客接收真实组合键的转发，不能只检查标签顺序或 store。
> Changelog 1.65 (标签颜色分组与复制) Command（其他平台 Ctrl）点击按选择顺序多选标签，右键加入红、橙、黄、绿、蓝、紫、粉色分组，左边界显示颜色描线；单标签可直接加入/移出。每个标签栏的同色组按加入顺序固定编号，拖动与交换不改编号；Option+Shift+Z/X（其他平台 Alt+Shift+Z/X）与组内前/后一个成员交换，首尾循环，复用手动单页交换并保留网页访客实例。右键复制标签在原标签旁打开独立标签，同一笔记共享正文/撤销会话，不创建文件副本。标签身份与颜色/序号随工作区保存，选择仅本次会话有效。验证优先后台自动化，真实系统按键与输入法验收单独记录。
> Changelog 1.64 (Android 触摸编辑) 合并 Claude 分支的长按菜单选区、异步粘贴与软键盘滚动修复；长按前未获焦时保持键盘关闭，已获焦时恢复焦点；菜单动作允许焦点/装饰事务但拒绝正文或点击前选区变化，保留固定链接的系统定位。沿用 Shale 原生身份、公式粘贴清理与共享历史，发布 0.1.94 并按用户持续授权原位更新。
> Changelog 1.63 (网页生命周期与文档阅读) 网页标签排序、交换及分屏移动保留访客实例与页面状态；连续文档目录链接的预览、系统文件定位使用真实源文件路径，正确处理中文、空格及保留字符。PDF 默认启用深色背景反色，按真实文件路径记忆开启与关闭，单独阅读、连续文档和缩略图共用。检查并修复 Vim 撤销跨独立编辑段过度合并的问题，保留共享文档历史。
> Changelog 1.62 (公式 tag、行号与含公式标题) 格式化和粘贴分别提供默认开启的去除公式 `\tag{…}` / `\tag*{…}` 规则，仅处理已闭合公式，保护代码、注释和文档属性；复制出去保持原样。编辑器设置提供关闭、绝对行号（从 1 开始）和相对行号（主光标行 0，上下为距离），即时生效，阅读与嵌入视图不显示。标题命令与 Option+数字允许含行内公式的正文转换为 H1–H7，继续保护独立/多行公式源码，保留共享撤销与现有绑定。
> Changelog 1.61 (网页与地址栏剪贴板) 修复原生菜单去默认快捷键后网页复制/粘贴失效，以及 macOS 系统按键与测试注入路径不同造成的漏验。网页内的标准编辑组合由所属访客执行；地址栏、普通输入和 Markdown 保留原生剪贴板事件，应用自定义绑定优先，Vim 普通模式的 Control 键仍归 Vim。隔离实包测试必须使用模拟钥匙串并跳过真实钥匙串迁移；已迁移且密钥一致时不重写 ACL。设计见 docs/design/web-viewer.md、vim-input-method.md。
> Changelog 1.60 (默认新建文件夹选择) 设置 › 文件与链接 › 默认位置提供明确的已有文件夹选择，保留根目录/当前文件夹/指定文件夹和自填相对路径；保存后重开设置必须显示已保存值。普通新建笔记、主页与命令入口沿用既有位置规则，显式指定目录优先，不移动已有文件。桌面/Android 0.1.90，按会话授权发布并更新全部可达设备。设计见 docs/design/file-placement.md。
> Changelog 1.59 (恢复原生光标与选区) 移除 Vim 接入时无条件启用的 drawSelection：普通编辑与 Vim 插入模式恢复浏览器原生细光标及文字选区；Vim 普通/可视模式保留引擎块光标，但文字选区沿用原主题 --text-selection。颜色自定义和输入法/共享历史保留，关闭 Vim 恢复原生行为。按用户授权恢复各可达设备默认光标颜色，统一构建部署桌面与 Android 0.1.89。设计见 docs/design/vim-input-method.md。
> Changelog 1.58 (侧栏笔记与网页交互) 侧栏笔记不再显示多余的图标/标题/关闭顶部栏，标题与关闭由竖排标签负责（中键、Delete、右键菜单）；图谱、书签和插件视图保留该栏。网页获得焦点时，已绑定的 Shale 组合键（带 Ctrl/Command/Alt 或 F 功能键）交回应用执行；复制/粘贴/剪切/全选/撤销/重做、编辑器专属命令和普通字符仍留给网页。笔记标签拖到网页正文区域与拖到网页工具栏一样触发替换/分屏。设计见 docs/design/web-viewer.md、workspace-sidebars.md、hotkeys.md。
> Changelog 1.57 (Shale 完整身份迁移) 仓库、内部包/桥接/MCP、桌面与 Android 应用标识、应用数据和 Vault 根目录统一为 Shale；Vault 配置改为 `.shale/`，同步入口改为 `/shale-sync/v1/`。启动前迁移旧配置与本机路径，保留笔记、认证、用户脚本、布局和同步身份；出现路径冲突时保留两边并停止迁移。原第三方插件模块/ID、来源与许可不伪造改名。设计见 docs/design/identity-migration.md。
> Changelog 1.56 (Vim 光标颜色) Vim 默认光标沿用普通编辑器的正文灰黑色（深色主题自动转浅），替换插件固定的低对比度配色；设置 › 编辑器 › Vim 可分别调整浅色/深色主题的光标颜色并恢复默认，即时生效且不重置 Vim 模式、选区或输入法状态。插入模式细光标与普通/可视模式块光标共用颜色，块光标保留文字可读性。设计见 docs/design/vim-input-method.md。
> Changelog 1.55 (原生 Vim 与内置输入法联动) 原生 Markdown 编辑器可开启 Vim；进入普通/可视模式使用指定英文输入源，返回插入模式恢复离开插入模式前的输入法。助手随桌面包构建，无需全局安装；仅当前聚焦编辑器可切换，离开编辑器恢复输入法。保持共享文档历史、片段和保存语义。Android 提供 Vim，系统输入法自动切换仅桌面 macOS/Windows。设计见 docs/design/vim-input-method.md。
> Changelog 1.54 (原生菜单快捷键归设置管理) 桌面菜单不注册 Electron/macOS 默认快捷键；重新加载、强制重新加载、开发者工具、窗口缩放/全屏/最小化/隐藏/退出等动作进入同一命令目录和快捷键设置，默认未分配。已有用户快捷键与跨平台主修饰键保留；撤销仍为 Ctrl/Command+Z，重做为独立动作。应用可释放的隐藏/最小化/退出组合不再触发自动 Control 回退；仅系统接管的切应用/Spotlight/同应用窗口切换保留回退。按用户要求从 STEM 的移动文件移除多余 Ctrl+Shift+M，Mac 设置入口覆盖为实体 Control+反引号。设计见 docs/design/hotkeys.md。
> Changelog 1.53 (同文件跨平台快捷键) 快捷键统一存放 `.shale/hotkeys.jsonc` 并沿用原生文件同步；通用 Ctrl/Mod 在 macOS 优先解析为 Command，`PhysicalCtrl` 明确表示实体 Control。Windows/Linux/Android 继续使用 Ctrl。允许同一文件按命令设置 Windows 与 Mac 覆盖，设置页并排编辑两端、多组绑定、禁用与继承；已存在的统一文件优先，旧本机与 Shale 配置只在首次迁移读取。修复编辑器、剪贴板与原生命令的 Command 默认值；系统保留组合才回退 Control。设计见 docs/design/hotkeys.md。
> Changelog 1.52 (用户脚本更新与卸载) 修复 Electron 33 下 GitHub 更新地址重定向失败；所有脚本、资产和 GM 请求逐跳检查 URL 与权限。卸载脚本直接删除源码、缓存、授权和 GM 数据，不再询问是否保留；加载旧存储时清理已卸载脚本的残留值与身份索引，保留仍安装脚本的数据。标签快速交换只作用于两个单独页面，分屏组内未被拖到的页面保持原位；拖动分屏组的留白/图标不能与单页交换，停留插入仍可整体移动分屏组。设计见 docs/design/browser-userscripts.md、workspace-sidebars.md。
> Changelog 1.51 (标签排序/交换、分屏分隔线与侧栏吸附) 拖动标签时快速松手与目标交换位置（紫框），在目标上停留约 0.45 秒后目标及其后的标签让出空位并显示被拖标签的虚影，松手插到目标之前；拖到末尾空白处移到最后。分屏组作为一个整体参与排序和交换；普通标签快速放到可见分屏组的组员上仍放入该栏。触控屏长按约 0.35 秒提起标签后拖动，长按不动松手打开标签菜单，提起前移动仍滚动标签栏。两栏之间显示 1px 分隔线：拖动调整比例（设备本地保存），双击/双击触摸交换两页。侧栏拖动宽度时可吸附到左右分屏的分隔线，吸附后随分隔线移动。页面与面板滚动条隐藏，侧栏去掉阴影和半透明。设计见 docs/design/workspace-sidebars.md。
> Changelog 1.50 (公式补全与标题语法) STEM 的 `mk` / `dm` 展开为 `\(…\)` / `\[…\]`，空公式内可立即使用数学补全。美元定界符继续解析，格式化默认保留两种写法。标题只识别 `#` 系列，正文中的 `---` 仍可用作分隔线，文首 YAML 继续识别。
> Changelog 1.49 (LaTeX 括号按深度着色) 公式源码中，正确配对的括号按嵌套深度依次使用金、紫、蓝、绿、橙、青，第七层从金色重新开始。未闭合、多余或类型不匹配的括号标红并显示波浪下划线。沿用原有括号着色开关。设计见 docs/design/native-writing.md。
> Changelog 1.48 (打字时忽略触控板点击) 设置 › 界面可开启“打字时忽略触控板点击”，并设置 100–3000 ms 的忽略时长（默认关闭、1000 ms）。键盘输入后的这段时间内，应用窗口忽略触控板/鼠标的按下与点击，避免手掌误触移动光标或切换焦点。带修饰键的点击、触摸屏、笔和滚动不受影响。设计见 docs/design/typing-pointer-guard.md。
> Changelog 1.47 (主页标签原位替换) 从 Homepage 打开网页、文件、笔记或图谱时，目标接替当前 Homepage 的标签位置。切换现有标签保留空页，显式新建标签和网页弹窗仍可新增标签。
> Changelog 1.46 (主页视图归属) 中央与两侧主页共用启动动作。网页、文件、笔记和图谱在发起的区域打开，标签沿用各区域的布局。固定的侧栏面板仍属于侧栏。
> Changelog 1.45 (桌面内置网页浏览器与用户脚本) 恢复桌面网页浏览入口、侧栏标签、用户脚本文件/URL 导入和定期更新。新增权限或扩展站点匹配的更新须经审阅。后续重构须保留这些能力。
> Changelog 1.44 (PowerPoint 阅读) 原生工作区支持 `.ppt` 与 `.pptx` 静态幻灯片查看，复用 PDF 的分页、工具栏、搜索、右侧大纲与缩略图布局。PDF 与 PPT 共用深色背景适配命令，保留原命令 ID 与快捷键配置，按文件保存显示状态。使用本地打包的开源解析器，文件通过原 Vault 身份范围读取。设计见 docs/design/presentation-viewer.md。
> Changelog 1.43 (嵌入属性、图片编号与阅读缩放) 图片属性采用 `![[file.png|别名#width=320#dark]]`，无参开关与英文键值参数共用原生模型，保留 dark、移除 Wiki 特判。图片默认小字图注“图aa-bb 别名或文件名”，普通图片引用显示最近前置显式实例图号，空别名显示原名。图片右键“添加属性”提供勾选/参数与用户 CSS 自定义属性。按当前背景实时过滤图片/PDF，原生 PDF 与连续文档 PDF 支持 Ctrl+滚轮缩放，Markdown 字号滚轮开关默认关闭。修复异步图片粘贴位置并清理已迁移的 Hider/图片旧规则，保留当前 UI 与用户仍依赖的效果。现有 Wiki SVG 按用户后续要求直接永久应用旧 Wiki 颜色变换，保留笔记引用原文。设计见 docs/design/embed-properties.md。
> Changelog 1.42 (隔离 JavaScript 图表与官方控件) `js-widget` / `javascript-widget` 复用 JavaScript 高亮，编辑和源码展开保留代码块背景。笔记脚本仅在独立 opaque-origin iframe 内执行，禁止访问应用 DOM、Vault 写入、原生桥与网络请求。保留绘图、DOM 交互、生命周期及只读内置组件桥。接入 OpenAI Apps SDK UI 的滑块、按钮、开关、分段选择与配套深浅色图表主题。设计见 docs/design/native-javascript.md。
> Changelog 1.41 (三端宿主整理与故障恢复) 统一平台身份、宿主能力与导出入口，复用服务端插件请求；服务自行分配端口并在冷建索引期间报告未就绪，正常退出等待文件更新、同步与缓存持久化。修复 Android 选库恢复、同版本资源刷新、UTF-8 路径、返回键与原生导出，桌面启动期关窗、无响应页面关闭及 Tunnel 退出。验证三端构建，按原身份部署 Redmi K70。设计见 docs/design/host-lifecycle.md。
> Changelog 1.40 (日常构建关闭调试): 日常部署只使用不可调试的正式构建，关闭 Android debuggable、JNI 和 WebView 调试。平板保留原 `.debug` 应用 ID 与原证书以原位升级，不把历史包名/签名误当成构建类型；独立 tabletRelease 使用 release 配置并禁用调试。桌面不以 inspect/remote-debugging 参数启动。
> Changelog 1.39 (设备部署与构建保留): 将当前连续文档功能原位部署到所有可连接的个人设备，保留各端包名、签名、Vault 与配置。后续 macOS 只提供 Apple Silicon arm64 包，不再构建 Intel/x64 或 universal；本地只保留各平台最新交付物，清理旧安装包、解包应用与临时构建副本，保留密钥、用户数据和历史 Release。
> Changelog 1.38 (连续文档导航与标题): 大纲跳到章节开头后反向滚动，按实际滚动位移保持阅读位置，不受前章异步挂载和高度修正影响。首页复用普通文件标题、H1 与正文排版；章节交界复用可编辑文件标题，重命名同步更新描述文件的来源路径。大纲包含“目录”首页入口，并支持按文件与标题层级折叠。缩略图支持目录与各来源导航，复用当前章节的 Markdown/PDF 预览；公式等无法直接绘制的块留空白，不画彩色占位框。
> Changelog 1.37 (跨平台快捷键与测试修复): macOS 的 Ctrl 快捷键使用 Control，Alt 使用 Option。编辑器中的撤销/重做、搜索、全文首尾与剪贴板操作须按此映射可用，测试保留真实 Control/Alt 输入。修复脚注导航、嵌入编辑与大小写改名的已知回归，隔离测试不触碰真实 Vault。
> Changelog 1.36 (章节嵌入编号): 标题、范围、Callout 等整段嵌入里的公式也是宿主笔记的显式实例，按嵌入位置依次占用宿主编号，`\notag`/`{{}}` 不占号；嵌入内容加载后向宿主报告其中公式，宿主重新编号；嵌入编辑时保持宿主编号。更深一层嵌套的章节嵌入仍用其所在笔记编号。见 docs/design/native-equations.md。
> Changelog 1.35 (公式实例编号): 原始公式与每个 `![[^eq-ID]]` 嵌入都是所在笔记中的独立显示实例，按位置共用一个编号计数；隐式引用 `[[^eq-ID]]` 不占编号，取当前笔记中引用位置之前最近的显式实例编号，没有则回退原始公式编号(跨笔记显示“笔记名 (1-1)”)，`|` 别名优先。嵌入右上角控件组合并铅笔、复制显式/隐式引用(复制原始对象 ID)、打开链接和 `</>`。见 docs/design/native-equations.md、content-references.md。
> Changelog 1.34 (嵌入控件): 笔记嵌入去掉“编辑嵌入/完成”文字按钮，改为悬停左上角铅笔进入内容编辑，焦点离开或 Esc 自动退出；右上角“打开链接”旁增加 `</>` 编辑 `![[…]]` 源码。见 docs/design/content-references.md。
> Changelog 1.33: 虚拟文档移除额外顶部栏，右下角状态栏选择 MD/PDF/配置；MD 章节在连续页面中独立编辑、保存与撤销，JSON 配置有语法高亮及保存校验。文件、文件夹和文档右键可在系统文件管理器中定位。
> Changelog 1.32 (虚拟文档): 保留真实章节文件，以文件夹隐藏配置声明连续阅读分组；自动首页索引、统一大纲、按需加载 Markdown/PDF，编辑回到真实源文件。见 docs/design/virtual-documents.md。
> Changelog 1.31 (源码展开灰色、TeX 定界符): 学 Shale,实时预览中光标展开的可渲染语法字符统一用 `^id` 同款灰色
> (`--text-faint`),内容保持正文色;Callout 标题展开源码时去掉类型色、粗体、竖线与折叠箭头。公式模型识别 AI 输出常用的
> `\( … \)`(行内)和 `\[ … \]`(展示)并照常渲染(单行 `\[…\]` 需含 TeX 特征以免误判转义方括号);默认开启的格式化规则
> 把它们转为 `$…$`/`$$…$$`。见 docs/design/source-reveal.md、native-math.md。
> Changelog 1.30 (MCP 说明笔记): 用户希望把 Vault 里的笔记语法和规范固定交给 AI。设置 › MCP 可从仓库选择最多 20 篇
> Markdown 笔记作为说明笔记,列表存在 `.shale/mcp.jsonc`。MCP 连接时服务器说明列出它们的链接与路径;
> 每次 `shale_get_context` 附上它们当前保存的全文(`standing_instructions`,单篇 32K、合计 64K 字符,超出标记截断);
> 说明与提议修改工具要求 AI 写入、修改时遵守。
> Changelog 1.29 (自定义 Callout): 用户要求新增 callout 只需给出名称、颜色和图标,不需要改源码重新构建。原生 Callout 改为按
> Shale 约定读取 `.callout[data-callout="x"]` 上的 `--callout-color`(RGB 三元组或任意 CSS 颜色)和 `--callout-icon`
> (Lucide 名称或内联 SVG),应用 CSS、Vault 主题和 CSS 片段按正常层叠顺序生效,改动即时重绘;未声明时回落到内置表。
> 内置新增 `definition`、`premise`、`conclusion`。
> Changelog 1.28 (MCP 内容引用): 用户希望 AI 写作时能知道并引用公式等内容的 `^id`。MCP 新增 `shale_find_targets`,
> 按 ID、标签、带编号公式的 TeX 或路径查询全库类型身份,也可检查某个 ID 是否已被占用;提议修改时校验新引入的类型 ID
> (同笔记重复、挂不到结构、已被其他笔记使用则拒绝),新增的 `[[^id]]` 找不到目标时返回 warnings。鼓励 AI 为新公式起
> 语义明确的 ID(如 `^eq-mass-energy`),不强制随机 ID;已有公式优先引用或嵌入,而不是复制。
> Changelog 1.27 (块角落引用按钮): 用户要求在公式、表格等块的右上角直接复制引用。公式、表格、代码块(含 Mermaid、
> HTML 预览)、Callout 和 HTML 块在悬停时显示 剪贴板(复制显式引用 `![[^id]]`)/ link(复制隐式引用 `[[^id]]`)/
> `</>` 按钮,与命令面板"复制稳定内容引用"共用同一实现。内容身份新增 `table-`、`html-`:ID 放在块后空一行的独立行。
> Changelog 1.26 (UX 原则): 用户要求操作发生在对象所在位置、选择与操作解耦、不重复索取已知信息。标签面板去掉独立的
> 批量修改(铅笔)入口;多选(工具栏开关、Ctrl/Shift 点选)后顶部出现共享选择操作栏(合并/删除),合并为核心操作
> `merge`,对话框只选目标名;重命名在行内编辑。文件树多选同样显示该操作栏。MCP 侧栏改为 上下文(添加按钮在其标题旁)
> → 候选修改 → 连接(状态在标题,连接成功收起、失败展开修复入口);待审阅徽标打开侧栏列表,不再弹出第二个列表。
> 原则见 docs/design/ux-principles.md。
> Changelog 1.25 (Git 备份迁到同步服务器): 用户决定 Git 备份只由常开的同步中心服务器(ROG)负责,客户端 Git
> 在服务端备份上线后移除。sync-server 新增可选 `backup` 配置与 `--backup-once`/`--backup-dry-run`:按清单版本快照
> 生成提交(Git 自己判断快照中的 ignore/LFS 规则,LFS 复用同步 blob,core.autocrlf=true 与现有历史一致),接续远程
> 历史、非强制推送,连接配置永不提交。
> Changelog 1.24 (连接令牌不进 Git): 用户决定访问令牌只需忽略、不加密。Git 备份不再提交
> `.shale/sync.jsonc` 与 `git.jsonc`(两者可含令牌),写入仓库 `.git/info/exclude` 并把旧版本
> 提交的副本移出索引(本地文件保留),冲突分支同样跳过;文件同步仍在用户设备间复制它们。新克隆需在设置中填写一次连接。
> Changelog 1.23 (附件上传不覆盖): 上传/粘贴/拖入的附件绝不替换已有文件,同名时按 Shale 规则依次使用
> `name 1.ext`、`name 2.ext`…;剪贴板位图(Chromium 统一命名 `image.png`)改名为 `Pasted image YYYYMMDDHHmmss.png`,
> 复制来的文件保留原名;multipart 文件名按 UTF-8 解析,中文名不再乱码。
> Changelog 1.22 (拖入分屏组时交换位置): [A,B],C 时把 C 拖到 B 的栏(或组内 B 的标签)上得到 [A,C],B——
> 分屏组留在原位,被替换的页面回到 C 原来的位置;把组内一页拖到另一页上则交换两栏。
> Changelog 1.21 (分屏时新建标签页): 标签栏 + 与"新建标签页"命令在分屏时不再把 Homepage 放进分屏组的某一栏,
> 而是像点击组外标签一样单独显示新 Homepage,分屏组暂存为一个整体标签。只有"向右/向下分屏"在新侧打开 Homepage;
> 侧栏聚焦时新建标签页仍在侧栏打开。
> Changelog 1.20 (选择器排序回到上游插件逻辑): 用户反馈快速切换器排序不如原 fuzzy-chinese 插件——`rlx`
> 会把隔字跳跃命中的英文长文件名排在"热力学…"前面(旧算法字面匹配恒高于拼音匹配)。所有名称选择器
> (文件/命令/标题/文件夹/补全)改用 lazyloong/obsidian-fuzzy-chinese 的逐字 DP 匹配(字符、声母、zh/ch/sh、
> 全拼、末音节前缀,允许跳字)与评分(覆盖率² + 靠前 + 段数少 + 连续段长)。正文搜索不变。
> Changelog 1.19 (分屏组是一个整体标签): 修正 1.18 的组外标签行为。分屏组 [A,B] 相当于浏览器里的一个标签:
> 点击组外标签 C 时单独显示 C,[A,B] 作为暂存组(`parkedSplit`,随工作区持久化)留在标签栏;再点 A 或 B 恢复整组分屏
> 并聚焦所点成员。从其他入口在主栏打开暂存组成员同样恢复整组。关闭暂存组的成员会解散该组,另一页保留为普通标签。
> Changelog 1.18 (平等分屏与分屏标签组): 两个分屏栏地位平等。副栏页面也是 `tabs` 中的标签,
> 与主栏标签在标签栏合并为浏览器式分屏组;点击组内标签聚焦对应栏(组外标签行为见 1.19);
> 关闭任一栏的标签后另一栏铺满并保留其模式。标签"向右/向下分屏"及分屏命令保留当前页并在新侧打开
> Homepage(不再复制当前页),新侧 Homepage 打开文件时被替换。标签可拖到某一栏替换其内容,
> 未分屏时拖到编辑区右/下半边直接建立分屏。组内右键提供切换方向、取消分屏(两页都保留为标签)。
> Changelog 1.17 (精简与搜索性能): 删除 Canvas 白板(FR-12 退役;现有 .canvas 文件保留,
> 作为普通文本文件打开,附件清理仍识别其中的引用)与繁体字拼音词典(设置项 `search.chinese.traditional`
> 删除,索引版本升级后自动重建)。快速切换器拼音匹配改为编译式状态机 + 字母集合预筛,
> 继续输入时只在上一次结果中筛选,输入框使用延迟排序不被阻塞;匹配结果与原算法逐项一致。
> Changelog 1.82 (未引用图片清理收敛): 用户要求恢复 Shale Plus 原功能范围,将删除候选限定为图片,禁止 PDF/Office 等文档;命令或快捷键直接执行,不再弹窗选择或配置排除目录,复用现有 Vault 回收站、引用全量检查和租约复核。参见 docs/design/attachment-cleanup.md。
> Changelog 1.16 (PRD 与现状对齐): 按 1.15 原生应用边界和 2026-10-23 个人本地运行时决定,
> 改写 §1/§2/§4–§8 及 FR-3/4/5/6/8/9/10/13:删除已退役的登录、公开分享、深链 URL、
> Agent REST API/API Key、Docker 部署和插件在线安装描述,改为本地访问控制、原生文件同步 +
> Git 备份、MCP 原生笔记操作、Android 应用;新增 FR-14/15/16 概述 fork 已交付的原生写作、
> 原生工作流和阅读辅助能力。FR 编号保持不变以免旧引用失效。仅文档修改,代码行为不变。
> Changelog 1.15 (native applications only): the owner retires the browser product,
> Web deployment/URL routing, embedded webpage browser and userscript manager.
> Maintain desktop and Android only. Retain their shared internal renderer/local
> runtime, independent sync and MCP. No future browser fallback or Web adaptation.
> [Native application boundary](docs/design/native-only.md) supersedes historical
> browser/share/deployment requirements throughout this document.
> Changelog 1.14 (native workflows): desktop browser userscripts with reviewed
> import/update/storage/GM support; per-Vault JSONC context menus; preview and
> revalidated unused-attachment trash; native tag hierarchy, source-preserving
> batches and Tag Pages. Reuse existing command/menu/catalog/session/update
> owners and suppress only migrated legacy modules. See [native workflows](docs/design/native-features.md).
> Types and isolated bundles only; runtime acceptance and new packaging remain deferred.
> Changelog 1.13 (native writing): integrate LaTeX Suite snippets/formula helpers
> and Linter formatting with shared source analysis, session history and MathJax.
> One LaTeX replacement language serves both; legacy Linter replacements migrate
> once. Preserve user snippet files and rule ordering; Conceal defaults off;
> matrix shortcuts remain excluded. Native Vim and desktop input-method switching are defined in docs/design/vim-input-method.md. Manual save
> formats; background autosave only persists. See [native writing](docs/design/native-writing.md).
> Types and isolated bundles are static evidence; runtime acceptance is deferred.
> Changelog 1.12 (native Chinese search): one VaultCatalog, one scoped path index,
> and one MiniSearch instance for original/phonetic fields; native file/command/
> folder/heading/template pickers and link/tag completion replace Fuzzy Chinese
> Pinyin loading. Full-text panel opts into pinyin; literal agent/unlinked-mention
> calls retain their semantics. See [Chinese search](docs/design/chinese-search.md).
> Runtime and performance acceptance remain deferred; no new desktop package.
> Changelog 1.11 (compact workspace; Windows portable delivery): Windows packaging
> now defaults to x64 portable only, without a setup installer. Remove the visible desktop File/Edit menu;
> share one 32px row between tabs, sidebar toggles and native window controls.
> Remove the redundant note/format headers; move file actions to tab context menus
> and Markdown modes to a bottom-right icon menu. Collapse the ribbon with the left
> sidebar. See [workspace chrome](docs/design/desktop-window.md) for platform scope
> and the static-only acceptance boundary.
> Changelog 1.10 (editing performance): index-driven backlinks; dependency-aware
> decorations; cached plugin metadata and incremental links; reusable target and
> reverse-link indexes; shared syntax/Lezer fragments; sparse raw-source mappings;
> unified file update queues and per-file stat patches. Public file formats,
> source preservation and plugin resolution rules remain unchanged. Static-only
> checks and user acceptance: [performance design](docs/design/performance.md).
> Changelog 1.9 (plugin host): commands, settings/persistence, vault/metadata,
> workspace/editor/CM6 extensions, Markdown processors and lifecycle cleanup;
> optional trusted desktop Node/Web Viewer host. Scope and final static-only
> verification boundary: [plugin compatibility](docs/design/plugin-compatibility.md).
> Changelog 1.8 (rendering unification): source-preserving document sessions;
> one instance-scoped client engine for Live/Reading/splits/tables/embeds/Canvas;
> inclusive br source boundaries; local YAML/JSON/table patches; full-document
> readonly print and capability-scoped share enhancement with SSR fallback.
> Acceptance and v1 limits: [rendering design](docs/design/rendering-unification.md).
> Changelog 1.7 (fork direction): rebuild an Shale-like application for personal
> customization beyond plugin limitations. Use obsidian-typings as an API reference;
> prioritize editable core behavior and selective, verified compatibility. See §1.4.
> Changelog 1.6 (FR-13 — compact desktop title bar): Windows/Linux use a single top row
> containing File / Edit / View / Window / Help and native window controls, without an app
> icon or app-name label. Keep native menu actions and accelerators, a draggable empty area,
> and light/dark styling. macOS keeps its system menu bar. Browser UI is unchanged.
> Changelog 1.5 (FR-13 — Desktop app Electron đa nền tảng, theo yêu cầu người dùng): bổ sung **FR-13** —
> đóng gói Shale thành **app cài đặt** macOS/Windows/Linux (arm64/x64/ia32). Workspace mới `desktop/`
> là **Electron shell** spawn đúng server Express hiện có như tiến trình con (qua `ELECTRON_RUN_AS_NODE`,
> bind `127.0.0.1` + cổng ngẫu nhiên) và load SPA trong `BrowserWindow`. Server được esbuild bundle thành
> **1 file `.mjs`** (không native module runtime nên cross-arch chỉ là đổi Electron binary). Lần đầu **chọn
> vault**, dữ liệu vào `userData`, **auto-login** bằng mật khẩu ngẫu nhiên/máy (không bắt đổi pass). Đóng gói
> bằng **electron-builder** (dmg/zip · Windows x64 portable · AppImage/deb); CI mới `release.yml` build matrix
> macOS/Windows/Ubuntu khi push tag `v*` và publish **GitHub Release**. Không đổi server/web code.
> Changelog 1.4 (FR-2 — Audio/Video embed: phát được như Shale, theo yêu cầu người dùng): embed
> `![[clip.mp4]]` / `![[song.mp3]]` giờ render **trình phát HTML5 thật** (`<video controls>` / `<audio
> controls>`) ở **cả** Live Preview, Reading view và trang public share — trước đây chỉ hiện link xanh.
> Mở thẳng file media từ file tree cũng hiện player (như ảnh). Hỗ trợ video: `mp4/webm/ogv/mov/mkv`,
> audio: `mp3/wav/m4a/3gp/flac/ogg/oga/opus` (khớp bộ extension của Shale). Size param `![[clip.mp4|W]]`
> đặt chiều rộng video. **Quan trọng:** route serve binary (`GET /api/files/content`, raw share) nay
> **stream + hỗ trợ HTTP Range** (206 Partial Content) nên thanh tua/seek video hoạt động và Safari phát
> được — thay vì đọc cả file vào RAM. MIME map + bộ extension gom về `server/services/mime.ts` &
> `web/lib/media.ts`. Không thêm API mới.
> Changelog 1.3 (FR-1 — File explorer header toolbar parity Shale, theo yêu cầu người dùng): header sidebar
> **Files** bổ sung đủ nút như Shale: **New note**, **New canvas**, **New folder**, **Change sort order**
> (dropdown 6 kiểu: File name A→Z/Z→A, Modified time new↔old, Created time new↔old), **Auto reveal current
> file** (toggle: tự mở folder cha + cuộn tới file đang xem), **Collapse all / Expand all**. Sort theo thời gian
> nhanh nhờ **stat cache trong RAM** ở server (`listTree` fill 1 lần, watcher invalidate file đổi → 0 syscall
> ở steady-state); `TreeNode` thêm `ctime`. Không thêm API mới (tree cũ nay kèm `mtime`/`ctime`). Canvas (FR-12):
> fix Android Chrome double-tap edit không lưu được text (commit qua doc-level pointerdown + double-tap detect).
> Changelog 1.2 (FR-2 — Ảnh: resize + zoom, theo yêu cầu người dùng): ảnh nhúng trong note giờ **kéo để
> resize** (2 thanh handle trái/phải hiện khi hover trong Live Preview) — ghi lại kích thước vào source dưới
> dạng size param Shale: `![[img|W]]` cho wikilink embed, `![alt|W](url)` cho ảnh markdown chuẩn (giữ tỉ lệ,
> height auto). Size param `|300` / `|300x200` nay áp dụng **cả** ảnh markdown `![](…)` (trước chỉ `![[…]]`),
> ở cả Live lẫn Reading. **Click ảnh → lightbox toàn màn hình** (cả 2 mode): cuộn chuột/pinch để zoom (theo
> con trỏ/tâm 2 ngón), kéo/1-ngón để pan, double-click reset, Esc hoặc click nền để đóng. Không thêm API mới.
> Changelog 1.1 (FR-1 — Trash UI + chế độ xoá, theo yêu cầu người dùng): bổ sung **giao diện Trash** để xem,
> **khôi phục (Restore)** và **xoá vĩnh viễn** từng file đã xoá, cùng nút **Empty trash**. Mở Trash từ nút 🗑
> trên header sidebar Files hoặc command palette ("Open trash"). Thêm setting `vault.deleteMode`
> (`trash` = chuyển vào `.trash` khôi phục được [mặc định] · `permanent` = xoá vĩnh viễn ngay) trong
> Settings → Vault & Files. API mới: `GET /api/files/trash`, `POST /api/files/trash/restore`,
> `DELETE /api/files/trash/item`, `DELETE /api/files/trash`. Restore tự né trùng tên (suffix `.restored-<ts>`)
> và dọn thư mục rỗng trong `.trash`; mọi thao tác trash đều guard path traversal (chỉ tác động trong `.trash`).
> Changelog 1.0 (FR-12 — Canvas, theo yêu cầu người dùng): clone tính năng **Canvas** của Shale. Khung vẽ
> vô hạn (pan/zoom) chứa các node (text markdown, file embed/link tới note hoặc ảnh, link URL, group) và các
> edge nối cạnh node có mũi tên + nhãn. Đọc/ghi đúng định dạng mở **JSON Canvas** (`.canvas`, tương thích
> Shale). Tạo/di chuyển/resize/đổi màu/xóa node, nối edge bằng kéo từ chấm cạnh, multi-select + marquee,
> double-click nền tạo text node, double-click text node để sửa. Autosave debounce như editor (qua store
> `content`/`save`). Tạo canvas mới: context menu file tree + command palette. Không thêm API mới (dùng
> `/api/files/content`).
> Changelog 0.9 (FR-1 — Copy/Cut/Paste trong context menu file tree theo yêu cầu người dùng): menu chuột phải
> file/folder bổ sung **Copy**, **Cut**, **Paste** (clipboard session-local, không persist/broadcast). Cut dùng
> `rename` (move) cho cả file lẫn folder; Copy dùng endpoint mới **POST `/api/files/copy`** copy đệ quy file/folder
> (qua `fs.cp` recursive, reindex các `.md` mới). Paste vào folder đích (folder được click hoặc thư mục cha của file):
> tự đặt tên không trùng (`… copy`/`… copy N`), chặn dán folder vào chính nó/thư mục con, dán Cut vào đúng chỗ cũ là
> no-op; row bị Cut làm mờ chờ dán; mục **Paste** chỉ hiện khi clipboard có dữ liệu. Right-click vùng trống
> file tree cũng ra context menu của app (New note / New folder / Paste vào vault root) thay vì menu native trình duyệt.
> Changelog 0.8 (FR-2/FR-4 — menu ⋯ parity Shale theo yêu cầu người dùng): menu **More options (⋯)**
> dựng lại theo cấu trúc Shale Desktop và bổ sung: **Backlinks in document** + **Open linked view**
> (Backlinks/Outgoing links/Outline → mở right panel); **Open in new window** (mở deep-link `/note/<path>`
> ở tab mới); **Add file property** (chèn property rỗng vào frontmatter YAML); **Find…** trong note
> (`@codemirror/search`, ⌘F/⌘⇧F/⌘G); **Export to PDF…** (Reading view + `window.print()` qua CSS
> `@media print`); **Reveal file in navigation** (mở folder tổ tiên + scroll/flash row trong file tree);
> **Open version history** (FR-4): `git log`/`git show` cho từng file qua `/api/git/log|/show`, modal liệt
> kê commit + preview + Restore version. Bỏ "Reveal in Finder"/"Open in default app" (desktop-only).
> Changelog 0.7 (FR-10 UX theo phản hồi): menu "Copy public link" → "Share…" mở **Share dialog**
> per-note (tạo link, copy URL, toggle bật/tắt, đặt/đổi password, xoá link) ở cả context menu file
> tree lẫn menu ⋯ của pane; note đang share public có **icon globe** (màu accent) cạnh tên trong
> file tree; danh sách share cache trong store (đồng bộ giữa dialog, Settings → Sharing và badge).
> Changelog 0.6 (FR-9 deploy hardening cho open-source self-host): tham số deploy chuyển hết sang `.env`
> (`VAULT_HOST_PATH`/`HTTP_BIND`/`HTTP_PORT`/`SHALE_WATCH`) nên `docker-compose.yml` không bị clobber
> khi redeploy; file watcher tự fallback polling khi đụng inotify limit; healthcheck `start_period=90s`.
> Changelog 0.5: Graph (FR-2) thêm tìm node theo keywords — ô search nổi trên Graph view, gõ keywords
> hiện danh sách note/tag khả dĩ (match label/path, tag luôn xếp trước, sau đó prefix > label > path + degree), click
> (hoặc Enter = kết quả đầu) bay camera (fly animation pan+zoom mượt) tới node và highlight node đó
> (node sáng màu accent, phần không liên kết mờ đi) tới khi di chuột; Esc đóng danh sách.
> Changelog 0.4: thêm FR-11 (Mobile / responsive UI cho smartphone màn hình cảm ứng) — sidebar trái/phải
> thành drawer overlay trượt (hamburger + edge-swipe + backdrop), workspace full-width, mobile editing
> toolbar trên bàn phím (bold/italic/heading/list/checkbox/link/…), touch target ≥44px, safe-area insets.
> Tham chiếu UX Shale Mobile app. Cập nhật NFR khả dụng.
> Changelog 0.3: mở rộng FR-2 theo phản hồi người dùng — (a) menu "More options" (⋯) trên header mỗi pane
> (Split right/Split down, Copy screenshot cho Graph, Bookmark, Copy public link, Make a copy, Rename/Move/
> Copy path/Delete, Close tab/Close others) giống Shale; (b) Right sidebar đại tu thành tab strip icon
> (Backlinks · Outgoing links · Tags · Outline) với Linked mentions + **Unlinked mentions** và **Outgoing
> links** (resolved/unresolved) — trước đó chỉ có 2 panel cố định.
> Changelog 0.2: thêm FR-10 (deep-link URL `/note/...` + public share link readonly + trang quản lý share tập trung), API `/api/shares` + `/public/shares`, data model `data/shares.json`.

---

## 1. 概述

**Shale**(本 fork:AlexbeatsZ/shale,源自 xnohat/shale v0.1.1)是一个面向个人使用的
类 Shale 原生应用,支持 Windows/macOS/Linux 桌面端和 Android。应用直接读写本地 Vault 目录中的
Markdown、附件和 Canvas 文件。上游的自托管网页版、登录、公开分享和 Docker 部署已全部退役,
边界见 [原生应用边界](docs/design/native-only.md) 和 [个人本地运行时](docs/design/personal-local-runtime.md)。

### 1.1 目标
- 提供与 Shale 桌面版相当的编辑/阅读体验(编辑器、实时预览、双链、图谱、反向链接)。
- Vault 是本地真实目录,保留现有 Markdown、附件、Canvas 和 `.shale/` 数据;
  配置、主题和插件的兼容程度按 §1.4 单独评估。
- 原生文件同步(独立 `sync-server/`)负责多设备实时同步,Git(含 LFS)作为定期备份和冲突历史。
- 运行时只监听本机回环地址,不需要账号或密码;配置使用 JSON/JSONC 文件,不引入数据库引擎。
- 通过 MCP 让 AI 读取 Vault 上下文、搜索,并以"提议 → 本地审阅 → 接受"的方式修改笔记。
- 内置中文(拼音)搜索、LaTeX/公式写作、格式化(Linter)等原生能力,替代对应社区插件。
- 支持加载用户实际使用的 Shale 社区插件(已安装的 `.shale/plugins/*`)。

### 1.2 不在范围内
- 浏览器版、自托管网页部署、Docker 镜像、公开分享链接和笔记 URL 深链
  (2026-11-01 退役,不再添加浏览器适配)。
- 账号、密码、会话、API Key 和对外开放的 REST API(2026-10-23 退役)。
- 多用户实时协作编辑(CRDT);Shale Sync/Publish 官方服务。
- 应用内在线下载/安装社区插件;100% 兼容所有依赖 Shale 内部 Electron/Node API 的插件。

### 1.3 目标用户
- 本 fork 的所有者本人:在自己的桌面和 Android 设备上使用同一个 Vault,并按个人工作流定制核心行为。

### 1.4 本 fork 的目标与优先级

本项目的目的是重建一个可以满足用户个性化需求的 Shale。背景是现有 Shale
插件对宿主行为的修改能力有限，因此本 fork 需要允许直接修改编辑器、工作区、文件管理
和界面交互。以上目标指导后续需求取舍；前述自托管能力是已有基础。

- 以实际个性化工作流决定下一步功能，不将全量复刻或全量社区插件兼容作为前置条件。
- 参考 [obsidian-typings](https://github.com/obsidian-typings/obsidian-typings)
  理解未公开 API、对象关系和插件依赖；类型定义与辅助工具不等于完整运行时实现。
- 保留现有 Markdown、附件与 Canvas 数据，分别评估文件格式、配置语义和插件行为的兼容性。
- 现用 Manage / STEM 插件已盘点并作为首批兼容对象；命令、设置、生命周期和 CM6 等入口已接入宿主。
- 可加载不代表完整兼容；原生能力需启用可信桌面模式，最终用户工作流验收见插件兼容文档。

设计依据、源码现状和后续顺序见 [项目定位与参考边界](docs/design/product-direction.md)。

---

## 2. 系统架构

```
┌──────────────────────────────┐   ┌──────────────────────────────┐
│ 桌面壳 Electron (desktop/)   │   │ Android 壳 (android/)        │
│ 窗口/标题栏/菜单/MCP 启动器   │   │ WebView + libnode RuntimeHost│
└──────────────┬───────────────┘   └──────────────┬───────────────┘
               │ 加载共享原生渲染器 (web/:React + CodeMirror 6)
               │ HTTP + WebSocket,仅 127.0.0.1 随机端口
┌──────────────▼───────────────────────────────────▼───────────────┐
│ 本地运行时 (server/:Node + Express + TS,打包为单个 .mjs)          │
│ 本地访问检查 │ Vault 文件 │ 搜索/索引 │ 文件同步 │ Git 备份 │ 插件 │ MCP 操作 │
└──────┬──────────────┬──────────────┬──────────────┬──────────────┘
       │              │              │              │
  应用数据目录      Vault 目录      sync-server     Git 远程仓库
  settings.json    (.md/附件/       (独立发布的     (备份,可选 LFS)
  索引/日志        .canvas/.shale) 同步服务)
```

`packages/markdown-core`(Markdown 源码模型、审阅合并)和 `packages/search-core`(中文/拼音搜索)
由渲染器和运行时共用。

### 2.1 技术栈
| 层 | 选型 | 说明 |
|----|------|------|
| 桌面壳 | Electron + electron-builder | 以 `ELECTRON_RUN_AS_NODE` 启动打包后的本地运行时 |
| Android | 原生 Activity + WebView + Bionic `libnode.so` | 与桌面共用同一份打包运行时和渲染器 |
| 本地运行时 | Node 20+、Express、TypeScript | 只在本机回环地址提供服务 |
| 渲染器 | React + Vite + TypeScript | 原生应用内部界面,不作为网页发布 |
| 编辑器 | CodeMirror 6 | |
| Markdown | 自有 markdown-core 源码模型 + MathJax | 保留原始字节,支持局部修改 |
| 搜索 | QMD(基于 MiniSearch)+ search-core 拼音 | |
| 同步 | 原生 HTTPS 文件同步 + simple-git/git-lfs 备份 | |
| AI 集成 | MCP(本地 HTTP `/mcp` 与 stdio)+ 共享 Zod 操作契约 | 与 CLI 共用同一套操作 |
| 配置 | JSON/JSONC 文件 | 不使用数据库 |

### 2.2 项目目录结构
```
shale/
├── desktop/        # Electron 壳:窗口、标题栏、路径、MCP 启动器、打包脚本
├── android/        # Android 壳:MainActivity、RuntimeHost
├── server/         # 本地运行时
│   └── src/
│       ├── routes/       # files, search, git, file-sync, plugins, settings, tags, menus, operations, mcp…
│       ├── services/     # vault, 索引, 同步, git, 插件, 设置, 标签, 附件清理…
│       ├── operations/   # MCP/CLI 共用的操作契约与分发
│       └── middleware/   # localAccess(本地访问检查)、错误处理
├── web/            # 共享原生渲染器(components, lib, styles)
├── packages/       # markdown-core, search-core
├── sync-server/    # 独立发布的文件同步服务(sync-server-v* 标签)
├── scripts/        # bundle-server 等构建/迁移脚本
├── tests/          # 单元、渲染器(Chromium)与打包后应用测试
└── docs/           # design/(模块设计)、log/(工作日志)、examples/
```

---

## 3. Yêu cầu chức năng (Functional Requirements)

### FR-1 · Vault management
- Mở/đổi Vault qua Vault 启动器(Vault 底栏);运行时只访问 `allowedRoots` 内的目录。
- CRUD file & folder: tạo, đọc, ghi, đổi tên, di chuyển, xoá. Chế độ xoá cấu hình qua
  `vault.deleteMode`: `trash` (→ `.trash`, khôi phục được — mặc định) hoặc `permanent` (xoá hẳn).
- **Trash**: giao diện xem các file đã xoá, **Restore** về vị trí gốc, **xoá vĩnh viễn** từng file, **Empty
  trash**. Trash ẩn khỏi file tree (dotfile) và khỏi watcher; mở qua nút 🗑 header Files hoặc command palette.
- **Copy/Cut/Paste** trên context menu file tree (file & folder): clipboard session-local; Cut = move (`rename`),
  Copy = copy đệ quy (`POST /api/files/copy`, `fs.cp` recursive); Paste vào folder đích, tự né trùng tên, chặn dán
  folder vào chính nó/thư mục con.
- Hỗ trợ attachments (ảnh/pdf/…); thêm/kéo thả vào app. Thư mục đích upload resolve **case-insensitive** với folder
  sẵn có (`vault.resolveDirCaseInsensitive`) — tránh tạo thư mục trùng khác hoa-thường (vd `attachments` cạnh
  `Attachments` có sẵn) trên filesystem phân biệt hoa-thường (Linux). Upload không bao giờ ghi đè file có sẵn:
  trùng tên thì dùng `name 1.ext`, `name 2.ext`… (createOnly); ảnh clipboard `image.png` đổi thành
  `Pasted image YYYYMMDDHHmmss.png`; tên file multipart giải mã UTF-8.
- Watch filesystem (chokidar) để phản ánh thay đổi ngoài (git pull, sửa trực tiếp).
- Tương thích cấu trúc `.shale/` (config, plugins, themes).

### FR-2 · Editor & rendering
- CodeMirror 6: syntax highlight Markdown, keybindings cơ bản.
- 光标在空的 `{}`、`()`、`[]` 正中时，按 Backspace 或 Delete 一次删除整对。括号边界及选区沿用普通删除。
- Tab/Shift+Tab 按光标上下文处理（1.88）：列表项需有前一同级项才缩进，嵌套项才可提升；表格源码中在单元格间移动，最后一格 Tab 新增一行；普通段落仅在行中光标处插入缩进；行首、标题与其他 Markdown 位置不改动但吞掉按键；代码块与 YAML 头保留原缩进行为。详见 docs/design/editor-tab-and-syntax.md。
- Markdown 语法开关（1.88）：Vault 级 `.shale/markdown.jsonc`，目前提供 `indentedCode`（缩进代码块，默认 true）。编辑、阅读、服务端索引和附件引用使用同一解析配置；更改后服务端重建索引，界面重新加载生效。Setext 标题始终关闭。
- Live preview / Reading view chuyển đổi.
- Wikilinks `[[note]]`, embeds `![[file]]`, tags `#tag`, callouts, tasks `- [ ]`.
- **Callout 自定义**:新类型只需一条 CSS 规则 `.callout[data-callout="x"] { --callout-color: r, g, b; --callout-icon: lucide-name; }`,
  可写在 Vault 主题/CSS 片段中,无需重新构建(见 docs/design/callout-styles.md)。
- **Ảnh nhúng — resize & zoom**: kéo handle 2 cạnh (trái/phải) trên ảnh trong Live Preview để đổi rộng,
  ghi lại vào source dạng size param Shale `![[img|W]]` / `![alt|W](url)` (giữ tỉ lệ, height auto).
  Size param `|W` / `|WxH` áp dụng cho **cả** `![[…]]` và ảnh markdown `![](…)`, ở Live lẫn Reading.
  Click ảnh → **lightbox toàn màn hình**: wheel/pinch zoom (theo con trỏ/tâm), kéo/1-ngón pan,
  double-click reset, Esc/click nền đóng (xem §22 mobile: pinch-zoom ảnh trong reading).
- **Audio/Video nhúng**: `![[clip.mp4]]` → `<video controls>`, `![[song.mp3]]` → `<audio controls>`
  (Live Preview, Reading). Video: `mp4/webm/ogv/mov/mkv`; audio: `mp3/wav/m4a/3gp/flac/ogg/
  oga/opus`. `![[clip.mp4|W]]` đặt chiều rộng video. Mở thẳng file media từ file tree → hiện player.
  Binary serve qua HTTP Range (206) để seek/Safari hoạt động; MIME + extension: `services/mime.ts` /
  `lib/media.ts`.
- Backlinks panel, outline, tag pane.
- Right sidebar dạng **tab strip icon** (giống Shale): Backlinks · Outgoing links · Tags · Outline.
  - Backlinks: "Linked mentions" (đếm + danh sách) **và** "Unlinked mentions" (note nhắc tên note hiện tại
    bằng plain text mà chưa link — tìm qua QMD search, loại trừ note đã link).
  - Outgoing links: mọi wikilink trong note hiện tại, phân biệt resolved/unresolved, click để mở/tạo.
- Menu **More options (⋯)** trên header mỗi pane (note lẫn Graph view), dựng theo cấu trúc Shale Desktop:
  - Note: Backlinks in document, Split right / Split down, Open in new window, Rename / Move file to / Make a
    copy, Bookmark, Add file property, Export to PDF…, Find…, Copy path, Open version history, Open linked view
    (Backlinks / Outgoing links / Outline), Reveal file in navigation, Close tab / Close other tabs, Delete.
  - Graph view: Copy screenshot (PNG vào clipboard), Close tab.
  - Split pane hỗ trợ 2 hướng: right (cạnh phải) và down (bên dưới); hướng split persist trong uistate.
  - Hai pane split bình đẳng: trang ở pane phụ cũng là một tab trong `tabs`; tab bar gộp hai tab đang hiển thị
    thành nhóm split kiểu trình duyệt. Click tab trong nhóm → focus pane đó (pane focus được làm nổi); click tab
    ngoài nhóm C → hiển thị riêng C; nhóm [A,B] được tạm cất (parkedSplit, persist) và vẫn hiện thành nhóm trên
    tab bar; click A hoặc B → khôi phục cả nhóm split và focus vào mục được click. Đóng tab thành viên của nhóm tạm
    cất → giải tán nhóm, tab còn lại thành tab thường. Đóng tab của một pane khi đang split → pane còn lại chiếm
    toàn bộ, giữ mode của nó.
  - Tab mới (nút + / lệnh new-tab) khi đang split → Homepage mới hiển thị riêng, nhóm [A,B] được tạm cất như khi
    click tab ngoài nhóm (1.21). Chỉ "split right/down" mở Homepage trong split.
  - "Split right/down" trên tab và lệnh split giữ trang hiện tại, mở Homepage ở phía mới (không nhân bản trang);
    Homepage phía mới bị thay thế bởi file được mở từ nó. Chuột phải tab trong nhóm: đổi hướng, bỏ split (giữ cả hai tab).
  - Kéo tab thả vào một pane để mở ở pane đó; khi chưa split, thả vào nửa phải/dưới của vùng soạn thảo để tạo split.
    Khi đang split, thả tab C lên pane B (hoặc lên tab B trong nhóm): [A,B],C → [A,C],B — nhóm giữ nguyên vị trí, B về
    chỗ cũ của C; thả một thành viên lên thành viên kia → đổi chỗ hai pane (1.22).
  - Sắp xếp tab trên tab bar (1.51): thả nhanh lên tab khác → đổi chỗ hai tab (viền tím); dừng trên tab ~0.45s →
    các tab phía sau nhường chỗ, chỗ trống hiện bóng mờ của tab đang kéo, thả → chèn trước tab đó; thả vào khoảng
    trống cuối → chuyển xuống cuối. Nhóm split di chuyển/đổi chỗ như một khối. Cảm ứng: giữ ~0.35s để nhấc tab rồi kéo;
    giữ rồi thả không di chuyển → menu tab; di chuyển trước khi nhấc → cuộn tab bar.
  - Đường phân cách 1px giữa hai pane: kéo để đổi tỉ lệ (lưu cục bộ trên thiết bị), nhấp đúp / chạm đúp để đổi chỗ
    hai trang. Kéo mép sidebar gần đường phân cách (split trái/phải) sẽ hút vào đó và đi theo khi đường phân cách đổi.
  - **Find/Replace trong note**: tích hợp `@codemirror/search` (panel top, ⌘F mở Find, ⌘⇧F Replace, ⌘G next).
  - **Reveal file in navigation**: mở rộng folder tổ tiên + cuộn/nháy sáng row trong file tree.
  - **Add file property**: chèn property rỗng vào frontmatter YAML (tạo block nếu chưa có) → render trong Properties widget.
  - **Export to PDF**: 整篇文档以只读方式在本地 iframe 中渲染后调用系统打印对话框(见 FR-16)。
  - Không có "Reveal in Finder" / "Open in default app"; "Open in new window" theo URL đã bỏ cùng FR-10.
- Graph view (lực đẩy, từ wikilinks).
  - Tìm node trên graph: ô search nổi (góc trên-trái), gõ keywords → danh sách node khả dĩ
    (note/tag/attachment đang hiển thị trên graph); click hoặc Enter → camera bay (pan+zoom mượt)
    tới node, node được highlight kiểu hover (accent + dim phần không liên kết) tới khi di chuột.

### FR-3 · 本地访问控制(取代原登录)
- 2026-10-23 起删除账号、密码、会话、JWT 和 API Key;详见 [个人本地运行时](docs/design/personal-local-runtime.md)。
- 运行时只绑定 `127.0.0.1` 随机端口。`server/src/middleware/localAccess.ts` 是唯一的访问判断:
  要求回环地址的 socket 对端和本地 Host;带 Origin 时必须是本地 HTTP(S) 来源;不信任任何转发头。
  Express 在所有路由和静态资源前执行该检查,WebSocket 升级复用同一判断。
- 渲染器静态资源只提供给带桌面/Android 壳标识的请求,普通浏览器请求返回 404,没有 SPA 兜底路由。
  该标识只用于区分产品形态,不是身份认证。
- 路径越界防护、Vault 维护租约、脏会话协调、基准版本校验和附件预览令牌保持原有实现。

### FR-4 · 原生文件同步与 Git 备份
- 设计见 [原生文件同步与 Git 备份](docs/design/file-sync.md)。
- **文件同步**:原生 HTTPS 传输负责实时同步 Markdown、Canvas 和附件,服务端是独立发布的
  `sync-server/`(`sync-server-v*` 标签,不影响桌面/移动版本号)。每个 Vault 的开关、有序地址列表、
  令牌和间隔保存在 `.shale/sync.jsonc`;每轮从第一个可用地址开始,认证/身份/回滚/冲突
  错误直接停止,不静默切换数据源。公网连接要求校验证书的 HTTPS,HTTP 仅允许私有/回环地址。
- **Git 备份**:Git 只做定期备份和冲突历史,配置在每个 Vault 的 `.shale/git.jsonc`
  (远程、分支、凭据、间隔、LFS 规则)。`.shale/sync.jsonc` 和 `.shale/git.jsonc` 可含凭据，
  从新 Git 备份与冲突快照中排除。这两份 Vault 配置仍可经原生文件同步传播，单独克隆 Git 仓库时需配置连接。
- **单文件历史版本**:`git log`/`git show` 列出触及该文件的提交,可预览并恢复某个版本。
- 保存连接后，空 Vault 或仅有常规 `.shale/git.jsonc`、`.shale/sync.jsonc`、`.shale/workspace.json`、`.shale/workspace-mobile.json` 的 Vault 仍可克隆，逐字节保留本机配置及快照。已有笔记、其他工作内容、远端凭据及路径碰撞拒绝。原生同步备份按已配置地址补齐缺失的 `origin`，普通单 URL 远端沿用显式更新，独立推送地址或多个远端 URL 需手动处理。
- 冲突:检测并提示用户,不自动合并覆盖数据。

### FR-5 · 配置(JSON/JSONC 文件)
- 应用级设置保存在应用数据目录的 `settings.json`(原子写入,zod 校验),包括 Vault 路径与删除方式、
  文件/附件默认位置、搜索(中文/拼音)、快捷键、原生功能开关、写作设置等。
- 每个 Vault 的原生配置集中在 `.shale/`:`sync.jsonc`、`git.jsonc`、`writing.jsonc`、
  `math.jsonc`、`automation.jsonc`、`menus/`、`blocks/`、`snippets/` 等。
- 不自动迁移或改写正在使用的 Vault;保留原始插件数据和未知配置。

### FR-6 · MCP 与原生笔记操作(取代原 Agent API)
- 设计见 [原生 MCP](docs/design/native-mcp.md)。不恢复账号、API Key 或对外 REST API。
- MCP 通过本地 HTTP `/mcp` 和 stdio(`server/src/mcp.ts`)提供,CLI 转发同一份 JSON;
  三者共用 `server/src/operations/contract.ts` 中的 Zod 契约。
- 七个工具:上下文、已保存文件列表、原生搜索、按范围读取、内容引用目标查询、提议修改、状态查询。
- 提议修改校验新引入的类型内容 ID(全库唯一、挂在对应结构上),AI 可使用语义明确的 ID。
- 每个提议只含一项 Markdown 笔记操作(编辑 / 新建 / 重命名);删除文件/文件夹、文件夹操作和批量操作
  在校验阶段拒绝。提议进入本地审阅收件箱,用户逐项审阅、接受后才写入。
- 桌面端提供 MCP 启动器,方便外部 AI 客户端连接。

### FR-6a · Agent Page

- 学习对话生成中持续排版已输出的 Markdown 和数学公式。代码围栏未闭合时保留前文排版，闭合并通过检查的 Mermaid 与 SVG 立即显示，交互 HTML 仅在完整回答中预览。对话页使用普通笔记的页面色。正式回答连续 10 分钟没有输出或工具进展时中止，保留已收到的片段。停止后可复制原始片段。
- 对话以学习目录为根显示相对路径，左侧加号在当前目录新建。新页继承设置中的默认推理强度，之后随 Markdown 保存。回复记录实际所选的模型、推理强度和可用的详略配置，不把参数混入正文和后续历史。
- 正式回答保存后可空闲提炼记忆，依据原问题按全局及一级项目整合，支持纠正、遗忘与按需读取。可在设置查看提示模板和最近请求。工具说明放入 Prompts，专用任务使用 Prompts/Tasks，创建技能任务按需加载。
- 桌面只通过原生函数调用执行工具。工具参数错误可在本轮纠正，服务不支持或连续调用出错时停用工具继续回答。流式显示公开进度与工具记录，最终回答自动折叠过程，允许手动展开。同一轮向模型回传已展示的进度，运行命令可展开查看命令和工作目录。过程不写入 Markdown 或下一轮历史。
- 提示词在学习目录的 Prompts 下可编辑，包含工具说明和任务附言。在统一设置查看模板及各阶段最近送出的文字、工具说明和参数，最近请求只存于本机内存。
- 对话左侧按打开顺序列出工作区已打开的学习对话，每份文件一个点，单页也显示。悬停显示标题，点击与当前页换位，拖动只改变圆点顺序。工作区保存顺序，无法确定时按标题 A–Z。保留草稿、图钉、阅读位置和正在进行的回答。
- 四档访问权限沿用。只读按范围提供受限文件工具，询问与完全访问提供终端会话、补丁、联网及成品保存。模型可在对话中更新计划、向用户提问、按需查阅技能和发现已启用扩展。图片及 PDF 页作为图像输入，附文档来源和页码。联网结果保留可点击来源。科研环境沿用对话工作目录、Shell、uv 与技能。
- 提交后立即清空输入框。在回答追加前停止或失败时恢复原草稿，原样重试复用已追加的问题。缓存命中率按有缓存统计的输入标记计算，缺失时显示横线。
- 完整回答中的 SVG、Mermaid 和自包含 HTML 随 Markdown 保存，在对话内直接显示。动态内容在隔离预览内运行，无模型工具、主窗口或文件权限。用户可以将回答中的图形源码另存为独立文件。
- 每个对话按稳定身份拥有隐藏工作目录。中间文件和依赖只留本机。保存成品时使用独立版本名，随库同步和 Git 备份。对话移动或改名不改变目录，写入权限沿用用户的选择。
- 每轮正式回答使用学习对话目录的 Prompts/System.md，额外追加一级项目的 Prompts/Agent.md。深层不再逐级查找，根目录和系统目录不匹配项目。Memory/MEMORY.md 为可编辑的跨页资料，和压缩摘要独立。
- 技能选择提示词使用 Prompts/Tasks/SkillSelection.md，技能正文、策略和可选工具清单在各技能目录内维护。用户可直接编辑，模型可按本机权限读写，授权不随文件同步。
- 对话草稿使用笔记实时预览编辑器，共享 Shale 语法、链接补全、公式片段和括号配对。草稿不落盘到对话正文，输入法、候选选取优先于 Enter 发送。
- 对话右侧刻度支持按问题预览和跳转。左右导航以消息区为准垂直居中，标题与预览均朝页面内展开。模型旁显示上下文用量与会话累计输入、缓存及输出，左下角查各账号剩余额度。未知值不推测，估算值标记来源。
- 学习对话可选仓库只读（默认）、全机只读、全机读取并询问写入和工具、完全访问（当前用户权限，无逐次审批）。工具包括文件查询、编辑、终端和本机单独启用的 MCP 包。支持模型原生函数调用。标题、压缩和技能选择不使用这些工具。
- 学习对话的输入、生成与已保存消息跟随 Markdown 正文字号，回复保留模型显示名。对话框只提供统一模型选择、推理强度与回答详略双滑杆和本轮操作，服务管理与偏好放入设置。
- 默认文件名的学习对话在回答保存后由当前模型提炼主题并在原目录重命名，支持自定义 Title.md。保留人工命名，避免同名覆盖。标题生成不阻塞继续提问，失败不影响正文或历史。
- 对话框粘贴图片沿用笔记附件设置，在光标处插入显式 ![[路径]]。发送时读取用户消息中的本地图片，历史回放和压缩保留图片语义。不可用时报告错误，不静默丢图。
- 学习技能存于学习目录的 Prompts/Skills/<名称>/SKILL.md。支持问题开头 @技能名 显式选择，或由同一模型根据本轮问题和可用简介选用一个技能。支持手动与自动调用策略。技能仅影响本轮回答，不授予工具权限或加载开发目录。
- 学习对话可指定独立的默认目录，留空沿用普通文件位置，显式选择目录优先。桌面发送时读取指定学习目录内 Prompts/System.md 和 Prompts/Tasks/Compaction.md，缺失时分别使用内置文本。修改后下轮生效并重新评估历史摘要。
- 学习回答中的本机绝对路径、`file:` 和 `sandbox:` 文件链接允许用户直接打开。右键提供“复制到当前笔记库”，复制完成后刷新文件树并打开副本。该用户动作不受模型工作目录权限模式限制。
- 格式 3 使用 @名称{参数} 单行角色与 msg-u- / msg-a- 身份，正文到下一条消息或 EOF。链接、嵌入、索引和跳转按同一正文定位，不再写入成对的范围标记。
- 每页默认连续对话，打开、重启、切换模型和账号均保留整页历史。回答时模型可按需列出、检索和分段读取当前库任意 Markdown 笔记，选定服务只接收本页历史、固定材料和按需返回的结果。去除轮次截断和历史开关，切号保留图钉、输入和摘要，无需额外确认。
- 优先携带全部原文，按模型窗口和预留空间估算输入预算。超过预算用当前服务增量概括早期消息并保留近期原文，显示压缩状态，源文件不改写。历史修改使相关摘要失效。压缩失败时阻止缺少历史的请求。
- 主页和文件夹新建本地 Markdown 学习对话，支持独立引用、源码、阅读、流式回答、按账号选择模型和推理强度。沿用会话保存、检索、同步和冲突处理。
- 桌面划选笔记、问题或回答正文后，右键「问 Agent」新建学习对话并固定这段文字。新页占据原标签位置，原页保留在新增标签位，其他分屏不变。不自动发问。
- 图钉固定选区或页面快照，候选跟随上一个阅读页面。学习对话仅提供消息正文选区，切换或新建对话可继续固定最近选段，不自动附加整页对话。不消费外部 MCP 队列。仅明确发送时交付选定的上下文。
- 桌面端模型测试独立于学习对话。允许清空选择，开始前显示可能消耗的探针数，关闭面板不取消。额度、测试与历史统一使用 codex-plus 当前账号别名，未设置时显示编号，外部 API 显示服务名称，区分请求型号、接口报告与指纹候选，支持离线重算。
- 桌面端可选本机 codex-plus 已启用的订阅池与外部模型，按页保持调度身份。学习指令、图钉、历史与压缩由 Shale 控制，不加载 Codex 运行环境。凭据由服务管理，服务失效时禁止自动更换计费来源。
- 桌面原生宿主独立管理其他模型授权。不得恢复旧 Agent REST API 或将凭据放入笔记。权限由本机按仓库存储，禁止从提示词、同步笔记或模型响应中授予权限。
- 授权自动记忆后，回答成功保存并空闲再进行无工具提取，有候选才整合。短摘要和主题 Markdown 按一级项目隔离，带消息来源，保留手工编辑。统一设置可关闭、按需整理、查看记忆。只读不写，询问模式写前确认。
- 审阅工具、科学计算及移动端推理分阶段实现。见 docs/design/agent-page.md。

### FR-7 · QMD Search engine
- Index toàn bộ `.md`: nội dung, tiêu đề, headings, tags, path, frontmatter.
- Truy vấn: full-text, prefix, fuzzy, fielded (`tag:`, `path:`, `title:`), boolean.
- Cập nhật incremental khi file thay đổi (qua watcher).
- Index lưu/khôi phục trên disk (`data/qmd-index.json`) để khởi động nhanh.
- 中文/拼音:见 FR-15;只内置简体字读音表(繁体词典已于 1.17 删除)。
- 内置 query 与全文搜索支持完整 callout 标记（如 `[!question]`、`[!my-question]`），大小写不敏感，匹配保留标点的连续原文，可组合标签筛选；其余 query 语法边界见 `docs/design/native-block-effects.md`。

### FR-8 · Community plugins
- Chỉ dùng plugin đã có trong Vault (không tải/cài trực tuyến). Đọc danh sách plugin từ `.shale/plugins/*` (manifest.json, main.js).
- Plugin loader evaluates trusted CommonJS `main.js` against the host API; this is not a security sandbox. Native Node modules require explicit desktop trust.
- Read and update vault `.shale/community-plugins.json`; keep each plugin's `data.json`; runtime enable/disable cleans registrations.
- Detailed APIs, existing-plugin versions, verification status and unsupported internals: [plugin compatibility](docs/design/plugin-compatibility.md).

### FR-9 · Android 应用(取代原 Docker 部署)
- 设计见 [Android 本地运行时](docs/design/android-runtime.md)。Docker 镜像/Compose 部署已于 2026-11-01 删除。
- Android 独立离线运行:`RuntimeHost` 在应用进程的后台线程中加载 Bionic `libnode.so`,运行与桌面相同的
  打包运行时(`scripts/bundle-server.mjs`);WebView 只连接本机 `127.0.0.1` 随机端口。
- 原生壳负责生命周期、WebView、权限和文件选择;编辑、保存、索引和配置沿用共享实现。
- 用户明确选择 Vault 后才启动 Node;切到后台或页面隐藏时请求保存脏会话,常规 900ms 自动保存不变。
- 内置资源按版本解压到 `files/runtime-<code>`,用户 Vault 和配置不参与解压;日志写入 `files/logs/server.log`。
- 状态栏和手势导航栏跟随应用浅色或深色主题，窗口继续按系统栏、屏幕缺口和软键盘留出可交互区域。

### FR-10 · 深链 URL 与公开分享(已退役)
- 2026-10-23 删除公开分享;2026-11-01 删除笔记 URL(`/note/...`)、地址/历史同步、"复制应用链接"
  和"在浏览器窗口打开"等功能。见 [原生应用边界](docs/design/native-only.md)。
- 笔记内容中的外部超链接交给操作系统打开。

---

### FR-11 · Mobile / responsive UI (smartphone cảm ứng)
Mục tiêu: trải nghiệm **đọc note** và **soạn thảo note** thuận tiện trên điện thoại màn hình cảm ứng,
tham chiếu UX Shale Mobile. Kích hoạt theo breakpoint (`max-width: 768px`) — không phải app riêng,
cùng một codebase React.
本节布局由 Android 应用(FR-9)和窄窗口桌面端使用,不面向手机浏览器。
- **Layout drawer**: ribbon + sidebar trái và right sidebar trở thành **drawer overlay** trượt đè lên
  nội dung (không đẩy layout). Mặc định đóng → editor chiếm trọn màn hình. Mở bằng: nút hamburger (☰)
  trên thanh tab, **vuốt từ mép trái/phải** (edge-swipe), hoặc các nút toggle panel. Có **backdrop** mờ;
  chạm backdrop hoặc chọn note → drawer tự đóng. Drawer trái gồm strip ribbon (chuyển panel Files/Search/
  Graph/Bookmarks/Tags/Settings) + panel nội dung.
- **Trạng thái drawer là cục bộ thiết bị** (không persist, không broadcast qua WebSocket) → mở/đóng drawer
  trên điện thoại không ảnh hưởng trạng thái sidebar của desktop đang đồng bộ chung `uistate`.
- **Touch targets**: hàng cây thư mục, nút công cụ, tab ≥ 44px; tăng padding chạm; bỏ hover-only affordance
  (nút close tab luôn hiện trên mobile).
- **Compact editor chrome (1.11)**: no formatting strip or duplicate note header.
  Source/live/reading modes use a bottom-right icon menu, also reachable on mobile.
  File actions live in the tab context menu. Existing editor shortcuts remain.
- **Viewport & safe-area**: `viewport-fit=cover`; chừa `env(safe-area-inset-*)` cho notch/home-indicator;
  không cho double-tap zoom (app-like) nhưng giữ pinch-zoom ảnh trong reading.

### FR-12 · Canvas 白板(已退役)
- 2026-11-01 删除白板视图、"新建白板"入口和相关命令。
- Vault 中现有的 `.canvas` 文件不删除、不改写:文件同步和 Git 备份照常处理它们,打开时按普通文本(JSON)显示;
  附件清理继续解析其中的文件引用,避免误删仍被旧白板引用的附件。

### FR-13 · 桌面应用(Electron,多平台)

- 首页和命令面板提供「打开网页浏览器」。中央入口打开中央网页与顶部标签，两侧入口打开对应侧的网页与竖排标签。内容区提供 HTTP(S) 地址、前进、后退和刷新。网页访客与本地应用、Vault API 和原生插件隔离。见 [桌面网页浏览器](docs/design/web-viewer.md)。
- 设置提供用户脚本文件与 `.user.js` URL 导入、匹配范围与权限审阅、手动检查和自动检查更新。用户开启全局和逐脚本开关后，桌面按设定间隔检查版本。同权限更新可自动安装，新增权限或扩展匹配范围须经审阅。后续重构须保留本条和网页浏览入口，移除需要用户明确同意。见 [用户脚本设计](docs/design/browser-userscripts.md)。
- 设计见 [桌面窗口](docs/design/desktop-window.md) 和 [桌面运行时打包](docs/design/desktop-runtime.md)。
- **架构**:Electron 主进程以 `ELECTRON_RUN_AS_NODE=1` 启动打包好的本地运行时
  (`resources/server/dist/index.mjs`,esbuild 单文件,不带 `node_modules`),绑定 `127.0.0.1` 随机端口,
  再在 `BrowserWindow` 中加载渲染器。直接打开本地服务,不生成密码、不登录、不写 cookie。
- **窗口外观(1.11)**:Windows/Linux 上,标签页和左右侧栏开关与原生最小化/最大化/关闭按钮共用一行 32px;
  不显示 File/Edit 菜单、应用名称、重复的笔记标题或格式工具栏。F10 打开原生应用菜单,原有快捷键保留。
  功能区竖条随左侧栏一起折叠;Markdown 视图模式切换在右下角。macOS 保留系统标题栏和菜单栏。
  两侧侧栏悬浮在文档之上;"+"打开主页而不新建文件;设置和 Vault 切换位于 Vault 底栏。
- **Vault**:通过 Vault 启动器选择或切换;Vault 内容不随应用打包。
- **打包**:electron-builder。macOS `dmg`+`zip`(仅 Apple Silicon arm64,ad-hoc 签名,未公证);Windows x64 NSIS 安装包;
  Linux `AppImage`+`deb`(x64/arm64)。推送 `v*` 标签时 GitHub Actions 在三个平台构建并发布 Release。
- **外部依赖**:Git 备份需要系统中可用的 `git`;没有 git 时本地编辑和文件同步照常工作。
- **不做**:自动更新、商业代码签名、内置便携版 git、同一实例内多窗口打开多个 Vault。

### FR-14 · 原生写作与数学
- 设计见 [原生写作](docs/design/native-writing.md)、[原生数学](docs/design/native-math.md)、
  [公式编号](docs/design/native-equations.md)。
- **LaTeX 片段与公式辅助**:改编自 obsidian-latex-suite 1.14.0(MIT),保留片段语义、TeX 语法、括号/隐藏算法;
  不包含矩阵快捷键；原生 Vim 与桌面输入法联动见 PRD 1.55。隐藏(Conceal)默认关闭。
- **格式化(Linter)**:改编自 obsidian-linter 1.31.2(MIT),保留现有规则、执行顺序和选项；已删除会误判公式逗号数字的残留脚注粘贴规则;
  手动保存时格式化,后台自动保存只写盘;拼写词典只在启用纠错时加载。
- **公式**:MathJax 渲染、宏/前导(preamble)、公式编号与引用、行内公式提示。
- **定界符与标题**:公式同时支持 `$…$` / `$$…$$` 和 `\(…\)` / `\[…\]`。标题使用 `#` 系列，`---` 与 `===` 不再把上一行转成标题。
- 原插件实例不再加载,由 `nativePluginPolicy` 屏蔽已迁移的插件,原插件文件保持不变。

### FR-15 · 原生工作流
- 设计见 [原生功能](docs/design/native-features.md) 及其链接的子文档。
- **标签**:层级标签面板、批量重命名/合并、标签页(Tag Page)、按文件夹自动打标签规则。
- **未引用图片清理**:命令/快捷键直接扫描未引用图片,重新校验后移入回收站,可恢复。只允许图片扩展名,PDF及其他附件不进入候选;不弹窗,不设置排除文件夹或扩展名。
- **自定义菜单**:每个 Vault 用 JSONC 声明右键菜单(`.shale/menus/`)。
- **命令与快捷键**:命令面板、可自定义快捷键、用户命令、模板、标题级别命令。
- **块与脚本**:可执行的 JavaScript 代码块(含图表/组件)、查询块、块效果、图表(diagrams)、callout 列表。
- **页面颜色**：浅色、深色各自选色、预览、保存和恢复默认。页面、Callout、内嵌层按 RGB 每层 −5 / +7 派生，保持应用主题独立，图片反色使用所在背景。
- **外观**：主题、字体和默认文档样式由应用内置，CSS 片段仅供可选定制;新建文件和附件的默认位置;正文首个标题作为笔记标题。
- **中文搜索**:单一 VaultCatalog + MiniSearch 支持原文和拼音字段;文件/命令/文件夹/标题/模板选择器
  以及链接/标签补全使用原生实现,替代 Fuzzy Chinese Pinyin 插件(见 [中文搜索](docs/design/chinese-search.md))。

### FR-16 · 工作区与阅读辅助
- 设计见 [工作区侧栏](docs/design/workspace-sidebars.md)、[文档导航](docs/design/document-navigation.md)。
- 分屏编辑(左右/上下),命令和导航跟随当前聚焦的页面;左右侧栏支持固定入口和动态标签页。
- PDF 与 PowerPoint (`.ppt` / `.pptx`) 阅读器共用分页、缩放、搜索、右侧大纲/缩略图和反色命令，按文件保存反色状态。PPT 大纲来自幻灯片标题及原有分节，按静态终态展示。Markdown 小地图、链接悬停预览、内容引用与块引用跳转。
- 虚拟文档用文件夹中的 `.virtual-document.json` 声明分组，在文件树和快速切换器中显示为一个文档。
  每个分组用 `pattern` 正则自动匹配并按文件名自然排序（运行时计算），或用 `files` 显式列出顺序；来源可为 Markdown、PDF 与 PPT/PPTX，默认启用 MD/PDF/PPT 自动分组。
  自动生成首页目录与跨来源大纲，连续阅读按邻近窗口加载 Markdown/PDF/PPT，原始文件保持独立，在连续页面中按真实来源独立编辑。
  分组选择与 JSON 高亮配置入口位于右下角状态栏，不增加顶部栏；右键可在系统文件管理器定位。
  首页的文档名、分组名与列表分别沿用文件标题、H1 与正文；章节交界为同一个可编辑文件标题，改名同步手动列表中的来源路径。
  大纲包含“目录”首页入口，文件与有子项的标题可以独立折叠；导航后反向滚动保持视口内容稳定。
  源文件名与别名仍能检索；无效配置退回普通文件夹。见 [虚拟文档](docs/design/virtual-documents.md)。
- 公式、表格、代码块、Callout、HTML 块悬停时右上角显示 剪贴板(复制 `![[^id]]`)和 link(复制 `[[^id]]`)按钮,
  需要时自动创建稳定身份(见 [稳定内容引用](docs/design/content-references.md))。
- 可编辑实时预览中，Callout 标题右上角的 `</>` 始终只展开整个 Callout 的源码（无公式或已折叠也保留）；每条独立公式在自身右上角提供 `</>`，不迁移到外层标题。
- 整篇文档只读打印/导出 PDF(通过本地 iframe 打印)。
- 打字时忽略触控板点击（默认关闭）：键盘输入后的设定时长内忽略触控板/鼠标点击，时长可在设置 › 界面调整。见 [打字防误触](docs/design/typing-pointer-guard.md)。

---

## 4. 非功能需求(NFR)
- **安全**:运行时只监听回环地址,所有 HTTP/WebSocket 请求经 `localAccess` 检查;路径越界防护
  (拦截 `..`、`.git` 段和逃出 Vault 的符号链接);插件 `id` 先校验再作为路径段;同步令牌、Git 凭据等
  机密不写入日志和错误信息。社区插件以受信任代码运行,不是安全沙箱;原生 Node 模块需要显式信任。
- **性能**:约 1 万篇笔记的 Vault 搜索 < 100ms;大文件树按需加载;编辑时使用增量索引和按依赖更新的装饰
  (见 [性能](docs/design/performance.md))。
- **可靠性**:设置和笔记原子写入;保留原始字节,只做局部修改;同步和 Git 操作不得丢失数据,
  冲突时停止并提示。
- **平台**:Windows/macOS/Linux 桌面(x64/arm64)与 Android。
- **可用性**:桌面与触屏布局(Android)、深色/浅色主题。

---

## 5. 本地运行时 API 概览
仅供桌面/Android 壳内的渲染器和本机 MCP/CLI 调用,不对外开放。
```
GET    /api/vault-identity
/api/files/*           # 文件树、读写、新建/上传、重命名/移动、复制、删除、回收站
/api/search, /api/backlinks, /api/graph …   # 搜索与链接索引
/api/tags/*            # 标签批量操作
/api/attachments/*     # 未引用附件预览与清理
/api/git/*             # Git 备份状态/操作、单文件历史
/api/file-sync/*       # 原生文件同步状态与配置
/api/plugins/*         # 已安装插件列表、启用/停用、资源
/api/menus/*           # 自定义菜单
/api/settings, /api/writing, /api/native-features, /api/uistate
/api/operations/*      # 原生操作分发(与 MCP 共用契约)
POST   /mcp            # MCP(另有 stdio 入口)
WS     /ws             # 文件变更、索引更新等通知
```

---

## 6. 数据模型
- **应用数据目录**(每台设备):`settings.json`、搜索/文件索引、同步检查点和收发日志、缓存、日志。
  `settings.json` 主要分组:`vault`(路径、`allowedRoots`、`trash`、`deleteMode`、文件/附件默认位置)、
  `search`(中文/拼音、选择器选项)、`hotkeys`、`nativeFeatures`(标签、附件清理等)、`writing`。
- **Vault 内**:Markdown、附件、`.canvas`(JSON Canvas)、`.trash/`、`.shale/`(原有配置与插件)、
  `.shale/`(本 fork 的原生配置,见 FR-5)。

---

## 7. 风险与决策
- **插件兼容**:很多插件依赖 Shale 内部 API → 只保证用户实际使用的子集;缺失接口软失败并记录警告。
  常用插件(LaTeX Suite、Linter、Fuzzy Chinese Pinyin、用户脚本等)优先改为原生实现或明确屏蔽。
- **机密**:同步令牌和 Git 凭据保存在 Vault 配置或本地凭据中,禁止进入日志。
- **大文件**:Git 备份需配置 LFS;实时同步由原生文件传输承担。
- **同步冲突**:优先提示并手动处理,不自动合并覆盖数据。
- **无浏览器回退**:不添加浏览器兼容目标;渲染器测试可用 Chromium 作为引擎,但与原生窗口、Android 设备
  和真实 Vault 的验收分开记录。

---

## 8. 完成标准(Definition of Done)
1. 桌面端和 Android 端都能打开 Vault,浏览文件树。
2. 编辑器能打开/修改/新建/删除笔记,实时预览、双链和反向链接正常。
3. 示例 Vault 中搜索(含拼音)在 100ms 内返回结果。
4. 原生文件同步在两台设备间同步笔记和附件;Git 备份(含 LFS)成功。
5. 外部 AI 客户端通过 MCP 读取上下文、搜索,并经本地审阅完成一次笔记修改。
6. 至少一个用户实际使用的社区插件能加载并启用。
7. 推送 `v*` 标签后,三个桌面平台的安装包成功发布到 GitHub Release。
