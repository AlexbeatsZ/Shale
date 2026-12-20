# AGENTS.md — Shale

项目规则与结构以 [CLAUDE.md](CLAUDE.md) 为准;设计见 [PRD.md](PRD.md),进度见 [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md)。本文件只记录继续工作需要的当前事实和跨模块经验。

## Goal
个人使用的 Shale 原生桌面/Android 应用(fork 自 xnohat/webobsidian,远程 `AlexbeatsZ/Shale`)。
- 中央与两侧主页提供同样的打开和新建动作，打开内容时在各自标签栏原位替换当前 Homepage。中央使用顶部标签，两侧使用各自竖排标签，侧栏专有固定面板继续归侧栏。桌面端须保留网页浏览、用户脚本文件/URL 导入及自动检查更新。修改宿主或工作区时运行桌面网页浏览回归。删除或停用任一能力需要用户明确同意。设计见 `docs/design/workspace-sidebars.md` 和 `docs/design/web-viewer.md`。

## Repository Records
- 2026-12-18 默认外观由 Shale 内置，空白仓库无需 CSS 片段。STEM 的 Theme.css 和 Hider.css 已移除，旧文档和测试中的片段只作历史参考。保留可选 CSS 扩展。页面 RGB 位移由设置中的浅色页面、深色页面分别控制。
- 用户于 2026-12-11 明确：新组件或模式接管后，在同次改动删除旧实现、内部兼容分支、回退路径及旧开关。既有产品能力和仍受支持的外部契约继续有效。
- 用户于2026-12-03选定页面/Callout/内嵌层深色RGB各通道每层+7、浅色每层−5，先实现并提交；页面色与主题色分离，Callout及其他内容角色尽可能沿用原版定义；检查所有相关配色，反色必须将白色映射到所在实际深色背景。见`docs/design/page-colors.md`。
- 用户于2026-12-03明确：普通加载只显示几何形变动画，不添加“正在加载”等可见配字；不扩展无障碍设计工作。按官方实际示例核对，不能自行补充提示。
- 用户于2026-12-03再次明确：按正式产品对待Shale，界面及交付预览不添加设计体系/组件库/分支名称或实现说明作为文案；技术说明归开发文档。验收必须检查实际展示内容，不能用测试通过代替产品审阅。
- 用户于2026-12-02澄清：文档编辑、阅读与操作页面的明显变化先讨论并遵守既有规范；主页、设置、菜单、对话框可按Material充分重构。桌面外壳尽量紧凑；手机设置禁止桌面分类横向挤压。加载指定旋转几何形变动画；主题支持自定义/动态取色与可用的系统配色。
- 用户于 2026-11-26 明确要求：配置/数据格式变更时不保留旧格式兼容读取，直接迁移现有文件；确需兼容必须先询问用户（首例：PRD1.70 删除 `.virtual-document.json` 的 version/id）。
- 用户于 2026-11-25 明确授权「部署,之后更新不需要我授权」：后续 Shale 构建、发布及已有设备原位更新无需再次确认；保留现有数据和工作区，其他程序与代理配置的权限边界不变。
- 用户于 2026-11-15 明确要求本项目的 `AGENTS.md`、`docs/design/`、`docs/log/` 及验收记录一起提交并推送 GitHub。个人 fork 的日志不因 fork 身份而排除；临时文件与密钥继续留在忽略范围。

## Current State
- 2026-12-20 PRD 1.187 / Mac arm64 0.2.74 已原位更新。Agent 回答流式与保存均原样保留，不再自动套 `text` 代码围栏或因嵌入形式改写正文。旧回答中由旧兜底误加的本地文件围栏在阅读时等长恢复。带本地图片的旧回答在阅读时等长遮去误加的围栏，原文件保持。sandbox 下载按对话 ID 定位，右键可复制到笔记库。正式包用隔离源码，见 tests/reports/agent-local-20261220.md。
- 2026-12-20 PRD 1.184–1.185 / Mac arm64 0.2.70 已原位更新。普通笔记和对话按可见内容补偿重排，保留同一回答的编辑器。修复同步追加、失败续写、草稿图表公式及对话成品链接。签名包 6 份真实副本和模拟流式保存回归通过，13 标签、设置及布局保持，healthz 200。见 tests/reports/agent-reading-20261220.md。
- 2026-12-19 PRD 1.183 / Mac arm64 0.2.69。正式回答分批写入对话，未完成末条 state=streaming 可继续写，已写入的完整图表可立即引用。旧恢复文件仅导入匹配的未答问题。源码移除角色装饰，保留阅读标题和格式化保护。见 docs/design/agent-page.md 和 tests/reports/live-answer-20261219.md。
- 2026-12-19 PRD 1.182 / Mac arm64 0.2.68。启用 noteTypography 时粗体、斜体和高亮末尾标点一律外置。嵌套样式一次处理，详见 docs/design/native-writing.md。
- 2026-12-19 PRD 1.181 / Mac arm64 0.2.67。阅读视图与整条消息嵌入共用透明细框、左上彩色粗体标题。消息引用按源文件问题顺序，提问次数固定 1。对话输入与格式 3 不变。见 docs/design/agent-page.md、content-references.md 及 tests/reports/agent-message-headers-20261219.md。
- 2026-12-19 PRD 1.180 / Mac arm64 0.2.66 已安装。长期记忆按内容动态组织 Topics，自动维护 memory_summary.md 和 MEMORY.md。纠正请编辑主题，自动区外保留手写内容。Mac STEM 已更新默认模板并完成首次整理。测试及限制见 tests/reports/agent-memory-20261219.md 和 docs/design/agent-page.md。
- 2026-12-19 PRD 1.179 / Mac arm64 0.2.65 已原位安装。学习对话统一用格式 3 的 @名称{参数} 消息头。STEM 7 篇已迁移，旧客户端不支持格式 3。格式化保护消息头、图钉和有自动引用目标的回答。列表按实际标记及跨段范围排版，独占行图表按正文取宽。见 docs/design/agent-page.md、native-writing.md、content-references.md。
- 2026-12-19 PRD 1.178 / Mac arm64 0.2.64 已原位安装。显式引用按本笔记位置编号，隐式引用向前找同一目标，无匹配显示源文件名和原编号。连续引用整组空行，图片、SVG、HTML、Mermaid 可混排。隐藏 ID 为零高度，Callout 标题输入和 Agent 引用折叠已修正。STEM 保留段末句号选择并外置粗体尾标点。
- 2026-12-19 PRD 1.177 / Mac arm64 0.2.63 已安装，恢复草稿支持长回答，普通大纲原位跳转，系统标题跟随所选页。已保存回答可以分支。普通剪贴板只写文本，重复粘贴保留 ID。STEM 启用 linter.noteTypography 和多行宏。升级 CodeMirror 时复查 scripts/patch-codemirror-view.mjs 的独占行图表保留补丁。见 docs/design/agent-page.md、native-writing.md、content-references.md。
- 2026-12-19 Mac STEM 已补做 0.2.62 图表迁移，旧记录中的预演状态已结束。离线 migrateDiagramAnchors 处理显式定义和回答自动目标，迁移后须检查后续公式等相对位置。见 docs/design/content-references.md。仅离线工具变更，桌面继续使用 0.2.62。
- 2026-12-19 PRD 1.175 / Mac arm64 0.2.62。行内代码、强调、删除线结束后输入中文时保留左侧结束标记，组字结束重新计算装饰。隔离签名实包用鼠须管实测保存及撤销通过。见 docs/design/source-reveal.md。四项并行功能未包含在这个修复包中。
- 2026-12-19 PRD 1.174 / 桌面 0.2.60（Mac 已原位更新）/ Android 0.2.24。学习账号、回答恢复草稿、长期记忆队列和压缩缓存的 macOS Agent 密文已统一迁移到固定签名 `mcp-keychain` 助手，旧 Electron `safeStorage` 只在首次成功读取且重新解密校验通过后原子迁移。0.2.60 Mac arm64 包和助手的固定证书、identifier、deep/strict 签名验证通过，启动 healthz 200，未出现新的 `Shale Safe Storage` 提示。日用数据没有可迁移的 Agent `profile.json`，真实账号迁移尚未在本轮发生。设计和日志见 `docs/design/native-mcp.md` 与 `docs/log/2026-12.md`。
- 2026-12-19 PRD 1.173 / 桌面 0.2.59 / Android 0.2.24 已发布。Agent Page 支持 /compact、/rename、/rename auto 和 /dive，文件树 Option/Alt 后台打开，分屏关闭采用对话优先、同组标签、主页缓冲。正式 Release v0.2.59 含 Mac arm64 DMG/ZIP、Windows x64 安装器和更新清单，Android 预发布 android-v0.2.24 含 K70/平板共用的 arm64 v3 正式签名 APK。Mac、OMEN、ROG、K70 和小米 Pad 6 Pro 已原位更新，Mac healthz 200、OMEN/ROG 隔离启动 healthz 200、K70 等待后 healthz 200，平板唤醒后 healthz 200，版本、进程和原签名均已回读。Mac 原有 11 个标签、设置与工作区保持一致。GitHub 上传通过 OMEN 现有网络通道完成，未改代理配置。
- 2026-12-18 PRD 1.171 / Mac arm64 0.2.58 已原位更新，包含 1.170。PDF/PPT 阅读工具栏和页上右键「引用页面」可复制整页、选区或 PDF 位图，图片和分页嵌入编辑时保留预览。学习回答规则为 Prompts/Tools/Citations.md。参见 docs/design/content-references.md 与 tests/reports/paged-references-20261218.md。原有 9 标签及配置保持，服务 HTTP 200。
- 2026-12-18 PRD 1.170（源码已提交，尚未打包更新设备）。修复 PDF/PPT（`.pdf-pages`）与连续文档（`.virtual-document-scroll`）两侧留白未复用页面色的问题，现随默认与自定义浅/深色页面基色变化，深色反色同步映射到实际底色；新增已打开标签页阅读位置自动持久化（`uistate.json` 的 `tabPositions`，覆盖中央与左右侧栏的普通笔记、纯文本、学习对话、独立 PDF/PPT 与连续文档，关闭标签即清理，不写入文档源码）。三端类型、1181 项单元、生产构建、`tab-positions.spec.ts` / `virtual-documents.spec.ts` 浏览器回归与深色/自定义页面色全宽截图目视验收通过。
- 2026-12-18 PRD 1.169 / Mac arm64 0.2.57 已原位更新（含 0.2.57 累计改动：H7/引用、大纲、链接悬停、SVG/Mermaid、单表引用与标题去粗）。行内高亮（`==…==` 与 `<mark>`）改为无底色纯实线框（LaTeX `\boxed` 风格，`--document-pure` 深白浅黑自适应，粗体/斜体/代码/链接/行内公式连续成框）；选中文字输入 `=` 包裹 `==…==`、输入 `$` 包裹 `$…$`（避开代码块、公式体内部及 Vim 非插入态）。三端类型、1175 单元、21 项括号/高亮浏览器回归、Mac 固定签名实包 `desktop-document-colors` 与 `desktop-footnote-brackets` 及浅深色截图目视验收通过；Mac 原位启动 `healthz` HTTP 200，未更新 Windows/Android。
- 2026-12-18 用户已要求暂缓部署，Mac 日用保持 0.2.56。PRD 1.168 的单表引用间距与标题去粗已并入 0.2.57 候选，含 H7、引用、大纲、链接悬停、SVG 与 Mermaid。后续安装需按最新 main 合并重新构建。
- 2026-12-18 PRD 1.167 桌面 0.2.57 合并本地 SVG use 公式排版与 Mermaid 8% 填充提示词。仅在过滤后的静态 SVG 投影内展开，见 docs/design/rendering-unification.md。
- 2026-12-18 链接预览按当前编辑器与可见字符判定，禁止从嵌入留白或过期悬停触发。与 H7、引用样式及 SVG / Mermaid 修改一起打包安装。见 docs/design/link-navigation.md。
- 2026-12-18 PRD 1.166（源码已提交，尚未打包更新设备）。H7 正文与大纲均改为左对齐全宽 1px 学术底线并同步行号顶距；普通引用改用与 Callout 同源的 `.md-quote-spacing` 中性灰框配 3px 淡左缘，嵌套引用与引用内代码/图/反色媒体进入 `--document-nested-surface`。三端类型、1172 单元、生产构建及浏览器回归与截图验收通过。
- 2026-12-18 Mac arm64 0.2.56 已原位更新，含 0.2.54 和 0.2.55。学习对话统一保持图表和公式重排时的阅读位置。升级 CodeMirror 须复查 scripts/patch-codemirror-view.mjs 并运行 tests/desktop-agent-html-scroll.mjs。见 tests/reports/agent-scroll-20261218.md。
- 2026-12-18 PRD 1.165 / 桌面 0.2.55。阅读和问答共用只读 Vim，剪切转复制，文件定位改为单次按钮。当时暂停安装，Mac 后续随 0.2.56 一起更新。见 tests/reports/reader-vim-20261218.md。
- 2026-12-18 PRD 1.164 / Mac arm64 0.2.54。上轮提示词与记忆按原路径跳转，显示短别名。见 tests/reports/agent-source-links-20261218.md。
- 2026-12-18 Mac arm64 0.2.53 已原位更新。学习对话向上滚过 HTML 预览时，按编辑器测量后的底边残差保持阅读位置，屏外重挂复用实测高度。见 tests/reports/agent-html-scroll-20261218.md。
- 2026-12-18 PRD 1.163 / 桌面 0.2.52 已按用户后续要求合并交付 Mac、OMEN 和 ROG。学习对话大纲按轮次折叠，标题按消息内位置跳转。Mac 恢复 8 个标签，两台 Windows 保持关闭。见 tests/reports/agent-outline-20261218.md、tests/reports/table-navigation-20261218.md。
- 2026-12-18 PRD 1.162 / Mac arm64 0.2.51 已原位更新，包含 0.2.50。学习对话同一问题回传公开进度，运行命令可展开查看原文和工作目录。仅当前文档会话保留。模拟模型已验，真实重复频率待观察，见 tests/reports/agent-commands-20261218.md。
- 2026-12-18 PRD 1.161 / 桌面 0.2.50。渲染表格逐格导航，Delete 删除整行整列，Backspace 清空。新建页面不打开侧栏，对话沿用浮动覆盖。已随 0.2.52 交付，见 tests/reports/table-navigation-20261218.md。
- 2026-12-18 PRD 1.160 / Mac arm64 0.2.49 已原位更新。分屏摘抄笔记和学习对话保留所选 Markdown 源码，PDF/PPT 取文字层，内置网页按可用结构还原。见 docs/design/hotkeys.md、tests/reports/excerpt-source-20261218.md。
- 2026-12-18 PRD 1.159 / Mac arm64 0.2.48 已原位更新。学习对话问答区共用只读 Vim，输入框独立，y 写共享寄存器和系统剪贴板。Mac 普通与可视模式通过 shale_vim_command 放行 Karabiner 左 Option。见 tests/reports/agent-vim-20261218.md。
- 2026-12-18 PRD 1.158 / Mac arm64 0.2.47 已原位更新。场景按对象、分屏、选区配置菜单和绑定，Command+Option+J 将选文插到另一页光标处。菜单规则新增 split，旧客户端不识别，混用前同步升级。见 docs/design/hotkeys.md、docs/design/configured-menus.md、tests/reports/scene-actions-20261218.md。
- 2026-12-18 PRD 1.157 / Mac arm64 0.2.46 已原位更新。笔记链接的 Command/Ctrl 左键和中键在中央末尾后台追加，分屏可按组合单独覆盖，侧栏默认未分配。见 docs/design/hotkeys.md、tests/reports/link-hotkeys-20261218.md。
- 2026-12-18 PRD 1.156 / Mac arm64 0.2.45 已更新。设置和侧栏可按设备关闭外部 MCP，学习对话独立。Mac 日用已迁移至 Shale MCP 钥匙串，重启静默读取 17 ms 并连接。打包须保留独立签名助手，改动后复测跨包读取，见 docs/design/native-mcp.md、tests/reports/mcp-switch-20261218.md。
- 2026-12-18 PRD 1.152–1.155 / Mac arm64 0.2.44 已原位更新。左侧切换对话，右侧跳转轮次。问题与回答选段可固定，右键「问 Agent」在原位打开新对话并固定选段。两侧页面标签可拖回中央，网页重新加载地址。包含流式结束修复，网页生命周期首轮超时后最终包通过。见 tests/reports/agent-navigation-20261218.md。
- 2026-12-18 Mac arm64 0.2.44-stream.1 修复学习对话完整结束事件缺失分隔空行时的误报。0.2.44 已重建并通过 tests/desktop-agent-stream-end.mjs。配套 codex-plus 0.3.39 下次显式启动生效。见 tests/reports/agent-stream-end-20261218.md。
- 2026-12-18 PRD 1.150–1.151 / Mac arm64 0.2.43 已原位更新。回答引用流式预览，保存时去重。常驻规则放 System.md，一级项目 Prompts/Skills.md 的 automatic 映射覆盖全局技能候选。中断可续写，旧回答重答保留原文。网页生命周期第 124 行快速切页仍超时，两版均复现。见 docs/design/agent-page.md、tests/reports/agent-references-20261218.md。
- 2026-12-18 PRD 1.149 / Mac arm64 0.2.42。学习对话回答可分块复制、显式嵌入或隐式链接，嵌入保持只读。无锚点的回答块按消息和原文范围派生身份，目录缓存版本 12。手动改源码可能使引用失效。见 docs/design/content-references.md、tests/reports/agent-reading-20261218.md。
- 2026-12-18 PRD 1.148 / Mac arm64 0.2.41。HTML、SVG text、Mermaid 流程图节点与连线识别 $...$，跟随正文和宏。Pele 两遍排版，含字 SVG 走隔离帧。已有纯文本 kIC 不自动推断。见 docs/examples/agent-diagram-prompt.md、tests/reports/diagram-math-20261218.md。
- 2026-12-18 PRD 1.147 / Mac arm64 0.2.40。设置 › 外观 › 页面颜色，浅色、深色独立预览与恢复。SVG 资源使用 raw=1，文本读取仍用快照。见 docs/design/page-colors.md、tests/reports/page-colors-20261218.md。
- 2026-12-18 PRD 1.146 / Mac arm64 0.2.39。流式与找回片段均展示已检查的闭合 Mermaid 和 SVG，学习对话沿用笔记页面色。前台回答改为连续 10 分钟无进展才超时。中断草稿可复制，重试会重新请求模型。见 tests/reports/agent-stream-diagrams-20261218.md。网页生命周期第 124 行首次超时，复跑通过。
- 2026-12-18 PRD 1.144–1.145 / Mac arm64 0.2.38。原生工具与折叠过程、模型选择器、记忆和提示词、同目录新对话、逐页强度和逐条参数、流式 Markdown。迁移时先将 Prompts 下 Title、Compaction 和 Skills/SkillSelection 移至 Tasks，再补模板。记忆默认自动，询问模式写前确认，只读不写。见 docs/design/agent-page.md、tests/reports/agent-stream-20261218.md。网页生命周期第124行首次超时，复跑通过。
- 2026-12-17 PRD 1.143 / Mac arm64 0.2.36 已原位更新。学习对话右侧圆点交换已打开页面，独立顺序随工作区保存。1091 单元、实包切页与后台回答、网页和生命周期通过。日用标签数量发生变化，隔离复测原布局两次恢复 9 标签，未回写日用布局。见 tests/reports/agent-switch-20261217.md。
- 2026-12-17 PRD 1.142 / Mac arm64 0.2.35 已原位更新。学习对话的 view_document 与 view_image 传真实图片，web_search 仅询问和完全访问可用。完全访问初始 10 个工具，有扩展时多 tool_search，按需披露 stdio MCP。终端使用标准流，整轮结束回收。运行中的 codex-plus 仍使用文字工具协议。1088 单元、签名包真实搜索与模拟模型图像输入通过。网页生命周期第 124 行切页超时仍开放。见 tests/reports/agent-visual-20261217.md。
- 2026-12-17 PRD 1.141 / Mac arm64 0.2.34 已更新。发送立即清空，失败或停止恢复，原样重试只留一个问题。修正公式重排时滚动跟随及跨服务缓存统计。网页生命周期切换超时在旧版也复现。见 tests/reports/agent-send-20261217.md。
- 2026-12-17 PRD 1.140 / Mac arm64 0.2.33 已原位更新。学习对话渲染 SVG、Mermaid 和隔离 HTML，支持保存图形。仓库根 .shale-agent/work.tmp 按对话存本机文件，outputs 下的成品参与原生同步与 Git 备份。见 docs/design/agent-page.md、tests/reports/agent-figures-20261217.md。WebViewer 生命周期后台地址等待两次超时，前台通过。
- 2026-12-17 PRD 1.139 / Mac arm64 0.2.32 日用已更新。学习对话复用笔记编辑器，统一模型和设置、四档权限、本机 stdio MCP、额度与轮次书签。每轮 System.md 叠加一级项目 Prompts/Agent.md。技能选择文件已移入 Prompts/Skills/，同级技能包可含 tool.json。日用默认仓库只读。Mac codex-plus 启动入口已换 0.3.37，旧进程须下次显式启动才有原生工具与额度。见 docs/design/agent-page.md、tests/reports/agent-tools-20261217.md。
- 2026-12-17 PRD 1.138 / Mac arm64 0.2.31，日用已更新。默认名学习对话在回答保存后，使用当前模型和可编辑的 Prompts/Title.md 后台提炼文件名。保留用户命名，主题不明可返回 NONE。取名不占用下一轮提问，文件名沿用工作区重命名与版本保护。见 docs/design/agent-page.md、tests/reports/agent-title-20261217.md。
- 2026-12-17 Mac arm64 0.2.30。重构 Agent Page 与技能面板为现代 MD3 双轨对话流（右侧气泡、助手无框全宽排版、悬停置底引用/正文复制、M3E 几何加载态、回到底部按钮、技能面板 MD3 开关与 `@` 键盘导航、结构化账号与预览卡片、自定义下拉控件、`sparkles` 统一图标与主页 5 入口网格均衡），并一并落地 2026-12-11 待做的 8 项 UI/UX 调整（#1–#8）。1029 项单元、49 项浏览器回归、三端类型及 Mac 0.2.30 固定签名实包（Agent Page、默认位置、WebViewer 及生命周期）与浅深色截图目视验收通过。
- 2026-12-17 PRD 1.137 / Mac arm64 0.2.29。Agent 输入框粘贴图片按普通附件设置保存，仅用户消息的显式图片嵌入参与发送和压缩。codex-plus 必须由用户显式启动 0.3.36 及以上版本才支持图片。验收见 tests/reports/agent-images-20261217.md。
- 2026-12-17 PRD 1.136 / Mac arm64 0.2.28。Prompts/Skills/<id>/SKILL.md 可在问题开头 @id，或按策略由同一模型选择。只有自动开启、有候选且未手动指定时才产生额外选择请求。启用技能不获得工具权限。见 docs/design/agent-page.md、tests/reports/agent-skills-20261217.md。
- 2026-12-17 PRD 1.135 / Mac arm64 0.2.27 已部署日用。设置 › 文件与链接 › 学习对话文件夹，桌面每轮读取其 Prompts/System.md 和 Compaction.md。完整记录按页保存，提示词改变使缓存摘要失效。实包通过真实 codex-plus 模型发现与合成账号推理，未消耗订阅额度。见 tests/reports/agent-prompts-20261217.md。
- 2026-12-17 PRD 1.134 / Mac 0.2.26 预览新增 codex-plus 0.3.34 本机订阅调度和外部服务。真实订阅回答、刷新和其他平台待验。共享路径无 Codex 运行时。独立 auth.json 路径仍可附加工具，须检查 input.additional_tools。联调见 tests/desktop-agent-plus.mjs 和 docs/design/agent-page.md。
- 2026-12-16 PRD 1.133 / 桌面 0.2.25 为 Agent Page 的 Mac arm64 预览，当时日用及 Android 保留 0.2.23。格式 2 为单行 msg-u- / msg-a-，旧预览文件需迁移。整页延续，超预算压缩早期消息。切号保留图钉、草稿和摘要。合成账号测试，真实订阅与续期待验收。实包 tests/desktop-agent-page.mjs，CLI tests/desktop-agent-codex.mjs。见 tests/reports/agent-page-context-20261216.md。
- 2026-12-16 PRD 1.131 / 0.2.23 / Android code 152。成对括号命令无选区时只检查光标紧左侧的括号，保留原选区行为。见 docs/design/native-equations.md，实包用 tests/desktop-reference-resize.mjs。
- 2026-12-16 PRD 1.130 / 0.2.22 / Android code 151。混合行号沿用 ui.lineNumbers 的 relative 值，主光标显示源码绝对行号，其他行显示带符号的可达行距离。Mac 日用保留绝对行号。见 tests/reports/hybrid-line-numbers-20261216.md。
- 2026-12-15 PRD 1.129 / 0.2.21 / Android code 150。Mac、OMEN、ROG、K70、Pad 6 Pro 已原位更新。行号独立一列，H1–H6 和折叠按钮紧贴标题。相对行号与 Vim 计数共用折叠范围，Ex 命令按原语义。Mac MCP 已自动连接。见 tests/reports/line-numbers-20261215.md。
- 2026-12-15 PRD 1.128 / 0.2.19 / Android code 148。桌面加载后已配置的 MCP 自动连接，异常退出、轮询失败退避重试，恢复唤醒时复查。Mac 日用绝对行号已开启。全库引用补全本笔记优先。排查先区分 logs/server.log 的 server healthy、mcp requesting stored key、starting tunnel 和 control plane connected。Mac 若卡在读取密钥检查系统 Shale Safe Storage 授权对话框。签名包已改用异步钥匙串。部署与边界见 tests/reports/mcp-startup-20261215.md。
- 2026-12-15 PRD 1.127 / Mac 0.2.18 已原位更新。MCP 连接使用系统解析出的回环 HTTP 代理，仅作用于控制面；本地 /readyz 不再代替成功轮询。现网经 ChatGPT 两次小范围只读验证，不改密钥或笔记。Windows 尚未更新。见 docs/design/native-mcp.md 和 docs/log/2026-12.md。
- 2026-12-14 PRD 1.126 / Mac 0.2.17 已原位更新，分屏快捷键切页交接网页焦点，修复引用、Callout 组字中断和补全。Mac 18 组分屏、8 次跨页和 3 次单页系统组字、Vim 与网页回归通过。其他平台仍为 0.2.14。若再现，退出前可通过文件菜单保存输入法诊断，切换应用不清空记录。见 `tests/reports/split-ime-20261214.md`。
- 2026-12-14 PRD1.125 Mac 0.2.16 已原位更新。网页与正文核对原生输入上下文，Vim 英文请求保护手动切换与组字。再次报告时不必保持焦点，先确认 Mac 主进程确为此版或含同一功能，再对该主进程发送 SIGUSR2 导出最近 512 条合并事件至 profile 的 logs/ime.json，或用文件菜单保存输入法诊断。退出后内存记录消失。实包系统按键通过，实体 Fn 偶发失联仍待自然场景，见 tests/reports/mac-ime-20261214.md。
- 2026-12-12 Mac 0.2.15 修复公式前输入法组字引起的撤销白屏、焦点在按钮时原生历史误写笔记。Mac 已原位更新，8 标签及分屏恢复。其他平台仍为 0.2.14。本次覆盖已复现路径，无法追溯此前全部白屏。见 `tests/reports/ime-undo-20261212.md`。
- 2026-12-12 PRD 1.124 / 0.2.14 / code 147（运行源码 `d73c929f`）：审阅动作与失败恢复、应用字阶、内部文件拖放及 Git 克隆/首次备份修复已发布。991 项单元、52 项 Chromium 回归、三端类型、Mac/Windows 各六组实包通过，涵盖纯 ASCII 和中文含空格的真实 Git 路径。桌面 Latest 七资产、Android 生产签名非调试 APK 公开，双标签与源码一致，公开更新清单逐字节匹配。Mac/OMEN/ROG 原位更新，18/58/2 份所核对配置等保持。Mac 日用及两台 Windows 隔离启动 HTTP 200，Windows 日用保持关闭。K70 与 Pad 6 Pro 在 ADB 恢复后原位更新，签名、UID 和首装时间保持，各 26 份配置在启动前核对一致。Pad 6 Pro 当前进程 `healthz` HTTP 200，K70 锁屏启动未通过。见 `tests/reports/review-delivery-20261212.md`。
- 2026-12-11 PRD1.123/0.2.13/code146（运行源码023a1c8）：13项审查修复及格式化说明已交付。976全量单元、55联合浏览器、三端类型、两桌面正式包专项及WebViewer/生命周期通过。桌面Latest七资产和Android生产签名非调试APK公开，双标签匹配源码、公开更新清单逐字节一致。Mac/OMEN/ROG原位更新，28/58/2份配置等保持。Mac日用及两台Windows隔离启动health200，Windows日用保持关闭。K70无ADB，平板本批未更新。报告 `tests/reports/shale-review-remediation-20261211.md`。
- 2026-12-10 PRD1.121–1.122/0.2.12/code145（运行源码588c663）：MD3加载/动效/设置自动保存与inverse提示条、标题列表互斥、重复选色解组、表格一次点击已交付；949全单元、设置最终12浏览器及失败项复验、Mac/Windows各3组正式包通过。桌面latest七资产/Android一APK公开，标签精确源码、公开清单逐字节匹配。Mac/OMEN/ROG/K70原位更新，安装时18/58/2/26份配置保持；Mac/K70当前进程health200，Windows保持关闭。Mac Shale/Chrome脚本原身份更新0.5.5，真实Chrome纯布局图双格式复制通过。报告tests/reports/md3-review-20261210.md；下列独立网页/真机边界仍开放。
- 2026-12-07 PRD1.118–1.120/0.2.11/code144（运行源码8ebe85d）：编号前缀补全、HTML可见卡片尺寸、四个Option/Alt成对括号命令、取消退出保留HTTP/浏览器服务、附件清理语法误判/明确状态及用户脚本手动检查安装已交付。935单元、最终13关联/4清理通知浏览器、Mac/Windows各10正式包专项及退出取消/完整WebViewer/生命周期通过；Mac固定证书及Android原签名非调试release/lintVital通过。桌面latest七资产/Android一APK公开且两标签精确指向运行源码，公开更新清单逐字节核对。Mac/OMEN/ROG原位更新，配置16/53/2份保持；Mac健康/真实ChatGPT显示及正常退出通过，Windows两台保持关闭。ADB离线未更新Android，原临时Mac恢复服务已正常停止。报告tests/reports/reference-resize-feedback-20261207.md。
- 2026-12-06 PRD1.117/0.2.10/code143：各类文本字面编辑/文件名高亮、HTML/SVG源码与隔离预览、文件树缩进落点/悬停展开/边缘滚动、原生/Git16px同步组件与同动画已交付。885全单元+新增读取5项、19浏览器、Mac/Windows各7专项及完整WebViewer/生命周期通过；桌面latest七资产/Android生产APK已公开。Mac/OMEN/ROG/平板原位更新，配置25/53/2/24份保持；Mac health通过，Windows保持关闭，平板health超时、K70ADB离线仍0.2.9。外部CopyFix3.5.4/整合0.4.2修复图例样式及无SVG纯控件复制，真实Chrome离线滑块联动通过；Mac Shale原身份/6GM保持更新。见tests/reports/text-files-and-export-20261206.md。
- 2026-12-05 PRD1.116/0.2.9/code142（运行源码cee9475）：HTML/引用格式化保护、原44%SVG布局/正文尺寸与水平ID、图片/HTML八方向等比或Shift自由缩放/显式高度、公式命令与可关成对定界替换已交付；按追加要求删除表后续写箭头，格式化文末恰好一个空行。885单元、累计80浏览器/最终15专项、两端各12实包及完整WebViewer/生命周期通过。桌面latest七资产/Android生产APK公开；五设备原位0.2.9，配置Mac18/OMEN30/ROG2/K7015/平板15份保持，Mac/平板health通过，Windows保持关闭；K70health与原偶发IME仍未关闭。见tests/reports/development-feedback-20261205.md。
- 2026-12-05 外部 AI Chat Enhancer 0.4.0 已发布并更新 Mac/OMEN Shale；原 ID/开关/GM 值保持，OMEN 旧独立 Copy Fix 移除且恢复关闭。Mac 正式包后台双复制/权限拒绝回退/混排表格与宿主隔离通过，日用 healthz 通过。Mac/OMEN/ROG Chrome 四脚本命名均迁移；平板原生模块0.2.0及四个JS版本均已回读，私有同步保持，手机本轮跳过。未改Shale版本；见 tests/reports/userscript-naming-20261205.md。
- 2026-12-05 PRD1.115/0.2.8/code141：HTML独立编号/引用、统一代码预览与附件排版/宽度重排及并排，共用转换/公式按钮、表格标题工具与右侧加列、粗体回车、删除命令、未关闭标签内侧栏折叠/滚动已交付。880单元/97浏览器及后续专项、Mac/Windows各22实包及完整WebViewer/生命周期通过；桌面latest七资产/Android生产APK公开。Mac/OMEN/ROG/K70原位0.2.8，配置21/70/2/14文件保持；Mac健康通过，Windows保持关闭，K70锁屏/Dozing服务回读超时。平板本批跳过，独立任务已0.2.7。笔记库00管理/shale-syntax.md已写入。连续撤回白屏未复现，不认定修复；见tests/reports/editor-interactions-20261205.md。
- 2026-12-05 Android0.2.7/code140：底部同步动画内部容器固定16px并同比缩放，修复自定义元素display:contents造成的48px图形溢出；16组主题/屏宽/指针浏览器检查及Android release/lintVital/原签名非调试通过。用户本次明确允许平板更新，已由0.2.1原位更新0.2.7，8份配置/工作区逐字节保持、首装时间与当前进程health通过；实际竖屏同步截图通过，android-v0.2.7/Release470489775公开一APK。独立APK仅稳定主线加本修复，PRD1.115编辑器改动仍进行中。见tests/reports/tablet-sync-indicator-20261205.md。
- 2026-12-04 PRD1.114/0.2.6/code139：多行行内公式、无ID完整编号搜索、H1折叠变量表/解除全部boxed、H7竖线、透明角落按钮及图片/代码引用、HTML页面字体/前景/透明底色/测高和未引用HTML清理已交付。867单元、45浏览器、Mac/Windows各12正式包专项及完整WebViewer/生命周期通过；桌面latest七资产/Android签名非调试APK已公开，Mac/OMEN/ROG原位0.2.6、配置保持（12/12/2文件），Machealth通过，Windows保持关闭。Mac整合Renderer0.3.10经原更新器安装；K70ADB离线未更新，平板按原要求保留0.2.1。主线前序PRD1.111/1.113包含本版；块ID按对象激活显隐仍仅讨论。见tests/reports/editor-html-feedback-20261204.md。
- 2026-12-04 PRD1.112/桌面0.2.5：侧栏复用中央分屏拖拽，修复主题宽度遮蔽、边框抓取与漏松手/失焦清理，吸附保留。855单元、Mac/Windows正式包各24专项及完整WebViewer/生命周期通过；桌面latest七资产已公开，Mac/OMEN/ROG原位0.2.5，分别12/5/2项配置/工作区/脚本逐字节保持，Mac启动health通过，Windows原关闭状态保持。Android本批未发布；见tests/reports/sidebar-resize-20261204.md。
- 2026-12-04 PRD1.109–1.110/0.2.4/code138：操作提示随主题、Vim层级低于侧栏、变量表图标/编辑后跳转及标签拖动残留已修。855单元、18同Electron标签集成、Mac/Windows各14项正式包专项和完整WebViewer通过；静止「+」间距2px/垂直0。桌面latest七资产/Android生产APK已公开；Mac/OMEN/ROG/K70均原位0.2.4，Mac/K70启动health及配置保持，Windows保持关闭（配置JSON/原修改时间回读）。平板按原要求保留0.2.1，Android逐项触屏未复测。见tests/reports/ui-feedback-20261204.md。
- 2026-12-03 PRD1.108/0.2.2/code136：原版页面/Callout/内嵌深色30/37/44、浅色255/250/245；页面与主题强调色分离。852单元、Mac/Windows各6主题实包和正文/Callout/彩底/PDF白色反色、打印及完整WebViewer通过。桌面latest七资产/Android生产APK已公开；Mac/OMEN/ROG/K70已原位0.2.2，设置/工作区/脚本与Windows关闭状态保持。Mac与K70启动health通过；平板按用户要求跳过仍0.2.1，Android触屏/配色逐项未复测。见`tests/reports/page-colors-deployment-20261203.md`。
- 2026-12-03 外部整合脚本 Renderer 0.3.9 已正式发布并经原更新器安装到 Mac 日用 Shale；旧独立 Copy Fix 已卸载。展示公式提供带定界符/纯 TeX 两按钮，实包系统剪贴板与真实 ChatGPT 图标显示通过；原脚本 ID、授权、开关及 5 项 GM 值保持。未改应用版本；见 `tests/reports/userscript-dual-copy-20261203.md`。
- 2026-12-03 PRD1.106–1.107 / 0.2.1：Material 前端和 Claude Vim 分支已合入 main。主页无欢迎文案，四个入口样式统一。桌面 latest 七资产与 Android 非调试生产 APK 已发布。Mac/OMEN/ROG/K70/小米平板已原位更新，Mac/两台 Android 服务健康；两台 Windows 保持原关闭状态。Mac/Windows 实包主题、WebViewer、Vim、表格、TeX 通过，Mac 系统按键在中文 Normal 下无组合输入。Mac 日用 Renderer 0.3.8 启用、旧 Copy Fix 停用。见 `tests/reports/material-vim-delivery-20261203.md`。
- 2026-12-03 PRD1.105/0.1.133 已发布桌面 latest 七资产与非调试 Android APK。Mac/OMEN/ROG/K70/小米平板已原位更新，Mac 与两台 Android 健康，Windows 保持原关闭状态。实时预览表格右键、矩形拖选与侧边界、MathJax 命令下拉、整段 `@a`、多个分屏组和双 PDF 均有实包验收。用户已批准 Mac 日用 Shale 将 Renderer 更新到 0.3.8 并停用独立 Copy Fix。见 `tests/reports/editor-table-tex-workspace-20261203.md`。
- 2026-12-03 PRD1.104/Mac0.1.132：131实包命令跟踪复现同owner快速Esc+i取消Normal请求，只有list、完全未执行macism。现同owner Insert保留英文请求，其他owner/释放/前台/访客保护保留，并缓存源发现降低延迟；15单元/desktop类型、Mac实包完整Vim和OS中文“你好”/英文nihao通过。Mac已原位132，固定签名/certificate leaf/deep/strict、启动health和Vault/设置/工作区保持通过。完整前台WebViewer通过，后台右地址栏焦点首次失败已留证据；运行源码9290e9e已推送，v0.1.132 MacZIP预发布467440874/一资产uploaded已核验；稳定latest仍130。Windows130，实体按键待用户验收。见tests/reports/vim-fast-insert-20261203.md。

- 2026-12-02 PRD1.103/Mac紧急本地0.1.131：用户确认终端macism可用，要求停止扩展调查并尽快直接更新自行验收。macOS select现在直接执行现有`~/.local/bin/macism <source-id>`，Shale原助手仅列源，不再执行select。Mac已原位131，固定签名/identifier/certificate leaf/deep/strict与启动health通过，Vault/设置/工作区保持；实际菜单英文/中文候选尚待用户验证，不能据下条130的源ID/按键测试称故障已修复。Windows仍130；131未做完整回归/多平台发版，按用户急用要求先交付本机。无系统/代理/输入法配置改动。
- 2026-12-02 PRD1.102/桌面0.1.130已发布/latest七资产（Release467346423，运行源码5352ed1）：Vim普通/可视/命令行单向切英文，插入/失焦/设置/关闭不恢复旧输入法；取消未执行的过期普通模式请求。845单元、12Vim浏览器、三端类型/生产构建及Mac/Windows正式包Vim/完整WebViewer通过。Mac固定证书/identifier/certificate leaf/deep/strict及日用health通过；Mac/OMEN/ROG已原位130，设置/工作区与Windows两台关闭状态保持。Android无该原生IME自动化，本批不发Android。设计docs/design/vim-input-method.md，报告tests/reports/vim-english-only-20261202.md；实体CJK组合未代验。
- 2026-12-02 PRD1.101/0.1.129：手写脚注实时预览点击编辑、缺少定义同ID补建；正文/TeX共用英文与中文括号配对。842单元/100浏览器/三端类型与生产构建，Mac/Windows正式包脚注/括号/完整WebViewer通过；Mac最终图表/全选通过。Mac/OMEN/ROG/平板已原位129并保留设置/工作区（Mac/平板health通过），K70未连接仍128。桌面v0.1.129/latest七资产及Android签名非调试APK已公开，源码61fe592；见tests/reports/footnote-brackets-20261202.md。
- 2026-12-01 网页拖放回归已修正：Windows固定25%落点命中侧栏调整柄，属测试坐标错误。按左右侧栏边界选露出的网页左半区域并验证命中；已安装128的Windows完整前台/Mac完整后台WebViewer均通过。仅测试/文档改动，无新应用版本。见 tests/reports/webviewer-drop-20261201.md。
- 2026-12-01 PRD1.97/1.98 / 0.1.127：四个PDF MCP只读工具及 fix/revert-tab-behavior 已合并main并发布（桌面七资产、Android签名非调试APK）。840单元、26浏览器、Mac/Windows正式包PDF/Tab通过，Mac WebViewer通过；Windows127旧拖放坐标失败，已在128通过修正后的完整回归。Mac/ROG/K70/平板先更新127，后续独立TeX任务将含本轮改动的128更新五设备（OMEN直接126→128），不回退。GPT Mac目录Read10/Write1刷新通过；Windows仍旧Read5/Write1，刷新报错，尚未完成。报告 tests/reports/mcp-pdf-and-tab-20261201.md。
- 2026-12-01 PRD1.96 / 0.1.125：js-widget 可注册 HTML 导出提供器；宿主文件图标保存到配置附件目录后原位改成 `![[…html]]`，支持撤销、并发编辑保护及隔离 HTML 嵌入。856 单元、31 Chromium、类型/生产构建及 Mac 正式包隔离库通过。独立 Copy Fix3.5.0-local 已支持完整 DIL 程序/当前控件导出，真实登录 ChatGPT 私有源码读取尚未验收；Mac/OMEN/ROG/平板已原位读回125，配置/工作区保持，Mac健康通过，平板锁屏健康超时；K70无ADB。桌面v0.1.125/latest七资产及Android签名非调试APK已发布（运行源码3748208）；见tests/reports/interactive-html-20261201.md。
- 2026-12-01 PRD1.95 / 0.1.124：展示公式单行格式化、粘贴和启用格式化的手动保存准确处理用户原样例；真实矩阵仍分两行。850 单元、41 Chromium、Mac/Windows 正式包写作路径通过。桌面 latest 与 Android 签名 APK 已发布，Mac/OMEN/ROG/平板原位更新。平板服务健康未回读，K70 无 ADB。报告 `tests/reports/display-math-single-line-20261201.md`。
- 2026-12-01 PRD1.94 / 0.1.123：修复记录中的四个 Callout/表格用例。840 单元、206 Chromium 和 Mac/Windows 正式包编辑器/WebViewer 通过。桌面 latest 七资产与 Android 签名 APK 已发布；Mac/OMEN/ROG/小米平板 6 Pro 已原位更新。平板锁屏服务健康超时，K70 无 ADB。报告 `tests/reports/callout-table-regression-20261201.md`。
- 2026-12-01 PRD1.93 / 0.1.122：每次正文改动按当前完整源码重算共享 Markdown 结构、公式范围和 TeX 装饰。840 单元、133 Chromium 用例以及 Mac/Windows 正式包编辑器与 WebViewer 通过，4 个 Callout/表格用例在 0.1.121 同样失败。桌面 latest 七资产与 Android 签名 APK 已发布。Mac/OMEN/ROG/平板已原位更新，平板锁屏健康超时，K70 无 ADB。见 `tests/reports/current-source-render-20261201.md`。
- 2026-11-30 PRD1.92 / 0.1.121：内置 `\dd`、`\sech`、`\csch`、`\arccot`、`\transitionstatesymbol`；TeX Live 尺寸及 Chromium 排版已对照。桌面正式版与 Android 签名 APK 已发布，Mac/OMEN/ROG/平板已原位更新。Mac/OMEN 的 STEM 配置已移除四个等价旧宏。平板锁屏服务健康超时、K70 无 ADB。独立 MathJax 扩展另维护于 `AlexbeatsZ/mathjax-tex-extensions`。见 `tests/reports/tex-operators-20261130.md`。
- 2026-11-30 PRD1.91 / 0.1.120：修复表格续写、显式源码退出、新访客挂载与重试、迟到 Vim 英文切换。839 单元、57 Chromium、Mac WebViewer/生命周期/编辑器、OMEN 前台 WebViewer/编辑器通过。桌面及 Android 已发布，Mac/OMEN/ROG/平板已原位更新。Mac 健康，平板锁屏服务未验收，K70 无 ADB。报告 tests/reports/bug-followup-20261130.md。
- 2026-11-30 PRD1.90 / 0.1.119：四个闭合积分和斜省略号命令使用内置 New Computer Modern TeX 字形。837 单元、37 浏览器、Mac 和 Windows 正式包字形与宏热加载通过。桌面 v0.1.119/latest 七资产和 Android 预发布一 APK 已发布；Mac/OMEN/ROG 原位更新，Mac 健康通过，Windows 保持关闭。Mac 与 OMEN 的 STEM 配置各移除三条精确匹配的旧宏。Android 两台本轮无 ADB，未更新。报告 tests/reports/tex-glyphs-20261130.md。
- 2026-11-30 PRD1.89 / 桌面0.1.118：Electron 33.4.11→45.5.0（Chromium 156），网页访客 UA 去 Shale/Electron 标记，菜单编辑作用于聚焦访客。真实 ChatGPT 对话的 DIL 交互图恢复（30 张 SVG、轨道切换正常）。v0.1.118/latest 七资产已发布（Release ID464154047，运行源码9128b8d）；Mac 日用、OMEN、ROG 已原位更新（Windows 两台保持关闭状态），Windows 包未做原生回归；Android 不受影响仍 117。报告 tests/reports/electron45-upgrade-20261130.md。
- 2026-11-30 0.1.117已发布/latest（桌面ID463588040/七资产，Android预发布ID463588064/一APK，运行源码8b28a27）：Mac/OMEN/ROG/Pad已原位更新并保留配置/工作区/Windows关闭状态；Pad锁屏health超时，K70ADB拒绝仍116。17单元/14浏览器、两端正式包WebViewer/编辑器与独立SVG复制通过。CopyFix3.4.13-local独立发布并经Mac原更新器安装，Renderer034/身份/授权保持；输入滚动仍待定位（ChatGPT图形已由0.1.118修复）。报告tests/reports/browser-followup-20261130.md。
- 2026-11-29 0.1.116桌面已发布/latest（ID462947160，运行源码edb8c42），Mac/OMEN/ROG/K70/平板均已原位更新；40相关浏览器、两平台正式包编辑器通过，补齐删空文末Callout标题的Escape/blur源码退出。Android迁移27/29文件且0歧义，配置/工作区/首次安装时间保持；两设备锁屏时服务health超时，完整移动验收未完成。Android预发布APK（ID462949882）已公开。实际Mac Vault已首次创建.shale/callouts.jsonc，未覆盖主题颜色/图标。
- 2026-11-29 0.1.115已发布/latest（桌面七资产ID462918968、Android预发布一APK ID462918967，运行源码41cfbda）：Mac/OMEN/ROG均已原位安装，保留配置/工作区/Windows关闭状态。撤回误加MD公式复制/选择UI，统一TeX字形/真实ex与英文基线，并修窄表标题；64浏览器、Web生产构建、两平台原生编辑器/隔离脚本复制通过。Mac独立Renderer0.3.4经原更新器安装，仅展示公式有按钮，GM与授权保持。Android无ADB，尚未安装115。
- 2026-11-29 0.1.114/code114已发布：桌面v0.1.114/latest七资产，Android预发布一APK，运行源码43a4e03。Mac/OMEN/ROG已原位更新，保留Vault/工作区/Windows关闭状态；三端实际笔记引用迁移完成（29/27/27文件），OMEN同步恢复仍暂停。813单元/151不同浏览器、Mac和Windows正式包编辑器/WebViewer通过；Android未连接，尚未安装114。报告 `tests/reports/editor-integration-20261129.md`。
- 2026-11-28 0.1.113 已发布（桌面 `v0.1.113`/latest、`android-v0.1.113` 预发布，源码 532dd3c）：在 0.1.112 之上修复图片清理被隐藏清单/SVG 前缀标签/query 围栏误判阻塞，并含 PDF 页导航落点与打印清理修复；五台设备均已安装，平板/K70 息屏未读回健康。（以下 0.1.112 条目保留作背景。）
- 2026-11-28 0.1.112 已发布（桌面 `v0.1.112`/latest、`android-v0.1.112` 预发布，源码 9a7c425）：含 PRD1.81 磁盘版本审阅与 PRD1.82 图片清理修复。Mac/OMEN/ROG/平板/K70 均为 0.1.112；平板锁屏、K70 同步未读到最终状态，待真机回读。OMEN 无登录会话时 Session1 计划任务不会运行，直接用 ps1 `Start-Process Setup.exe /S -Wait` 可静默安装。
- 2026-11-28 PRD 1.82 / Mac 0.1.111（已安装验收）: 未引用附件清理恢复为仅图片候选(PDF/Office等均不可进入候选和执行路径), 快捷键直接扫描并清理到回收站, 删除弹窗及排除目录/扩展名配置; 复用现有引用复核和维护租约。专项测试见 server/src/services/attachment-cleanup/service.test.ts。
- 2026-11-28 PRD1.81（源码，未构建发布）：审查墨笺同类事故后，Shale 编辑会话只因 `REVISION_CONFLICT` 暂停保存，瞬时 409 退避重试，磁盘版本不同进入与同步冲突相同的 diff 审阅并备份草稿/被替换版本，add 事件与前台刷新补齐。设计 `docs/design/editor-disk-conflict.md`。平板/K70 仍在 0.1.110，未含此修复。
- 2026-11-27 PRD1.80 同步协议 v2 已发布：桌面 v0.1.110/latest、android-v0.1.110、sync-server-v0.6.0（ROG 已部署）、file-sync-core v0.4.0；Mac/OMEN/ROG/平板/K70 均为 0.1.110，Mac 已上传 129 个文件夹条目。平板/K70 安装时锁屏，v2 同步待解锁后回读。文件夹是同步条目（file-sync-core 0.4.0 / 同步服务 0.6.0），仅大小写改名按改名处理，单项失败不停整库，>2 万项自动分批，打开时和手动同步时完整扫描（不做定时扫描，回到前台不触发）。部署顺序：先 ROG 服务，再 Mac，然后平板/K70；v1 客户端遇到仅大小写改名的清单会整体拒绝，所以在用设备要一起升级。
- 2026-11-27 PRD1.79 / Android 0.1.108（12dba07，`android-v0.1.108` 预发布）：平板与 Mac 差距大的根因是远端删除/改名后留下空文件夹，同步报错只在悬停提示且移动布局隐藏状态栏。引擎现清理变空的父目录、只推迟写入中的单个文件，错误带路径并常驻显示。平板验收通过（4 待收项落盘、端到端新建/删除文件夹约 20 秒）；平板/K70 历史残留空目录已手工清理。K70 已装 0.1.108 但服务锁屏未响应。桌面 0.1.108 尚未构建发布，Mac/OMEN/ROG 仍为 0.1.107。
- 2026-11-27 PRD1.78 / 0.1.107 已发布并原位更新 Mac、OMEN、ROG、K70、平板。中央两栏使用同一 Pane 和共享文档会话，编辑模式、工具栏按标签身份。格式化与批量标签跟随聚焦真实来源。普通与连续文档共用编辑审阅、分页和大纲，三处标签共用文件动作、排序与相邻关闭。恢复分屏使用独立网格轨道，Mac 与 ROG 正式包验证网页首帧尺寸及访客保留。Android 验收至安装和启动，详见当月日志。
- 2026-11-27 桌面 0.1.106（分支 `codex/active-webviewer`）已发布并原位更新 Mac/OMEN/ROG。与 Dayweave 0.5.21 配合，Mac 安装版通过隔离采集回读并保留实际 Vault 与工作区，Windows 正式包 UIA 读取与安装回读通过。Windows 解锁后的完整记录待自然使用验收。
- 2026-11-27 PRD1.77 / 0.1.105（运行源码161cb96）已发布：中央 Markdown 标签保留滚动、光标、选区与折叠，暂存分屏两栏同时恢复。683 单元、Mac 60/Windows 10 浏览器、两端正式包启动与 WebViewer/生命周期通过；旧版实包复现网页先全宽。Mac/OMEN/ROG/平板已更新，K70 尾网在线但 ADB 不可达。见 `tests/reports/tab-restore-20261127.md`。
- 2026-11-26 服务器数据生命周期：独立服务0.5.1/core0.3.4已发布并部署ROG，有限历史/GC与独立压缩DR、升级代码回滚均启用；真实恢复revision653/13302项通过。客户端0.1.103已发布，Mac/OMEN/ROG/K70已确认；平板安装Success后离线，回读未完成。682单元/14服务/2解包通过；原Windows拖放与Mac packaged-startup基线失败保留。见 `tests/reports/server-data-lifecycle-20261126.md`。
- 2026-11-26 PRD1.76 / 0.1.104（运行源码0dd3447）已发布/latest并更新五设备：修复分屏标签组压缩后成员越界和「+」排位错误；Mac54/Windows8浏览器、Mac后台及Windows Session1完整WebViewer/生命周期通过。Mac健康及工作区保留，Windows保持原停止状态，Android首装时间保留。用户已撤回多分组需求，保留每标签单颜色组。见 `tests/reports/tab-layout-20261126.md`。
- 2026-11-26 PRD1.74 / 0.1.102（运行源码0f26235）：query 支持完整 `[!question]` 等 callout 标记（含引号与标签组合），QmdEngine 用原索引候选按完整原文核验，再排序/限额；标记搜索与高亮不做模糊/前缀/拼音替换。680 单元、58 浏览器及 Mac/Windows 正式包生产资源回归通过。v0.1.102/latest 七资产与 android-v0.1.102 已发布，五设备原位更新；Mac 实库返回42篇且摘要均含完整标记。Windows 保持原停止状态、Android 首装时间保留，OMEN 真实同步恢复仍暂停。见 `tests/reports/query-callouts-20261126.md`。
- 2026-11-26 PRD1.73 / 客户端 0.1.101（e712fa3）：先验证本机缓存，再有限并发下载，独立就绪组先应用，沿用同组原子恢复、脏文档闸门与冲突副本。已发布 v0.1.101 / android-v0.1.101 并部署 Mac、OMEN、ROG、K70、平板。K70 两份 Mac 新格式样本已经正常同步落盘，附件目录改名约 1 分钟追平到只剩 4 个下载中的 PPTX；这 4 项最终落盘与全库哈希比对待补验。真实 OMEN 同步恢复仍按原边界暂停。见 [部署报告](tests/reports/central-sync-deployment-20261126.md)。
- 2026-11-26 PRD1.72 / 应用 0.1.100（8f1c016）与独立同步服务 0.4.0（d2b5ca2）已正式发布并部署至 Mac、OMEN、ROG、K70 和小米平板 6 Pro。Mac 真实库正常同步（28 连续文档、0 配置错误），OMEN 备份后等价迁移 73 个文件并用隔离库验收双向同步，真实同步现场保持暂停。ROG 客户端保持未选 Vault，独立服务生产快照（13,302 项）、增量、Range 和旧回执通过。K70 原生服务与真实库可打开，12,662/12,666 待接收项已就绪，两份已下载生产样本仍待应用到真实路径；平板仅启动验证。见 [部署报告](tests/reports/central-sync-deployment-20261126.md) 与 [正式包报告](tests/reports/central-sync-20261126.md)。
- 2026-11-26 PRD1.71（源码，未构建）：删除全部旧格式兼容与一次性迁移代码（插件时代导入、`migration`/`imported`/`replacementSyntax` 字段、Linter 旧替换语法、Templater 别名、第三方命令 ID、旧图片 `|300`/`#dark`、旧 UI 状态、身份迁移与钥匙串助手）。STEM 41 篇笔记 344 处图片已改写并逐图核对等价，hotkeys/writing 配置已删旧字段。保留插件运行时、Obsidian 核心命令 ID、GM 旧式 API、搜索语法与同步协议。报告 `tests/reports/legacy-removal-20261126.md`。
- 2026-11-26 PRD1.70（源码，未构建）：删除虚拟文档 version/分组id 兼容与运行时重复 id，阅读状态以分组标题为键。Mac Vault 28 个已是新格式；OMEN Vault 25 个旧格式（未同步），安装含此改动的版本前须先迁移/同步。
- 2026-11-25 PRD1.69 / 0.1.99：连续文档来源增加 PPT/PPTX（复用分页章节），默认启用总写 MD/PDF/PPT 三个自动分组；STEM 11 个课件主线/补充资料匹配 pdf|pptx?。v0.1.99 latest 与 android-v0.1.99 预发布已发布（源码7092f80）；Mac/OMEN/ROG 原位更新，Mac/OMEN 健康通过。OMEN 的 STEM Vault 尚未同步到迁移后的配置（25 个旧格式，兼容有效）。
- 2026-11-25 PRD1.68 / 0.1.98：虚拟文档分组改为 `pattern`（正则自动发现，运行时自然排序）或 `files`（手动）二选一，标题即分组身份，旧 version/id 兼容读取。STEM Vault 27 个配置已迁移（课件主线/补充资料/MD 自动、教材手动），Vault 提交fc68ea1。v0.1.98 latest七资产与 android-v0.1.98 预发布已发布（源码f6a2ca1）；Mac/OMEN/ROG 原位更新，Mac/OMEN 健康通过。报告 `tests/reports/virtual-document-streams-20261125.md`。
- 2026-11-25 PRD1.67 / 桌面与Android0.1.97已交付（运行源码efc0ccc）：Mac个人Vault实体Control+Shift+Z/X切换同组前/后页面，Windows明确空绑定，原Option左右窗格聚焦保留。分组动作默认未绑定，workspace作用域覆盖Vim各模式；668单元、Mac19/Windows7浏览器、Mac两组后台与Windows五组原生通过。五设备原位更新；Mac/OMEN健康及工作区通过，ROG未选库保留，Android两端服务健康仍待验收。报告 `tests/reports/tab-group-control-20261125.md`。
- 2026-11-25 PRD1.66 / 桌面与Android0.1.96已发布（运行源码d9db5fb），并原位更新五设备。修复0.1.95单页分组键只改标签顺序：现在同组目标直接显示到当前页，分屏替换聚焦栏，侧栏选中目标，首尾循环；668单元、Mac52/Windows6浏览器、Mac两组后台与Windows五组原生通过。Mac/OMEN healthz通过，ROG未选库保留；K70/平板安装与当前进程端点已确认，但本轮服务未就绪，不能宣称Android服务验收完成。报告 `tests/reports/tab-group-foreground-20261125.md`。
- 2026-11-25 PRD1.65 / 桌面与Android0.1.95已发布并原位更新全部五台设备（运行源码12c2e08）。新增中央/两侧颜色分组、Command/Ctrl多选、按加入顺序的Option/Alt+Shift+Z/X循环单页交换、复制标签与独立身份恢复，网页实例/草稿/滚动/history保持。666单元、Mac50+Windows4浏览器、Mac两组后台实包及Windows五组完整原生回归通过。Mac固定证书/identifier/certificate leaf/deep/strict通过；Mac/OMEN/K70 healthz通过，ROG未选Vault保留，平板启动但healthz仍超时。报告 `tests/reports/tab-groups-20261125.md`。
- 2026-11-25 Claude 分支1c0d17a/23dd1ae与0.1.93已合入并推送main（运行源码0dd7e6d），PRD1.64；桌面/Android0.1.94发布，桌面latest七资产、Android生产APK预发布。Mac/OMEN/ROG/K70/平板已原位安装0.1.94；Mac/OMEN/K70启动及healthz通过，ROG保留未选Vault；平板启动和端点存在但healthz超时。658单元、31浏览器、两端五组原生回归通过。报告 `tests/reports/mainline-deployment-20261125.md`。
- 2026-11-25 PRD 1.63 / 桌面 0.1.93 已正式发布/latest（7 资产，运行源码79c8cd8）：网页排序/交换/分屏保留访客；连续文档目录定位真实源文件、PDF 只读预览与可读路径；PDF 默认深色反色并记忆显式关闭；Vim 在停顿/移光标/失焦后分组。654 单元、51 浏览器及 Mac/Windows 五组原生回归通过；Mac 固定证书/identifier/certificate leaf/deep/strict 通过。日用安装未改（Mac 仍0.1.91），Android 未发新包。报告 tests/reports/viewer-lifecycle-20261125.md。
- 2026-11-25 同步活性修复(分支 `fix/sync-liveness`，源码d1eb86e已随桌面0.1.93及Android0.1.94发布，日用0.1.94已更新)：平板停在 recovery 的根因是渲染器 WebSocket 无重连 + 零窗口时维护闸门拒绝 + 每轮先重放入站日志即中止；现已重连/心跳/`unattended` 闸门/冲突按路径隔离。平板已装0.1.94，但服务健康/实际同步恢复尚未通过验收。见 `docs/design/file-sync.md` Liveness 节。
- 2026-11-25 PRD 1.62 / 桌面 0.1.92：默认格式化/粘贴去除公式 tag（复制原样）、编辑器设置绝对/相对行号、含行内公式正文标题转换。647 单元、27 相关浏览器及 Mac/Windows 正式包专项/完整 WebViewer/剪贴板通过；v0.1.92 已正式发布（7资产，运行源码82e971a）；日用安装未改。设计 `docs/design/editor-line-numbers.md`；报告 `tests/reports/writing-editor-options-20261125.md`。
- 2026-11-25 PRD 1.61：桌面 v0.1.91（7 资产/latest，运行源码 89f1407）已发布，本机 Mac 已原位升级、签名/启动/healthz/真实工作区恢复通过，未再触发钥匙串密码。642 单元、21 浏览器、Mac/Windows 剪贴板/完整 WebViewer/原生快捷键实包通过，桌面操作通道实际 Command+V 在地址栏与网页输入框通过。Vim 不是旧故障直接原因。Windows 日用与 Android 仍 0.1.90。隔离测试必须用 `--use-mock-keychain` 且包内含跳过真实迁移的逻辑；已有一致密钥不重写 ACL。报告 `tests/reports/browser-clipboard-20261125.md`。
- 2026-11-24 PRD 1.60：默认新建文件夹新增已有目录选择，修复保存后重开显示旧值。桌面 v0.1.90（7 资产/latest）及 Android android-v0.1.90（生产 APK/预发布）已发布并原位安装到全部五台可达设备；类型、641 单元、2 浏览器与 Mac/Windows 最终实包选择/保存/创建/回读通过。报告 `tests/reports/default-new-folder-20261124.md`。
- 2026-11-24 PRD 1.59：恢复 Insert/禁用时原生细光标与主题文字选区，保留 Normal/Visual 块光标和颜色自定义。桌面 v0.1.89（7 资产/latest）及 Android android-v0.1.89（生产 APK/预发布）已发布；Mac/OMEN/ROG/K70/小米平板6Pro 全部原位安装 0.1.89。641 单元、8 Vim 浏览器、Mac 颜色与完整 WebViewer、Windows 完整 Vim/输入法实包通过。报告 `tests/reports/native-selection-restoration-20261124.md`。
- 2026-11-23 完成 Shale 完整身份迁移（PRD 1.57）：仓库 `AlexbeatsZ/Shale`；Mac 主检出 `/Users/meta/Developer/Shale`，OMEN 主检出 `C:\Users\Meta\source\repos\Shale`，旧主目录已不存在。
- 身份迁移首发桌面/Android 0.1.87、同步服务 0.3.0 已公开发布（当前应用 0.1.90，同步服务仍 0.3.0）。原生 identifier/applicationId=`io.github.alexbeatsz.shale`；profile=`<appData>/Shale`，Vault 配置=`.shale/`，同步=`/shale-sync/v1/`。Windows 沿用安装 GUID；Mac 固定证书与钥匙串迁移助手，certificate leaf/deep/strict 通过。
- 日用安装截至 2026-11-24：Mac/OMEN/K70 0.1.90 启动及 healthz ok；ROG 0.1.90 已启动并保留未选 Vault，ShaleNativeSync 0.3.0 未更改。小米平板6Pro 0.1.90/code90 安装与启动确认、服务端点已写出，但 healthz 连接超时，尚未通过本轮服务健康验收。迁移后笔记/配置/身份保留，旧 Android 包 disabled-user 保留；完整 Android 同步/界面验收仍按用户此前要求延后。
- 640 单元、7 迁移、33 相关浏览器（MCP 10 复验）、插件旧 ABI 夹具、13 同步服务+2 解压包+17 客户端、三端类型/生产构建、Mac WebViewer/MCP 实包与 Windows/Android 构建通过。现有云端 MCP 只读复验遇网关429，未宣称外部连接验收完成。报告 `tests/reports/identity-migration-20261123.md`。
- OMEN 有 5 个迁移前配置差异的冲突（appearance/bookmarks/hotkeys/Hider.css/Theme.css），两版已保留待审阅；没有覆盖用户配置。恢复状态见 `~/.agents/shale--identity-migration/AGENTS.md`。迁移设计 `docs/design/identity-migration.md`。
- 2026-11-23 桌面 0.1.88（PRD 1.58）：侧栏笔记无顶部栏；网页焦点下已绑定快捷键经主进程 `before-input-event` 交回宿主；应用内拖动时 webview 不接收指针事件，笔记可拖到网页正文替换。
- 既有 Vim/输入法、跨平台快捷键、完整 WebViewer/用户脚本、原生文件同步与冲突审阅、PPT/PDF 与连续文档功能均保留。历次版本/验收见 `docs/log/` 和 `tests/reports/`。
- ROG 同步端口 18744，workspaceId=`76fcca29-885b-4dd1-832e-cfac4f07cc09`；同一数据根/凭据/回执必须保留。旧地址仅作为过渡导入兼容入口。
- 日常 Android 仅用非调试 release/tabletRelease。两变体 debuggable/JNI/BuildConfig.DEBUG 均为 false，WebView 调试关闭；Android 1024MiB 堆，跳过全文 JSON 缓存。原签名密钥在 OMEN，更换 applicationId 后需要迁移私有数据与权限，不可当原位 APK 更新。

## Active Work
- PRD 1.124：K70 锁屏两次启动均停在原生失败页，设备内 `healthz` 超时，待解锁后重试。Android 真机触控与日用 Vault 真实远端同步失败仍待验收。两台 Android 的 Git 自动同步仍报 `spawn git EACCES`。设备回执、桌面实包与浏览器窄屏验收见 `tests/reports/review-delivery-20261212.md`。
- 2026-12-17 前端 UI/UX 后续 8 项调整（#1–#8）与 Agent Page 界面交互重构均已合入并随 Mac 0.2.30 交付。Android 真机触控及系统终止后恢复、真实 Vault 冲突和真实远端同步失败仍待验收。
- 关闭标签后的历史保留、应用内草稿找回和副本是否包含未保存缓冲仍是独立产品决定。
- 2026-12-10 日用Mac原ChatGPT对话在0.2.12重启后短暂显示原对话又返回站点主页，原因未确认；隔离WebViewer三组与Chrome同URL复制通过不等于该真实站点会话已修复。原tabs/分屏和笔记保持，未改用户笔记。K70启动health200后ADB断联；安装瞬间26文件全保持，启动后settings/uistate/5tabs保持，但1共享配置和1preferences变动未在断联前查明，不恢复覆盖。平板本轮不更新；逐项真实触屏/启动动画未验。手机当前无Git运行环境，状态修正不是新增Git能力。
- 2026-12-07 网页持续加载现场：本地服务健康，新访客isLoading=true且executeJavaScript五秒无响应；0.2.11正常退出/原位更新后实际ChatGPT页面显示、脚本IPC响应。已修复取消退出先停浏览器辅助服务的明确路径；不能据重启恢复宣称所有独立访客卡住原因已根治。再次发生须续查访客而非仅重启HTTP。
- PRD1.120剩余设备验收：K70已更新0.2.12并health200；平板最后确认0.2.10，实际触屏验收仍未完成，不为强行验收改变锁屏或网络。
- PRD1.117剩余设备验收：K70无线ADB离线未更新0.2.10；平板0.2.10服务health回读超时，Android逐项触屏未验。正文修复及桌面发布已完成，设计docs/design/text-files.md。
- PRD1.116网页输入补齐首个editable focusin路径；原偶发无法输入/实体Fn未复现，正常链路3/3轮“你好”通过且旧0.2.8也通过，不能认定根治。K70 0.2.9端点与当前进程一致但healthz超时；平板health通过。报告tests/reports/development-feedback-20261205.md。
- 2026-12-05 连续撤回白屏尚未复现，30步正式包/多语法浏览器撤销通过不能据此认定修复；用户如再次遇到需按当时文档与操作续查。块ID按对象激活显隐仍仅讨论。
- 2026-12-02 PRD1.100：JS 图报错已定位为粘贴省略号/脚注清理误改内嵌运行资源；代码/HTML保护、同步正文全选和Mac图表Command+O/P已修。842单元/40Chromium/类型/生产构建、Mac128验证包正文/系统剪贴板/图表及完整后台WebViewer通过。恢复候选cf7be789-5764-47a1-8823-de86ad217f30待本地审阅。已合入TeX补全128；与脚注/括号对话统一发129，不分别发布。报告tests/reports/js-body-selection-20261202.md。
- 2026-12-01 钥匙串重复提示：当前Mac128固定证书/identifier/certificate leaf及deep/strict通过；Shale Safe Storage的应用ACL匹配，但partition_id包含多个版本cdhash（无TeamIdentifier）。可能为升级后的hash访问检查，尚未复现证实；不可删密钥或把访问改成所有应用。
- 2026-12-01 GPT Windows既有注册刷新仍报“无法更新应用”，目录旧Read5/Write1；本机隔离Tunnel ready不等于GPT注册已更新。Windows127旧拖放指示器失败已定位为测试坐标错误，128完整回归通过；PDF与Tab专项原已通过。
- 2026-11-30 STEM《有机化学 03 有机反应基础》唯一 `\TS` 已提交 Shale 本地审阅，待确认保存后清理旧配置定义。候选 `0350f09d-7415-4079-a8e9-16cc4fa2503e`。OMEN 真实同步保持暂停。
- 2026-11-30 Android 0.1.120 签名非调试 APK 已发布。平板从 0.1.117 原位更新，保留配置/工作区与首次安装时间，锁屏健康超时。K70 无 ADB，设备可达后按 `adb install -r --user current` 原位更新并回读。
- 2026-12-01 PRD1.98：用户要求回退 PRD1.88 的上下文 Tab，已恢复原版整行缩进（表格单元格不接管 Tab）；`.shale/markdown.jsonc` 语法开关保留。不要再改 Tab 语义，除非用户明确要求。
- 2026-11-30 新增反馈源码117：显式工作区网页快捷键/配置热更新、guest原生右键菜单、顶部+垂直对齐已验证（17单元、14浏览器、Mac正式dir WebViewer/真实剪贴板）；Mac/OMEN/ROG/Pad已原位117并保留配置/工作区（Pad锁屏health超时），K70ADB拒绝仍116；正式发布已完成。输入滚动在合成长笔记和真实配位化学临时副本宽窄正式包未复现，保持待办；ChatGPT图形组件差异已由0.1.118 Electron45修复。独立Copy Fix3.4.13-local已在原仓库/Release/Raw发布当前SVG源码复制，权限身份保持、无MD内置；Mac日用已由原更新器安装3.4.13-local，Renderer034与权限/ID保持；Chrome Tampermonkey安装未回读。验收见tests/reports/browser-followup-20261130.md。
- 2026-11-30 PRD1.87在总协调单方向处理。Bug.md旧16处状态标注已由用户本地接受并保存；本轮三项修复/两项待定位的5处更新候选3b29206d-d97b-4564-b0c7-8f3c46cc7fc6仍待本地审阅，原笔记不直接覆盖。不要唤醒旧子对话。
- 2026-11-29 六方向及文末Callout源码退出已随116交付五设备；仅两Android锁屏下服务健康/真实触控回读待完成。不要重新唤醒已完成子对话。
- 2026-11-29 六方向及追加的\(…\)增量渲染/标题复制修复已随0.1.114交付。正式规则在 `docs/design/editor-reliability.md`，完成项与边界在整合报告；不再唤醒已完成的六个对话。需确认的问题只在总协调01a22848-b26d-7372-b55a-d6a9ed946b74询问；后续实施续办必须显式传订阅model `cp-pool-Z3B0LTYuMS1zb2w`，禁止省略或换成账号/API同名模型。
- 剩余交付：K70尾网100.67.191.49在线但ADB拒绝、Mac/OMEN无USB/mDNS设备；小米平板离线。已集中请求连接，APK已发布；连接后先核对本地格式/草稿，再原位安装 `adb install -r --user current`，保留首次安装时间并回读版本/健康。不能说已更新Android。
- Mac实际脚本为Copy Fix3.4.12-local、Renderer0.3.4 ChatGPT窄资产，经正式更新器抓取；ID/GM/开关/原matches/grants/connect保持。Renderer复制按钮仅展示公式，权限拒绝回退在Mac/Windows原生guest验收通过；不内置进MD，不批准旧多站candidate。
- 真实迁移计划与journal留在各设备系统Temp/.agents/shale-editor-*（Mac integration/vault-dry-run-delivery）；拒绝覆盖后来编辑，不把完整用户笔记备份提交GitHub。跨文档改型是统一内存提交+逐文件CAS及草稿备份，不宣称磁盘跨文件原子；断电/崩溃注入未做原生验收，源码/浏览器失败保护已通过。
- 本轮共享主检出仍遵守 `/tmp/.agents/shale-editor-20261129/repo-write-lock` 原子目录锁；任何修改/构建/测试/提交须先持锁，不删除他人活锁。最多三个获恢复方向，当前只有总协调；统一发版/设备更新，不分方向发布。
- 0.1.100 的 Mac/OMEN 旧 math、虚拟文档与图片格式迁移已执行。K70 两份生产配置已进入待接收队列，真实路径仍为旧格式；平板未做实库前台检查。新版严格拒绝旧 math `migration` 字段，其他旧数据的适用边界见正式包与部署报告。
- 2026-11-26 同步 P0 源码：冲突选择和待收日志同检查点保存，按依赖组和脏文档路径拦截，缺同路径基线的首连差异留审阅。验收环境使用隔离库，设备既有冲突继续保留。设计和用例见 `docs/design/file-sync.md`、当月日志。
- 【暂停，用户 2026-11-26 要求仅记录设备故障】OMEN 同步检查点总 revision 445，部分已选配置的基线版本 469 导致重启拒载；两份 CSS 冲突保留，无 incoming/outbox。0.1.100 已发布检查点加载修复并更新 OMEN 应用，真实库现场恢复仍未执行。见 2026-11 日志。
- Android0.1.99：K70/平板 Mac adb 不可达，APK 已发布（`android/release/0.1.99`），设备在线后 `adb install -r --user current` 并核对首次安装时间。
- Android0.1.97：K70/平板已原位安装code97且首次安装时间保留，当前进程与starting端点匹配；K70healthz503、平板超时，服务健康仍未通过（0.1.96亦未就绪）。真实长按/软键盘/完整同步仍延期，后续在设备前台确认。Mac既有完整输入法往返仍未完成；本轮Control回归为后台DOM/访客输入，不代表物理IME。
- Android真机PPT/图表显示与触摸待后续验收。K70返回键/剪贴板/导出交互尚未验收，11月13日用户要求停止进一步设备检查，相关记录见 `tests/reports/host-lifecycle-20261113.md`。
- MCP说明笔记已交付源码与本机安装，最近记录中用户尚未在设置 › MCP选择笔记，真实MCP客户端遵守情况待验收。
- 待做格式化全文的MCP工具，格式化器位于渲染器 `web/src/lib/writing/format.ts`，需接通且结果走审阅。

## Build / Run / Test
- 涉及滚动、消息渲染、流式保存、同步重载或嵌入测量的改动，须在签名实包运行 `node tests/desktop-agent-stream-scroll.mjs <exe>` 和 `node tests/desktop-recent-scroll.mjs <exe> <Vault> <近期草稿和问答相对路径...>`。各取多份副本，首中尾上下滚，复核屏幕正文与停止后漂移。可设 SHALE_SCROLL_SHOTS 到本机临时目录，禁止提交私人内容。见 tests/reports/agent-reading-20261220.md。
- 桌面Release提供Mac arm64 DMG/ZIP/blockmap/latest-mac和Windows x64 NSIS/blockmap/latest，Android独立预发布提供新 applicationId 的非调试生产 APK（旧证书兼容变体按需要另发）。Mac仅Apple Silicon arm64；Linux历史预构建为v0.1.43。
- `gh release` 显式传 `--repo AlexbeatsZ/Shale`（本机默认上游），`--target`使用完整源码SHA。API创建tag不会触发推送式CI。
- PPT/PPTX 与 PDF 共用阅读回归为 `node tests/desktop-presentations.mjs <原生可执行文件>`，使用一次性 Vault/profile。相关浏览器为 presentation、pdf-identity、pdf-toolbar、pdf-virtual-zoom。
- 依赖与构建:`npm ci && npm run build`。
- 桌面网页浏览与用户脚本回归：`node tests/desktop-webviewer.mjs <原生可执行文件绝对路径>`。Mac的WebViewer与lifecycle两组专项默认隐藏窗口后台运行，`SHALE_TEST_BACKGROUND=0`才执行需要原生焦点/全屏的前台路径；Windows默认完整前台，其他平台可设1后台。使用隔离 Vault/profile 与本地 HTTP 夹具，自动更新验证需等一次调度。
- JS图表回归运行`node tests/desktop-javascript-widgets.mjs <打包应用可执行文件>`，使用临时Vault/profile；图表验收完成后直接退出临时进程。专项浏览器为javascript-widgets、async-processor-transition、host、source-syntax、render-script-lifetime五个规格。构建core与浏览器运行串行。
- Mac 本机包(只打当前架构,不发布):
  `cd desktop && node scripts/build.mjs && CSC_IDENTITY_AUTO_DISCOVERY=false npx electron-builder --mac dir --arm64 --publish never`
  产物在 `desktop/release/<版本>/mac-arm64/Shale.app`(gitignored)。
- Mac 发布包仅arm64:`npx electron-builder --mac --arm64 --publish never` 后 `gh release upload v<版本> ...dmg ...zip ...blockmap latest-mac.yml`。不要添加Intel/x64或universal产物；旧构建可清理，原签名密钥/SDK/用户数据/验收记录/历史Release保留。
- 安装:退出应用后替换 `/Applications/Shale.app`,`codesign --verify --deep --strict` 通过后启动;用服务端口的 `/healthz` 验证(端口用 `lsof -iTCP -sTCP:LISTEN | grep -i shale` 查)。
- Windows 安装在 Session1 进行(一次性 Interactive 计划任务):先 `CloseMainWindow` 正常关闭，再 `Shale-<ver>-win-x64-setup.exe /S`。Android 从 OMEN `git archive` 隔离目录构建时需把 Mac 已解压的 `android/.runtime`(nodejs-mobile)放入，并临时复制 `Shale/android/.signing`,构建后删除。

## Durable Lessons
- 2026-12-12 审阅教训：设计文档记录有来源的产品意图、关键约束与已复现失败。主题令牌数值和形状等实现选择以源码为准，历史快照标明版本。单边强调会暗示默认答案，曾用等宽全圆描边修正又造成视觉干扰。见 `docs/design/material-expressive.md`。
- Electron `<webview>` 访客的 `isFocused()`/`getFocusedWebContents()` 反映的是整个窗口的焦点：只要存在 WebViewer，即使编辑器有焦点也会指向访客。判断宿主还是访客持有焦点要查宿主 DOM（`activeElement` 是否为 `WEBVIEW`）。
- Electron 44+ 主进程 `clipboard` 为 W3C 异步模型（read/write/readText/writeText 返回 Promise，availableFormats/readBuffer/writeBuffer/readImage 已移除）；原生测试统一用 `tests/support/electron-clipboard.mjs`。Electron 45 对宿主调用 paste 等编辑动作不再转给聚焦的 `<webview>`，必须对访客 WebContents 本身执行。外部网站降级显示时先查内核版本与 UA 标记，旧 Chromium 缺新 API 会让页面静默走回退路径。
- 浏览器回归在 macOS 上用 Command 做多选/主快捷键（Control+点击会弹右键菜单挡住后续点击）。`appearance` 窄窗口、`async-media-transition` 窄嵌入、`elements` 宽图 Callout 共 4 项在 11-05 代码上同样失败，疑为系统 Chrome 与当时 Electron 33 Chromium 版本差异（0.1.118 起为 Electron 45/Chromium 156，需重新评估），改相关布局前先在打包应用里验证，不要凭这 4 项判断回归。
- 编辑器保存基线用内容哈希，不要用 mtime/inode（HyperOS 的 FUSE 会让被 rename 覆盖的文件 mtime 过几分钟回跳）；所有 409 必须带原因，保存路径不得把瞬时失败当作永久冲突；不一致一律进 diff 审阅并先备份，不拒绝、不静默覆盖。
- 任何界面元素不得在某种布局里永久 `display:none`（用户 2026-11-27：要永久隐藏就不如不加入）；同步/后台错误必须有常驻可见文字并带出文件路径，不能只放 hover `title`（触屏没有悬停）。
- 同步/后台任务不能依赖渲染器 WebSocket 存活：Android WebView 和睡眠桌面会静默断开。任何“需要窗口确认”的闸门必须有零窗口策略，客户端套接字必须重连并在重连后重读错过的事件；一个文件的冲突或闸门拒绝不得中止整轮同步(查平板状态：`adb forward tcp:<端口> tcp:<端口>` 后 `GET /api/file-sync`，端口从 `/proc/net/tcp` 的 127.0.0.1 LISTEN 找)。
- Electron33 起（45 仍需保持）role 菜单在 accelerator 为 null/undefined 时仍补默认键，须显式空字符串；Mac role 原生 selector 还可能先于 click 执行，同目录动作必须移除 role 再转发。reload 须复用 saveWorkspaceBeforeExit 保存布局与文档，仅保存文档会被 beforeunload 的布局脏状态阻止。
- 仅副作用导入的上游 Worker 包装可能被 package sideEffects 树摇删除，须使用真实打包入口。Electron33 Worker 请求不继承页面 User-Agent 标记，课件本地 blob 内联也受 connect-src 限制，原生包必须覆盖实际 Worker 与图片页。
- 代码块不声明root时会命中浏览器的同名应用根节点；隔离来源请求运行时会带Origin:null。复用localAccess，仅为固定只读runtime资产放行，API/WS继续拒绝，原生验收必须覆盖生产CSP；生成的native Markdown还需paint containment避免固定定位类覆盖应用。
- 章节高度不能按宽泛`[role=status]`判未就绪（公式也有该角色）；只用整章`data-virtual-loading`。缓存会话重挂载时还要等CodeMirror `onReady`，否则空宿主会把长章缓存成81px，引起滚动跳动。加载标记移除后重测，原生验收必须做章节开头反向滚动。
- CodeMirror自己的measure会在wheel/touch后改外层scrollTop；聚合章节用requestMeasure+单个合并微任务识别这类布局位移。导航锁期间不得把程序滚动再累进锚点或用不一致高度表换窗；PDF分页补偿也要协调，详见虚拟文档设计。
- 本机universal Chrome可能被选为Rosetta x86_64，导致开发测试初始化极慢；2026-11-06通过`/tmp/.agents`包装脚本`exec /usr/bin/arch -arm64 '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' "$@"`并将`RENDER_TEST_BROWSER`设为脚本恢复正常，无需改系统或安装浏览器。
- 虚拟阅读导航必须在真实长章节中检查正文位于可视区域；仅检查 DOM 挂载会漏掉前序章节异步长高导致的空白跳转。构建 core 后再跑单元/浏览器测试，不能与 core dist 写入并行。
- 本机走 Clash 代理(127.0.0.1:7897):`@electron/get` 需要 `ELECTRON_GET_USE_PROXY=1` + `GLOBAL_AGENT_HTTPS_PROXY`;Node 原生 `fetch`(`bundle-tunnel.mjs`)不读代理变量,超时后可先用 curl 把 tunnel zip 和 licenses 放进 `desktop/.gen/tunnel-downloads/`(脚本会校验 SHA-256)。
- Node 26 下 `extract-zip` 在解压 tunnel zip 时 Promise 永不 resolve,进程以 13(unsettled top-level await)退出,且只解出部分文件。处理:用系统 `unzip` 解到 `desktop/.gen/tunnel/<arch>/`,`chmod 755 tunnel-client`,拷贝 licenses 为 `THIRD-PARTY-LICENSES.txt`,写 `version.txt`(内容为 TUNNEL_VERSION),之后 build/before-pack 会直接跳过。CI 用 Node 20 不受影响。
- OMEN Windows 构建：常规仓库 `C:\Users\Meta\source\repos\Shale` 常有未提交改动，只 `git fetch`,用 `git archive <commit>` 导出到 `%TEMP%\.agents\shale-build-<ver>` 隔离构建(`npm ci`→`npm run build`→`desktop: node scripts/build.mjs`→`electron-builder --win nsis --x64 --publish never`)。OMEN 上 `npm ci` 的 Electron 下载会无限挂起：设 `ELECTRON_SKIP_BINARY_DOWNLOAD=1`,electron-builder 会用 `%LOCALAPPDATA%\electron\Cache` 里已有的 zip;tunnel 下载会超时：把常规仓库 `desktop/.gen/tunnel-downloads/tunnel-client-v0.0.19-windows-amd64*` 复制进隔离目录同一路径。PowerShell 5.1 脚本不要用 `$ErrorActionPreference='Stop'`(git 的 stderr 进度会被当成错误),改看 `$LASTEXITCODE`。
- 浏览器回归直接用 `RENDER_TEST_BROWSER='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'`；已有核心 dist 时设 `RENDER_TEST_SKIP_CORE_BUILD=1`。2026-11-06 本轮 160 个相关浏览器/集成、546 个单元全部通过，旧的 16 个已知失败已经修复；不再视为允许忽略的基线失败。全单元用 `npx vitest run --testTimeout=30000`，Git 子进程测试需这个超时。临时撤下代码后必须先 `npm run build:core`，不能沿用旧 dist。
- 发版先检查远程标签及同名 Release。草稿与正式 Release 可同时同名，`gh release upload --clobber` 按标签可能覆盖正式资产。先创建空草稿，按 Release ID 校验草稿状态、标签和目标提交，通过 `uploads.github.com/.../releases/<id>/assets` 上传。大文件遇到 500/502 时按同一 ID 重试，核对资产名称、大小和 `uploaded` 状态后按 ID 发布。主检出有其他任务改动时，用隔离源码构建，复用相应平台 tunnel 缓存（Mac 只保留 arm64）。
- 渲染 harness(`/__render-test`):slot 0 实时预览、slot 1 阅读；`reset` 后光标在 0，测首行嵌入控件前先移到文末。快捷键测试按目标语义发真实按键：Mac 主快捷键用 `Meta`（Command）、实体 Control 用 `Control`，Windows 主快捷键用 `Control`；Shift+Z 应发大写 `Z`。脚注跳转是异步任务，用 `expect.poll` 等待位置完成。
- 测试源码里用 JS `String.replace` 插入 `$$…$$` 时替换参数必须用函数(`() => '…'`),字符串里的 `$$` 会被当成一个 `$`,公式变成行内数学，看起来像编号丢失。
- zsh 默认 noclobber,`>` 覆盖已有日志会失败导致命令未执行;构建链放进 `bash -c` 或用 `>|`。
- 输入法相关验收不能用 Playwright/CDP 按键：它们不经过 macOS TSM，候选框竞态永远看不到；必须用 CGEvent(HID tap) 系统按键，并在发键前确认目标进程在前台（其他会话/应用会抢前台，键会落进别的应用）。Playwright 启动的实包还会伪造 DOM 焦点，内嵌 webview 的原生按键路由在该模式下不可信。Chromium 只为可编辑焦点建立输入法上下文，Vim 命令态据此用不可编辑焦点绕过输入法（见 docs/design/vim-input-method.md）。

- Electron 实包的键盘/焦点回归需串行运行。2026-11-22 同时启动两个隔离实包时，另一窗口抢焦点导致侧栏地址栏 toBeFocused 断言失败；同一最终包独立完整重跑通过，无需修改应用焦点逻辑。

- 跑浏览器套件期间不要改源码：Vite HMR 带 `?t=` 的导入可能与测试里动态导入的无版本模块各生成一份 store/StateField，造成错误的状态身份或空分栏。若发生，废弃该轮并重启 Vite 后从干净服务复验。

- Android 构建前先 `node android/scripts/prepare.mjs` 刷新 `.gen`，否则 APK 用旧前端；仅手机包时 `./gradlew :app:assembleRelease -x requireTabletKey`。

- Windows 0.1.87 沿用既有 NSIS GUID 但使用新 appId；部署时须将既有安装目录迁移为 `%LOCALAPPDATA%\Programs\Shale`，更新卸载/快捷方式引用后再安装。profile 显式为 `%APPDATA%\Shale`，不再由 npm 包名推导。

- OMEN 上 `npm ci` 直连 npm 会因 TLS 中断失败，且失败时已清空 node_modules；设 `HTTPS_PROXY/HTTP_PROXY=http://127.0.0.1:7897` 与 `ELECTRON_SKIP_BINARY_DOWNLOAD=1` 后 17s 完成。Playwright 版本要求的 headless shell 未安装时，用已有的 `%LOCALAPPDATA%\ms-playwright\chromium-1208\chrome-win64\chrome.exe` 作 `RENDER_TEST_BROWSER`，不必下载。
- `<webview>` 访客在自己的进程接收键盘和拖放，宿主 DOM 监听收不到：快捷键要在主进程 `before-input-event` 转发，应用内拖放要在拖动期间给 webview `pointer-events:none`。
- HTML5 拖放中途改动指针下的 DOM（如插入空位）时，放置容器必须同时取消 `dragenter` 和 `dragover`，否则 Chrome 不再触发 drop；Chrome 的 dragleave 常无 relatedTarget，用坐标判断离开。Playwright 的拖放模拟会把 dragover 滞后一步，测试"停留"要在目标上分几次小幅移动。

- Android 共享存储 `/storage/emulated/0` 拒绝 `link()`（EACCES）。写入 Vault 的代码不要依赖硬链接做原子不覆盖创建，用 `textFile.ts` 的 `createWithoutReplace`。

## Docs Index
- `docs/design/agent-page.md` — 本地 Markdown 对话、图钉、历史、独立账号与桌面推理。
- 各类文本/代码文件编辑、HTML源码切换及文件树拖放 → `docs/design/text-files.md`。
- 页面灰阶、主题色与Callout语义色分工及配色算法实验 → `docs/design/page-colors.md`。
- Material 3 Expressive 前端与隔离预览 → `docs/design/material-expressive.md`。
- Tab 原版行为（PRD1.97 回退上下文 Tab）与 Markdown 语法开关（`.shale/markdown.jsonc`）→ `docs/design/editor-tab-and-syntax.md`。
- Android 触摸编辑（长按选区、菜单焦点、软键盘滚动）→ `docs/design/android-runtime.md`。
- 绝对/混合编辑器行号 → `docs/design/editor-line-numbers.md`；含公式标题 → `docs/design/heading-level-commands.md`。
- 新建文件与附件默认位置 → `docs/design/file-placement.md`。
- Shale 身份、profile/Vault/跨设备迁移 → `docs/design/identity-migration.md`。
- 原生 Vim 与输入法联动 → `docs/design/vim-input-method.md`。
- 编辑器与磁盘版本不一致、保存重试与草稿 → `docs/design/editor-disk-conflict.md`。
- 原生同步、自动合并与冲突审阅 → `docs/design/file-sync.md`；MCP 审阅 → `docs/design/native-mcp.md`。
- 打字时忽略触控板点击 → `docs/design/typing-pointer-guard.md`。
- 桌面网页浏览与用户脚本 → `docs/design/web-viewer.md`、`docs/design/browser-userscripts.md`。
- PowerPoint与共用分页阅读 → `docs/design/presentation-viewer.md`、`document-navigation.md`、`document-media-theme.md`。
- `docs/design/`:模块设计文档。Callout 颜色/图标 → `callout-styles.md`;Callout 布局 → `callout-lists.md`;源码展开语法灰色 → `source-reveal.md`;`\\( \\)`/`\\[ \\]` 公式 → `native-math.md`;内容引用与嵌入控件 → `content-references.md`;公式编号、嵌入实例与引用编号解析 → `native-equations.md`。
- `docs/log/`:按月工作记录。
- 虚拟文档 → `docs/design/virtual-documents.md`；真实资料原生验收 → `tests/desktop-virtual-documents.mjs`。

- 服务器数据生命周期：`docs/design/server-data-lifecycle.md`；正式数据、历史、DR 与升级回滚独立，普通升级不复制数据。新服务器版本的部署结果以当月日志为准。
