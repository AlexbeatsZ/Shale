# IMPLEMENTATION PLAN — Shale

> Track tiến độ phát triển. Tham chiếu thiết kế: [PRD.md](PRD.md).
> Quy ước: `[ ]` chưa làm · `[~]` đang làm · `[x]` xong.
> Cập nhật file này **mỗi khi** một mục thay đổi trạng thái.

Cập nhật lần cuối: 2027-01-02（白板手势与连续编辑）

- [x] PRD 1.240 自由浮动工具栏、小米笔右键和临时套索、选区拖动与延迟提交。浏览器回归通过，小米平板 6 Pro 原位更新至 0.2.113。

- [x] PRD 1.239 订阅回答不因等待中断，验证用户停止、真实断流与保存边界。

- [x] PRD 1.238 流式更新、缩放下的表格、文字占位、深色绘图及双端偏好已验证。Mac 和小米平板 6 Pro 已部署 0.2.111。

- [x] PRD 1.237 减少长回答公式表格滚动时创建的编辑器。
- [x] PRD 1.236 白板交互与文件、图钉、对话过程、引用、导航和原生全屏。

- [x] PRD 1.235 平铺三色笔，工具栏默认底部并支持四边切换。

- [x] PRD 1.234 复用墨笺的右下扩页规则，检查内容边界、视口变化和重开。

- [x] PRD 1.233 接收原生完成轮廓，复用墨笺的擦除索引和局部更新。

- [x] PRD 1.232 验证 Android 大库分片检索和真实库结果对照。

- [x] PRD 1.231 白板复用文档页面色和媒体反色，验证切换配色时的图片、笔迹和单页导出。

- [x] PRD 1.230 降低大库常驻内存，跳过白板笔迹，验证平板冷启动与搜索。

- [x] PRD 1.229 复用墨笺的 Android 原生笔迹和预测，验证抬笔交接。

- [x] PRD 1.228 白板自动定界和网格、笔记与学习对话全文单页导出。

- [x] PRD 1.227 顶部和页面侧边按住修饰键新建浮窗。

- [x] PRD 1.226 白板工具参数、笔键、压感擦除、即时笔迹和插空预览。

- [x] PRD 1.225 文件夹继承、任务文件、创建时默认加入与对话引用。

- [x] PRD 1.224 左侧切换当前分组，统一「新建」按钮名称。

- [x] PRD 1.223 临时对话按需写入，统一新建名称。

- [x] PRD 1.222 多色分组与页面两侧导航。

- [x] PRD 1.221 统一 PDF 阅读，移除 PowerPoint 解析、转换与专用入口。

- [x] PRD 1.220 无限白板、网格 Markdown 块、笔快捷键、学习助手查看与编辑、白板选区钉到 Agent、快速同步。

- [x] PRD 1.219 桌面渲染进程恢复、加载失败重试与流式撤销内存控制。

- [x] PRD 1.218 插件与原生模板独立运行，文件同步开启时保留 Git 操作，附件清理按批核对一次。

- [x] PRD 1.217 删除目录归属推断、休眠暂停和同步时的窗口锁定，已验证并发保存及可信插件模式下的双向自动同步。

- [x] PRD 1.216 复用已关闭的初始对话，流式 HTML 围栏闭合即显示，修复屏幕外公式和冒号文本误着色。

- [x] PRD 1.215 本地历史索引、只读回查、学习任务、摘要增量与工具回收。1,384 项单测和六组隔离实包回归通过，Mac 0.2.98 已部署。

- [x] PRD 1.214 复用编辑解析结果，隔离状态栏更新，减少快速打开、连续输入与对话滚动中的闪烁。1,380 项单测、69 项定向浏览器测试通过。Mac 0.2.97 沿用 0.2.96 日用版范围，另跑 1,375 项单测及签名实包回归，已原位部署。

- [x] PRD 1.213 续写用量、前缀复用和匿名路由诊断。1,370 项单测和 Mac 隔离签名包验证通过，仅源码，未部署。

- [x] PRD 1.212 中断续写可重新查阅原页，恢复同一回答的近期查阅结果。1,365 项单测、生产构建、Mac 0.2.96 隔离实包连续中断与后台网页回归通过。

- [x] PRD 1.211 回答详情显示 top_p，0.98 常驻警告。1,360 项单测、生产构建、Mac 0.2.95 隔离实包对话及后台网页回归通过。

- [x] PRD 1.210 自动补齐公式环境、发送前验证、回答保存与长代码滚动。1,354 项单测、三端类型检查、生产构建、隔离实包和 Mac 0.2.94 原位部署回读通过。

- [x] PRD 1.201 快速下拖及中途按 Command/Ctrl 转浮窗。42 项定向浏览器测试及隔离 Mac 实包网页回归通过，未部署。

- [x] PRD 1.209 学习回答防重发。1,346 项单元及 Mac 0.2.93 隔离实包通过，含同文分屏、空响应重连、正文断流及手动续写。

- [x] PRD 1.208 控制解析和索引内存、同源恢复及续写保存。1,341 项单元、生产构建、三端类型检查、隔离实包与 Mac 0.2.92 原位部署验证通过。

- [x] PRD 1.207 账户管理自动保存：同步更新最新顺位/模型草稿，串行等待保存，失败保留草稿与明确重试，关闭和刷新不得覆盖未保存编辑；隔离浏览器 7 项、相关单测 26 项与 Web 类型检查通过，原始顺位回归确认失败；仅源码，不部署。

- [x] PRD 1.205：保留标签缓存优先、后台磁盘复核、持久恢复草稿屏障，目录查询/工作区/Agent 历史渲染去重。194 文件 / 1327 单元、Web/桌面类型及生产构建、39 浏览器回归、最终 8/9 定向浏览器回归（唯一失败原 HEAD 同位置复现）、隔离 Electron 性能、Agent 切换及 WebViewer 生命周期通过；暖标签 3.8–7.4 ms、0 GET，挂起后台 GET 6.8 ms、3 次 VAULT_BUSY 下 8.8 ms 且草稿与最终保存验证通过。已随 Mac 0.2.88 固定签名实包原位部署，实包暖标签 6.2–7.9 ms、0 GET，后台挂起 GET 4.8 ms、3 次 VAULT_BUSY 下 13.7 ms，草稿保存、Agent 切换、WebViewer 生命周期和日用启动 healthz 均通过；长 Agent 冷挂载/虚拟化另行评估。

- [x] PRD 1.204：统一表格语法、单元格范围和编辑的公式内竖线识别；真实复习表解析为 7 行 3 列，29 定向单元、18 浏览器回归、生产构建、Mac arm64 固定签名和原位部署 0.2.87 健康检查通过；包含 PRD 1.203 已有修复。


- [x] PRD 1.203 全面代码审查与五阶段系统修复：保存同步可靠性（`vaultMaintenance` 读/库外豁免、`fileSync` 单例/原子锁/自写回声抑制/休眠唤醒宽限/`VAULT_BUSY` 重试）、长 HTML 嵌入页面跳动与跨块 Shift 选区（`pointerRevealSelection` 冻结、`selectionPartiallyTouches` 整块覆盖保持渲染、移除 `BlockWrapper` `data-source-from`、HTML 高度缓存与 `overflow-anchor: none`）、浮窗与 Agent 修复、服务端 OOM/内存/性能修复、安全边界与 Android 锁屏超时/`git EACCES` 修复。全量构建、四端类型检查、Vitest 193 文件 / 1312 项、`sync-server` 14 项与 Playwright 浏览器回归（含新增 `graphic-pointer-selection.spec.ts`、滚动锚定、浮窗、图表、导航）全部通过。

- [x] PRD 1.202：最终回答优先按 Markdown 原文保存，未闭合围栏、展示公式和 HTML 块优先补齐结束符；MathJax 仅在 merror 时重试已知错误模式，不改写源文。193 个单测文件 / 1312 项、生产构建、桌面类型检查、实包四个公式无 merror 且源文逐字节不变、固定签名及 Mac arm64 0.2.86 原位部署和健康检查通过。

- [x] PRD 1.201 Agent 浮窗正式实现：新增 `floatingWindows` 状态与持久化、`FloatingLayer`（自由拖动、八向缩放、多窗叠层、标题栏双击展开、拖回标签栏精准收起/一键打开/关闭）、选区「在浮窗中问 Agent」、Command/Ctrl 拖出标签页转为浮窗、命令面板与右键菜单入口，移除旧 `/__agent-floating-test` 样机。Mac arm64 0.2.85 实包回归与原位部署通过。

- [x] 移除旧原生 Context MCP 端点、stdio 服务与 `mcp-tunnel` 隧道（保留 `mcp-keychain`、右侧栏「上下文」与「候选修改」面板）；将远程学习助手 MCP 升级为公网 OAuth + 本机 `127.0.0.1` 直连双入口，原生接入 `get_context`/`search_notes`/`read_note`/`find_targets`/`propose_changes`/`get_change_status`，移除 `update_plan`/`request_user_input`/`web_search`，放宽请求超时至 6 分钟并接入右侧栏与设置 UI。Mac arm64 0.2.84 实包回归与原位部署通过。

- [x] 批量移动（`PATCH /api/files/rename-batch`、`DocumentRegistry.changePaths`、`store.movePaths`）与虚拟文档目录扫描优化，新增文件树/标签/命令面板「归档至 99 归档」与 `_` 前缀置顶/取消置顶，统一学习目录为 `_Prompts`/`_Memory`/`_work`。已随 Mac 0.2.83 原位部署。

- [x] PRD 1.200：现有 `view_document` 接受 Mac 上已授权的 .mojian，复用墨笺原生导出与 PDF 阅读链路。9 项文档工具测试、桌面类型检查及墨笺 28 项原生回归通过；已随 Mac 0.2.83 原位部署。

- [x] Callout 与独立公式各自在自身右上角保留源码入口；Callout 无公式或折叠时也支持展开整个块，公式不再汇总到标题。17 项 Callout 浏览器回归与 Web 类型检查通过，已随 Mac 0.2.83 原位部署。

- [x] 账户管理模型分配：首次打开默认全选，清空和取消最后一项后保持零选中；零选中禁止修改账户模型分配，收合后保留选择。浏览器回归、账户池单测和 Web 类型检查通过。

- [x] PRD 1.199 增强 Context MCP 分页文档阅读；Mac 0.2.81 签名实包 HTTP/stdio 全部通过，已原位安装；ChatGPT 真实 77 页 PPTX 元数据、文字、检索、整页视觉通过，日用本地 HTTP MCP 的区域视觉通过。ChatGPT 工具目录仍为旧参数，需刷新后调用新增对象接口。

- [x] PRD 1.198 独立授权的学习助手远程 MCP 与 codex-plus。

- [x] PRD 1.197 按原始对话复核主页替换、分屏、学习请求、压缩和回答详情。Mac 签名实包已隔离验收，当时日用安装为 PRD 1.196。

- [x] PRD 1.196 桌面 Agent Page 底部模型指纹测试与后台历史，Mac 0.2.78 已原位更新。

- [x] PRD 1.195 大库启动与搜索缓存内存上限，Mac 0.2.77 已原位更新。

- [x] PRD 1.194 学习请求自动恢复和断流验收，Mac 0.2.76 已原位更新。

- [x] PRD 1.193 学习回答悬停显示问题时间和实际账户来源，消息重载后保留元数据并兼容旧对话。

- [x] PRD 1.192 插话过程、重试引用与长期记忆来源范围。

- [x] PRD 1.191 单设备同步一致性：每次同步在本地锁内刷新持久检查点，避免应用重启、热重载或本地服务交接把旧内存状态误判为冲突。连续联网编辑验收通过。

- [x] PRD 1.190 Agent 浮窗交互样机：在开发环境提供可移动、可缩放、可拖到标签栏、可用 Command 拖回浮窗的问 Agent 工作面，待交互评审后决定正式数据与窗口生命周期。

- [x] PRD 1.189 Agent 后端修复记忆敏感内容误丢、数学/代码事实校验、可信本机与局域网访问、选定共享目录软链、MCP 格式指纹、工作成品目录、完整目录工具及 128 KiB 提示词预算。

- [x] PRD 1.188 删除会把 `n_{A,0}` 等合法 TeX 逗号数字误删的残留脚注粘贴规则，并保留公式源码回归测试。

- [x] PRD 1.186 旧回答恢复图文排版，流式及保存支持本地图片。学习回答本地文件链接可直接打开，并可复制到当前笔记库后立即打开。

- [x] PRD 1.185 成品链接、双向滚动与同步重载实测。

- [x] PRD 1.184 修复学习对话滚动被重排拉回、无冲突同步后无法追加、失败后可续写及草稿附件/内容引用解析异常。

- [x] 1.183 学习回答实时保存、即时引用与源码显示。

- [x] 1.182 统一粗体、斜体和高亮尾标点。

- [x] 1.181 阅读视图的问答范围与消息引用编号。

- [x] 1.180 动态主题与自动维护记忆摘要、档案。

- [x] 1.179 列表跨段格式化与独占行图表尺寸，学习对话格式化。

- [x] 1.178 宿主编号、独占行 ID、标题组字、单行折叠引用与粗体标点。

- [x] 普通大纲、流式与恢复、公式和块 ID、纯文本剪贴板、图表引用、写作规则、窗口标题。
- [x] 水平线与 H7 同样式。已保存回答可创建独立分支。检查了原始段落，不自动合并生成文本。

- [x] 迁移历史回答的自动图表引用，并跟踪后续公式等自动目标的相对位置。

- [~] 合并学习对话、工作区、Vim 与公式、嵌入与剪贴板，核对组合输入和跨模块命令。四个对话结束后统一构建安装。

- [x] 修正行内代码尾部中文组字时的内容丢失，验证预编辑与撤销。

- [x] 0.2.59 桌面 / 0.2.24 Android 已构建、发布并完成现有桌面与 Android 设备原位更新。平板唤醒后版本、进程和健康响应均已复查。

- [x] PRD 1.173 Agent Page 增加 `/compact`、`/rename`、`/rename auto`、`/dive`，文件树 Option/Alt+单击在中央后台加入新标签，分屏关闭真实页面时使用主页缓冲，Shale 引用复制提供独立结构化剪贴板格式。

- [x] PRD 1.172 学习对话发送、重试和继续写保留发送前的阅读位置，只有发送前已在底部时才继续跟随。

- [x] PRD 1.171 原文可视引用、图片源码与渲染并显及学习回答引用。

- [x] PRD 1.170 修复 PDF/PPT 与连续文档两侧背景未复用页面颜色；自动记住已打开标签页的上次阅读位置（关闭标签即清理）。

- [x] PRD 1.169 行内高亮改为无底色 `\boxed` 纯实线框并兼容嵌套格式，选区输入 `=` / `$` 自动包裹 `==…==` / `$…$`。

- [x] PRD 1.168 收紧单表引用，格式化时去除标题加粗。

- [x] PRD 1.167 修复复用 SVG 标签的数学排版，统一 Mermaid 节点淡填充提示词。

- [x] 修复鼠标离开链接后按修饰键或停在嵌入留白时误开预览。

- [x] PRD 1.166 H7 正文与大纲改用全宽学术底线，普通引用改用 Callout 同源灰框配 3px 淡左缘，同步行号对齐与反色背景读取。

- [x] 修复长回答中图表和公式重排引起的阅读位置跳动。

- [x] PRD 1.165 阅读与学习对话只读 Vim、剪切转复制、重复定位聚焦文件。

- [x] PRD 1.164 学习对话提示词和记忆使用短别名链接。

- [x] 修复学习对话向上滚过 HTML 预览时的跳动。

- [x] PRD 1.163 学习对话按轮次组织大纲，定位消息内的具体标题。

- [x] PRD 1.162 保留工具间的公开进度，显示具体命令和目录。

- [x] PRD 1.161 新建保持侧栏、对话浮层，表格删除、显示行、单元格和渲染图导航，Windows 按键归属。

- [x] PRD 1.160 分屏摘抄原始 Markdown，网页保留结构，PDF 和 PPT 摘取文字层。

- [x] PRD 1.159 问答记录只读移动、翻页、选择和共享复制，输入框保持普通编辑。

- [x] PRD 1.158 快捷键与右键菜单共用场景操作，分屏摘抄保留前台位置。

- [x] PRD 1.157 链接上的鼠标、键盘和分屏绑定及中央后台标签。

- [x] PRD 1.156 本机开关、停止外部访问与 Mac 钥匙串授权。

- [x] PRD 1.155 侧栏页面标签拖回中央。

- [x] PRD 1.154 右键问 Agent，新对话固定选段并与来源页换位。

- [x] PRD 1.153 对话正文选区可在当前及新对话中预览、固定。

- [x] PRD 1.152 左侧切换对话，右侧跳转轮次，两组导航对齐消息区中线。

- [x] PRD 1.146、1.151 修复完整结束事件缺少空行时的误判，保留真实断流草稿。

- [x] PRD 1.151 提示词分工、项目技能策略、中断续写和历史重试。

- [x] PRD 1.150 流式编号与局部引用、保存去重和提示词。

- [x] PRD 1.149 回答分块复制、显式嵌入和隐式引用。

- [x] PRD 1.148 图内文字、TeX、宏刷新与 Mermaid 节点和连线实测布局。

- [x] PRD 1.147 浅色和深色页面基色设置、分层预览与动态应用。

- [x] PRD 1.146 闭合图表即时渲染、笔记页面色与长回答空闲超时。

- [x] PRD 1.145 生成时排版正文，逐条保存回复参数。 自动提取、整合、按需读取全局与项目记忆。工具说明等模板放入 Prompts，设置可查看各阶段最近请求。任务提示词统一在 Prompts/Tasks，创建技能按需注入。对话左上显示相对路径，右侧加号同目录新建。每页保存推理强度，设置可指定新对话默认值。

- [x] PRD 1.144 仅原生工具、出错继续回答和可折叠的过程记录。

- [x] PRD 1.143 对话导航点、标签换位和独立排序。

- [x] PRD 1.142 精简学习工具与接入视觉、联网和交互。

- [x] PRD 1.141 发送即清空、异常重试和缓存复用说明。

- [x] PRD 1.140 对话内联图形、保存源码、本机工作区与成品同步。
- [x] PRD 1.139 学习对话草稿、模型选择、权限和本机工具、项目提示词与记忆、额度和轮次导航。
- [x] PRD 1.138 按学习主题自动命名对话。

- [x] Agent Page UI/UX 全面重构（现代 MD3 双轨对话流、悬停置底操作栏、M3E 几何加载态、悬浮回到底部按钮、技能面板 MD3 开关与键盘导航、结构化账号与资料预览卡片、自定义质感下拉控件与 `sparkles` 统一图标、主页入口网格均衡）。
- [x] PRD 1.137 对话框粘贴图片与多模态历史。
- [x] PRD 1.136 按需使用 Vault 学习技能。

- [x] PRD 1.135 学习对话默认位置与可编辑的提示词。

- [x] PRD 1.134 共享 codex-plus 调度与独立学习请求。

- [x] PRD 1.133 整页上下文、自动压缩、切号连续和单标记消息。

- [x] PRD 1.132 Agent Page Mac 预览，桌面对话、独立账号、图钉和本地文档。
- [ ] 验证独立真实登录、订阅额度、工作区策略与续期，补齐跨平台验收。
- [ ] 笔记审阅与科学工具、移动端推理。

- [x] PRD 1.131 无选区时用紧邻光标左侧的括号执行成对命令。

- [x] PRD 1.130 混合行号显示当前源码行号和上下带符号的距离。

- [x] PRD 1.129 行号列放在标题控件左侧，带正负号的相对行号与 Vim 计数一致。

- [x] PRD 1.128 MCP 自动连接、启动恢复、本笔记优先与行号验收。

- [x] PRD 1.127 桌面 MCP 本机代理、控制面就绪判定与验收。

- [x] PRD 1.126 分屏组内切页、键盘焦点、中文输入和引用补全验证。

- [x] PRD 1.125 网页与正文原生输入上下文恢复、Vim 待执行请求失效、本地诊断和签名包验证。

- [x] 修复公式行首组字后撤销导致的窗口空白和非编辑按钮焦点下的原生历史误写，验证编辑器、分屏及保存。

### 审阅界面与文件操作收敛（PRD 1.124）

- [x] 复查审阅中不预设答案的两种选择。统一逐块、批量及文件级的决策层级，核对宽窄布局、浅深主题、触控目标与键盘焦点。
- [x] 查证审阅、Material 前端及设置的设计来源，纠正将样式实现列为产品要求的条目。

- [x] 磁盘、同步、MCP 正文审阅共用界面外壳，分别呈现恢复草稿与最终写入的动作，清理被替代入口及分支。关联同步冲突按组决定，独立冲突可分别处理。
- [x] 按会话和版本处理审阅、恢复草稿通知，校验隐藏标签、后台失败和成功清理。正文样式与键盘留白各自限定到所属编辑器。
- [x] 应用文字按用途统一字阶，验证正常应用入口的桌面/手机界面及与笔记正文的排版边界。
- [x] 文件树、目录页、书签与最近文件使用同一内部路径数组协议，移除旧单路径协议。
- [x] 保存连接后安全克隆，首次备份补齐缺失 `origin`，覆盖并发、新旧内容与真实本地 Git 远端。克隆的前后台维护分类共用，真实渲染器与普通写入的握手已验证。
- [x] 共享渲染器、完整应用窄屏/桌面及正式包回归。公开发布桌面 Latest 和 Android 预发布，回读 GitHub 资产及 Mac、OMEN、ROG 原位版本。
- [x] Redmi K70 和小米 Pad 6 Pro 恢复 ADB 后，使用已发布的 Android APK 原位更新至 0.2.14/code 147，并核对安装身份和启动前配置。
- [ ] Redmi K70 解锁后重试启动，回读 WebView 和 `healthz`。锁屏两次启动均停在原生失败页，小米 Pad 6 Pro 冷启动和健康检查已通过。
- [ ] Android 物理触控与日用 Vault 真实远端同步失败仍待实际场景验收。

### 前端 UI/UX 与 MD3 后续调整（2026-12-11）

- [x] 首轮前端 UI/UX、内部开发文案清理与 MD3 规范对齐（`93dac06`，含 0.2.13 窄屏磁盘/同步审阅失败状态视觉修复）。
- [x] **#1 统一中文主页命名**：将 `Homepage` 标签页标题与相关文案统一改为中文「主页」（同步更新分屏/标签测试）。
- [x] **#2 默认位置文件夹选择统一为同行「选择」按钮（方案 C）**：删除「文件与链接 → 默认位置」中单独的「选择已有文件夹」占位下拉行，改为在「新建文件夹路径」、「学习对话文件夹」与「附件文件夹路径」输入框旁统一放置「选择」按钮（调用仓库文件夹选择器，不占额外行，同步更新默认位置相关测试）。
- [x] **#3 危险操作二次确认**：为「内置浏览器脚本 → 卸载」与「调试 → 清空日志」补充统一 Modal 确认弹窗（同步更新对应测试）。
- [x] **#4 移除「从图片取色」功能**：删除外观设置页中「从图片取色」按钮、隐藏 file input 及相关图片取色入口/说明。
- [x] **#5 文档格式化子选项按主开关条件展示（方案 B）**：主规则开关关闭时自动隐藏其子选项行；打开主规则后，子选项作为同一分组卡片内的缩进行立即展开显示（保持扁平无嵌套卡片，同步更新格式化设置测试与设计说明）。
- [x] **#6 关于页显示应用版本号**：在「设置 → 关于」中展示当前应用版本号，恢复对应摘要说明。
- [x] **#7 润色上游 Linter 本地化词条**：清理 `web/src/lib/writing/linter/lang/locale/zh-cn.ts` 中残留的外部/技术词条（如 `Linter`、外部链接、生硬翻译）。
- [x] **#8 更换公式变量表「解除 boxed」图标**：为 `BoxedEquationsPanel` 的「解除 boxed」动作选择更贴合语义的非 `trash` 图标（采用 `eraser`）。

### 文件、审阅与设置可靠性（PRD 1.123）

- [x] F02/F03/F07 统一副本入口与排他命名。Callout改型只处理Markdown，按实际写入校验冲突，保留重复ID保护。隔离分支通过34单元及2浏览器回归。
- [x] F01/F04/F05/F06/F08/F13 逐块审阅定位、确切文档读取、迟到读取保护、恢复草稿持续跟进和最终提交重试。联合浏览器验证真实操作链路。
- [x] F09/F10/F11/F12 Git保留现有锁和用户文件冲突，拉取失败停止推送，写作设置按600ms保存并支持失败草稿。隔离分支通过15单元、3浏览器及类型回归。
- [x] 核心构建、三端类型、147组976全量单元、最终55个相关浏览器及设置说明追加后的9项影响复验。
- [x] 0.2.13/code146正式包。Mac固定签名、Windows会话1隔离专项和Android原生产签名及lintVital通过。两桌面新增专项各3项、文本专项各7项及完整WebViewer/生命周期通过。
- [x] 发布桌面Latest与Android预发布，完成Mac、OMEN、ROG原位更新并记录回执。K70无ADB，平板本轮未更新。
- [x] 窄屏磁盘审阅失败状态的视觉修整与复验（已在 `93dac06` 完成源码修复与 430px 截图复验，待随下一版本发版）。
- Git 连接两项遗留移入 PRD 1.124。

### 追加反馈（PRD 1.122）

- [x] 手机 Git 状态真实表达运行环境/启用/仓库/错误。
- [x] 标题与列表格式命令互斥，并保留正文、缩进和撤销。
- [x] 标签颜色重复点击解除分组，移除独立取消动作。
- [x] 实际指针复现并修复表格加入行/列按钮响应。
- [x] 独立脚本补齐纯布局层次图复制并交付。

### MD3复查修复（PRD 1.121）

- [x] 加载：所有普通等待改为无配字几何形变动画（含文档内占位、桌面/Android启动页），延迟出现与内容淡入。
- [x] 运动：Material 3曲线/时长令牌，弹窗、菜单、提示条、抽屉、命令面板与标签切换的进出场。
- [x] 组件：形状刻度、对话框28px与文字按钮、Outlined文本框、状态层/焦点框、提示条inverse-surface、开关统一。
- [x] 设置：即时生效与统一反馈、按钮层级、设置项搜索、分类重排、插件入口、跟随系统深浅色与渐进显示、手机转场。
- [x] 单元/浏览器/正式包验证，提交推送、发布与原位更新。

### 附件清理与脚本更新（PRD1.120，独立对话）

- [x] 附件清理交互播放器误判与明确执行状态，28专项/4浏览器和764源真实库只读扫描通过，未执行真实清理。
- [x] 用户脚本手动检查同权限自动安装，手动与自动检查时钟分离，44专项及实际Electron设置按钮与定时更新通过。
- [x] 同一0.2.11正式包/桌面latest七资产与Android144一APK公开，Mac/OMEN/ROG原位更新，Android设备离线未更新。

### 括号命令与退出可靠性（PRD 1.119）

- [x] Mac原端口同版本服务恢复、实际保存/切换；关闭取消后HTTP/脚本服务保持及重试退出正式包通过，新版Mac已原位更新并实际打开原卡住ChatGPT网页。
- [x] 四个成对括号命令、宽泛选区最左token及匹配项，普通/Vim正式包实际选区/按键/撤销通过。
- [x] 两平台正式包真实按键/选区、退出取消/重试和完整WebViewer/生命周期通过，提交推送、发布并更新三桌面。

### 编号搜索与内容缩放反馈（PRD 1.118）

- [x] 编号前缀搜索覆盖当前文档、指定文件和全库，包含已有/尚无ID公式。
- [x] 复现并修复HTML外层视口与可见卡片尺寸脱节，验证实际样本和拖动/撤销。
- [x] 最终Option/Alt括号命令按生产注册、普通与Vim真实选区及按键重新验收通过。
- [x] 935单元、最终13关联浏览器、两平台正式包专项及完整网页/生命周期通过，0.2.11发布和三桌面原位更新完成；Android设备离线另列。

### 文本与文件操作反馈（PRD 1.117）

- [x] 各种文本文件直接编辑与文件名语法高亮，HTML隔离预览/源码及悬停预览。
- [x] 实际样本图例size/字面色与无SVG纯控件复制修复；真实Chrome导出HTML断网滑块联动通过，外部脚本已发布。
- [x] 实际鼠标复现文件树拖入目录，统一命中、悬停展开、滚动与结束清理。
- [x] 原生/Git同步复用图标容器和几何动效，Git使用现有分支图标。
- [x] 单元/浏览器、两平台各7专项及完整WebViewer/生命周期通过，桌面0.2.10/latest七资产与Android143生产APK公开；Mac/OMEN/ROG/平板已更新且配置/工作区保持。
- [ ] K70已于0.2.12原位更新并health200；平板服务health超时及Android逐项触屏仍待验收。

### 开发笔记反馈（PRD 1.116）

- [x] HTML程序/引用格式化保护、实际字体、ID排布与真实44%SVG布局及窄宽重排，实际样本截图通过。
- [x] 删除公式转换及行内按钮，光标公式命令与可关闭的定界括号成对替换。
- [x] 表格加列实际边界；按追加要求删除表后续写按钮，格式化确保文末恰好一个空行。
- [x] 图片/HTML八方向全边缘缩放、默认等比/Shift自由及显式高度。
- [x] 对照Obsidian，补齐网页首个editable focusin焦点路径；无CDP原生中文3轮通过。
- [ ] 原偶发网页IME/实体Fn实际失效未复现，旧0.2.8也通过相同正常链路，不宣称根治。
- [x] 885单元、累计80浏览器/最终15专项、两平台各12实包与完整WebViewer/生命周期；0.2.9桌面latest七资产与Android签名非调试APK公开，五设备原位更新，配置/工作区保持，Mac/平板health通过，Windows保持关闭。
- [ ] K70当前进程healthz回读超时，触屏验收未完成。

### 平板底部同步动画尺寸（2026-12-05）

- [x] 修正组件内部容器与形状缩放；16组浏览器覆盖平板横竖屏/手机/桌面、深浅色与粗细指针，空闲/同步/错误状态及高度稳定通过。
- [x] 独立构建Android0.2.7/code140，平板经本次明确授权原位更新；原签名/非调试、8份配置/工作区与首装时间保持、启动health及真实竖屏同步截图通过。独立Android预发布交付。

### HTML与编辑交互可靠性（PRD 1.115）

- [x] HTML独立类型/编号/引用，复用嵌入属性调整宽度与并排，统一正文/标题字体及代码块/附件配色。
- [x] 转换按钮并入已有块工具，检查同类重复实现；表格工具与标题同行、加列在右侧。
- [x] 修复交互图表操作闪烁、粗体末尾回车，补删除当前笔记命令。
- [ ] 连续撤销白屏：目前重复撤销未复现，保留待确认。
- [x] 同一未关闭文档保留侧栏各面板折叠与滚动状态。
- [x] 公式已有按钮组提供行内/独立行切换（PRD1.116已由命令替代）；带eq身份的公式提示先处理引用。
- [x] 撰写并核验笔记库00管理下的Shale语法文档。
- [x] 880单元、97浏览器及后续专项、两平台各22实包和完整WebViewer/生命周期；源码推送、0.2.8桌面/Android公开，Mac/OMEN/ROG/K70原位更新与配置保持。本批不更新平板；K70锁屏/Dozing服务健康未通过。

### 公式、侧栏与HTML反馈（PRD 1.114）

- [x] 多行行内公式格式化/粘贴与无ID公式三个入口的编号搜索，补齐自主测试文档。
- [x] 变量表按无标题/H1折叠分组、右侧解除全部boxed与H7大纲竖线。
- [x] 渲染块/图片/代码快捷引用及透明线条按钮，现有整合油猴脚本同样调整。
- [x] 使用电化学动力学笔记原始程序验证HTML字体、前景、透明背景、高度与位置编辑生命周期。
- [x] 未引用附件清理仅新增HTML/HTM候选，保留全库复核、依赖保护与回收站。
- [x] 867单元/45浏览器、Mac与Windows各12正式包专项及完整WebViewer/生命周期通过，源码已推送、桌面latest与Android生产APK已发布；Mac/OMEN/ROG原位0.2.6，Mac整合脚本0.3.10。K70ADB离线未更新，平板按原要求保留0.2.1。

### 具体标签页高亮与标题选择（PRD 1.113）

- [x] 移除分屏外壳活动背景，只高亮实际聚焦的具体成员；保留分组布局、暂存恢复和拖动。
- [x] 核验上一批未发布源码的标题选区显隐，补齐H1–H7、引用、鼠标及Shift回归；9项在改动前已通过，不重复修改生产逻辑。
- [x] Web类型、61项浏览器、隔离生产构建、Mac固定签名包13项专项与完整后台WebViewer通过；源码与验收记录按本轮要求提交，不发布、不部署。
- 块ID按所属对象激活显隐仅提供方案，本批未修改。

### 侧栏复用分屏拖拽（PRD 1.112）

- [x] 0.2.4正式包复现边界抓取空隙、宽度偏移与失焦/漏松手状态残留；对照react-resizable-panels和VS Code的成熟实现。
- [x] 提取中央分屏分隔线的共享指针捕获生命周期，侧栏复用；修正边界抓取与边框宽度计算，保留吸附/分屏交换。
- [x] Mac/Windows最终正式包各24项侧栏/分屏专项及完整WebViewer/生命周期通过；0.2.5/latest七资产已公开，Mac/OMEN/ROG原位更新，配置/工作区/脚本逐字节保持，Android版本保持。

### 实时预览导航与块ID可见性研究（2026-12-04）

- [x] 真实按键复现公式/Mermaid整块跳过，以及块ID被Shift选中后消失；核对源码选区、DOM与复制处理差异。
- [x] 只读对照OMEN Obsidian1.15.0程序包；隔离页面验证相邻源码行导航候选，确认单补导航仍不足以解决选择显隐。
- [x] 实现生产导航与源码显隐，普通/Vim共用候选，编辑态块ID可见；源码、设计及专项回归一起提交。
- [x] 858单元、导航/Vim/普通语法专项、Mac固定签名实包8项与完整后台WebViewer通过；跨设备发布未执行。

### 标签拖动结束清理（PRD 1.110）

- [x] 复用既有真实鼠标诊断，在源节点卸载后仍完成结束清理，保留正文/分屏消费拖动来源。
- [x] 18项同Electron标签集成通过，覆盖真实拖动、源节点消失、丢失结束、新拖动保护、正常末尾放置、触摸长按排序；静止间距恢复2px并垂直对齐。
- [x] 统一公开发布0.2.4/code138；Mac/OMEN/ROG/K70原位更新并回读，平板跳过。最终Mac/Windows各14项专项及完整WebViewer通过。

### 操作提示、编辑器层级与变量表（PRD 1.109）

- [x] 修复暗色操作提示白底，限制 Vim 面板层级，恢复变量表既有动作符号；0.2.2实包复现编辑后模型身份误判并修复。
- [x] Mac0.2.3正式包11项反馈专项及完整后台WebViewer通过，实际提示、侧栏遮挡、普通/连续文档公式定位和引用复制已验证。
- [x] 随PRD1.110统一发布0.2.4并完成四设备回读；公开更新清单HTTP200且与构建字节相同。

### 页面色与主题色（PRD 1.108）
- [x] 按用户部署指令发布 0.2.2 / Android code136：Mac、OMEN、ROG、K70原位更新并回读，平板按用户要求跳过。

- [x] 定位页面/Callout背景同色回归，测量原版深浅灰阶的RGB、Y、L*及OKLab距离与方向。
- [x] 实现八种离线对照，分开主题/页面/Callout语义，复用现有图片反色函数并渲染深浅与窄屏。
- [x] 用户选定RGB每层深色+7、浅色−5；复用原版内容角色，公共交互沿用官方主题角色配对。
- [x] 实现正文与公共主题分离，Mac固定签名候选包核对正文/Callout/表格/公式/图表/嵌入及6主题组合；白色像素在正文/Callout/彩底/PDF准确映射，打印取消反色、三种文档模式与完整后台WebViewer通过。
- [x] 按用户“先提交”范围提交源码、研究预览和验收记录；首次提交时未发布；后续0.2.2正式部署和Windows实包补验见交付报告。

### 主页入口（PRD 1.107）

- [x] 删除欢迎文案并统一四个操作按钮，沿用现有入口行为。
- [x] 验证深浅色、宽窄屏布局与四个原生入口，随 0.2.1 发布。

### Material 前端与 Vim 联合发布（PRD 1.106）

- [x] 合入前端与 Claude Vim 分支，移植公共对话框和加载样式到现行宿主。
- [x] 851 单元、三端类型与生产构建、Mac/Windows 实包回归、Mac 系统按键与 Android 生产 APK 验证。
- [x] 桌面 latest 与 Android 公开预发布，五台设备原位更新。Mac 与两台 Android 服务健康，两台 Windows 保留原关闭状态。
- [ ] 开发浏览器渲染夹具可独立修复。最终版本和 0.1.133 基线在本机均未挂载，此批主要功能已用正式包覆盖。

### 表格、TeX 与多分屏组（PRD 1.105）

- [x] 表格右键、结构操作、矩形选择及控件边界。
- [x] TeX 下拉仅列命令，复查实际配置的 `@` 自动展开。
- [x] 多个独立分屏组及工作区恢复。
- [x] Mac 签名包专项、双 PDF、完整 WebViewer 和 848 项单元回归。
- [x] Mac/Windows 实包验收，桌面与 Android 发布，五台日用设备原位更新和回读。
- [x] 发布 ChatGPT 合并用户脚本 0.3.8，在 Chrome 和 Shale 验证单脚本复制混排 Markdown 与展示公式。
- [x] 已按用户批准更新 Mac 日用 Shale 合并脚本，停用旧 Copy Fix。

### 快速回插入仍完成切英文（PRD1.104）

- [x] 对照 Obsidian Vim IM Control/Select；131实包复现 Esc+i 仅执行 list、未调用 macism、仍为鼠须管。
- [x] 同 owner Insert 不取消英文请求，复用源列表降低延迟；保留其他 editor/失焦/访客取消。
- [x] 15单元/desktop类型，Mac实包真实 OS 中文“你好”/英文nihao与快速切换/完整Vim通过；Mac原位132签名/health/配置及工作区保持。
- [x] 完整前台WebViewer通过；首次后台地址栏展开焦点断言失败已保留证据。
- [x] 运行源码提交推送；v0.1.132 Mac ZIP预发布467440874/一资产uploaded核验；稳定latest130保持。
- [ ] 用户实体按键最终验收。

### 复用终端macism快速更新（PRD1.103）

- [x] 用户确认终端切换可用，要求停止扩展排查，直接复用并允许先更新自行验收。
- [x] macOS select改为终端现有macism，保留输入源枚举与前台保护；desktop类型通过，固定签名/identifier/certificate leaf/deep/strict与Mac131原位启动health通过，Vault/设置/工作区保留。
- [ ] 用户实际输入验收；后续补充发布与回归记录，不把源ID通过当修复完成。

### Vim 单向切英文（PRD 1.102）

- [x] 确认 Shale 内置服务在插入/失焦/设置/关闭时恢复旧输入法，终端配置与 Shale 相互独立。
- [x] 取消输入法快照和恢复，普通/可视/命令行单向切英文，插入/释放取消未执行请求；同步设置说明。
- [x] 845单元、12Vim浏览器、三端类型/生产构建及Mac/Windows正式Vim、完整WebViewer通过；保留实体CJK输入未代验边界。
- [x] 提交推送、桌面130/latest七资产发布；Mac/OMEN/ROG已原位130，设置/工作区和Windows原关闭状态保持，Mac签名/启动/health通过。Android无此原生自动化不发新包。

### 手写脚注编辑与正文括号（PRD 1.101）

- [x] 确认缺失定义无编辑入口、普通点击仍导航及正文未接入括号配对。
- [x] 修复原位点击/同ID补定义，接入正文和TeX共用括号配对。
- [x] 原始复现、共享历史/保存重开及TeX片段浏览器回归（100个不同用例）。
- [x] Mac/Windows正式包验收，桌面129/latest七资产和Android129签名非调试APK公开；Mac/OMEN/ROG/平板原位更新并保留设置/工作区。
- [ ] K70未连接仍128；连接后按adb install -r --user current更新129并回读。

### 图表源码保护与正文全选（PRD 1.100）

- [x] 读取报错笔记并确认粘贴排版改坏展开运算符与内嵌资源；检查快捷键原生通道。
- [x] 修复代码粘贴/格式化保护、正文全选及 Mac 图表选择器快捷键。
- [x] 842单元、40Chromium、Mac签名验证包正文/常用快捷键/实际粘贴执行通过。
- [x] Mac验证包完整图表及后台WebViewer通过；提交后交接脚注/括号对话。
- [ ] 由脚注/括号对话统一构建发布和设备原位更新；本批不单独发版。
- [x] 为损坏笔记提交恢复候选cf7be789-5764-47a1-8823-de86ad217f30；用户本地审阅待处理。

### Mac 网页输入法持续失效

- [x] 查回 0.1.120 边界，核查 Apple Community / Developer Forums 和 Chromium 对应反馈；记录 Chrome 也出现类似症状。
- [x] 隔离主进程 inputContext / 访客焦点诊断，独立窗口实际中文组合正对照，包含上游修复的 Chromium160 负对照；未替换日用安装。
- [~] 区分自动化构造状态与真实实体 Fn 故障，继续捕获实际失效和恢复时序；尚未定位确切根因。
- [ ] 完成可验证修复与真实网页中文组合验收后发版。报告 tests/reports/macos-web-ime-20261202.md。

### Windows 网页拖放回归

- [x] Windows 0.1.128正式包复现：固定25%落点命中左侧栏调整柄，末步才进入网页，未触发dragover。
- [x] 按两侧栏实际边界选可见网页左半区域，显式验证命中网页，保留指示器/替换笔记/清理状态断言。
- [x] 已安装128的Windows完整前台、Mac完整后台WebViewer通过；仅修改测试/文档，无新应用版本。
### TeX 补全撤销与候选列表（PRD 1.99）

- [x] 修复完整触发词撤销、重做和 Vim Insert 分组。
- [x] 当前 MathJax 命令/字符串片段下拉列表、键盘/鼠标确认及设置热切换。
- [ ] 单元、浏览器和正式包验收，构建发布与现有设备原位更新。

### 合并 Tab 原版行为并统一部署（PRD 1.98）

- [x] 合并 fix/revert-tab-behavior；保留 PDF MCP、Markdown 语法开关与表格后继续编辑。
- [x] 合并后840单元/类型/生产构建、Mac/Windows Tab实际按键和PDF MCP正式包复验。
- [x] 0.1.127多平台发布/原位更新；后续独立任务128包含本轮改动，五设备保留较新版本。
- [x] GPT Mac既有注册刷新，Read10/Write1及四个PDF工具回读。
- [ ] GPT Windows既有注册仍旧目录，刷新报错；Windows旧拖放坐标失败已定位并在128通过完整回归。

### MCP PDF 工具（PRD 1.97）

- [x] 共享契约、可见 PDF 路径校验、工作区 PDF.js 复用和原生 MCP 图片返回。
- [x] Mac 正式包 HTTP/stdio 指定页文本/渲染、元数据/目录、分页搜索及失败边界验收。
- [x] 构建、发布及设备原位更新；GPT Mac注册四个新工具回读。
- [ ] GPT Windows注册刷新失败，旧Read5/Write1目录保留，待后续定位。

### 交互图转 HTML 文件（PRD 1.96）

- [x] js-widget 注册导出提供器，宿主文件图标点击后获取当前状态、保存附件并原位替换显式引用。
- [x] 独立 Copy Fix 完整组件复制、正式包图表联动和导出文件重开验收（合成程序/隔离库）。
- [ ] 真实登录 ChatGPT 页面的私有源码提取及 Chrome 安装回读。
- [x] 构建与 Mac/OMEN/ROG/平板原位更新，配置/工作区保持。
- [x] 桌面 v0.1.125/latest 七资产与 Android 签名非调试 APK 已发布，标签/源码/资产核对通过。
- [ ] 平板锁屏健康超时；K70 无 ADB，待连接后更新。

### 展示公式压成单行（PRD 1.95）

- [x] 格式化、粘贴和手动保存使用同一单行规则，按用户给出的矩阵源与目标逐字符验收，覆盖引用/列表/块 ID 与敏感 TeX。
- [x] Mac/Windows 正式包通过，桌面与 Android 发布，Mac/OMEN/ROG/平板原位更新。
- [ ] 平板服务健康待设备前台回读；K70 无 ADB。

### Callout 与表格回归（PRD 1.94）

- [x] 修复换行标题对齐、验证宽内容内边距与表格源码按钮的点击目标，206 项 Chromium 与 840 项单元通过。
- [x] Mac/Windows 正式包编辑器和 WebViewer 验收，桌面及 Android 发布，Mac、OMEN、ROG 与小米平板 6 Pro 原位更新。
- [ ] 平板锁屏服务健康超时。K70 无 ADB，连接后更新。

### 从当前源码判定渲染（PRD 1.93）

- [x] 重新解析 Markdown 结构、公式范围及编辑器 TeX 上下文，验证逐字输入、删除、撤销以及实时预览和阅读一致。
- [x] 发布桌面及 Android。Mac、OMEN、ROG 和小米平板 6 Pro 已原位更新并回读版本和配置/工作区。
- [ ] 平板锁屏时服务健康超时。K70 无 ADB，连接后原位更新。

### TeX 微分、数学算符与过渡态（PRD 1.92）

- [x] 核对 TeX 和 STEM 现有用法，移植四条匹配定义并比较渲染几何。
- [x] 移植 chemmacros 正式的 `\transitionstatesymbol`，覆盖主题及数学样式。
- [ ] 将笔记中的 `\TS` 经审阅换成正式命令，确认已落盘后删除旧缩写。
- [x] Mac/Windows 正式包验证、桌面与 Android 发布、Mac/OMEN 四条等价旧宏迁移。
- [ ] 平板已原位安装，锁屏未通过服务健康检查。K70 ADB 恢复后原位安装。

### Bug.md 表格与内置网页反馈（PRD 1.91）

- [x] 实时预览表格后一键续写和末端 Enter。Chromium 验证分隔空行、表格 ID、CRLF Callout、后续标题及单元格按键。
- [x] 显式源码在光标离开时恢复渲染，Chromium 验证行内边界、块末换行及已有源码入口。
- [x] 新访客挂载期间的地址更新、失败重试与重定向通过 Mac/OMEN 正式包 WebViewer 回归。真实 ChatGPT 偶发触发条件未取证。
- [x] Mac 正式包新旧对照确认网页焦点阻止迟到的 Vim 英文切换。
- [ ] 实体 Fn 切换提示及网页实际中文组合输入待验收。脱离 DevTools 的合成系统按键能输入 ASCII，未成功组合。
- [x] 桌面/Android 0.1.120 发布，Mac/OMEN/ROG/小米平板 6 Pro 原位更新。平板锁屏时服务健康超时，K70 无 ADB。


### 闭合积分与斜省略号（PRD 1.90）

- [x] 随应用装载四个 TeX 字形，保留原生算符与数学样式。837 单元、37 项浏览器（含预览、阅读、打印）和生产构建通过。
- [x] Mac、Windows 正式包字形与配置热加载通过，桌面七资产与 Android 签名 APK 已发布。
- [x] Mac、OMEN、ROG 原位更新。Mac 与 OMEN 的 STEM 配置各移除三条旧宏，Mac 服务回读迁移后的导言区。
- [ ] K70 与平板无 ADB 连接，真机更新与公式验收待设备恢复连接。

### 桌面内核升级与网页身份（PRD 1.89）

- [x] Electron 33.4.11 → 45.5.0（Chromium 156）；访客 UA 去 `Shale/`、`Electron/` 标记；菜单编辑动作作用于聚焦访客；`console-message` 事件对象；原生测试剪贴板改用异步 API。
- [x] 真实已登录 ChatGPT「配位化学系统讲解」：`data-dil-response` 出现、30 张 SVG、0 个不可用提示，轨道卡切换 d𝓏² 后图形更新（Mac 0.1.118 日用安装）。
- [x] v0.1.118/latest 七资产发布；OMEN/ROG 静默原位更新到 0.1.118 并保持关闭状态。
- [ ] Windows 正式包 WebViewer/剪贴板原生回归（Session1 前台）未做；Android 不受影响（仍 117）。

### Tab 上下文缩进与 Markdown 语法开关（PRD 1.88）

- [x] ~~Tab/Shift+Tab 上下文规则~~：2026-12-01 用户要求回退（PRD1.98），恢复原版整行缩进，删除 markdownTab 与表格单元格跳格；语法开关保留。
- [x] `.shale/markdown.jsonc` 语法开关（首项缩进代码块）：markdown-core 共享解析配置、服务端加载/切换 Vault/监听更改与索引重建、搜索缓存按语法签名失效、设置界面与重新加载；5单元、1浏览器通过。设置页实际切换与重新加载未在正式包中验收。
- [x] 全量单元、类型检查、Web 生产构建通过；相关浏览器 103 项通过，6 项失败在未改动基线上同样失败。
- [x] 合并 main：main 未前进，快进合并后在主检出重建 core 并复跑新增单元。
- [ ] 正式包实际按键与设置页切换重载验收（随下次统一发版）。

### Bug.md 新增反馈（PRD 1.87）

- [x] 网页焦点快捷键：显式工作区绑定优先，配置刷新同步；17相关单元和Mac117正式dir包真实guest输入通过；保留网页默认编辑动作和 IME。
- [x] 网页原生右键菜单：选择复制、输入编辑及链接/图片操作归实际guest；实际右键事件与原生菜单项的OS剪贴板/撤销/重做通过，后台测试不弹出可见菜单。
- [x] 顶部新建「+」垂直偏移改前2.5px复现，修复共享上边距；14相关浏览器（含宽窄、分组/分屏及输入稳定基线）通过。
- [ ] 输入时页面持续下移：普通/Vim浏览器和正式包宽窄窗口（合成公式长笔记、真实配位化学笔记临时副本）未复现，不能标记已修复；继续寻找真实触发链路。
- [ ] ChatGPT 轨道图形组件：核对真实 Chrome/Shale 显示差异，不预设油猴为根因。
- [x] 独立Copy Fix3.4.13-local当前SVG源码复制：上游提交/Release/原Raw更新地址发布，23单元与Chrome/正式Shale隔离访客真实复制通过；实际Tampermonkey安装尚未回读。
- [x] 相关单元/浏览器、Mac/Windows正式包统一验收；桌面0.1.117/latest七资产与Android117预发布一APK已公开；Mac/OMEN/ROG/Pad已更新，数据/工作区保持。
- [ ] K70 ADB旧端口拒绝连接，仍116；重新可达后原位更新117。Pad117已装，但锁屏health超时，解锁后运行验收仍待补。

- [x] 0.1.115最终交付：窄表标题＋撤回误加的MD公式复制/选择UI＋中文真实ex字号修复。4字号/两视图实际绘制几何已通过，Mac/OMEN/ROG已安装；固定签名、healthz/工作区及Windows原生编辑器/独立脚本复制通过；桌面latest/Android预发布已公开，Android安装待连接。
- [x] 独立Renderer0.3.4：网页剪贴板拒绝回退＋仅展示公式创建按钮，262单元/20扩展/10油猴CI及原生guest通过，Mac原更新器抓取并保留GM/授权。

### 编号、引用与可编辑类型（PRD 1.85，用户已确认）

- [x] Callout 独立 `.shale/callouts.jsonc`（label/icon/color）、外部编辑入口、共享解析与热更新；16单元/11浏览器及前后端类型通过，深浅真实渲染图已提供。
- [x] 用户已批准 Callout“Proof 1-1 标题”排版；真正编号UI由引用方向接入，正式包/设备统一验收。
- [x] 实际 H1 章序/无 H1 为 0-x，公式/图片/表格/每种 Callout 分别计数；统一英文标签与 caption/alias 规则（不显示图片文件名，~ 取 ID 名称；表格 [|] 为空、[|~] 显示名称）。
- [x] 全库 `[[^`、指定文件 `[[xxx.md^`、本文档 `[[~^` 搜索；具体类型 ID 与全链路解析/索引/引用/嵌入。
- [x] 任意选中文字自动建立 range 引用，快捷键命令与右键菜单共用原会话事务。
- [x] 右侧 boxed 展示公式栏：全文/当前连续分组全部Markdown，跳转和显式/隐式引用；22相关单元、11浏览器及Web类型通过，Mac/Windows正式包通过。
- [x] 图片缩放源码/专项：默认等比、无显式fit时Shift非等比拉伸回写fill、超正文#full；尺寸/历史/重新打开与真实像素验证，正式包通过。
- [x] Callout稳定改型/显式保存/Undo/Redo自动同步ID及语法引用；共享Session批量内存提交、版本/冲突/碰撞检查、草稿和CAS；AnyBlock逗号多指令/标题及离线迁移dry-run/apply/restore。71单元、34不同浏览器和两端类型通过。
- [x] 总协调审阅后停写迁移Mac/OMEN/ROG实际Vault（29/27/27文件、0问题、保留原文及journal）；跨文件CAS/失败草稿专项通过，未宣称断电原子。
- [x] 批准的Callout排版、统一整合测试、Mac/Windows正式包验收、桌面/Android发布及Mac/OMEN/ROG原位更新。
- [x] K70/平板格式迁移（27/29文件、0问题）及原位0.1.116/code116安装，配置/工作区/首次安装时间保持。
- [ ] 两Android锁屏下health均超时，解锁后的服务/实际触控与完整运行仍待验收；生产APK已公开。

### 编辑器可靠性与学术写作（PRD 1.84）

- [x] 继续原始反馈：补齐删空文末Callout标题后隐式源码的Escape/blur退出；40相关浏览器与Mac/Windows正式包通过，0.1.116已原位更新五设备。
- [x] 总协调追加：\(…\)增量排除范围刷新、标题开头拖选复制/剪切保留#；43单元、13浏览器/Web类型通过，正式包通过。

- [x] callout：删除失效折叠状态、有自定义标题仍显示类型；按键、源码/渲染、历史和保存重开专项。
- [x] callout：类型定义独立可编辑且标题仍显示类型，PRD1.85源码/专项完成；排版图已获用户批准，不新增强制分类。
- [x] 编号与引用：自动编号、引用与 boxed 公式右栏按 PRD 1.85；不自动收录定义 callout。
- [x] 引用渲染与入口：类型/编号/标题、英文caption、三搜索范围、别名、任意文字range、共享来源动作和MCP；跨文档改型和迁移工具源码专项完成，三桌面真实数据迁移完成。
- [x] 编号核心模型：实际H1/0-x、独立类型计数、fig/实际Callout身份、表标题语法及英文标签纯函数；UI/迁移工具已在B/C补全，三桌面真实迁移完成。
- [x] 引用可靠性：内层结构身份选择、公式正文补全；40 单元/11 浏览器/Web 类型通过。
- [x] 公式与粘贴源码/专项：引用前缀、定界符独占一行、HTML TeX 恢复、选择反馈及复制按钮；42 单元、28 不同浏览器及 Web 类型通过，外部脚本源码/窄范围构建已推，Mac正式包/实际脚本已更新。
- [x] 脚注：对照 Obsidian 1.15.0 补齐原位插入/编辑、`[^` 复用/新建补全与失败输入保留；30 单元、19 浏览器交互及 web 类型通过，已随0.1.114桌面交付。
- [x] H7/大纲源码与专项：保留 H7 独立叶子及 H1–H6 格式化排除，修复按钮默认框、行内语法标题索引、同名精确定位和折叠导航；20 单元、27 不同浏览器及两端类型通过，已随0.1.114桌面交付。
- [x] 图片源码/专项：尺寸原子回写、触控/两种表格/连续来源保存重开及无显式fit时Shift像素拉伸fill已完成；45相关单元/23浏览器，fill跟进9属性core/12浏览器/Web类型通过；正式包/设备统一验收。
- [x] 六方向源码整合：813全量单元/151不同浏览器/三端类型、两端正式包通过；114/115及116跟进已交付五设备，Mac两个独立脚本经原更新器更新。移动服务/触控验收另列，不以安装代替。

各方向工作记录见 `docs/design/editor-reliability.md`；单项仅在实现和验证后完成勾选。

### 图片清理误判修复（PRD 1.83）

- [x] 隐藏 `.virtual-document.json` 作为引用源；SVG/HTML 不按 Markdown 解析；原生 query 围栏不阻塞。
- [x] 在途写入等待并重试；阻塞原因归并显示。
- [x] 真实 Vault 只读扫描 `canExecute=true`；发布 0.1.113 并安装五台设备。
- [ ] 平板/K70 亮屏后真机回读（同步、磁盘审阅、图片清理）。

### 保存永不拒绝与磁盘版本审阅（PRD 1.81）

- [x] 服务端 409 带原因（REVISION_CONFLICT/VAULT_BUSY/VAULT_CHANGED），读取缺失文件返回 404。
- [x] 会话只因 REVISION_CONFLICT 暂停保存；瞬时失败退避重试；conflict 经 reconcile 换基线或进入 diff 审阅。
- [x] 未保存内容写入应用数据草稿，被替换的磁盘版本备份；标签显示 ⚠；离开笔记不再被拦。
- [x] add 事件、前台刷新、Ctrl+S 格式化失败降级、同步写入中判定对 mtime 回跳加固。
- [ ] 平板/K70 真机验收（需发布新版本后安装）。

### 同步协议 v2（PRD 1.80）

- [x] file-sync-core 0.4.0：文件夹条目与仅大小写改名。
- [x] 同步服务 0.6.0：清单校验支持文件夹，只对存在的条目查大小写重复。
- [x] 客户端：文件夹同步、单项失败、精确大小写、自动分批、打开与手动同步时完整扫描。
- [x] 部署 ROG 服务 0.6.0，发布 0.1.110 并更新 Mac/OMEN/ROG/平板/K70。
- [ ] 平板/K70 解锁后回读 v2 同步状态（安装时设备加密锁屏，系统暂停后台联网）。

### 同步状态可见与空文件夹清理（PRD 1.79）

- [x] 远端删除/改名后清理接收端变空的父文件夹；写入中的单个文件推迟而不中止整轮。
- [x] 同步错误带文件路径，状态栏常驻显示并弹出提示；移动布局取消隐藏状态栏项。
- [x] 平板安装 0.1.108 后确认 4 个待收文件落盘、残留空文件夹清理与界面报错可见。

### 工作区文档行为统一（PRD 1.78）

- [x] 统一窗格、标签、内容许可、命令目标和打开/关闭/恢复。
- [x] 共用 Markdown 会话适配、分页交互以及大纲树。
- [x] 验证两栏、侧栏、连续章节、重复标签与桌面原生 WebViewer，发布 0.1.107。
- [x] 最后修复切回分屏时 Electron 网页首帧短暂全宽，Mac 和 Windows 正式包都验证原生访客尺寸。

### 标签切换与分屏恢复（PRD 1.77）

- [x] 保留普通笔记每个标签的编辑器状态，单页、分屏与重复标签的滚动及选区回归通过。
- [x] 一次提交暂存分屏的两个栏位，Mac/Windows 实包验证网页首次显示尺寸、访客状态和启动；0.1.105 已发布并更新 Mac、OMEN、ROG、平板。
- [x] K70 的 ADB 恢复后已从 0.1.104 原位更新至 0.1.107。

### 合并标签组布局（PRD 1.76）

- [x] 修复分屏标签组压缩后成员越界和新建「+」排位错误，左右/上下/暂存与320–1480px窄/宽窗口回归通过；54项标签/分屏浏览器通过，保留单颜色分组。
- [x] Mac后台/Windows交互桌面正式包WebViewer与生命周期、Android构建/lint/签名通过；v0.1.104/latest七资产和Android预发布已发布，五设备原位更新，数据/工作区与Android首装时间保留。

### 服务器数据生命周期（PRD 1.75）

- [x] 接入共享核心有限历史、并发安全 GC、独立恢复快照与管理 CLI；682 单元、14 服务和类型检查通过。
- [x] 备份恢复/轮换/旧客户端专项、独立服务0.5.1发布、ROG生产恢复及原身份/Range验证；按策略无到期blob，旧副本清理与限制见部署报告。

### query 搜索 callout 标记（PRD 1.74）

- [x] 复现并修复 `[!question]` 被 query 前置校验拒绝及全文搜索丢失标点的问题，覆盖完整原文、标签筛选和结果限额；680 单元、45 query 与13异步处理器浏览器通过。
- [x] Mac/Windows 正式包生产资源与 query 实时预览/阅读验证通过；v0.1.102/latest 与 android-v0.1.102 发布并原位更新五设备，Mac 实库返回42篇。

### 原生同步恢复与依赖隔离

- [x] 修复冲突选择覆盖入站日志、局部恢复与水位混用，按路径组响应脏窗口并保留首连歧义。
- [x] 接入公共核心 0.2.0 的快照/增量分页、断点续传与共享规划轨迹；旧 v1 服务回退和独立 Git 备份通过隔离测试。
- [x] 将已缓存和远端下载分开，有界并行传输，分批发布独立就绪组；覆盖短队列、缓存、依赖组与冲突保留。
- [ ] 真机同步验收按先前设备边界进行。

### 同步检查点恢复

- [x] 修复部分冲突审阅后检查点总版本低于文件基线的问题，验证旧检查点恢复和未应用文件继续同步。
- [ ] OMEN 现场恢复与验收，按用户要求暂停。

### 删除全部旧格式兼容 (PRD 1.71)

- [x] 删除插件时代导入、迁移字段、旧语法/别名、旧 UI 状态与身份迁移；STEM 图片/配置迁移；672 单元、123 浏览器通过（未构建）。
- [ ] 部署时删除 math.jsonc 的 migration 字段并确认 OMEN Vault 已同步。

### 删除虚拟文档旧格式兼容 (PRD 1.70)

- [x] 删除 version/分组id 兼容与运行时重复 id；单元与浏览器通过（未构建，等待后续更新一起发布）。
- [ ] OMEN Vault 旧格式配置迁移/同步。

### 连续文档 PPT 来源 (PRD 1.69)

- [x] 来源类型增加 PPT/PPTX，复用分页章节/大纲/缩略图/链接预览；默认 MD/PDF/PPT 自动分组；STEM 11 课件模板匹配 pdf|pptx?；673单元、混合浏览器与Mac原生PPT回归通过。

### 虚拟文档自动分组 (PRD 1.68)

- [x] 配置简化为 title+streams，分组 pattern/files 二选一，运行时自然排序计算自动分组；旧 version/id 兼容读取，聚合改名只改写手动列表。
- [x] 迁移个人 STEM Vault 27 个配置：课件转主线/补充资料/MD 自动分组，教材保持手动；672单元、Mac/Windows各9浏览器与连续文档原生通过，0.1.98发布并更新Mac/OMEN/ROG。
- [ ] K70/平板安装0.1.99（adb不可达）。

### Mac实体Control分组键 (PRD 1.67)

- [x] Mac PhysicalCtrl+Shift+Z/X、Windows空绑定，保留原Option窗格聚焦；移除动作默认键并支持Vim各模式。
- [x] 668单元、Mac19/Windows7浏览器、两端正式包访客及真实配置回读通过；0.1.97发布并更新五设备，Mac/OMEN健康和工作区保留，Android健康仍未通过。

### 分组页面进入前台 (PRD 1.66)

- [x] 复现 0.1.95 单页只改标签顺序；修正为按加入顺序直接显示前/后成员，连续循环，分屏保持当前栏与另一栏行为。
- [x] 单页/分屏/侧栏可见正文和网页访客按键/不重载实包回归通过；668单元、Mac52/Windows6浏览器、两端原生与Android生产包验证，0.1.96发布/五设备更新。Mac/OMEN健康通过，Android服务健康未通过，详见本轮报告。

### 标签颜色分组与复制 (PRD 1.65)

- [x] 独立标签身份、Command/Ctrl 多选、颜色菜单与左描线、固定加入顺序及循环交换、复制标签与工作区恢复；666单元、50浏览器及Mac原生生命周期通过。
- [x] Mac后台WebViewer、Windows4浏览器/5原生、Android生产构建/lint/签名通过；桌面latest七资产与Android0.1.95发布并更新全部五设备。Mac/OMEN/K70 healthz通过，ROG未选库保留，平板healthz仍超时；详见 `tests/reports/tab-groups-20261125.md`。

### Claude 触摸编辑合并与部署 (PRD 1.64)

- [x] 将 Claude 分支 1c0d17a / 23dd1ae 与 0.1.93 合入 main；保留 Shale 身份、公式粘贴清理、原生连续文档定位及 Vim 历史。
- [x] 合并后三端类型、658 单元和31相关浏览器通过。
- [x] Mac/Windows最终五组原生回归、Android生产构建/lint/签名与对齐检查通过。
- [x] 桌面/Android0.1.94发布并原位安装五台设备；Mac/OMEN/K70服务健康通过，ROG保留未选Vault，平板healthz超时与真实触摸验收仍待完成。报告 `tests/reports/mainline-deployment-20261125.md`。

### 网页生命周期与文档阅读 (PRD 1.63)

- [x] 网页交换/移动固定宿主实现；连续文档链接预览与访达定位；默认 PDF 反色及开关记忆；Vim 独立编辑撤销分组。654 单元、51 浏览器、类型及生产构建通过。
- [x] Mac/Windows 最终正式包 lifecycle/完整 WebViewer/PDF 与 PPT/连续文档/剪贴板均通过；桌面0.1.93七资产正式发布/latest，日用及Android未更新。

### 公式 tag、行号与含公式标题 (PRD 1.62)

- [x] 增加默认开启的格式化/粘贴公式 tag 清理与可持久化的两种行号；修复含行内公式正文的标题转换。647 单元与 27 个相关浏览器用例覆盖。
- [x] Mac/Windows 正式包专项、完整 WebViewer 与剪贴板回归通过；桌面 v0.1.92 七资产正式发布/latest，标签指向已验收运行源码82e971a。日用安装与 Android 本轮未更新。

### 网页与地址栏剪贴板 (PRD 1.61)

- [x] 修复网页、地址栏与普通输入的原生编辑快捷键；642 单元、21 浏览器、Mac/Windows 剪贴板/原生快捷键/完整 WebViewer 实包，以及桌面操作通道实际 Command+V 均通过，保留 Vim 与自定义绑定。
- [x] 隔离测试跳过真实钥匙串迁移，密钥一致时保留 ACL；v0.1.91 七资产正式发布/latest，Mac 原位更新与工作区/healthz 通过，旧本地构建及临时隔离源码清理。Windows 日用与 Android 未更新。

### 默认新建文件夹 (PRD 1.60)

- [x] 已有文件夹选择/手输相对路径和设置回读修复通过类型、641 单元、2 浏览器及 Mac/Windows 最终实包检查；桌面/Android 0.1.90 发布并更新全部五台可达设备。Mac/OMEN/K70 healthz 通过，ROG 未选库保留，平板已安装启动但 healthz 仍超时。报告 `tests/reports/default-new-folder-20261124.md`。

### 恢复原生光标与选区 (PRD 1.59)

- [x] 移除全局 drawSelection，恢复原生光标/主题文字选区；641 单元、8 Vim 浏览器、Mac 颜色/WebViewer 与 Windows 完整 Vim/输入法实包通过。桌面/Android 0.1.89 已发布并安装 Mac/OMEN/ROG/K70/平板。
- [ ] 平板已安装并启动但 healthz 连接超时，后续补服务/前台界面验收；Mac 本轮完整输入法往返受前台保护阻止。报告 `tests/reports/native-selection-restoration-20261124.md`。

### 侧栏笔记与网页交互 (PRD 1.58)

- [x] 侧栏笔记移除多余顶部栏；网页焦点下 Shale 快捷键转发；笔记拖到网页正文触发替换（Mac 实包回归通过）。

### Shale 完整身份迁移 (PRD 1.57)

- [x] 仓库、包名/原生身份、Vault 配置与旧数据迁移；保留第三方兼容 ID 与来源。
- [x] 单元、生产构建、Mac/Windows 实包及 Android 构建验证，桌面/Android 0.1.87 和同步服务 0.3.0 已发布。
- [x] Mac/OMEN/ROG 与两台 Android 的根目录、应用数据、MCP 和同步启动入口已迁移；Mac 实同步通过，OMEN/Android healthz200。
- [ ] 用户明确延后的 Android 完整同步/界面验收、OMEN 5 项配置冲突审阅，以及云端 MCP 网关429后的连接复验。旧 Android 包保留待新包验收后再确认清理。

### Vim 光标颜色 (PRD 1.56)

- [x] 默认沿用普通编辑器光标颜色；浅色/深色主题分别自定义并恢复默认，热更新保持 Vim/输入法状态；三端类型、640 单元和 7 项 Vim 浏览器回归通过。
- [x] 桌面 0.1.86 Mac/Windows 实包颜色设置与输入法验收通过，Mac 完整 WebViewer 通过；7 资产正式发布并核对大小/latest，本机 Mac 原位升级与签名/启动/healthz 通过。Windows 日用未升级。

### 原生 Vim 与内置输入法联动 (PRD 1.55)

- [x] 原生 Vim、共享撤销/保存、片段模式门控及设置；内置 macOS/Windows 输入法助手与有序状态恢复。
- [x] 640 单元、14 浏览器、Mac/Windows 实包源与模式恢复及系统事件中文输入通过，Mac 网页浏览完整回归通过；两端桌面 0.1.85 已构建。
- [x] 发布桌面 0.1.85 七资产；日用安装未修改。

### 原生菜单快捷键归设置管理 (PRD 1.54)

- [x] 原生菜单零隐藏默认键、23 个动作进入设置且默认未分配；释放 Command+R/M/Q，按授权调整 STEM 的移动文件和 Mac 设置键。0.1.84 七资产已发布；Mac 原生/既有快捷键与完整 WebViewer 实包通过并原位升级；Windows 隔离构建和版本通过。

### 同文件跨平台快捷键 (PRD 1.53)

- [x] 统一 Vault 快捷键文件、Ctrl → Command 与实体 Control 标识，设置页并排编辑 Windows / Mac；补齐 7 级正文内标题和 0–6 级转换；单元、浏览器与同步服务器往返验证通过。
- [x] 发布桌面 0.1.83（7 资产），固定证书 Mac 实包快捷键/完整 WebViewer 回归与 Windows x64 构建/版本验收通过；未替换日用安装。

### 用户脚本更新与卸载 (PRD 1.52)

- [x] 修复重定向下载，卸载直接清除数据，迁移清理历史残留；标签快速交换只作用于单页；真实 Electron 与 macOS 实包通过，v0.1.82 已发布并原位部署 Mac。

### LaTeX 括号着色 (PRD 1.49)

- [x] 按正确配对的嵌套深度循环六色，标记未配对和类型不匹配的括号。浏览器验证深浅主题、修正后的即时更新和实时预览的源码切换。

### 打字时忽略触控板点击 (PRD 1.48)

- [x] 设置 › 界面提供开关与忽略时长，键盘输入后的时长内忽略触控板/鼠标点击。单元、Chromium 光标/焦点与设置持久化回归通过；尚未进入发布包。

### 空括号对删除

- [x] 光标位于 `{}`、`()`、`[]` 中间时一次删除整对。光标在外侧或有选区时沿用普通删除。键盘回归覆盖实时预览、源码和撤销。

### 侧栏浏览器聚焦

- [x] 展开空白浏览器所在侧栏时保留地址栏自动聚焦与滑入过渡，工作区保持原位。macOS 普通窗口和原生全屏实包回归通过，桌面 v0.1.76 已发布并升级本机。

### Android 系统栏与同步恢复

- [x] 统一系统栏与应用主题，修复 Android 异常退出后的失效同步锁，并在平板验证重启后的冲突恢复。
- [ ] 选择小米平板 6 Pro 首轮连接的 19 项冲突版本。

### 主页标签原位替换 (PRD 1.47)

- [x] 修复并验证 Homepage 打开网页、文件、笔记或图谱时接替当前标签。本机升级到 0.1.75。

### 主页视图归属 (PRD 1.46)

- [x] 中央和侧栏就地打开网页、笔记及其他文件，使用各自标签。macOS 实包回归通过，桌面 v0.1.74 已发布并升级本机。

### 桌面内置网页浏览器 (PRD 1.45)

- [x] 恢复桌面首页、命令面板、侧边竖排网页标签、用户脚本导入与自动更新。macOS 实包验证通过，已发布 macOS arm64 与 Windows x64 的 v0.1.73。

## PowerPoint viewing (PRD 1.44)
- [x] Integrate local PPT/PPTX parsing through the shared PDF reader resource contract
- [x] Reuse toolbar, navigation, search, right outline/thumbnails and persisted dark command
- [x] Verify formats, cancellation, identity, native production rendering and PDF regressions
- [x] Build and publish the new native version

## Embed properties and reading controls (PRD 1.43)
- [x] Unify image source properties, numbered captions and implicit image references
- [x] Add image property context menus and Vault-owned custom property CSS
- [x] Apply background-aware dark filtering to images and native/continuous PDF pages
- [x] Repair asynchronous image paste/drop insertion and preserve source/history ownership
- [x] Add PDF Ctrl+wheel zoom and a default-off Markdown Ctrl+wheel font-size setting
- [x] Remove migrated Hider/image rules, preserve current UI and report remaining dependencies
- [x] Verify shared source, native renderer, PDF/virtual navigation and image regressions
- [x] Build and publish the new native version
- [x] Upgrade reachable Mac, OMEN and ROG to 0.1.70 with existing configuration preserved
- [x] Upgrade Redmi K70 to 0.1.70/code70 after wireless debugging reconnects, preserving identity and settings
- [x] Upgrade Xiaomi Pad 6 Pro after reconnection. Installed Android 0.1.73 on 2026-11-19.

## Isolated JavaScript charts and OpenAI controls (PRD 1.42)
- [x] Restore JavaScript highlighting and fenced backgrounds in widget source editing
- [x] Isolate note scripts from application DOM, native bridges, network and Vault writes
- [x] Preserve built-in read-only widgets through a capability-limited message channel
- [x] Bundle official OpenAI controls and theme-aware charts inside the isolated frame
- [x] Verify the supplied failing script, chart interactions, isolation and lifecycle regressions
- [x] Build and publish the new native version
- [x] Install 0.1.69 on reachable Mac, OMEN, ROG and Redmi K70, verify startup and existing configuration, skip the offline tablet

## Native host lifecycle (PRD 1.41)
- [x] Share native identity, desktop bridge types, exports/back dispatch and server-side plugin requests
- [x] Repair startup discovery, close/quit coordination, persistence and stale endpoint handling
- [x] Repair Android recovery, runtime extraction, UTF-8 paths, clipboard and export integration
- [x] Publish desktop v0.1.67 and Android android-v0.1.67, clean temporary build/deployment inputs, and install on Mac, OMEN, ROG and Redmi K70
- [ ] K70 Back/clipboard/export interaction remains unverified; user explicitly stopped further checks after deployment

## Daily builds without debugging (PRD 1.40)
- [x] Add a non-debuggable tablet release variant preserving the installed package/certificate
- [x] Build Android 0.1.66 and replace both installed Android deliveries in place
- [x] Verify application/BuildConfig/WebView debugging is off and desktop launch has no debugging arguments
- [x] Publish exact non-debuggable APKs and update delivery/acceptance documentation

## Device deployment and build retention (PRD 1.39)
- [x] Restrict future local/CI Mac packages to Apple Silicon arm64 and document cleanup boundaries
- [x] Build 0.1.65 desktop and Android deliveries from the current shared source
- [x] Upgrade Mac, OMEN, ROG, Xiaomi Pad 6 Pro and Redmi K70 in place, preserving identity and data
- [x] Verify installed identities/available startup, publish exact artifacts and remove obsolete local build outputs
- [ ] Finish Android foreground UI/index acceptance after unlock; ROG first-run Vault choice remains with the user

## Continuous document navigation and titles (PRD 1.38)
- [x] Keep chapter-start navigation stable when scrolling upward through asynchronous predecessor layouts
- [x] Reuse ordinary file title/H1/body presentation; edit boundary filenames and synchronize JSON source paths
- [x] Add the cover index to the outline and allow file/heading subtrees to collapse
- [x] Adapt thumbnails to the collection and leave unsupported rendered blocks blank
- [x] Verify regressions and native real-material behavior
- [x] Build and publish Mac arm64/x64 0.1.64 release artifacts

## Android 0.1.63 delivery
- [x] Build the current shared renderer/server for Android with the tablet's existing package identity and signer
- [x] Verify the APK and update Xiaomi Pad 6 Pro in place
- [ ] Finish installed Android 0.1.65 startup/UI acceptance after devices are unlocked and kept foreground (supersedes the 0.1.63 check)
- [x] Keep large STEM indexing inside the Android heap; avoid full desktop-cache serialization

## Cross-platform shortcuts and known test failures (PRD 1.37)
- [x] Make Ctrl → Control and Alt → Option work in editor keyboard input on macOS
- [x] Resolve known rendering/navigation/embed/integration and case-only rename failures
- [x] Verify affected suites, typecheck and build; prepare Mac arm64/x64 0.1.62 release artifacts

## Section embed numbering (PRD 1.36)
- [x] Heading/range/Callout embeds report their formulas; host numbers them as instances, also while editing

## Formula instances and embed controls (PRD 1.35)
- [x] Formula embeds take host-position numbers sharing the formula counter
- [x] `[[^eq-ID]]` shows the nearest preceding explicit instance, else original (with note name across notes); alias wins
- [x] Embed controls in one top-right group: pencil, copy explicit/implicit of the original, open link, `</>`

## Embed controls (PRD 1.34)
- [x] Pencil icon (top-left) enters embed content editing; leaving focus or Escape exits, no done button
- [x] `</>` beside the open-link button reveals the `![[…]]` source

## Virtual document editing and status controls (PRD 1.33)
- [x] Remove extra toolbar; status-bar group/config menu and JSON syntax highlighting
- [x] Independent inline chapter sessions, autosave/undo and bounded unedited models
- [x] Native file-manager context menus and MD/PDF display labels
- [x] Regression, packaged acceptance and local deployment
- [x] Publish Mac arm64/x64 release assets

## Virtual documents (PRD 1.32)
- [x] Hidden folder manifest, safe configuration writer and file-tree/picker projection
- [x] Continuous bounded Markdown/PDF reading, generated contents and combined outline
- [x] Independent source editing, cancellation, real-material fixtures and regression checks
- [x] Native release packages and STEM folder configuration; no physical chapter merge

## Source reveal colour and TeX delimiters (PRD 1.31)
- [x] 光标展开的可渲染语法(强调、链接、脚注、HTML、列表/任务、转义、callout 标记、公式定界符)统一 `cm-formatting` 灰色
- [x] Callout 标题展开源码时去掉类型色、粗体、竖线与折叠箭头
- [x] markdown-core 公式模型识别 `\( \)` / `\[ \]`(`delimiter`、`openFrom`),LaTeX Suite 定界符位置改用 `openFrom`
- [x] 格式化规则 `convert-tex-math-delimiters`(默认开启)转为 `$`/`$$`

## MCP instruction notes (PRD 1.30)
- [x] 设置 › MCP 从仓库选择说明笔记,存 `.shale/mcp.jsonc`(revision 冲突拒绝,外部修改实时刷新)
- [x] 服务器说明列出链接;`shale_get_context` 附全文(`standing_instructions`);提议修改说明要求遵守
- [ ] 用真实 MCP 客户端确认说明进入系统提示词、AI 遵守规范

## Custom callouts (PRD 1.29)
- [x] 原生 Callout 通过隐藏探针读取 `.callout[data-callout]` 的 `--callout-color`/`--callout-icon`,主题与样式表变化时重绘
- [x] 图标支持 Lucide 名称(含旧别名,完整图标库懒加载)和内联 SVG;固定版本的 proof/think/tactic 图标按名称保留
- [x] 内置新增 `definition`、`premise`、`conclusion`(纯 CSS 声明)
- [x] 用户审定三种新类型的最终图标与颜色(definition book-open 靛蓝、premise layers 琥珀、conclusion circle-arrow-right 青蓝)

## MCP content reference targets (PRD 1.28)
- [x] `shale_find_targets`:按 ID/标签/公式 TeX/路径查全库类型身份，可按类型过滤;`id` 模式检查占用
- [x] 提议修改校验新增类型 ID(重复、挂不到结构、已被其他笔记使用则拒绝),新增未解析引用返回 warnings
- [x] MCP 说明鼓励语义 ID,先查后引，已有公式引用而不复制
- [ ] 格式化全文的 MCP 工具(格式化器在渲染器侧，需另行接通;结果走审阅)

## Block reference buttons (PRD 1.27)
- [x] markdown-core 内容身份新增 `table-`、`html-`(块后空一行的独立 ID 行),种类列表只保留一处
- [x] 复制引用改为按源码范围的单一实现,命令面板与角落按钮共用
- [x] 公式、表格、代码块/Mermaid/HTML 预览、Callout、HTML 块悬停显示 剪贴板/link/`</>` 按钮组
- [x] 续接会话核验当前源码：类型检查、14 个定向浏览器回归通过；默认全量单元 513/514，Git 备份套件以 30s 超时单独运行 5/5。见 tests/reports/block-reference-buttons-20261102.md。
- [x] Windows 0.1.53 已构建并发布到 GitHub Release；包内 bundle 静态检查、隔离生产入口回归通过。用户要求后已原位安装到 OMEN，EXE 0.1.53、配置保留，重新启动 health 200（约 3.5s）；按钮的桌面手动交互仍待验收。

## UX principles (PRD 1.26)
- [x] 标签面板去掉铅笔批量入口;多选开关 + Ctrl/Shift 点选,顶部操作栏合并/删除,右键所选批量菜单
- [x] 核心 `merge` 标签操作(服务端预览/应用、别名、YAML 去重),对话框只选目标并自动预览
- [x] 标签行内重命名(右键/双击/F2),已知对象的对话框隐藏操作选择与来源输入
- [x] 文件树多选显示同一共享选择操作栏(移动/标签/删除),修正"项s"文案
- [x] MCP 侧栏:添加上下文移到"上下文"标题旁,连接分区按状态收起/展开,待审阅徽标打开侧栏列表

## Split tab group (PRD 1.18)
- [x] 分屏时标签栏显示两栏的分屏组，点击聚焦对应栏
- [x] (PRD 1.19) 分屏组是一个整体标签：组外标签单独显示并暂存该组，点组员恢复整组分屏
- [x] (PRD 1.21) 分屏时 + / 新建标签页单独显示新 Homepage 并暂存分屏组
- [x] (PRD 1.22) 标签拖到分屏组的栏或组内标签上：与被替换页交换位置，组员互拖交换两栏
- [x] 两栏平等：副栏页面进入标签列表，关闭任一栏后另一栏铺满并保留模式
- [x] 向右/向下分屏保留当前页，新侧打开 Homepage，被打开的文件替换
- [x] 标签拖到某一栏替换内容，未分屏时拖到右/下半边建立分屏
- [x] (PRD 1.51) 标签栏拖动：快速松手交换、停留 0.45s 让位插入（空位虚影），分屏组整体参与；触控长按提起后拖动
- [x] (PRD 1.51) 分屏 1px 分隔线：拖动调整比例、双击交换两页；侧栏宽度吸附到分隔线并跟随
- [x] (PRD 1.51) 隐藏滚动条，删除侧栏阴影与半透明

## Picker ranking parity (PRD 1.20)

- [x] Name matching/ranking ported from lazyloong/obsidian-fuzzy-chinese (`matchAboveStart` DP + `getScore`); body search unchanged.

## Simplify and picker performance (PRD 1.17)

- [x] Remove Canvas board view, creation entries and command; keep existing .canvas files as text and in attachment-reference scans.
- [x] Remove traditional Chinese reading table and `search.chinese.traditional`; bump SEARCH_VERSION so indexes rebuild.
- [x] Quick switcher: compiled pinyin matcher + letter-mask prefilter, prefix narrowing cache, deferred palette ranking.

## PRD alignment (PRD 1.16)

- [x] Rewrite PRD §1/§2/§4–§8 and FR-3/4/5/6/8/9/10/13 to the native/local scope; add FR-14/15/16 for delivered fork features.

## Native applications only (PRD 1.15)

- [x] Remove browser deployment, URL routing/actions, embedded webpage browsing,
  userscripts and their obsolete IPC/lifecycle/workspace paths.
- [x] Keep desktop/Android renderer and local runtime, independent sync and MCP.
- [~] Isolated types/unit/renderer/build/packaged-startup validation done; installers, Android and exact release pending.
- [ ] Pre-existing failure: pdf-toolbar.spec.ts:228 narrow-touch toggle (fails on 0719551 too).
- Historical browser/share/Docker requirements below are retired, not future work.

## Native workflows (PRD 1.14)

- [x] Managed desktop userscripts: source/file/URL imports, approvals, GM storage/APIs, guest lifecycle and optional automatic updates.
- [x] Per-Vault JSONC menus: includes, conditions, stable IDs, hide/rename/order/groups/submenus and existing-command actions.
- [x] Unused-image-only command with no dialog or exclusions, conservative reference revalidation and existing Vault trash/restore workflow.
- [x] Existing HTTP/Git/file-update drains and authenticated WS maintenance inspection/freeze; dirty/conflict/Canvas/unknown clients fail closed.
- [x] Native tag tree/search/rename/merge/batches/drag/Tag Pages/hover with source patches and shared document history.
- [x] Per-Vault native settings, one-time tag preference import and selective legacy plugin/module takeover.
- [x] Current core/search/web/server/desktop types, isolated production and standalone bundle/syntax checks.
- [ ] Execute prepared regressions; user browser/script/navigation/menu/tag/cleanup/migration/performance acceptance.
- [ ] New desktop portable deliverable (not requested).

## Native writing (PRD 1.13)

- [x] 公式片段可从空 TeX 定界符内补全，保留美元公式；标题只识别井号写法 (PRD 1.50)。
- [x] Joint native LaTeX Suite 1.14.0 / Linter 1.31.2 migration with original licenses.
- [x] Shared formula regions, formula-local TeX trees, table/YAML reuse and source patches.
- [x] Native snippet/input/presentation extensions and one session history/save owner.
- [x] One LaTeX template compiler; one-time legacy replacement conversion and syntax marker.
- [x] Per-Vault settings import, native rule/options/commands UI and duplicate plugin suppression.
- [x] Manual-save/paste/configured navigation formatting; background autosave remains persistence only.
- [x] Core/web/server/desktop types and isolated production web/standalone server checks.
- [ ] Run prepared regressions and accept actual input/IME/UI/migration/performance (user-deferred).
- [ ] New desktop portable deliverable (not requested in this task).

## Native Chinese search (PRD 1.12)

- [x] Shared spelling/initial/mixed/polyphonic matching and source-coordinate ranges.
- [x] Unified VaultCatalog and build/update ownership; one MiniSearch and scoped path index.
- [x] Native default pickers, command shortcuts/history, heading/template actions and link/tag completion.
- [x] Explicit full-text pinyin mode; literal unlinked mentions and agent defaults preserved.
- [x] Supported legacy preferences imported without rewriting original Shale configuration.
- [x] Types, isolated production web/server bundles and static standalone dependency guard.
- [ ] Runtime/UI/IME, fixture execution, live-vault and performance acceptance (deferred).
- [ ] New desktop portable deliverable (not requested in this task).

## Compact workspace chrome (PRD 1.11)

- [x] One shared tab/sidebar-toggle row aligned with the native 32px caption overlay.
- [x] Remove visible File/Edit labels, duplicate note header and formatting toolbar.
- [x] Preserve native actions through F10 and file actions through tab context menus.
- [x] Bottom-right reading/source/live menu; ribbon/left sidebar visibility linked.
- [x] Isolated current-core/web/desktop types and production web/main/preload bundles.
- [x] Windows x64 portable 0.1.5 packaged; future Windows defaults are portable-only.
- [ ] User titlebar/drag/menu/sidebar/mobile acceptance; runtime runs remain deferred.

Current layout supersedes the historical menu/toolbar layout below. See
[desktop/workspace chrome](docs/design/desktop-window.md).

## Editing performance (PRD 1.10)

- [x] Index-driven backlinks/unlinked mentions with cancellation and generation caching.
- [x] Dependency-aware decorations and document-version semantic caches.
- [x] Plugin metadata revision/session caches, line-position lookup and incremental link dependencies.
- [x] Reusable exact/suffix target indexes and incoming backlink sets.
- [x] Sparse source offsets, single-pass raw patches, shared analysis and Lezer fragment reuse.
- [x] Unified per-path updates, one parse for search/links, stat patches and stable file contexts.
- [ ] User input/IME/plugin/large-vault/performance acceptance; browser and Electron runs remain deferred.

Implementation and static verification boundary: [performance design](docs/design/performance.md).

## Rendering unification (PRD 1.8)

- [x] T00-T04: isolated acceptance tools, lossless source/session/history, pure multi-instance view and shared readonly split.
- [x] T05-T09: shared semantics/HTML policy/styles, br/simple HTML, inline/list and nested block presentation, YAML range patches.
- [x] T10-T12: cell-local table drafts/range operations, readonly subscribed embeds, shared Canvas cards and source-preserving JSON changes.
- [x] T13-T14: full output host, scoped share client/API with SSR fallback, remove unused client pipeline/dependencies.
- [ ] Manual acceptance on native IME/touch devices and operating-system PDF print dialog.

Detailed implementation, checks and limitations: [rendering design](docs/design/rendering-unification.md).
2026-10-18: migrated all client rendering callers; source and browser regression
coverage includes mixed newline/quote preservation, readonly/focus isolation,
full-fixture pixels, table/YAML/Canvas edits, embed drafts/cycles, full print and
scoped share output. Packaged acceptance uses an independent disposable server.
The user's existing app remains running on its previous assets.

## Fork direction — personal customization

Project direction: [PRD §1.4](PRD.md#14-本-fork-的目标与优先级) and
[design rationale](docs/design/product-direction.md).

- [x] Record the owner's goal: rebuild an Shale-like app that can be customized beyond plugin limitations.
- [x] Document obsidian-typings as an internal-API reference and distinguish declarations from runtime behavior.
- [x] Inventory current Manage/STEM plugin versions as the first compatibility targets; see plugin-compatibility.md.
- [x] Map the current plugins to the host APIs, desktop-only capabilities and remaining private-API boundaries.
- [x] Implement command/settings/vault/metadata/workspace/CM6/Markdown/lifecycle adapters and optional native desktop modules.
- [ ] Owner's unified interactive acceptance of the final snapshot, especially LaTeX Suite input and complex custom modules.

The historical Phase 8 checkboxes record only the initial infrastructure. The new
host replaces its empty methods with application services; see
[plugin compatibility](docs/design/plugin-compatibility.md) for the original plugin
versions, earlier isolated behavior checks and the final static-only verification
boundary requested by the owner. Loaded plugins are not a claim of complete parity.

---

## Phase 0 — Foundation & scaffolding
- [x] M0.1 Khởi tạo monorepo (root `package.json` + workspaces)
- [x] M0.2 Server scaffold: Express + TS, `tsconfig`, dev script (tsx), build (tsc)
- [x] M0.3 Web scaffold: Vite + React + TS
- [x] M0.4 Cấu trúc thư mục theo PRD §2.2
- [x] M0.5 `.gitignore`, `.env.example` (ESLint/Prettier: để sau, không chặn build)

## Phase 1 — Settings store (JSON db) — FR-5
- [x] M1.1 Module `settings` đọc/ghi `data/settings.json` (atomic write + backup)
- [x] M1.2 Schema validate bằng zod, default settings, migration `version`
- [x] M1.3 Route `GET/PUT /api/settings`

## Phase 2 — Auth gate — FR-3
- [x] M2.1 Hash password (scrypt), JWT secret tự sinh
- [x] M2.2 `POST /auth/setup`, `/auth/login`, `/auth/logout`, `GET /auth/me`
- [x] M2.3 Middleware auth guard (httpOnly cookie), bảo vệ route
- [x] M2.4 First-run setup flow (UI + env seed `SHALE_PASSWORD`)
- [x] M2.5 Pass mặc định 123456 + đổi mật khẩu (Settings→Account) + override khôi phục (`auth.passwordHash`/`SHALE_PASSWORD`); migration pass cũ → `userPasswordHash`

## Phase 3 — Vault filesystem — FR-1
- [x] M3.1 Service vault: list tree, read, write, create, rename/move, delete→trash
- [x] M3.2 Path traversal guard + allowedRoots
- [x] M3.3 Upload attachments (binary), serve binary với mime
- [x] M3.4 Folder browser an toàn để chọn vault path
- [x] M3.5 Filesystem watcher (chokidar) → events qua WebSocket
- [x] M3.6 Trash UI + chế độ xoá (FR-1): `vault.deleteMode` (trash/permanent) + Settings selector;
      service `listTrash/restoreFromTrash/deleteFromTrash/emptyTrash/remove`; routes `/api/files/trash*`;
      modal TrashView (Restore / xoá vĩnh viễn / Empty trash) mở từ header Files + command palette

## Phase 4 — QMD Search engine — FR-7
- [x] M4.1 Module QMD trên MiniSearch: index content/title/headings/tags/path/frontmatter
- [x] M4.2 Build index lúc khởi động + persist `data/qmd-index.json`
- [x] M4.3 Incremental update qua watcher + sau mỗi write
- [x] M4.4 Query: full-text, prefix, fuzzy, fielded (`tag:`,`path:`,`title:`)
- [x] M4.5 Route `GET /api/search`

## Phase 5 — Links graph — FR-2
- [x] M5.1 Parser wikilinks/embeds/tags → link index
- [x] M5.2 Backlinks `GET /api/backlinks`
- [x] M5.3 Graph data endpoint `GET /api/graph`

## Phase 6 — GitHub sync — FR-4
- [x] M6.1 Service git (simple-git): init/clone, status, pull, commit, push
- [x] M6.2 Git LFS: detect, `.gitattributes`, track patterns (verified lfsAvailable)
- [x] M6.3 Auth bằng PAT nhúng remote URL
- [x] M6.4 Auto-sync interval (service autosync)
- [x] M6.5 Conflict detection cơ bản + báo người dùng
- [x] M6.6 Routes `/api/git/{status,init,clone,pull,commit,push,sync}`

## Phase 7 — API Gate (Agent) — FR-6
- [x] M7.1 API key model: tạo/list/revoke, hash lưu trong settings, scopes
- [x] M7.2 Middleware apikey guard + scope check + rate limit + audit log
- [x] M7.3 `/api/v1`: notes list/read/write/append/delete, search, backlinks, tags
- [x] M7.4 Route quản lý key `GET/POST/DELETE /api/keys`
- [x] M7.5 Tài liệu agent API (`docs/AGENT_API.md`)

## Phase 8 — Community plugins — FR-8
- [x] M8.1 Đọc `.shale/plugins/*` (manifest + main.js)
- [x] M8.2 Shale API shim (App, Vault, Workspace, Plugin, Notice, Setting…)
- [x] M8.3 Plugin loader (eval main.js) + enable/disable
- [x] M8.4 Browse + install từ community (GitHub releases)

## Phase 9 — Web frontend — FR-2
- [x] M9.1 API client + auth flow + app shell (ribbon/sidebar/tabs/statusbar)
- [x] M9.2 File tree (context menu CRUD, new note/folder)
- [x] M9.3 CodeMirror 6 editor (markdown, keymap, autosave)
- [x] M9.4 Reading view (remark/rehype, wikilinks, embeds, callouts, tasks, properties)
- [x] M9.5 Search panel + command palette
- [x] M9.6 Backlinks/outline/tags panels
- [x] M9.7 Graph view (mở trong tab + panel Filters kiểu Shale)
- [x] M9.8 Settings UI (vault/git/api keys/plugins/theme)
- [x] M9.9 Theme Shale-like (dark/light)
- [x] M9.10 Navigation back/forward (toolbar ←/→ trên mọi view, history stack)
- [x] M9.11 Search: filter/sort (match case, collapse, more context, sort) + sticky query box

## Phase 10 — Docker & docs — FR-9
- [x] M10.1 Multi-stage `Dockerfile` (web build → server runtime, git+git-lfs)
- [x] M10.2 `docker-compose.yml` (vault + data volumes, env secrets, healthcheck)
- [x] M10.3 `README.md` quickstart + `docs/AGENT_API.md`
- [x] M10.4 Deploy hardening cho self-host: compose `.env`-driven (`VAULT_HOST_PATH`,
  `HTTP_BIND/HTTP_PORT`, `SHALE_WATCH`) → không clobber khi redeploy; watcher tự
  fallback polling khi inotify `ENOSPC/EMFILE`; `start_period=90s`; README mục Deploy-to-VPS

## Phase 11 — QA & DoD
- [x] M11.1 Smoke test end-to-end (login → edit → search → backlinks → agent API CRUD)
- [x] M11.2 Seed vault mẫu để demo (`sample-vault/`)
- [x] M11.3 Kiểm tra Definition of Done (PRD §8) — verified qua curl + screenshot UI

## Phase 12 — Parity & UI fidelity (đợt 2)
- [x] M12.1 Live Preview WYSIWYG (CM6): ẩn dấu định dạng, scale heading, widget wikilink/checkbox/ảnh
- [x] M12.2 Frontmatter → Properties block trong cả Live preview (StateField) lẫn Reading
- [x] M12.3 Embeds/transclusion `![[note]]` + ảnh `![[img]]` trong Reading
- [x] M12.3b Embed audio/video `![[clip.mp4]]`/`![[song.mp3]]` → `<video>`/`<audio>` HTML5 (Live Preview `MediaWidget`, Reading `markdown.ts`, public share `renderhtml.ts`) + mở thẳng file media trong tree → player; binary serve qua HTTP Range (206) cho seek; MIME/extension gom về `services/mime.ts` & `lib/media.ts`
- [x] M12.4 Context menu chuột phải thật (new/rename/delete/open-to-side/bookmark)
- [x] M12.5 Kéo-thả di chuyển file trong tree + dán/drop ảnh → upload attachments + chèn embed
- [x] M12.6 Quick switcher (⌘O) + command palette commands + hotkeys (⌘P/⌘O/⌘N/⌘E/⌘⇧F/⌘\\/⌘S)
- [x] M12.7 Bookmarks + Recent panel; Daily note command; split pane (open to the right)
- [x] M12.8 Git auto-commit-on-save (debounced) + toggle trong Settings
- [x] M12.9 Code-split bundle (react/codemirror/markdown chunks)

## Phase 13 — Shale look & feel (theo phản hồi người dùng)
- [x] M13.1 Bộ icon Lucide flat (component `Icon`) thay toàn bộ emoji
- [x] M13.2 Theme mặc định = Light (đúng Shale), palette/spacing/borders bám Shale
- [x] M13.3 File tree chỉ chevron (markdown không icon), active highlight tinh tế
- [x] M13.4 Vault footer (tên vault + settings); status bar nhỏ góc phải
- [x] M13.5 Right sidebar "Linked mentions" + "Outline" giống ảnh tham chiếu
- [x] M13.6 Tab bar có toggle sidebar trái/phải + nút new tab

## Phase 14 — WYSIWYG editor & context menus (theo phản hồi người dùng)
- [x] M14.1 Live Preview render đúng kiểu Shale: heading sạch (ẩn `#`), bold→đậm,
      italic→nghiêng, `code`→nền mono, strikethrough, bullet→•, tag→pill
- [x] M14.2 Lộ raw syntax **theo từng token tại con trỏ** (không lộ cả đoạn) — soạn thảo mượt
- [x] M14.3 Sửa lỗi áp theme tối (oneDark) lên giao diện sáng → highlight theo theme
- [x] M14.4 Callout/blockquote render inline trong Live Preview
- [x] M14.5 Frontmatter → Properties widget (block) trong Live Preview
- [x] M14.6 Menu chuột phải editor: Format/Paragraph/Insert (submenu) + Cut/Copy/Paste/Select all + Search
- [x] M14.7 Menu chuột phải file tree mở rộng: Open/Open to right/Bookmark/Make a copy/Rename/Move/Copy path/Delete
- [x] M14.8 Menu chuột phải reading view: Copy/Search/Select all; ContextMenu hỗ trợ submenu + icon

### Còn lại / cải tiến tương lai (không chặn)
- [ ] Resolve conflict UI nâng cao cho git
- [ ] Lazy-load cây thư mục cực lớn; canvas/whiteboard
- [ ] ESLint/Prettier CI; live-preview render bảng/danh sách lồng sâu nhiều cấp
- [ ] Graph: port d3-force simulation sang web worker (như Shale app chạy worker + WASM)
      để UI không khựng lúc graph 5.9k node đang "nở" — physics/render đã parity, chỉ còn
      kiến trúc thread (xem sim.js trong shale.asar; web giữ nguyên tham số, chỉ chuyển chỗ chạy)

---

## Phase 15 — Persist & sync workspace state (theo yêu cầu người dùng)
- [x] M15.1 Lưu UI/workspace state **xuống file server** `data/uistate.json` (không dùng localStorage)
      — tab đang mở, note active, viewMode, folder mở, split, recent, bookmarks, layout panel
- [x] M15.2 Khôi phục state khi load (F5 không mất note; mở trình duyệt/thiết bị khác vẫn giữ)
- [x] M15.3 **Sync real-time** giữa các tab/thiết bị qua WebSocket: tab này đổi → broadcast →
      tab kia apply (bỏ echo theo `originId`, lưu nội dung đang sửa trước khi chuyển, re-hydrate)
- [x] M15.4 Click-to-edit heading 1 lần (posAtCoords precise=false); heading bỏ underline

## Phase 16 — Deep-link URL & Public share — FR-10 (theo yêu cầu người dùng)
- [x] M16.1 URL `/note/<path>` đồng bộ với note đang mở (pushState/popstate, mở deep-link sau login,
      Graph = `/graph`)
- [x] M16.2 Server: service `shares` (`data/shares.json`, atomic write) + routes `/api/shares`
      (list/create/toggle/delete, auth) + `/public/shares/:id{,/file}` (không auth, guard chỉ
      serve file note đó nhúng, không serve `.md`)
- [x] M16.3 Trang public `/share/<token>` readonly (render Reading view, không cần login)
- [x] M16.4 UI: context menu note "Copy public link"; Settings → tab "Sharing" quản lý tập trung
      (search, toggle enable/disable nhanh, copy link, xoá)
- [x] M16.5 Password tuỳ chọn cho từng share: đặt/xoá ở tab Sharing (scrypt hash, chỉ trả
      `hasPassword`); public 401 `{passwordRequired}` → form nhập password → unlock JWT cookie
      (httpOnly, scope `/public/shares/{id}`, 12h)
- [x] M16.6 SSR trang `/share/{id}`: server render HTML hoàn chỉnh (Google indexable) + SEO meta
      (title, description, canonical, Open Graph + og:image, Twitter card); locked → form password
      noindex; thay thế trang React /share (web bỏ PublicNote, dev proxy /share về server)
- [x] M16.7 Share dialog per-note + badge (theo phản hồi, PRD 0.7): menu "Share…" (file tree +
      menu ⋯ pane, thay "Copy public link") mở popup tạo link/copy URL/toggle bật-tắt/password/xoá;
      icon globe màu accent cạnh tên note đang share trong file tree; shares cache trong store
      dùng chung cho dialog + Settings → Sharing + badge

## Phase 17 — Pane menu (⋯) & Right sidebar tabs (theo phản hồi người dùng, PRD 0.3)
- [x] M17.1 Menu "More options" (⋯) trên view-header mọi pane: note (Split right/down, Bookmark,
      Copy public link, Make a copy, Rename/Move/Copy path/Delete, Close tab/Close others),
      Graph (Copy screenshot PNG → clipboard, Close tab)
- [x] M17.2 Split pane 2 hướng: right + down (persist `splitDirection` trong uistate)
- [x] M17.3 Right sidebar tab strip icon (Backlinks · Outgoing links · Tags · Outline),
      persist tab đang chọn (`rightPanel`)
- [x] M17.4 Unlinked mentions (search title + match **cả cụm** qua `/api/search/matches`
      `phrase:true`, loại note đã link) + Outgoing links (parse wikilinks, resolved/unresolved,
      lọc attachment khỏi unresolved, click mở/tạo)

---

## Phase 18 — Markdown editor parity Shale Desktop (docs/shale-desktop-internals.md)
- [x] M18.1 CSS design tokens theo app.css 1.12.7 (§19): accent HSL 258/88%/66% + accent-1/-2
      công thức light/dark, color-base ramp đúng giá trị, extended colors + `-rgb`, semantic
      tokens (`--background-*`, `--text-*`, `--interactive-*`), heading 1.618/1.462/1.318/
      1.188/1.076/1em + letter-spacing, `--bold-modifier: 200`, `--file-line-width: 700px`,
      callout slots RGB triplet (§21); giữ alias var cũ cho component hiện hữu
- [x] M18.2 DOM classes chuẩn (§20): root `markdown-source-view cm-s-shale mod-cm6
      is-live-preview is-readable-line-width`; line `HyperMD-header-1..6 / -list-line /
      -task-line[data-task] / -quote / -codeblock(-begin/-end/-bg) / -hr / -footnote`; span
      `cm-hashtag(-begin/-end), cm-strikethrough, cm-inline-code, cm-hmd-internal-link,
      cm-formatting(-header/-highlight), cm-comment, cm-math, cm-footref, cm-url, cm-blockid`
- [x] M18.3 Live Preview token mới (§7): `==highlight==` ẩn marker; `%%comment%%` faint;
      footref `[^id]` superscript + render dòng definition; block id `^abc-123` faint;
      HR widget; ẩn fence ``` khi caret ngoài block; ẩn escape `\.` (file Trilium export);
      task mọi ký tự non-space = done (x/X gạch + muted); callout regex
      `/^\[!([^\]]+)\]([+-]?)(?:\s|$)/` + đủ bảng màu/icon §21 + title mặc định + fold mark
- [x] M18.4 Wikilink đúng luật §7: alias sau `|` ĐẦU, loại `[[` lồng, NBSP→space + NFC;
      LP label giữ raw `Note#Head` (aria-label = `Note > Head` như Shale);
      size param ảnh `![[img|300]]` / `![[img|300x200]]`
- [x] M18.5 Tag regex chính xác §7 (charset unicode, loại thuần số, cần ≥1 chữ cái);
      pill 2 nửa cm-hashtag-begin/-end
- [x] M18.6 Hotkeys mặc định §4 (lib/editorCommands.ts): Mod+B/I/K/L/D, Mod+/ (%%), Mod+E
      (edit↔reading), Mod+S, Alt+Enter follow link; toggle pair thông minh (wrap/unwrap +
      word-at-caret); Enter/Backspace tiếp tục list markup
- [x] M18.7 Suggester `[[` (file) + `#` (tag) — port nguyên công thức điểm fuzzy §9
      (lib/fuzzy.ts: token pass → per-char pass, penalty mid-word/span/offset/length,
      basename trước path −1); dropdown `.suggestion-container` chuẩn §20, flip lên khi gần
      đáy; Enter/Tab/↑↓/Esc qua keymap Prec.highest (lib/suggest.ts)
- [x] M18.8 Math render KaTeX lazy-load (inline `$..$` + `$$..$$` 1 dòng); code block
      syntax highlight (@codemirror/language-data); GFM base (strikethrough/table/tasklist);
      checkbox style Shale (accent bg, radius 4px, size --font-text-size)
- [x] M18.9 Line spacing khớp app.css thật: `.HyperMD-header { padding-top: var(--p-spacing) }`,
      inline-title margin-bottom 0.5em, scroller line-height var(--line-height-normal)
- [x] M18.10 Đợt sửa theo 11 lỗi người dùng báo (đối chiếu side-by-side với app):
      (1) HighlightStyle riêng (lib/highlight.ts) màu token theo palette Shale — hết màu đỏ
      escape/bracket lạ từ defaultHighlightStyle; (2) Embed thật: `![[note]]` transclusion render
      qua api.resolve + renderMarkdown (NoteEmbedWidget, depth ≤3), ảnh/file thiếu → box
      "could not be found"; (3) indent guide dọc cho list lồng (cm-indent mỗi đơn vị tab/4-space);
      (4) blockquote lồng `> >` render nhiều thanh (data-quote-depth + layered gradient);
      (5) checkbox/bullet hoạt động TRONG callout/quote (xử lý body sau marker);
      (6) callout fold +/-: StateField (lưu toggle, trạng thái = default XOR toggle → bền với
      async load), chevron click, `-` gập mặc định; (7) code block màu đúng + nhãn ngôn ngữ
      góc phải (data-lang); (8) display math `$$` fix thứ tự escape-pass (chạy cuối, không
      chiếm range); (9) HR hết margin thừa; (10) dòng inline-HTML (`<u>…`) render như HTML,
      mermaid render thật (lazy mermaid.js, StateField block widget); (11) block comment `%%`
      nhiều dòng xám toàn khối
- [x] M18.12 Đợt sửa 3 (4 lỗi editor + Reading parity): (1) bảng trong HTML embed cùng metrics
      với reading table; (2) inline footnote `^[...]` superscript; (3) fenced code có padding
      trong nền (16px), indented code bỏ nền + có indent guide như app; (4) embed note thêm
      `markdown-embed-title` (tên file) + fix khoảng trắng thừa (reset `white-space: normal`
      trong widget — pre-wrap của cm-content biến \n giữa các block HTML thành dòng trống);
      (5) Reading mode đồng bộ Live: task custom state `[/] [-] [>]`… thành checkbox
      (remark plugin `remarkShaleTasks`, data-task, chỉ gạch x/X), li bỏ bullet,
      Properties hiện list value dạng pill (tags/aliases)
- [x] M18.13 Reading mode đồng bộ hoàn toàn với Live (theo phản hồi "Reading khác Live"):
      tách lib/callouts.ts dùng chung; pipeline remark thêm: remark-breaks (newline = <br>, §7),
      ==highlight== → <mark>, %%comment%% inline + block bị drop, block id ẩn, tag pill cùng
      charset editor, math $/$$ → span[data-tex] render KaTeX post-sanitize, mermaid render
      sau sanitize, callout đúng DOM §20 (icon + title-inner + content, màu theo
      data-callout→slot CSS, fold +/- click toggle, `-` gập sẵn), wikilink hiển thị
      `Note > Head` (luật reading §7), ảnh size param. Sửa bug sanitize: defaultSchema ràng
      buộc a.className (chỉ cho footnote class) làm mất class internal-link/tag — filter bỏ
      entry mặc định; thêm mark/u vào tagNames
- [x] M18.14 Reading mode = CHÍNH Live Preview editor set readonly (theo yêu cầu người dùng,
      thay kiến trúc 2 pipeline): Workspace bỏ <Preview/> cho mode reading, Editor thêm
      compartment `EditorView.editable(false)` + `EditorState.readOnly` + StateField
      `livePreviewReadonly` tắt mọi reveal-syntax-theo-caret (touches/lineActive/htmlBlock/
      mermaid/calloutFold); CSS `.is-reading-mode` ẩn affordance edit (table handles, property
      add/del, contenteditable) — checkbox và link vẫn bấm được như Shale. Hai chế độ giờ
      đồng nhất theo cấu trúc, không thể lệch. (Pipeline remark của Preview vẫn dùng cho
      split-pane source + public share.)
- [ ] M18.11 Tương lai: MathJax thay KaTeX (glyph parity tuyệt đối), heading/block mode
      suggester (`#`/`#^`), `$$` block nhiều dòng, click tag → search, fold heading/indent,
      chevron fold đặt sau title (hiện đặt trước)

---

## Phase 19 — Mobile / responsive UI (FR-11, theo yêu cầu người dùng)
- [x] M19.1 Hook `useIsMobile` (matchMedia 768px) + state cục bộ `mobileDrawer` ('left'|'right'|null)
      trong store (KHÔNG persist, không broadcast) → drawer điện thoại không đụng `uistate` sync desktop
- [x] M19.2 CSS `@media (max-width: 768px)`: `.app` 1 cột (workspace full-width); ribbon + sidebar trái
      thành drawer overlay trượt (translateX) + right sidebar drawer phải; backdrop mờ; touch targets ≥44px
- [x] M19.3 App shell: render sidebars luôn trên mobile (drawer), thêm backdrop đóng drawer; auto-đóng
      drawer khi mở note; hamburger (☰) + nút panel-right trên tab-bar mở drawer thay vì toggle width;
      ẩn crumbs + nút split trên view-header mobile (chống tràn)
- [x] M19.4 Edge-swipe: vuốt từ mép trái mở drawer trái, mép phải mở drawer phải, vuốt ngược để đóng
- [x] M19.5 Format toolbar (component `FormatToolbar`, dùng chung): bold/italic/heading/list/checklist/
      quote/link/internal-link/code/tag/indent/outdent/undo/redo, thao tác lên editor active qua
      `lib/activeEditor`; chỉ hiện khi soạn (Live/Source) note .md. Mobile = fixed neo trên bàn phím qua
      visualViewport; **Desktop = thanh in-flow dưới view-header** (theo yêu cầu người dùng)
- [x] M19.6 Viewport `viewport-fit=cover` + `interactive-widget=resizes-content` + safe-area insets;
      verify trên Chrome device emulation 390×844
- [x] M19.7 Mobile parity vòng 2 (theo phản hồi người dùng): (a) menu "…" của note (ContextMenu) bị
      cắt → clamp vị trí trong viewport (top/left ≥8px, ước lượng cao chặn theo `innerHeight`) +
      `max-height: 100dvh` cuộn được, rows to hơn cho cảm ứng; (b) khoá pan ngang nội dung note
      (`overflow-x: hidden` trên `.cm-host`/`.markdown-preview`, chữ wrap `overflow-wrap: anywhere`,
      ảnh/code/bảng tự co/cuộn trong); (c) modal Settings + Version history full-screen trên mobile
      (`position: fixed; inset:0`), settings-nav thành strip cuộn ngang, `.setting-row` stack dọc,
      input full-width, version-history list xếp trên preview; share dialog full-width

## Phase 20 — Graph node search & jump (theo yêu cầu người dùng, PRD 0.5)
- [x] M20.1 Ô "Find node…" nổi trên Graph view: gõ keywords → danh sách node khả dĩ (match
      label/path mọi từ, rank tag trước hết > prefix > label > path + degree, top 50); click hoặc Enter (kết quả
      đầu) → camera bay (pan+zoom lerp 15%/frame, zoom tối thiểu 2×) tới node + highlight kiểu
      hover (accent + dim phần không liên kết) tới khi di chuột; Esc đóng; wheel/drag hủy fly

---

## Phase 21 — Pane ⋯ menu parity Shale (theo yêu cầu người dùng, PRD 0.6)
- [x] M21.1 Menu ⋯ dựng lại theo cấu trúc Shale Desktop: nhóm Backlinks in document →
      Split/Open in new window → Rename/Move/Make a copy/Bookmark/Add file property/Export to PDF →
      Find → Copy path/Version history/Open linked view → Reveal in navigation/Share → tabs → Delete
- [x] M21.2 Find/Replace trong note: tích hợp `@codemirror/search` (search panel top, ⌘F/⌘⇧F/⌘G);
      item "Find…" gọi `openSearchPanel` qua `editorFind()` (activeEditor handle)
- [x] M21.3 Reveal file in navigation: `store.revealInTree` mở rộng folder tổ tiên + mở panel Files,
      FileTree nghe event `wo-reveal-file` → scrollIntoView + flash highlight 1.2s (data-path lookup)
- [x] M21.4 Add file property: KHÔNG dùng prompt — `triggerAddProperty(view)` kích hoạt đúng nút
      "+ Add property" của Properties widget (focus ô key + mở dropdown gợi ý key như Shale); tạo
      block `---` rỗng nếu note chưa có frontmatter rồi poll tới khi widget mount; menu chuyển Live trước.
      Fix kèm trong widget: (a) dropdown giá trị list/tags bị treo sau khi chọn (dd mount trên theme
      wrapper, không bị widget rebuild gỡ → `choose()` luôn `cleanup()` trước `mutate()`); (b) menu
      Property type/Copy/Remove giật giật khi left-click icon (mở bằng `mousedown` rồi `click` kế tiếp
      đóng ngay) → đổi sang `click` (openPropMenu đã `stopPropagation`)
- [x] M21.5 Export to PDF: chuyển Reading view rồi `window.print()`; CSS `@media print` ẩn ribbon/
      sidebar/tab/header/toolbar/status, chỉ in nội dung note (màu đen nền trắng, `@page` margin 16mm)
- [x] M21.6 Open version history (FR-4): server `git.log(path)` + `git.showFile(hash, path)` →
      routes `GET /api/git/log|/show`; modal `VersionHistory.tsx` liệt kê commit chạm file, preview
      nội dung version, "Restore this version" ghi đè + reload; rỗng khi chưa bật Git Sync
- [x] M21.7 Open in new window: `window.open(pathToUrl(path))` mở deep-link `/note/<path>` ở tab mới;
      Open linked view submenu (Backlinks/Outgoing links/Outline → `setRightPanel`)

---

## Phase 22 — Folder picker "Move file to…" + context menu Bookmarks/Recent (theo yêu cầu người dùng)
- [x] M22.1 Modal folder-picker kiểu Shale suggester (`FolderPicker.tsx`): gõ lọc folder, ↑↓
      điều hướng, ↵ move vào folder chọn, ⇧↵ tạo folder mới theo tên gõ rồi move, esc đóng; footer
      gợi ý phím. Driven bởi `store.movePath`/`setMovePath`. Thay `prompt()` cũ ở menu ⋯ (Workspace)
      và menu chuột phải file tree (FileTree). Lọc bỏ folder hiện tại + chính nó/con khi move folder.
- [x] M22.2 Context menu chuột phải cho panel Bookmarks & Recent (`BookmarksPanel.tsx`):
      Open/Open to right/Reveal in navigation/Move file to…/Bookmark↔Remove bookmark/Copy path;
      mục Recent thêm "Remove from recent" (`store.removeRecent`). Trước đây right-click rơi vào
      menu native của trình duyệt vì panel chưa có `onContextMenu`.
- [x] M22.3 Kéo-thả hàng Bookmark/Recent vào folder ở file tree để move (dùng chung payload
      `text/wo-path` mà FileTree đã đọc) + nút hành động hiện khi hover trên mỗi hàng (📁 Move file
      to… và ✕ Remove bookmark / Remove from recent).

## Phase 23 — Render HTML trong ```html code block (theo yêu cầu người dùng)
- [x] M23.1 Nút "Render HTML" trên mỗi block ` ```html ` — `htmlPreviewField` (StateField block
      widget trong `livePreview.ts`, đăng ký ở `Editor.tsx`). Vì Reading/Live đều là CodeMirror
      (M18.14), nút phải nằm trong editor chứ không phải `Preview.tsx`. Widget đặt NGAY TRÊN dòng
      mở fence (`side: -1`) — block HTML có thể khổng lồ (cả trang lưu ~296KB), nếu đặt sau block
      thì nút lọt ngoài viewport (CodeMirror ảo hoá DOM) → không bấm được. Click toggle hiện/ẩn
      `<iframe sandbox="allow-scripts allow-popups allow-forms allow-modals">` (KHÔNG same-origin →
      script trang lưu chạy nhưng cô lập khỏi vault/cookie/localStorage app), source vẫn hiển thị
      bên dưới. CSS `.cm-html-preview` + iframe 70vh resize dọc. Cùng nút thêm vào `Preview.tsx`
      (`setupHtmlPreview`, bọc `.html-block`) cho trang public `/share`. Verify thực tế qua CDP:
      iframe render đúng trang ChatGPT đã lưu. Typecheck + build sạch.
- [x] M23.2 (theo phản hồi): khi render thì (a) ẩn luôn code block, (b) iframe full-width pane.
      Thêm state `htmlRenderedState` + effect `toggleHtmlRender` (giống callout fold) để biết block
      nào đang render → rendered thì `Decoration.replace` cả block (ẩn code + chèn iframe), collapsed
      thì chỉ chèn nút phía trên (code vẫn hiện). Full-width: content căn giữa cột `--file-line-width`
      700px nên `.is-rendered` dùng `left:50% + translateX(-50%)` + width = `view.scrollDOM.clientWidth`
      (JS, sync on resize) để trải hết bề rộng scroller. Verify CDP: iframe 992px khớp pane, code ẩn,
      toggle 2 chiều OK.

## Phase 24 — Copy/Cut/Paste trong context menu file tree (FR-1, theo yêu cầu người dùng)
- [x] M24.1 Clipboard state ở store: `clipboard: {path, mode:'copy'|'cut'} | null` + `setClipboard`
      (session-local, KHÔNG nằm trong `PERSIST_KEYS` nên không lưu server/broadcast). Menu chuột phải
      file thêm Copy/Cut, folder thêm Copy/Cut; mục Paste chỉ render khi clipboard có dữ liệu. Row bị
      Cut làm mờ (`opacity .5`).
- [x] M24.2 `doPaste` (FileTree): đích = folder click hoặc thư mục cha của file. Cut → `api.rename`
      (move file/folder; dán đúng chỗ cũ = no-op; chặn dán folder vào chính nó/thư mục con; xoá clipboard
      sau khi dán). Copy → `api.copy` đệ quy, `uniqueChildName` né trùng tên (`… copy`/`… copy N`), giữ
      clipboard để dán nhiều lần.
- [x] M24.3 Server: `vault.copy(from,to)` dùng `fs.cp` recursive (file + folder), trả danh sách file
      tạo ra để reindex; throw nếu đích tồn tại. Route `POST /api/files/copy` upsert search + link graph
      cho các `.md` mới rồi schedule auto-commit. Client `api.copy`. Typecheck server + web sạch.
- [x] M24.4 (theo phản hồi): right-click vùng trống file tree giờ ra context menu của app (trước rơi vào
      menu native trình duyệt). `onRootContext` trên div FileTree (`minHeight:100%` phủ hết `.sidebar-body`):
      New note / New folder (vault root) + Paste (chỉ khi có clipboard) → `pasteToRoot` dán vào vault root
      (Cut = `rename` về root, Copy = `api.copy` né trùng tên). Áp cả nhánh "Vault is empty.".

## Phase 25 — Canvas (FR-12, PRD 1.0, theo yêu cầu người dùng)
- [x] M25.1 `web/src/lib/canvas.ts`: types JSON Canvas (CanvasNode text/file/link/group, CanvasEdge),
      parse/serialize an toàn (`{nodes:[],edges:[]}` mặc định khi rỗng/hỏng), helpers id (genId),
      preset colors `1..6`→hex, hình học edge (anchor theo side + Bézier path), hit-test bbox.
- [x] M25.2 `web/src/components/CanvasView.tsx`: view tự quản (như GraphView) đọc store `content`,
      parse, render. Pan/zoom (wheel zoom tâm con trỏ, kéo nền pan, space+drag), lưới chấm nền. Nodes
      tuyệt đối trong container transform; SVG layer cho edges (dưới nodes). Toolbar zoom in/out/fit/100%.
- [x] M25.3 Node interactions: double-click nền → text node + edit; drag move; 8 resize handles;
      double-click text node → textarea edit (Esc/blur thoát); file node render embed (note=Preview,
      ảnh=`<img src=rawUrl>`); link node = `<a>` card; đổi màu palette; xóa Delete/Backspace.
- [x] M25.4 Edge interactions: hover hiện 4 chấm cạnh; kéo chấm→node khác tạo edge (mũi tên đầu `to`);
      double-click edge thêm/sửa label; chọn edge đổi màu/xóa. Select: click, marquee, Shift+click,
      di chuyển/xóa nhóm; context toolbar nổi (màu, xóa).
- [x] M25.5 Autosave debounce ~900ms qua `setContent`+`save` (mark dirty → ghi `.canvas`). Wire vào
      `Workspace.tsx` (render CanvasView khi path `.canvas`, không phải folder/graph). CSS `.canvas-*`.
- [x] M25.6 Tạo canvas mới: store `newCanvas(dir)` (Untitled.canvas né trùng, body `{"nodes":[],"edges":[]}`);
      "New canvas" vào context menu FileTree (file/folder/root) + command palette. Typecheck web sạch.
- [x] M25.7 **Marquee select (Shift+kéo) + alignment snap (parity Shale, reverse-engineer asar):** kéo trái
      trên nền = **pan** (giữ theo ý người dùng — bỏ thử nghiệm marquee-mặc-định), **Shift+kéo = marquee chọn**;
      pan cũng qua Space/giữa/phải-kéo, touch 1-ngón pan. Kéo node: snap cạnh/tâm vào các node khác (`snapMove`
      trong canvas.ts, port `getSnapping/O3/P3`,
      điểm snap = 4 góc + tâm, dist = `ceil(15/scale)`), vẽ **guide line** (`.canvas-snaps`); Alt (⌃ trên mac) tắt
      snap; Shift khi kéo = khoá trục. Verify CDP: marquee chọn 5 node, guide hiện khi căn rồi mất khi thả.
- [x] M25.8 **Phím tắt format trong text card** (mirror `shaleKeymap`): ⌘B/I/K(add link)/L(task)/`⌘/`(comment)
      trên textarea; `toggleWrap` bật/tắt marker. **Text alignment**: `TextNode.textAlign` (left/center/right) —
      nút trong selection menu (khi chọn text node) + submenu "Align" trong menu chuột phải; áp CSS cho cả textarea
      lẫn body render. (Mở rộng ngoài JSON Canvas spec — Shale thật bỏ qua field này.)
- [x] M25.9 **Fix UX theo phản hồi:** (1) mũi tên edge to hơn (marker 14×14, refX 11). (2) menu chuột phải card
      mở **đúng tại con trỏ** + `position:fixed` + đo kích thước rồi dịch vào trong màn hình (không tràn).

## Phase 26 — Ảnh: resize + zoom lightbox (FR-2, PRD 1.2, theo yêu cầu người dùng)
- [x] M26.1 `web/src/lib/imageLightbox.ts`: lightbox toàn màn hình singleton (gắn `document.body`).
      Wheel zoom theo con trỏ + pinch 2-ngón theo tâm (transform-origin 0 0, công thức giữ điểm cố định),
      kéo chuột/1-ngón pan, double-click reset (fit ≤ natural), Esc/click nền/nút × để đóng; listener pan
      gắn theo từng lần kéo nên không rò.
- [x] M26.2 Live Preview `ImageWidget` (livePreview.ts): 2 handle cạnh trái/phải hiện khi hover, kéo đổi
      rộng (clamp 40..contentDOM width, giữ tỉ lệ). `writeImageWidth()` recover vị trí qua `posAtDOM`, tìm
      lại token embed phủ vị trí đó và ghi size param: `![[img|W]]` (wikilink) / `![alt|W](url)` (markdown) —
      thay segment số cuối nếu có, không thì append. Click ảnh (không kéo) → `openLightbox`.
- [x] M26.3 Size param cho ảnh markdown `![](…)`: alt mang `|W`/`|WxH` → width/height ở **cả** Live
      (livePreview.ts imgRe) lẫn Reading (markdown.ts) — trước chỉ wikilink `![[…]]` mới có size.
- [x] M26.4 Reading view (Preview.tsx) click `<img>` → `openLightbox(currentSrc, alt)`; CSS handle resize
      (`.cm-image-resize`) + `.image-lightbox*` + cursor `zoom-in`. Typecheck sạch.

## Phase 27 — Desktop app (Electron, multi-platform) — FR-13, PRD 1.6 (theo yêu cầu người dùng)
- [~] M27.5 Compact title bar (PRD 1.11): tabs/sidebar toggles now share the native
      caption row; visible menu labels removed. F10/actions, drag area and themes retained.
      Types/bundles pass; interactive validation intentionally deferred to the user.
- [x] M27.1 Workspace `desktop/` (Electron shell). `src/main.ts`: single-instance lock; chọn vault lần đầu
      (dialog, default `~/Documents/ShaleVault`); `DATA_DIR`/config/logs trong `userData`; **spawn server
      hiện có như tiến trình con** qua `ELECTRON_RUN_AS_NODE` bind `127.0.0.1` + cổng trống ngẫu nhiên; chờ
      `/healthz`; `BrowserWindow` load `http://127.0.0.1:<port>`; menu File (Switch Vault / Open Vault·Data·Logs),
      Edit/View/Window/Help; mở external link ra browser hệ thống; kill server khi quit. `src/preload.ts` tối giản.
- [x] M27.2 Auto-login liền mạch: sinh mật khẩu ngẫu nhiên/máy (lưu `userData`), truyền `SHALE_PASSWORD`
      (override); login qua Electron `net`, lấy JWT từ `Set-Cookie`, đổi pass mặc định→secret bằng Bearer để
      tắt `mustChangePassword`, rồi **seed cookie JWT vào `session.defaultSession`** → cửa sổ vào thẳng app, không
      hỏi password. Verify: data dir fresh → `login` trả `mustChangePassword:false`, `userPasswordHash` đã set.
- [x] M27.3 Build pipeline `scripts/build.mjs`: esbuild bundle `desktop/src` (main+preload, external `electron`)
      → `dist/`; esbuild bundle **server đã compile** (`server/dist/index.js`) thành 1 file ESM
      `.gen/server/dist/index.mjs` (external `fsevents`, banner `createRequire`); copy `server/public` →
      `.gen/server/public`. Bundle server smoke-test chạy được (healthz/login OK).
- [x] M27.4 electron-builder config (trong `desktop/package.json`): `extraResources` map `.gen/server`→
      `resources/server`; targets macOS `dmg`+`zip` (arm64/x64), Windows `nsis`+`portable` (x64/arm64/ia32),
      Linux `AppImage`+`deb` (x64/arm64); icon từ `assets/logo.png`→`buildResources/icon.png` (1024²);
      `electronVersion` pin 33.4.11 (workspace hoist). Verify: `electron-builder --dir` đóng gói `Shale.app`,
      chạy bản packaged → server boot từ `resources/server/dist/index.mjs`, healthz/login OK.
- [x] M27.5 CI: `.github/workflows/release.yml` trigger tag `v*` (+ manual), matrix macOS/Windows/Ubuntu, mỗi
      runner `npm ci` → `npm run build` → `npm --workspace desktop run dist:publish` (electron-builder publish
      GitHub Release draft, `GH_TOKEN`, `CSC_IDENTITY_AUTO_DISCOVERY=false`). `ci.yml` thêm typecheck + build
      bundle desktop. Root scripts `desktop`/`desktop:dist`/`desktop:publish`; `.gitignore` thêm `desktop/.gen`,
      `desktop/release`.

### Nhật ký tiến độ

- 2027-01-02 PRD 1.236 核对墨笺手势与双端窗口行为。

- 2027-01-02 PRD 1.235 验证三色笔、四边工具栏、阅读手势和右下角紧凑状态栏。
- 2027-01-02 PRD 1.234 白板按已提交内容向右和向下扩页，验证阈值、预览、重开及单页 PDF。

- 2027-01-02 PRD 1.233 保存原生轮廓，复用空间索引、分块绘制和增量解析。验证连续快写、重开、擦除及导出。

- 2027-01-02 PRD 1.232 Android 按查询建立临时词项索引，缓存保存在应用私有目录。
- 2027-01-02 PRD 1.231 白板和导出使用笔记页面色，切换配色时更新自动笔色及带反色标记的图片。
- 2027-01-02 PRD 1.230 修复平板大库启动内存溢出，0.2.108 验证真实搜索与文件读取。
- 2027-01-02 PRD 1.229 接入 AndroidX Ink 预览和预测，验证连续书写、压感擦除、撤销、蓝色笔迹和抬笔交接。
- 2027-01-02 PRD 1.228 完成单页 PDF 导出，Mac 0.2.106 验证长笔记、学习对话和整张白板。

- 2027-01-02 PRD 1.227 完成加号新建浮窗，Mac 0.2.105 验证同目录任务绑定、分屏、草稿与空对话关闭。

- 2027-01-02 PRD 1.226 修复白板手写交互。验证笔触显示、压力擦除、临时套索、笔键设置和整格插空。

- 2027-01-02 PRD 1.225 完成目录任务与分层记忆。Mac 0.2.104 通过任务、流式回答与网页浏览实包回归。

- 2027-01-02 PRD 1.223 完成内存临时对话及中文默认命名，验证分屏、浮窗、同名保护、首轮发送与自动标题。

- 2027-01-02 PRD 1.222 统一标签分组与页面导航，验证多组共用标签、按组新建、标题层级筛选、分屏与同名跳转。

- 2027-01-02 PRD 1.221 移除 PowerPoint 阅读，分页入口统一为 PDF，验证文件分类、引用、缩放、搜索与连续阅读。

- 2027-01-02 PRD 1.220 完成 Mac 与 Android 白板、同步优化及桌面学习助手白板工具。

- 2027-01-01 PRD 1.219 验证桌面进程恢复及撤销内存优化，完整主分支原位部署至 Mac 0.2.100。

- 2026-12-31 PRD 1.218 删除根据插件名称或其他功能开关推断冲突的限制。

- 2026-12-31 PRD 1.217 简化文件同步和编辑协调。

- 2026-12-31 PRD 1.216 验证对话复用、流式 HTML 交互、屏幕外公式、正文颜色与桌面网页浏览。

- 2026-12-31 PRD 1.215 完成历史整理与跨页回查。长讲义模拟无摘要请求，验证中断、重开、HTTP 413 及后台网页浏览。

- 2026-12-29 PRD 1.214 优化编辑、状态栏、滚动定位和加载反馈，修复复制引用重建同行 HTML 附件的问题。已部署至本机 Mac 0.2.97。

- 2026-12-29 PRD 1.213 修复续写累计用量，验证末段零命中、重启、只读查阅和脱敏路由关联。

- 2026-12-29 PRD 1.212 修复中断续写丢失查阅结果和无法打开原文的问题。

- 2026-12-29 PRD 1.211 通过学习对话已有响应读取 top_p，在回答详情展示并标记 0.98。验证生成中、保存后、断流重载和双分屏续写。

- 2026-12-28 PRD 1.201 标签拖动改用指针捕获，按键变化即时切换分屏和浮窗预览，松手按最终坐标放置。覆盖指针直接跨入内嵌网页的情况。

- 2026-12-28 PRD 1.209 桌面端已有正文的模型步骤停止自动重发，保留中断快照，分屏只在显式续写时再发一次。

- 2026-12-27 PRD 1.208 修复长对话流式保存积累旧原文与失效索引的问题，修正共享保存队列，实包验证断线、冲突、续写和正常退出。

- 2026-12-27 PRD 1.207 账户管理自动保存修复：旧实现复现假保存成功，修复后 7 项浏览器回归、26 项单测与 Web 类型检查通过，仅源码。

- 2026-12-25 账户管理模型选择修复与浏览器回归（旧实现失败、修复后通过）。

- 2026-12-22 PRD 1.198 复用桌面学习权限、工作目录、工具与文档视图，按连接隔离和撤销。

- 2026-12-22 PRD 1.197 对照对话复核强制压缩、工具恢复、账户明细和工作区回归。

- 2026-12-22 PRD 1.196 接入 codex-plus 的模型测试、历史与重算，实包验证空选、后台采样和别名。

- 2026-12-22 PRD 1.195 验收覆盖全文索引完成、延迟写缓存与重启。

- 2026-12-22 PRD 1.194 对照 Codex 0.162.1 分开处理请求重试和流重连，保留当前工具上下文。

- 2026-12-20 PRD 1.188 删除误判公式逗号数字的粘贴规则，清理注册、执行、设置、语言和测试引用，保留 `n_{A,0}` 粘贴回归。

- 2026-12-20 PRD 1.186 放开用户主动打开本机文件链接，增加复制到当前笔记库并在 Shale 中打开的动作。修复旧对话图片后正文整体进入代码块、sandbox 下载没有定位到对应成品的问题。

- 2026-12-20 PRD 1.185 学习成品和阅读位置验收。

- 2026-12-19 1.183 实现学习回答实时保存和引用，移除源码消息头装饰。

- 2026-12-19 PRD 1.182 三种强调样式统一移出末尾标点，Mac 0.2.68 实包使用 STEM 配置验证两次保存。

- 2026-12-19 PRD 1.181 Mac 0.2.67 阅读视图消息标题、范围和引用编号，验证两种主题及视图切换。

- 2026-12-19 按实际学习内容组织主题和可查阅的记忆档案，完成单元与签名包跨对话验收。

- 2026-12-19 PRD 1.179 列表续行、独占行图表与学习对话格式 3。Mac 0.2.65 原位更新，7 篇对话已转换并回读引用。

- 2026-12-19 离线图表引用迁移已补齐自动目标和偏移联动。Mac 实库写回、保存索引、完整对话嵌入渲染和重复迁移验证通过。

- 2026-12-19 PRD 1.175 行内结束标记后中文组字，已用 Chromium 和 Mac 签名实包验证。

- 2026-12-18 PRD 1.171 已完成分页原文引用、图片并显及 Agent 工具与提示词。见 tests/reports/paged-references-20261218.md。

- 2026-12-18 PRD 1.168 只读引用表格不再为隐藏锚点和增行留白，格式化默认去除标题加粗，暂缓部署。

- 2026-12-18 PRD 1.167 静态 SVG 复用公式按实例排版。Mermaid 提示词采用 8% 填充。

- 2026-12-18 修复编辑器修饰键预览残留及嵌入留白误判，保留源码链接与脚注预览。

- 2026-12-18 Mac 0.2.56 修复长回答滚动时的图表重排位移。两份对话副本、混合图表回归和日用原位更新通过。

- 2026-12-18 PRD 1.165 统一阅读与问答的只读 Vim，修复光标误清除和表格行首移动。文件定位改为按焦点单次执行。用户暂停安装。

- 2026-12-18 Mac 0.2.53 修复学习对话 HTML 预览测高时的上滑跳动。原对话副本与双预览往返滚动通过。

- 2026-12-18 PRD 1.163 复现并修复长回答大纲定位错误。签名包验证轮次、折叠、同名标题和模式切换。

- 2026-12-18 PRD 1.162 学习对话公开进度回传及命令详情在 Mac 0.2.51 签名包通过，已原位更新。见 tests/reports/agent-commands-20261218.md。

- 2026-12-18 PRD 1.161 表格逐格导航、按整行整列删除、新建页面与浮动侧栏已验证。用户明确要求本次不安装。

- 2026-12-18 PRD 1.160 分屏摘抄源码已在 Mac 0.2.49 实包验证并原位更新，见 tests/reports/excerpt-source-20261218.md。

- 2026-12-18 PRD 1.159 学习对话 Vim 和 Mac 左 Option 已交付，见 tests/reports/agent-vim-20261218.md。

- 2026-12-18 PRD 1.158 场景菜单与分屏摘抄通过签名实包验收，Mac 0.2.47 已原位更新。见 tests/reports/scene-actions-20261218.md。
- 2026-12-18 PRD 1.157 链接快捷操作和后台追加通过 Mac 0.2.46 签名包验收，见 tests/reports/link-hotkeys-20261218.md。

- 2026-12-18 PRD 1.156 外部 MCP 开关与独立 Mac 钥匙串，见 tests/reports/mcp-switch-20261218.md。

- 2026-12-18 PRD 1.152–1.155 学习对话导航对齐、选段与右键问 Agent、侧栏页面拖回中央完成。Mac 实包验证见 tests/reports/agent-navigation-20261218.md。

- 2026-12-18 Mac 0.2.44-stream.1 流式结束、真实中断与恢复验收通过，见 tests/reports/agent-stream-end-20261218.md。

- 2026-12-18 PRD 1.150–1.151 回答引用与去重、项目自动技能策略、重试与续写完成。Mac 0.2.43 实包验收见 tests/reports/agent-references-20261218.md。

- 2026-12-18 PRD 1.149 回答分块复制、引用与跨笔记只读嵌入通过 Mac 签名包验收，见 tests/reports/agent-reading-20261218.md。
- 2026-12-18 PRD 1.147 页面色设置、SVG 资源加载与 Mac 实包验收完成，见 tests/reports/page-colors-20261218.md。
- 2026-12-18 PRD 1.146 完成 Mac 0.2.39 签名包验收，见 tests/reports/agent-stream-diagrams-20261218.md。
- 2026-12-18 PRD 1.145 完成 Mac 0.2.38 实包验收，见 tests/reports/agent-stream-20261218.md。
- 2026-12-18 继续 PRD 1.145，补齐回复参数存档及流式 Markdown 预览。
- 2026-12-17 PRD 1.144 通过原生工具纠错、拒绝工具后直接回答、折叠与滚动回归。仅本地提交，待统一发布。
- 2026-12-17 PRD 1.144 开始移除文字调用并分离过程与答案。
- 2026-12-17 PRD 1.143 Mac 0.2.36 实包通过单页和分屏换位、拖动排序与重载、草稿和后台回答验收。
- 2026-12-17 PRD 1.143 开始实现已打开对话的原位切换和排序。

- 2026-12-17 PRD 1.142 开始学习工具与视觉、联网、交互集成。

- 2026-12-17 PRD 1.141 发送、重试、滚动跟随和缓存统计通过签名实包验收，见 tests/reports/agent-send-20261217.md。

- 2026-12-17 PRD 1.140 对话绘图与生成文件。详见 tests/reports/agent-figures-20261217.md。
- 2026-12-17 PRD 1.139 桌面学习对话与全库读取。详见 tests/reports/agent-tools-20261217.md。

- 2026-12-17 PRD 1.138 自动命名和手动优先。验证重名、抢先追问、草稿、图钉及重启，详见 tests/reports/agent-title-20261217.md。

- 2026-12-17 PRD 1.137 粘贴图片、显式引用、历史与多模态服务已验证，见 tests/reports/agent-images-20261217.md。
- 2026-12-17 PRD 1.136 已验证手动 @、自动技能选择、权限和摘要隔离。见 tests/reports/agent-skills-20261217.md。

- 2026-12-17 PRD 1.135 已验证独立学习目录、提示词重读和摘要失效，Mac 日用已升级。见 tests/reports/agent-prompts-20261217.md。

- 2026-12-17 PRD 1.134 接入本机学习接口，签名包已通过合成账号跨项目联调。
- 2026-12-16 PRD 1.133 已验证全页原文、增量摘要、切换账号和格式 2 消息引用，见 tests/reports/agent-page-context-20261216.md。

- 2026-12-16 PRD 1.132 已验证本地文件、模拟服务、隔离的 Codex app-server、跨账号清理、流式末段与恢复。详见 tests/reports/agent-page-20261216.md。

- 2026-12-16 完成 PRD 1.131。实包验证无选区的四个括号命令、原选区行为、光标与撤销。

- 2026-12-16 完成 PRD 1.130。混合行号保留正负距离，当前行显示源码行号。折叠、Vim 移动与设置持久化已验证。

- 2026-12-15 完成 PRD 1.129。统一行号列和标题控件，按逻辑行处理 Vim 计数及折叠。验收见 tests/reports/line-numbers-20261215.md。

- 2026-12-15 完成 PRD 1.128。异步钥匙串、桌面自动连接、启动重试和引用排序通过专项测试。真实密钥授权及设备状态见 tests/reports/mcp-startup-20261215.md。

- 2026-12-15 Mac 0.2.18 仅隧道控制面使用系统回环 HTTP 代理，连接以实质轮询为准。签名实包、远程 MCP 读取通过；Windows 尚未更新。

- 2026-12-14 Mac 0.2.17 完成分屏切页与原生键盘焦点交接、Vim 所属编辑器复核、引用组字与片段恢复。日用 6 标签、分屏和 19 项文件保持。见 `tests/reports/split-ime-20261214.md`。

- 2026-12-14 修复 Mac 中文输入再次聚焦时恢复请求被跳过，加入原生探测、Vim 请求保护和按需诊断，签名实包与日用原位更新通过。实体 Fn 偶发失联待自然场景。

- 2026-12-12: Mac 0.2.15 以组合输入复现旧版异常，修正冻结选区映射及原生撤销目标。33 项浏览器与 Mac 原生分屏和 WebViewer 通过。见 `tests/reports/ime-undo-20261212.md`。

- 2026-12-12: Redmi K70 与小米 Pad 6 Pro 恢复 ADB 后，从 0.2.12 和 0.2.10 分别原位更新至 0.2.14/code 147。保留签名、UID 和首装时间，首次启动前与安装前相比各 26 份配置校验一致。Pad 6 Pro 冷启动和健康检查通过，K70 锁屏启动未通过，待解锁后重试。见 `tests/reports/review-delivery-20261212.md`。

- 2026-12-12: 交付 0.2.14。修复真实连接时克隆等待自身写入，Mac 和 Windows 实包均跑通纯 ASCII 与中文含空格路径。桌面和 Android APK 已公开，Mac、OMEN、ROG 原位更新通过。设备边界见 `tests/reports/review-delivery-20261212.md`。

- 2026-12-12: 校正 Material、设置、侧栏与磁盘审阅设计说明。保留同用途统一字阶、选项等权和须保留的业务约束。该日审阅动作复查和交付边界见 `docs/log/2026-12.md`。

- 2026-12-12: 审阅按钮按决策角色分组。桌面、窄屏及浅深主题下的冲突选择并列等权，重试、完成和导航保持各自角色。验证范围与连接面板测试遗留见 docs/log/2026-12.md。

- 2026-12-11: 开始 PRD 1.124。根据完整应用复验调整审阅界面、草稿通知和候选块布局，同时清理内部拖放兼容、完成两项 Git 连接修复。

- 2026-12-11: 发布0.2.13稳定桌面版与Android预发布。Mac、OMEN、ROG原位更新通过；设备、窄屏视觉与两项Git遗留见 `tests/reports/shale-review-remediation-20261211.md`。

- 2026-12-11: PRD1.123 整合12月10日审查的13组问题。副本以已保存字节为准，草稿保存与审阅继续使用现有应用数据，持续会话及草稿找回的产品方案保持待定。

- 2026-12-05: PRD1.116 按开发笔记修复HTML、公式定界编辑、表格边界与缩放；追加移除表后续写箭头并由格式化统一文末空行。

- 2026-12-04: PRD1.113 以实际页面焦点统一具体标签活动态，移除分屏外壳活动背景；补齐标题行选区显隐回归。按用户要求不部署，块ID新方案仅讨论。
- 2026-12-04: PRD1.110 补齐源标签卸载后的拖动结束清理，恢复末尾放置区高度和紧凑居中；18项同Electron标签集成通过。
- 2026-12-04: PRD1.109 修复操作提示暗色配对、编辑器面板与侧栏层级及变量表动作符号，排查编辑后的公式跳转。

- 2026-12-01: PRD1.98 按用户要求把 Tab/Shift+Tab 回退为 PRD1.88 之前的原版整行缩进，删除上下文 Tab 与实时预览表格单元格跳格；Web 类型、350 单元、26 相关浏览器通过（Callout Tip 编号 1 项为既有失败）。
- 2026-12-01: PRD1.97 四个 PDF MCP 工具在 Mac 正式包 HTTP/stdio 验收通过，继续构建多平台并刷新 GPT 注册。

- 2026-12-01: PRD1.96 完成交互图 HTML 附件导出、原位引用及撤销；856 单元/31 浏览器/正式包隔离验收通过，实页源码读取保留待验收。

- 2026-12-01: PRD1.95 展示公式单行格式化、粘贴和手动保存以用户原样例通过验收。

- 2026-12-01: PRD1.94 四个 Callout/表格回归转绿。换行标题首行对齐类型和编号，宽图覆盖默认适宽及 #full，表格源码按钮与列拖柄使用独立区域。
- 2026-12-01: PRD1.93 编辑、阅读和嵌入共用当前源码的语法判定。补齐转义定界符及跨行 TeX 样式回归。
- 2026-11-30: PRD1.90 从 New Computer Modern 移植四枚闭合积分和斜省略号字形。0.1.119 桌面及 Android 已发布。三台桌面已更新，Mac 和 OMEN 已迁移旧宏，Android 待 ADB。
- 2026-11-30: PRD1.89 Electron 45.5.0 升级与访客 UA 清理，修复 ChatGPT 内嵌交互图降级；Mac 实包 WebViewer/生命周期/剪贴板/编辑器/演示/写作/快捷键回归通过，本机 0.1.118 已安装并在真实对话验证轨道图与切换。
- 2026-11-30: 分支 fix/editor-tab-and-syntax-toggles 完成 PRD1.88 Tab 上下文缩进（含实时预览表格单元格跳格）与 `.shale/markdown.jsonc` 缩进代码块开关，单元/类型/Web 构建与相关浏览器通过，已快进合并 main 并推送，尚未发版。
- 2026-11-29: 0.1.114正式包通过编辑器/WebViewer/图片/PDF验收，发布桌面latest及Android；三桌面迁移/原位更新保持工作区，两个实际公式脚本发布安装，Android设备待连接。

- 2026-11-29: 引用C完成稳定Callout改型/批量Session/Undo与冲突保护、AnyBlock逗号和离线迁移工具；71单元、34不同浏览器/两端类型通过，真实迁移和实包发布交总协调。

- 2026-11-29: 用户批准Shift无显式fit时拉伸本图，新增fill并验证9属性core/12浏览器与Web类型；保留显式fit，Callout样式已采用，编号UI继续。

- 2026-11-29: H7/大纲确定缺陷专项完成；metadata/cache与同名序号导航接口已交协调设计，保留原格式化层级和编号边界。

- 2026-11-29: PRD1.85 图片缩放原子回写与父来源表格委托，45相关单元/23图片浏览器及Web类型通过；当时fit新增语义待答，已在后续fill批次闭合，不单独发版。

- 2026-11-29: PRD1.85 Callout类型独立JSONC/共享解析/设置入口/配置热更新完成，16单元、11浏览器及两端类型通过；深浅真实渲染图供用户审阅，未发布安装。

- 2026-11-29：PRD1.84 公式批次复用原生范围修复引用漏行、多行粘贴、HTML TeX源恢复和渲染复制/选择；专项通过，两个外部油猴仓库修复及同源码窄资产构建已推送，正式版本/日用安装由总协调统一完成。

- 2026-11-29：PRD 1.84 脚注子批次通过。插入不跳文末，浮窗沿原 Session 编辑、撤销/重做；补全、重复引用往返、容器缩进、保存重开及失败/组合输入保留均经专项验证。见 tests/reports/footnote-editing-20261129.md。

- 2026-11-29: PRD1.84 callout 两条真实删除路径改前失败、改后通过；类型标签独立于真实标题，40项相关浏览器和Web类型检查通过，语义清单与迁移等待总协调集中确认。

- 2026-11-29: PRD1.84 图片粘贴修复原位选区末尾与异步后续选区保留，33 单元/7 浏览器通过；缩放语义待确认。

- 2026-11-27: 0.1.108 平板实装验收通过：4 个待收文件落盘并与 Mac 一致，界面状态栏和提示显示同步问题，Mac 新建/删除的探针文件夹约 20 秒内同步到平板并自动清理。K70 已更新，服务锁屏未响应，同步状态待验收。

- 2026-11-27: PRD1.79 平板文件树与 Mac 差距大的原因是远端删除留下 154 个空文件夹，同步报错只在悬停提示且移动布局隐藏状态栏。已修复引擎与界面，37 项同步单元通过，待平板实装验收。

- 2026-11-27: 0.1.105 完成 683 单元、Mac 60/Windows 10 浏览器及两端桌面实包回归。桌面/Android 已发布，四台设备原位更新，K70 暂不可通过 ADB 安装。

- 2026-11-27: PRD1.77 按标签身份保留中央 Markdown 编辑器，暂存分屏的两个栏位一起恢复。延迟加载、笔记滚动与选区、只读栏活动命令专项通过。

- 2026-12-03: PRD1.79普通加载改为纯几何形变动画，去掉设置、历史、回收站、笔记打开和缩略图等配字；两项专项浏览器、Web生产构建与Mac固定签名实包检查通过。

- 2026-11-26: PRD1.74修复 query 对完整 callout 标记的拒绝与索引标点丢失，680单元、58浏览器、Mac/Windows正式包生产资源通过；0.1.102发布并原位更新五设备，Mac真实库 `[!question]` 返回42篇。

- 2026-11-26: PRD1.71删除全部旧格式兼容并迁移STEM图片/配置；672单元、123浏览器通过，未构建。

- 2026-11-26: 原生文件同步 P0 路径组、冲突和待收日志恢复完成隔离回归，设备已有冲突仍待现场处理。

- 2026-11-26: 修复部分解决同步冲突后的检查点水位，674 单元及类型检查通过。源码交付，OMEN 现场恢复暂停。

- 2026-11-25: PRD1.69连续文档支持PPT/PPTX来源并迁移课件规则；Mac/Windows浏览器与原生PPT回归通过，0.1.99发布并更新Mac/OMEN/ROG，Android待设备在线。

- 2026-11-25: PRD1.68虚拟文档分组pattern/files，运行时自然排序自动发现；STEM 27配置迁移；672单元、两端浏览器/原生通过，0.1.98发布，Mac/OMEN/ROG已更新，Android待设备在线。

- 2026-11-25: PRD1.67 Mac分组快捷键改为PhysicalCtrl+Shift+Z/X，Windows为空，原Option聚焦保留；668单元、Mac19/Windows7浏览器和两端原生通过，0.1.97发布并更新五设备；Android服务健康仍待验收。

- 2026-11-25: PRD1.66复现0.1.95单页只重排的漏验，修复同组成员直接显示；668单元、Mac52/Windows6浏览器及两端原生通过，0.1.96发布并更新五设备；Android服务健康待确认。

- 2026-11-25: PRD1.65颜色分组、固定加入顺序循环交换与复制标签完成；666单元、Mac50/Windows4浏览器、两端原生回归及Android生产包验证，0.1.95发布/五设备更新，Mac网页专项默认后台。

- 2026-11-25 PRD1.64 合并 Claude 触摸编辑分支并统一0.1.94主线，三端类型、658单元与31浏览器通过；0.1.94已发布并部署五台设备，平板healthz与真实触摸验收仍待完成。

- 2026-11-25: PRD1.63网页移动实例保留、连续文档真实路径定位和PDF预览、默认反色与开关记忆、Vim撤销分组完成。654单元/51浏览器及两端五组原生回归通过；0.1.93七资产发布/latest（源码79c8cd8），日用安装未更改。

- 2026-11-25: PRD 1.62 新增默认去除公式 tag、绝对/相对行号与含公式正文标题修复；647 单元与 27 相关浏览器用例覆盖，桌面 0.1.92 两端正式包验收与七资产发布/latest完成，日用安装未更新。

- 2026-11-24: PRD 1.60 默认新建文件夹选择与保存回读修复完成；641 单元、两个真实后端浏览器用例及类型检查通过，Mac/Windows 实包选择/保存/创建/回读通过；0.1.90 双 Release 与五设备安装完成，平板 healthz 超时边界已记录。

- 2026-11-24: PRD 1.59 原生细光标/主题文字选区恢复；0.1.89 桌面与 Android 发布，全部五台可达设备已安装。Mac/OMEN/K70 healthz 通过，ROG 保留未选库；平板健康接口超时，验收边界见专项报告。

- 2026-11-23 (PRD 1.58)：侧栏笔记去掉顶部栏；网页获得焦点时已绑定的 Shale 组合键由主进程交回应用；笔记标签拖到网页正文触发替换。641 单元、5 项浏览器与 Mac 0.1.88 完整 WebViewer 实包通过。

- 2026-11-22 (PRD 1.56)：Vim 默认灰黑/浅色光标与按主题自定义/恢复默认完成，颜色热更新保留模式、选区、历史与输入法租约；640 单元、7 项 Vim 浏览器、双平台实包颜色设置/输入法及 Mac 完整 WebViewer 通过。桌面 0.1.86 发布 7 资产，本机 Mac 原位升级与服务验收通过。

- 2026-11-22: PRD 1.53 同文件跨平台快捷键、Windows/Mac 双栏配置及 7 级正文内标题命令完成源码和隔离回归；桌面 0.1.83 已发布，Mac 实包与 Windows 构建验收通过。

- 2026-11-22 (PRD 1.52) 修复脚本重定向更新、卸载数据与单页标签交换；619 单元、45 分屏浏览器、真实 Electron 与 macOS 实包回归通过。v0.1.82 两平台 7 资产已发布，Mac 原位部署，真实卸载残留已清理；ALR 0.3.0 因扩展匹配范围待用户审阅。
- 2026-11-22 (PRD 1.51) 标签栏排序/交换（鼠标与触控）、分屏组整体移动、分屏分隔线调整比例与双击交换、侧栏吸附分隔线、隐藏滚动条并去掉侧栏阴影/半透明。619 项单元、split-editing 与 sidebar 浏览器回归 48 项通过（Windows Chromium），未打包、未在 Android 实机验收触控。

- 2026-11-21 (PRD 1.50) TeX 定界符支持从空模板触发公式片段，默认格式化保留两种写法。标题只用井号。607 项单元、56 项浏览器回归和带 STEM 片段的 macOS 隔离实包通过，桌面及 Android 0.1.79 已发布。

- 2026-11-21 (PRD 1.49) 公式源码括号按正确配对的嵌套深度循环六色，错误标红并加波浪下划线。

- 2026-11-21 (PRD 1.48) 新增打字时忽略触控板点击，默认关闭、1000 ms。606 项单元、Chromium 专项与外观/界面设置回归通过，未打包发布。

- 2026-11-21 验证空括号对在一次按键中删除和撤销，外侧光标、选区及含内容的括号使用普通删除。13 项键盘及引用/列表浏览器回归、602 项单元和生产构建通过。

- 2026-11-19 (桌面 0.1.76) 逐帧确认普通窗口和原生全屏的工作区无横移，保留地址栏自动聚焦。Mac 原位升级并通过启动和健康检查。

- 2026-11-19 (Android 0.1.73) 小米平板 6 Pro 验证系统栏使用深色主题，已连 ROG 且重启后保留 19 项文件冲突。两份原签名 APK 构建和验签通过。

- 2026-11-19 (PRD 1.47) macOS 原生包验证 Homepage 原位替换、普通标签切换、网页弹窗和重启恢复。本机已升级到 0.1.75。

- 2026-11-19 (PRD 1.46) 验证中央和两侧主页入口、区域内标签、文件与工作区恢复。桌面 v0.1.74 已发布并在本机验证中央顶部标签与右侧网页并存。

- 2026-11-19 (PRD 1.45) 恢复桌面内置网页浏览器及用户脚本导入、定期更新、扩权审阅。侧栏与命令面板回归通过，macOS 实际包验证标签切换、正常退出、重启恢复、脚本注入及自动更新。桌面 v0.1.73 发布。
- 2026-11-15 (PRD 1.44): PowerPoint 静态阅读已完成并发布 0.1.71，复用 PDF 阅读与侧栏结构、搜索及同一反色命令。600 单元、24 相关浏览器、Mac/Windows 实际原生包、生产入口与 Android 构建通过。OMEN/ROG 独有日志已归并并随项目入口推送 GitHub。

- 2026-11-15 (PRD 1.43) K70 无线调试恢复后仅 user0 原位升级0.1.70/code70，原签名、UID10246、首次安装时间与设置字节保留，非调试身份和原Vault health200通过。Mac/OMEN/ROG已完成70部署，平板仍离线待升级。
- 2026-11-14 (PRD 1.42) 用户要求部署所有可连接设备。Mac/OMEN/ROG/K70均由68原位升级69并启动；Mac/OMEN/K70健康检查通过，配置逐字节保留；ROG沿用原选库流程。K70仅user0，UID10246/首次安装时间保留，仍为非调试包。平板ADB与局域网发现均离线，按要求跳过。临时旧Mac应用、Windows安装输入和部署计划任务已清理。Android实机图表交互待验收。
- 2026-11-14 (PRD 1.42) 桌面v0.1.69已设Latest，7资产；android-v0.1.69预发布2个非调试APK。所有资产大小与完整标签源核对通过。Mac/Windows真实69包在临时库完成原始脚本拒绝、修正Canvas、官方控件图表及隔离验证。Android签名沿用原证书；日常安装与Android实机交互待验收。
- 2026-11-14 (PRD 1.42) 隔离图表与官方控件实现完成。560 单元、28 专项浏览器、三端类型、生产入口与真实 Electron 验证通过；原始错误代码仅显示块内错误，修正后的 Canvas 和 OpenAI 势能图可交互。Mac/Android69已构建，准备 Windows 与发布。
- 2026-11-14 (PRD 1.42) 用户将笔记图表明确限制为无破坏权限的嵌入组件。开始隔离脚本执行、修复高亮背景并接入 OpenAI 官方开源控件。
- 2026-11-13 (PRD1.41) 三端宿主修复已提交并推送。558单元、三端类型、生产入口、独立server和真实Electron生命周期通过；浏览器396/402，6失败在原提交复现。Mac/OMEN/ROG正式67已原位安装并启动，桌面/Android Release已发布，K70正式67原位升级、签名/UID/配置/原STEM健康通过，前台Back/剪贴板/导出待验收。见tests/reports/host-lifecycle-20261113.md。
- 2026-11-13 (PRD 1.41) 开始按三端审查逐项核实和修复，使用现有 DocumentSession、VaultCatalog、插件请求和保存退出链路，处理宿主启动/关闭及 Android 恢复。
- 2026-11-08 (PRD 1.40): Android66已原位部署，tabletRelease保留旧.debug身份但manifest/BuildConfig/JNI/WebView调试均关闭；两机无DEBUGGABLE、run-as拒绝，原签名/UID/首次安装/权限保留。Mac/OMEN/ROG65均正常启动无调试参数。Android66两APK大小/标签源核对通过，旧65发布说明标记替代；详见tests/reports/android-release-20261108.md。
- 2026-11-08 (PRD 1.39): 0.1.65已部署Mac/OMEN/ROG/平板/RedmiK70，Mac/OMEN真实STEM健康，ROG保留原生选库流程，Android保留原签名/UID/首次安装时间但锁屏UI验收待解锁。Mac后续仅arm64；桌面Latest 7资产与Android独立预发布2APK的大小/tag源一致。旧Mac Intel输入、Android旧APK与临时源码/密钥、Windows旧release及临时构建已清理；详见tests/reports/device-deployment-20261108.md。
- 2026-11-06 (PRD 1.38): 连续文档0.1.64已发布Latest；统一原生文件标题/H1/正文，标题改名同步JSON；目录大纲入口/逐文件与标题折叠、共享MD/PDF缩略图及不可绘制块留白。修复公式status误判、空编辑器高度污染、导航换窗/程序位移及CM/PDF双补偿。553项单元、三端类型/构建、聚合浏览器多轮与真实25章原生副本验收通过，Mac双架构签名和7资产大小/tag源一致。安装版未替换。
- 2026-11-06 (Android 0.1.63): 共享0.1.62渲染器/服务的安卓构建；Node堆上限改为1024MiB，Android跳过全文索引JSON缓存的读写，避免大型STEM库冷建/序列化内存不足。22项索引/搜索/目录回归、生产构建、APK/lint/签名/16KB对齐通过；平板原包名/签名覆盖安装，实际启动检查进行中。
- 2026-11-06 (PRD 1.37): 修复 16 个已复现失败，Ctrl→Control、Alt→Option；修复短笔记异步公式行高与字体完成后的列表前缀测量，处理 Mac Control 主键链接点击及 APFS 大小写改名恢复。160 个浏览器/集成、546 个单元全部通过；类型、构建、打包入口与 Mac 双架构签名通过。见 tests/reports/macos-test-fixes-20261106.md。
- 2026-11-06 (PRD 1.36): 标题/范围等整段嵌入中的公式按宿主位置编号(嵌入加载后报告内容，宿主重算)，编辑嵌入时保持宿主编号。新增单元与浏览器用例通过；单元 542 中仅已知大小写改名用例失败，渲染回归失败用例均为已知基线问题。
- 2026-11-06 (PRD 1.35): 公式嵌入按宿主位置独立编号，隐式引用取前方最近显式实例(否则原始编号，跨笔记带笔记名)，别名优先；嵌入铅笔并入右上控件组并增加复制原始引用。新增单元与浏览器用例通过；单元 541 中仅已知大小写改名用例失败，渲染回归其余失败用例改动前同样失败。
- 2026-11-05 (PRD 1.34): 嵌入控件改为左上角铅笔编辑内容(失焦/Esc 自动退出，无“完成”按钮)，右上角增加 `</>`。新增浏览器用例通过；embed-edit 其余 2 个失败用例改动前同样失败(macOS 上 Control+End 不到文末、range 用例定位器歧义)；单元 539/540(已知大小写改名用例)。桌面 0.1.61 已安装到本机(/healthz ok)并发布 v0.1.61 为 Latest(Mac arm64/x64)。
- 2026-11-05 (PRD 1.33): 桌面 0.1.60：右下角分组/配置、JSON 高亮及保存前校验，连续 MD 分章直接编辑与独立保存/撤销，原生文件管理器右键。新增 7 项单元通过；全量 539/540(原有 macOS 大小写改名失败)，44 项浏览器回归通过。真实教材副本的打包应用验证独立编辑、撤销、非法 JSON 保留有效文件、实际 Finder 定位，最终原生包截图确认布局；本机原位安装后 24 文档/231 来源、缺失 0，原 30 标签与配置恢复。v0.1.60 已发布为 Latest，7 个远端资产大小及 tag 目标核对通过。
- 2026-11-05 (PRD 1.32): 虚拟文档，桌面 0.1.59。隐藏配置、树/选择器单文档投影，Markdown/PDF 连续阅读、自动目录、统一大纲、邻近窗口与独立编辑。新增单元 9 项通过，全量 532/533(原有 macOS 大小写改名失败)；新增长章节标题/跨章、PDF 书签/页窗口测试连续三轮通过；真实教材副本的原生验收补上可视正文断言，修复异步展开覆盖导航锚点。STEM 配置 24 组/231 来源，无物理合并。
- 2026-11-05 (PRD 1.31): 源码展开灰色与 TeX 定界符。新增 source-syntax/callout 浏览器用例与 math、format 单元用例均通过;单元 523/524(已知大小写改名用例);elements 4、render.spec 2、theme-render 1、math-transition 1(macOS 上 Control+z 不是撤销)失败，改动前同样失败。桌面 0.1.58。
- 2026-11-05 (PRD 1.30): MCP 说明笔记。新增 mcpPreferences 服务、`/api/settings/mcp`、`/api/operations/instructions`、设置页 MCP 分区;get_context 返回 `standing_instructions`;stdio 与 HTTP MCP 连接说明列出链接。新增单元 3 个通过,全量 519/520(已知大小写用例),server/web typecheck 与 build 通过。
- 2026-11-05: 用户选定 callout 样式(conclusion 改为 circle-arrow-right + 8,145,178);桌面 0.1.55 本机构建安装,`/healthz` 200;用 Vault 真实 Theme.css 在渲染页核对 proof/think/tactic/todo 及三种新类型的颜色图标,标题位置不变。
- 2026-11-05 (PRD 1.29): 自定义 Callout。新增 `calloutStyles.ts`,原生 Callout 按 Shale 约定从 CSS 读取颜色和图标,标题不再写死 slot 颜色;引入 lucide 1.69.0(懒加载);内置 definition/premise/conclusion。web typecheck、build 通过;新增 callout-styles 浏览器用例通过;elements/theme-render 中 5 个用例失败,改动前基线同样失败;单元 516/517(同上已知大小写用例)。
- 2026-11-05 (PRD 1.28): MCP 新增 `shale_find_targets`(复用 `suggestContentTargets`,加类型过滤,带编号公式可按 TeX 查找;`id` 模式检查占用),提议修改用 `checkContentIds` 拒绝新增的重复/错位/已被他处使用的类型 ID,新增未解析引用返回 warnings;说明鼓励语义 ID。catalog schema 升至 5。单元 516/517(唯一失败为 macOS 大小写不敏感文件系统上已有的大小写改名用例,原代码同样失败)、server/web typecheck 通过。
- 2026-11-05: Mac(arm64,Apple Silicon)从 5dd940e 源码本地构建 0.1.53(`electron-builder --mac dir --arm64`,ad-hoc 签名),替换 `/Applications/Shale.app`(原 0.1.37);重启后 `/healthz` 200,首次启动 healthy 12.6s。随后构建 arm64/x64 dmg/zip 与 latest-mac.yml 补传到 v0.1.53 Release。Node 26 下 `extract-zip` 解压 tunnel 时 Promise 不 resolve(只解出部分文件),需按 `bundle-tunnel.mjs` 步骤用系统 `unzip` 补齐;见 AGENTS.md。
- 2026-11-02 (PRD 1.27): 公式/表格/代码块(含 Mermaid、HTML 预览)/Callout/HTML 块悬停显示 剪贴板(`![[^id]]`)/link(`[[^id]]`)/`</>` 按钮组,与命令面板共用 `copyContentReference`;内容身份新增 `table-`/`html-`(块后空一行),种类名单收敛到 `CONTENT_TARGET_NAMESPACES`。按钮组放在新模块 blockControls.ts,避免 store→fragmentNavigation→sourceControls 导入环。core 123/123、单元 513/514(唯一失败为已知 fileSyncGit 超时)、typecheck、Edge render 新增 5/5,全量 358/363 中 3 个 Mermaid 用例因图标 SVG 被计数而修正选择器后通过,其余 2 个单独与重复运行通过。未打包/安装。
- 2026-11-02: 启动提速——搜索索引缓存增量恢复(只重新解析 stamp 变化的笔记,无变化不重写,有变化延后 30s 保存),catalog 先发布、全文索引在监听后后台加载(加载期间编辑排队回放,搜索等待);STEM 副本实测监听 缓存命中 3.7-3.9s(原 7-11s)、改 10 篇 3.8s(原全量约 24s)。单元 514/514;桌面 0.1.52 已安装到 OMEN,真实 STEM 首次启动 healthy 6.8s。
- 2026-11-02: 紧挨着写的独立公式 `$$a$$$$b$$` 拆成两个公式(与 Shale 一致):`$$` 只在第一个未转义的 `$$` 处闭合,刚闭合公式的 `$` 不再阻止下一个公式开始;此前第二个公式不被识别,渲染错位、无法编号或引用。markdown-core 新增粘连用例,单元 509/509、typecheck 通过;未在应用中目视验收。
- 2026-11-02 (PRD 1.25): sync-server 服务端 Git 备份(第 1 步,未部署):`backup.mjs` 只读快照→提交→LFS→非强制推送,CLI `--backup-once`/`--backup-dry-run`;服务端测试 13/13、打包 2/2;STEM 真实数据 dry-run 对 3b3f1cc 差异 0(6445 文件/5573 LFS)。待办:ROG 部署(第 2 步)、客户端移除 Git(第 3 步)。
- 2026-11-02 (PRD 1.24): Git 备份不再提交含令牌的 `sync.jsonc`/`git.jsonc`(写入 `.git/info/exclude`、移出旧索引、冲突分支跳过),本地文件与文件同步不变;fileSyncGit 5/5。
- 2026-11-02 (PRD 1.23): 代码审查修复——附件上传同名不覆盖(`name N.ext`)、剪贴板 `image.png` 改名 `Pasted image <时间>.png`、multipart 中文文件名 UTF-8;Windows/macOS `.GIT`/`.git.` 路径保护;trash/remove/copy/restore 与保存共用文件写锁;搜索索引达阈值时同步 vacuum、冷启动用 `loadJS` 免二次序列化;移除无调用的 `listMarkdownFiles`。单元 506/506、file-defaults 4/4。
- 2026-11-01: 行内公式兼容 mhchem 参数内的 `$`(`$\ce{A <=>[$k_1$][$k_{-1}$] B}$`)，花括号内的 `$` 不再闭合公式；格式化自定义正则运行时遮蔽公式内部 `$`。单元 503/503、Edge 公式规格 37/37；桌面 0.1.49 已构建并安装到本机。
- 2026-11-01 (PRD 1.22): 拖入分屏组改为交换位置([A,B],C 拖 C 到 B → [A,C],B)，组内标签可作落点，组员互拖交换两栏；split-editing 41/41、单元 500/500。
- 2026-11-01 (PRD 1.21): 分屏时 + / new-tab 单独显示新 Homepage、暂存分屏组(不再替换组内一栏)；split-editing 40/40、单元 498/498。
- 2026-11-01 (PRD 1.20): 名称选择器匹配与排序改用上游 fuzzy-chinese 的 DP 与评分(`rlx` 先出"热力学…",不再被英文长名跳跃命中压过);search-core 11/11、单元 499/500(git 备份测试并发超时,单独重跑 5/5)。
- 2026-11-01 (PRD 1.19): 分屏组改为整体标签——点击组外标签单独显示、暂存分屏组(parkedSplit)，点组员恢复；split-editing 39/39、单元 498/498。
- 2026-11-01 (PRD 1.18): 平等分屏——分屏标签组、副栏标签化、关闭一栏另一栏铺满、分屏新侧打开 Homepage、标签拖入分栏；split-editing 38/38、相关规格 39/40(pdf-toolbar:228 既有失败)、单元 498/498。
- 2026-11-01 (PRD 1.17): 删除 Canvas 白板与繁体词典；快速切换器拼音搜索提速（6500 条目每键约 45ms → 首键约 10ms、后续 <1ms，新旧匹配 96 万次比对零差异）。
- 2026-11-01 (UI consistency): theme status tokens, sidebar empty/error rows, settings field widths, missing icons/classes and
  dialog Escape/semantics unified; types, 500 unit tests and related renderer specs checked (pdf-toolbar:228 pre-existing).
- 2026-11-01 (PRD 1.16): PRD 与现状对齐——删除登录/分享/深链/Agent REST API/Docker/插件在线安装描述，
  改为本地访问控制、原生文件同步 + Git 备份、MCP、Android 和当前桌面打包；新增 FR-14/15/16。仅文档修改。
- 2026-10-18 (FR-13 compact desktop title bar): implemented a single Windows/Linux menu row
  with native window controls, no app icon/name, native submenu actions and accelerators,
  keyboard menu access, dragging, and light/dark styling. macOS and browser UI unchanged.
  No build, runtime or UI validation was performed, as explicitly requested by the user.
- 2026-06-27 (security fix — leo thang quyền qua token share): `verifyToken()` (server/src/services/auth.ts)
  chỉ kiểm tra chữ ký nên **mọi** token ký bằng `auth.jwtSecret` đều được chấp nhận như phiên owner. Endpoint
  public `POST /public/shares/:id/unlock` ký unlock-cookie bằng cùng secret → người được chia sẻ (có mật khẩu
  share) có thể replay JWT đó làm Bearer token và đọc/ghi toàn vault, `/api/settings`, `/api/keys`, WS stream.
  **Sửa:** (1) `verifyToken()` bắt buộc `sub === 'owner'` và ghim `algorithms: ['HS256']` (chặn cả alg=none).
  (2) `issueToken()` ghim HS256. (3) Defense-in-depth: unlock token nay mang `sub: 'share'`, và `isUnlocked()`
  (shares.ts) xác minh `sub === 'share'` + đúng `share.id`, ghim HS256. Đã xác minh: owner=accept, share=reject,
  alg=none=reject. Typecheck sạch. Báo cáo riêng tư từ enduser theo SECURITY.md (v0.1.0, commit 8c5c283).
  **Kèm 2 hardening mức thấp từ cùng báo cáo:** (a) `rendercanvas.ts` — geometry node (`x/y/width/height`) và
  `textAlign` lấy từ JSON `.canvas` bị nội suy thẳng vào `style="…"` không escape/ép kiểu → `.canvas` độc hại
  (import/tải về rồi share) có thể thoát attribute & chèn HTML. Sửa: ép geometry về số hữu hạn (`num()`) ngay khi
  parse nodes (an toàn cho cả `style`, `bbox`, phép cộng `shifted`), whitelist `textAlign` ∈ {left,center,right}.
  Đã test: payload `<script>`/`onerror` bị vô hiệu. (b) `settings.ts#sanitizeVault` — `allowedRoots` nay lọc chỉ
  string không rỗng và `path.resolve` về tuyệt đối, tránh persist phần tử rác làm crash `path.*`. **Hoãn (item 1):**
  default-password (`123456`) login qua API là thiết kế có chủ đích ("dùng được ngay", auth.ts §10-11) — không sửa
  lặng lẽ; nếu siết cần cập nhật PRD trước. Prod hiện đã đặt pass tùy chỉnh nên không bị phơi nhiễm.
- 2026-06-24 (security fix F-03 — bypass rate-limit login qua `X-Forwarded-For`): trước đây
  `app.set('trust proxy', 1)` luôn bật ⇒ `req.ip` lấy từ `X-Forwarded-For`; instance lộ trực tiếp
  (bind `0.0.0.0`) cho phép attacker tự đặt XFF mỗi request → mỗi "IP" một bucket → vượt giới hạn
  10 lần/15 phút (brute-force pass mặc định 6 ký tự). **Sửa 3 chỗ:** (1) `server/src/config.ts` —
  thêm `trustProxy` parse từ env `TRUST_PROXY`, **mặc định `false`** (không tin XFF khi không có proxy);
  nhận `true`/số hop/danh sách subnet. (2) `server/src/index.ts` — `app.set('trust proxy', config.trustProxy)`
  thay cho giá trị cứng `1`. (3) `server/src/middleware/ratelimit.ts` — limiter khóa theo
  `req.socket.remoteAddress` (địa chỉ TCP peer **không thể giả mạo**) thay cho `req.ip`, nên throttle
  giữ vững bất kể cấu hình `trust proxy`. Cập nhật PRD (FR-9 env `TRUST_PROXY` + NFR bảo mật). Typecheck sạch.
  **Điều chỉnh 2026-06-27 (khi merge PR #1):** vì phần fix rate-limit theo socket TCP ở trên đã tự vá F-03
  bất kể `trust proxy`, nên **giữ mặc định `trust proxy` = bật (`true`)** thay vì đổi sang `false` — tránh
  làm phiền số đông chạy sau reverse proxy (mất cờ `Secure` của cookie + cần cấu hình thêm). `TRUST_PROXY`
  vẫn cấu hình được để hạ xuống `false`/số hop/subnet khi cần.
- 2026-06-23 (fix — internal link tới file `.canvas`): click wikilink trỏ tới `Foo.canvas` bị điều hướng sang
  note markdown mới `Foo.canvas.md`. Nguyên nhân: link graph (`keyToPath`) chỉ index file markdown nên
  `/api/.../resolve` trả `null` cho target có đuôi `.canvas` → client rơi vào nhánh tạo note & nối thêm `.md`.
  Sửa 2 chỗ: (1) `server/src/routes/search.ts` — khi `resolveLink` miss và target có đuôi **không phải md**, fallback
  sang `resolveFile` (file index toàn vault) để mở đúng canvas; bare `[[Foo]]` vẫn giữ hành vi cũ. (2)
  `web/src/lib/store.ts#openWikilink` — chỉ nối `.md` khi target **không có đuôi**, tránh `Foo.canvas.md`. Typecheck sạch.
  **Khi deploy phát hiện thêm 2 lỗi:** (a) note đã chuyển vào `.trash` vẫn bị index trong link graph nên file rác
  `Foo.canvas.md` (do chính bug cũ tạo) **che** canvas thật → `/api/resolve` trả path trong `.trash`. Sửa: bỏ qua
  dotfile/dot-dir trong `listMarkdownFiles()` + `updateLinkGraphForFile()` (đồng bộ với tree view & fileindex). (b)
  `.dockerignore` không loại `obsvault` (~6 GB LFS bind-mount) nên `COPY . .` nuốt cả vault → build prod treo ~30 phút;
  thêm `obsvault`/`*.tsbuildinfo`/`desktop/dist|release` → COPY còn ~1.5s. **Đã deploy & verify trên prod**
  (`xnohat.i234.me:8787`): resolve `Agent SLM Business Model.canvas` → đúng canvas thật, bare wikilink & note thiếu không regression.
- 2026-06-22 (FR-13 — Desktop app Electron đa nền tảng, theo yêu cầu người dùng): bundle Shale thành
  app cài đặt mac/win/linux (arm64/x64/ia32) tải từ GitHub Release. Thêm workspace `desktop/` là **Electron
  shell** spawn đúng server Express hiện có như tiến trình con (`ELECTRON_RUN_AS_NODE`, `127.0.0.1` + cổng
  ngẫu nhiên) rồi load SPA trong `BrowserWindow` — không đổi 1 dòng server/web code. Mấu chốt đóng gói: server
  **không có native module runtime** (chỉ `fsevents` optional/macOS) nên esbuild bundle được thành **1 file
  `.mjs`** và cross-arch chỉ là tải Electron binary tương ứng (không cần rebuild/qemu/wine). UX liền mạch: lần
  đầu chọn vault, dữ liệu vào `userData`, **auto-login** bằng mật khẩu ngẫu nhiên/máy (seed JWT cookie vào
  session, tự đặt custom password để không bắt đổi pass). Đóng gói electron-builder: dmg/zip · nsis/portable ·
  AppImage/deb; CI `release.yml` matrix 3 OS publish GitHub Release (draft) khi push tag `v*`. **Verify thật
  trên macOS arm64**: (1) bundle server chạy độc lập → healthz `{ok:true}`, login override OK; (2) chạy Electron
  (unpacked) với config seed → server boot cổng ngẫu nhiên, `userPasswordHash` set, `mustChangePassword:false`,
  không lỗi; (3) `electron-builder --dir` → `Shale.app`, layout `resources/server/{dist,public}` đúng,
  chạy bản packaged → server boot từ resources, healthz/login OK. Typecheck desktop sạch. *Gotcha:* shell có
  `ELECTRON_RUN_AS_NODE=1` (từ crawbot) khiến `require('electron')`→string lúc test → launch test phải
  `env -u ELECTRON_RUN_AS_NODE` (app packaged không bị); electron hoist root node_modules nên phải pin
  `electronVersion` cho builder. **Chưa làm:** code-sign/notarize, auto-update.
- 2026-06-22 (Fix Graph view dưới CSP không cho `unsafe-eval`): trên host production (vd `360of.me`) Graph
  view trắng + lỗi `Current environment does not allow unsafe-eval, please use pixi.js/unsafe-eval module`.
  PixiJS v8 sinh code shader/UBO bằng `new Function()`, bị CSP chặn. Sửa: trong `GraphView.tsx` import
  `pixi.js/unsafe-eval` (module tự cài polyfill không-eval) trước `app.init()`; thêm `declare module` cho
  subpath trong `vite-env.d.ts` (Pixi không export `types` cho subpath này). Typecheck + build pass.
- 2026-06-19 (FR-2 — Audio/Video embed phát được như Shale, theo yêu cầu người dùng): note `.mp4`
  (Trilium export: frontmatter + `![[clip.mp4]]`) trước đây chỉ hiện link xanh, nay render **trình phát
  HTML5 thật**. Sửa 3 đường render — Live Preview (`MediaWidget` trong `livePreview.ts`, là view đang
  dùng cho cả Reading read-only), Reading/transclusion/canvas (`markdown.ts`), public share SSR
  (`renderhtml.ts`); cả 3 thêm `<video>/<audio>/<source>` vào allowlist `rehype-sanitize` (nếu không
  sanitizer xoá tag). Mở thẳng file media từ tree → player (`Workspace.tsx`, như ảnh). Bộ extension khớp
  Shale (video `mp4/webm/ogv/mov/mkv`, audio `mp3/wav/m4a/3gp/flac/ogg/oga/opus`) gom về
  `web/lib/media.ts` + `server/services/mime.ts`; size param `![[clip.mp4|W]]` đặt width video.
  **Mấu chốt:** route serve binary (`GET /api/files/content` + raw share) đổi từ `readFileBuffer`→`res.send`
  (đọc cả file vào RAM, không seek) sang **stream + HTTP Range** (`services/httpfile.ts` →
  `sendFileWithRange`): trả 206 Partial Content nên scrub/seek video & Safari phát được. Verify thật:
  login `access` → `GET …/8257903_hd (2).mp4` (resolve basename từ `Attachments/`, 17MB) trả 206
  (`Content-Range: bytes 0-1023/17758055`, `video/mp4`, `Accept-Ranges: bytes`), full GET 200, range
  vô lệ 416; sanitizer giữ nguyên `<video>/<audio>` (test `renderNoteHtml`). Visual screenshot trong app
  bị chặn (profile Chrome debug đang bị instance khác khoá — không tự ý kill) → xác minh qua bundle có
  `cm-embed-video`/`media-embed` + hợp đồng server/sanitizer.
- 2026-06-19 (Fix 2 bug Files panel — verify bằng Chrome DevTools end-to-end trên vault test):
  **(1) Nút Sort không hoạt động:** menu sort mở bằng **click trái** bị đóng ngay lập tức bởi chính cú click đó.
  `ContextMenu` gắn listener `window 'click'` để đóng khi click ra ngoài; với click trái, sau khi React commit effect,
  cú click vẫn đang bong-bóng tới `window` → listener bắt được → đóng menu. (Menu chuột phải không dính vì sự kiện
  `contextmenu` không phát ra `click`.) Fix: gắn listener đóng ở **tick kế tiếp** (`setTimeout(…, 0)`) trong
  `web/src/components/ContextMenu.tsx`. Verify: click nút Sort → menu hiện đủ 6 mục (đúng như Shale app: File name
  A→Z/Z→A, Modified new→old/old→new, Created new→old/old→new) → chọn "File name (Z to A)" → file đảo thứ tự (folder vẫn nhóm trước).
  **(2) Kéo-thả di chuyển file không ăn:** chỉ **hàng folder** mới nhận drop; thả file lên một **file khác** hoặc vào
  **vùng con của folder đang mở** thì sự kiện drop bong-bóng lên root handler → no-op (file gốc) hoặc chuyển nhầm về vault root.
  Fix: hàng file cũng là drop target (`onDragOver/onDragLeave/onDrop` + class `drop-target`), thả lên file = chuyển vào
  **thư mục cha của file đó** (đúng hành vi Shale) trong `web/src/components/FileTree.tsx`. Verify: kéo file root thả lên
  file nằm trong folder Alpha (đang mở) → file chuyển hẳn vào Alpha (trước đó đứng yên).
- 2026-06-18 (Phase 30 — Canvas nâng cấp tương tác + Canvas public share + chùm fix UX theo phản hồi liên tục):
  **Canvas (M25.7–25.9):** marquee kéo-chọn nhiều node + đường gióng (alignment snap-guides) port từ
  `getSnapping/O3/P3` của Shale asar (snap 4 góc + tâm, dist `ceil(15/scale)`, Alt tắt snap, Shift khoá trục);
  phím tắt format (⌘B/I/K/L/`⌘/`, `toggleWrap`) + căn lề text (`TextNode.textAlign`, nút selection-menu + submenu).
  **Canvas public share (FR-10 mở rộng):** `server/src/services/rendercanvas.ts` render `.canvas` ra HTML tĩnh
  (node tuyệt đối + edges SVG, text/embed qua `renderNoteHtml`, allowlist ảnh qua `canvasEmbedTargets`); `sharepage.ts`
  nhánh canvas (layout `bare`, og:meta), `shares.ts` cho phép `.canvas`; client mở "Share…" cho canvas (Workspace +
  FileTree). Verify CDP end-to-end: tạo share → `/share/:id` HTTP 200 render đủ node/edge/arrow + og:title.
  **Fix UX:** (a) mũi tên edge to hơn; (b) menu chuột phải card mở tại con trỏ + clamp trong màn hình (fixed + đo);
  (c) **thu panel trái không còn chừa khoảng trống phải** — `.app` grid đổi sang cột theo biến `--sidebar-width/--right-width`
  + pin `grid-column` từng cột (col editor luôn `1fr`); (d) **kéo resize sidebar trái** (`.sidebar-resizer`, clamp 180–560px,
  lưu `localStorage`); (e) bỏ nút **Refresh** thừa ở header Files (đã có Sync dưới); (f) **fix 2 thư mục Attachments/attachments**
  — upload resolve thư mục **case-insensitive** (`vault.resolveDirCaseInsensitive`) nên dùng lại folder sẵn có thay vì tạo trùng.
  Typecheck + build (server + web) sạch.
- 2026-06-15 (Phase 29 — Sort by modified/created time, nhanh nhờ stat cache): thêm 4 lựa chọn sort theo
  thời gian (Modified/Created · new→old / old→new) vào dropdown header Files. **Nhanh**: server giữ
  `statCache` (Map path→{mtime,ctime}) trong RAM — `listTree()` fill 1 lần (stat song song theo từng thư mục),
  steady-state đọc cache → 0 syscall; watcher gọi `invalidateStat(rel)` khi file add/change/unlink nên chỉ
  re-stat đúng file đổi. Tránh hẳn vấn đề 27k stat/lần-fetch mà comment cũ cảnh báo. `TreeNode` thêm `ctime`
  (server lấy `birthtimeMs || mtimeMs`). Sort client-side đệ quy per-folder (folder luôn nhóm trước, sort theo
  tên; file theo tiêu chí chọn) — đúng như Shale chỉ sort các item **đang hiện diện** trong panel (collapsed
  không render). `treeSort` mở rộng 6 giá trị, persist. Typecheck + build sạch.
- 2026-06-14 (Phase 28 — File tree header toolbar parity Shale theo yêu cầu người dùng): dựng lại header
  sidebar Files đủ nút như Shale: **New note** (icon `square-pen`), **New canvas** (`layout-dashboard`),
  **New folder** (`folder-plus`), **Change sort order** (dropdown: File name A→Z / Z→A, có ✓ ở mục đang
  chọn — `treeSort` persisted, sort đệ quy client-side, folder luôn trước), **Auto reveal current file**
  (toggle `autoReveal` persisted — tự expand ancestors + scroll tới file active khi đổi file), **Collapse all /
  Expand all** (1 nút đổi trạng thái theo `expanded.length`; expand-all gom mọi folder path qua
  `collectFolderPaths`), + giữ Refresh/Trash. Store: `setExpanded`, `treeSort/setTreeSort`,
  `autoReveal/toggleAutoReveal` (thêm vào PERSIST_KEYS + applyPersisted). CSS: `.nav-header` cho `flex-wrap`
  (8 nút không tràn trên mobile), `.nav-action.active` màu accent. LƯU Ý: sort theo modified/created time chưa
  làm vì server cố tình không stat mtime từng file (~27k file → 27k syscall mỗi lần fetch tree). Typecheck +
  build sạch; bundle chứa đủ chuỗi nút.
- 2026-06-14 (Phase 27 — Canvas mobile edit-save + nút New canvas theo phản hồi người dùng): (1) **fix
  Android Chrome không lưu được text khi double-tap edit node**: nguyên nhân là blur của `<textarea>`
  thường KHÔNG kích hoạt khi bàn phím mềm Android đóng → edit mất. Thêm `commitTextEdit()` (idempotent,
  guard qua `editingNodeRef`) gom mọi đường lưu, và **listener `pointerdown` capture-phase trên document**
  (chạy khi đang edit): chạm/click ra ngoài textarea (trừ `.canvas-textmenu/.canvas-linkpicker/.canvas-notepicker`)
  → commit. onBlur/linkPicker-dismiss nay cũng route qua `commitTextEdit`. (2) **double-tap touch tự nhận
  diện** trong `beginNodeDrag` (2 tap <350ms cùng node) → `activateNode` (text→edit, file→open, link→open)
  vì Android không sinh `dblclick` đáng tin. (3) **nút "New canvas"** (icon `layout-dashboard`) trên header
  sidebar Files cạnh New note/New folder — trước chỉ tạo được canvas qua right-click (không khả dụng trên
  mobile). Typecheck + build sạch; bundle chứa selector tap-outside + ngưỡng 350ms.
- 2026-06-14 (Phase 26 — Ảnh: resize + zoom lightbox theo yêu cầu người dùng): (1) **kéo để resize** ảnh
  nhúng — 2 thanh handle trái/phải hiện khi hover trong Live Preview, kéo đổi rộng (clamp 40..bề rộng content,
  giữ tỉ lệ height auto) và **ghi lại vào source** dạng size param Shale qua `writeImageWidth()`:
  `![[img|W]]` cho wikilink embed, `![alt|W](url)` cho ảnh markdown (recover vị trí widget qua `posAtDOM` rồi
  re-match token phủ vị trí). (2) **Size param cho ảnh markdown** `![](…)`: alt mang `|W`/`|WxH` nay áp dụng
  width/height ở cả Live (imgRe) lẫn Reading (markdown.ts) — trước chỉ `![[…]]`. (3) **Lightbox zoom**
  (`lib/imageLightbox.ts`): click ảnh ở cả 2 mode → overlay toàn màn hình; wheel zoom theo con trỏ, pinch
  2-ngón theo tâm, kéo/1-ngón pan, double-click reset, Esc/click nền/× đóng. Typecheck sạch. Build + deploy prod.
- 2026-06-13 (Phase 25s — Canvas drag handle + fix node lẹm trái trên mobile): (1) **drag handle** (grip
  chấm) nổi trên đỉnh mỗi node — tap/giữ-kéo để di chuyển node (tiện cho touch); hiện khi hover/selected và
  **luôn hiện trên mobile**; `onPointerDown→beginNodeDrag`, `touch-action:none`. (2) **fix node bị lẹm một
  miếng bên trái ở vài mức zoom trên mobile Safari**: `.canvas-world` đang `width:0;height:0` → Safari clip
  descendant scaled nằm trái/trên gốc → đổi thành `width:100%;height:100%;overflow:visible`. Smoke-test
  (viewport 390px): node render đủ viền trái; grip kéo node bằng touch +200/+150 và mouse −150/−100; pan nền
  vẫn +120; không lỗi console. Typecheck + build sạch. Deploy prod.
- 2026-06-12 (Phase 25r — Canvas mobile: pinch-zoom + toolbar không overlap): trên điện thoại canvas không
  pinch-zoom được (`touch-action:none` chặn gesture trình duyệt) và 2 toolbar dưới đè nhau. Fix: (1)
  **pinch-to-zoom + 2-ngón pan** qua listener pointer **capture-phase** trên viewport (ngón thứ 2 hủy drag
  1-ngón rồi pinch, chạy cả khi đặt trên node); 1-ngón pan vẫn dùng pointer drag cũ. (2) `@media
  (max-width:768px)`: tách **zoom toolbar (trái-dưới)** và **add toolbar (phải-dưới)**, target chạm to hơn.
  Smoke-test (viewport 390px, synthetic touch): pinch scale 1.5→4 và 4→0.8; 1-ngón pan Δx đúng; toolbar tách
  2 góc; không lỗi console. Typecheck + build sạch. Deploy prod.
- 2026-06-12 (M3.6 — Trash UI + deleteMode, theo yêu cầu người dùng): thêm setting `vault.deleteMode`
  (`trash` mặc định | `permanent`) — DELETE `/api/files/` rẽ nhánh trash vs `vault.remove()` xoá hẳn.
  Service vault: `listTrash/restoreFromTrash/deleteFromTrash/emptyTrash` (+ `pruneEmptyDirs`, guard
  `assertInTrash` chống thao tác ngoài `.trash`). Routes `/api/files/trash` (GET list · POST restore ·
  DELETE item · DELETE empty). Frontend: `api.listTrash/restoreTrash/deleteTrashItem/emptyTrash`, store
  `trashOpen/setTrash`, modal `TrashView` (Restore / xoá vĩnh viễn / Empty trash) mở từ nút 🗑 header Files,
  command palette "Open trash". Settings → Vault & Files thêm select chế độ xoá. Confirm/notify file tree +
  pane menu đổi sang generic "Delete" + báo "Moved to trash" / "Deleted permanently" theo response. Verified
  end-to-end qua curl trên vault tạm: trash list giữ cấu trúc thư mục, restore né trùng tên + prune dir rỗng,
  permanent mode xoá hẳn (không lưu bản sao), empty trash, guard "Not a trash item", PUT deleteMode giữ
  nguyên `vault.path`. Typecheck 2 workspace sạch.
- 2026-06-12 (Phase 25q — Canvas external link new-tab + open zoom-to-fit theo phản hồi): (1) **external
  link** (`http(s)://`) trong card → `onClickCapture` trên node `window.open(href,'_blank')` mở tab trình
  duyệt mới (wikilink href="#" vẫn rớt xuống openWikilink). (2) **Mở canvas tự Zoom-to-fit**: bỏ reset view
  cứng {60,60,1}; effect `fittedFor` gọi `zoomFit()` 1 lần/canvas (rAF sau khi data parse + viewport có kích
  thước). Smoke-test: canvas 2 node cách xa mở ở 53% fit cả 2; click external link → window.open _blank;
  không lỗi console. Typecheck + build sạch.
- 2026-06-12 (Phase 25p — fix click wikilink trong canvas card): click vào `[[link]]` trong text card không
  navigate được — do click thật bị jitter >1px → lazy `setPointerCapture` (node move) retarget click khỏi
  link. Fix: trong `beginNodeDrag`, nếu pointerdown rơi vào `[data-wikilink]`/`a` thì **return sớm** (không
  bắt đầu drag/capture, không stopPropagation) → để click đi tới Preview.onClick → `openWikilink`; viewport
  vẫn không pan (target nằm trong .canvas-node). Smoke-test: real CDP click link "NoteA" trong card →
  điều hướng `/note/NoteA.md`; không lỗi console. Build sạch.
- 2026-06-12 (Phase 25o — Canvas "Add link" dropdown search note như Shale): "Add link" giờ mở
  **dropdown search note** (tái dùng style notepicker) tại caret thay vì chỉ bọc `[[]]`. Lưu caret
  (`linkInsertPos`), guard `onBlur` khi dropdown mở (giữ card editing), chọn note → chèn `[[basename]]` tại
  caret rồi refocus; Esc/click nền → đóng + commit. Search lọc theo path; Enter chọn mục đầu; item
  `onMouseDown preventDefault`. Smoke-test: Add link → dropdown liệt kê note (K.canvas/NoteA/Task); gõ "task"
  → lọc còn Task; chọn → chèn `[[Task]]`; không lỗi console. Build sạch.
- 2026-06-12 (Phase 25n — Canvas text menu: Add link/external lên top-level): theo Shale, **Add link**
  (`[[…]]`) và **Add external link** (`[…](https://)`) là mục cấp 1 đầu menu (không nằm trong Insert) — đã
  chuyển ra top-level + bỏ khỏi submenu Insert. Smoke-test: menu top-level = Add link/Add external link/—/
  Format/Paragraph/Insert/—/Cut/Copy/Paste/Select all; Add link → `[[word]]`; không lỗi console. Build sạch.
- 2026-06-12 (Phase 25m — Canvas resize dễ hơn theo phản hồi): trước handle giữa-cạnh bị **port nối đè**
  (z) nên chỉ kéo được 4 góc nhỏ. Giống Shale: **4 handle góc rõ** (12px, nền trắng + viền accent, z8
  trên port) cho resize chéo + **dải kéo viền cạnh** (`.canvas-edge-resize` n/s/e/w, inset 12px khỏi góc,
  z6 dưới port nên chấm nối giữa cạnh vẫn để nối). Fix resize không lưu (commit dùng `dataRef` trễ 1 frame)
  → tách `resizeRect()` tính từ toạ độ event, commit ở pointerup từ event (robust). Smoke-test: chọn node →
  4 góc + 4 dải cạnh; kéo góc SE +120/+80 → 240×140 → 360×220, autosave đúng; không lỗi console. Typecheck +
  build sạch.
- 2026-06-12 (Phase 25l — Canvas text-card menu phân cấp clone Shale bundle): reverse-engineer
  `shale.asar` i18n lấy đúng cấu trúc editor menu → build menu **phân cấp** (`TextFormatMenu`,
  submenu mở sang phải khi hover) khớp y Shale: **Format›** (Bold/Italic/Strikethrough/Highlight/Code/
  Math/Comment/—/Clear formatting), **Paragraph›** (Bullet/Numbered/Task list/—/Heading 1-6/Body/—/Quote),
  **Insert›** (Add link/Add external link/—/Table/Callout/Code block/Math block/Horizontal rule/Footnote),
  —, Cut/Copy/Paste/Select all. Helpers: `setLinePrefix` (thay prefix heading/list/quote đầu dòng),
  `insertAtCaret`, `clearFormatting`, clipboard execCommand. Vẫn giữ focus textarea (mousedown
  preventDefault). Smoke-test: right-click card "hello world" → menu 3 submenu + clipboard; Paragraph›Heading
  2 → `## hello world`, blur render `<h2>`, không lỗi console. Typecheck + build sạch.
- 2026-06-12 (Phase 25k — Canvas text-card format menu theo phản hồi): right-click **bên trong text card
  đang edit** → menu định dạng markdown như Shale: Bold/Italic/Strikethrough/Highlight/Code (bọc selection
  `**`/`*`/`~~`/`==`/`` ` ``), Heading/Bullet list/Quote/Checkbox (prefix đầu dòng), Link/Wikilink. Menu
  `onMouseDown=preventDefault` để textarea **không blur** (giữ focus + selection); `applyFormat` chỉnh
  `textarea.value` trực tiếp (uncontrolled, blur commit). Đóng menu khi click nền / blur. Smoke-test: edit
  card "hello world", chọn all, right-click → menu đủ 11 mục; Bold → `**hello world**`, blur render
  `<strong>`, autosave đúng; không lỗi console. Typecheck + build sạch.
- 2026-06-12 (Phase 25j — Canvas colored-node styling + node right-click menu theo phản hồi): (1) node có
  màu giờ hiển thị **viền màu đều 3px quanh node + nền tint nhạt** (`color-mix --c 10%`) thay vì vạch trái —
  scope `:not(.canvas-group)` để không đè group. (2) **right-click node → context menu nhiều chức năng**
  (dùng store `openContextMenu`): Edit/Open/Open link (theo loại node), **Set color** (submenu Default+6 màu),
  **Duplicate** (copy node + edge nội bộ, lệch 40px, id mới), Zoom to selection, **Bring to front/Send to
  back** (đổi z-order = thứ tự mảng), **Align** (left/center-h/right/top/center-v/bottom — khi chọn nhiều),
  Remove. Thêm `selRef` (selection luôn mới) để callback menu/handler thao tác đúng selection (fix stale khi
  right-click node chưa chọn). Smoke-test: node màu có viền 3px + nền tint; menu hiện đủ mục; Duplicate 2→3
  node, autosave đúng; không lỗi console. Typecheck + build sạch.
- 2026-06-12 (Phase 25i — Canvas color picker chuẩn + custom theo Shale): palette màu giờ gồm **default
  (xám) + 6 màu preset + nút custom (vòng cầu vồng)** bọc `<input type=color>` để chọn màu tuỳ ý (lưu hex
  vào `color` — JSON Canvas hỗ trợ, Shale đọc được). Swatch đang chọn có **ring accent** (so khớp màu của
  node/edge đang chọn; hex → ring ở nút custom). Smoke-test: mở palette thấy 8 swatch + input color, ring ở
  "Color 2" (node màu 2); set custom `#1e90ff` → ghi đúng `color:"#1e90ff"`, card đổi màu xanh; không lỗi
  console. Typecheck + build sạch.
- 2026-06-12 (Phase 25h — Canvas fixes theo phản hồi): (1) nền canvas trắng (`--background-primary` thay
  `--background-secondary`). (2) label connector **bỏ border** (chỉ chữ trên line, vẫn nền mờ để dễ đọc).
  (3) **bug double-click card tạo card mới** thay vì edit: nguyên nhân `beginNodeDrag` gọi `setPointerCapture`
  ngay ở pointerdown → click/dblclick bị retarget về `.canvas-view` nên node `onDoubleClick` (edit) không
  chạy, handler nền tạo card mới. Fix: **capture lazy** — chỉ `setPointerCapture` ở lần move thật đầu tiên
  (mode 'move'), không capture ở pointerdown. Giữ nguyên double-click nền tạo node tại điểm click (như
  Shale app). Smoke-test: double-click card → edit, nodeCount giữ 1; double-click nền → tạo card mới +
  edit; label border=none; nền trắng; không lỗi console. Typecheck + build sạch.
- 2026-06-12 (Phase 25g — Canvas connect-to-anchor parity, reverse-engineer Shale): user phản ánh kéo
  từ anchor sang node khác "chỉ hiện đường gạch đứt". Test xác nhận edge VẪN tạo được, nhưng thiếu UX: node
  đích không hiện anchor + line không snap. Reverse-engineer `app.css`: Shale có trạng thái canvas
  **`is-connecting`** → mọi node hiện `canvas-node-connection-point`, anchor đích sáng lên. Clone: thêm state
  `connecting` (bật khi begin connect/reconnect) → **mọi node hiện 4 anchor** khi đang kéo; move tính
  `nearestSide` của node đích → preview line **snap vào anchor** đó + anchor đó nhận class `.active` (sáng +
  glow); drop nối đúng anchor gần con trỏ (connect & reconnect đều dùng `nearestSide(over, cursor)`). Bỏ
  `reconnectEdge` cũ (inline). Smoke-test: giữa lúc kéo có 8 anchor (2 node), B.left `.active`, preview snap;
  thả → edge `a:right→b:left` đúng anchor; không lỗi console. Typecheck + build sạch.
- 2026-06-12 (Phase 25f — Canvas bidirectional arrow + kéo endpoint reconnect theo phản hồi): (1) **mũi
  tên 2 đầu không hiện**: marker `orient="auto"` làm arrowhead đầu `from` quay sai chiều + nằm khuất dưới
  node → đổi `orient="auto-start-reverse"` (chuẩn SVG cho line 2 đầu) → bidirectional hiện mũi tên cả 2 đầu.
  (2) **kéo đầu mũi tên ra được** như Shale: edge đang chọn hiện 2 chấm endpoint (circle, vector-effect
  non-scaling-stroke); kéo endpoint → thả lên node khác = **reconnect** (đổi from/to-Node + nearest side);
  thả ra vùng trống = menu **Add card / Add note from vault** tạo node mới tại điểm thả và nối luôn (card vào
  edit ngay; note mở picker qua `pendingConnect`). Preview đường kéo realtime. Refactor pointerup connect/
  reconnect tính target từ toạ độ event (bỏ phụ thuộc state `connectTo` bị trễ 1 frame → robust). Menu drop
  clamp trong viewport. Smoke-test: zoom-fit thấy mũi tên 2 đầu; kéo endpoint→Other reconnect (toNode=c);
  kéo ra trống→menu→Add card tạo node nối (4 nodes, edge.toNode=node mới), autosave đúng; không lỗi console.
  Typecheck + build sạch.
- 2026-06-12 (Phase 25e — Canvas arrow-direction dropdown khớp Shale): nút hướng mũi tên trước bấm
  cycle → đổi thành **dropdown 3 lựa chọn** y như Shale: **Nondirectional** (— không mũi tên),
  **Unidirectional** (→ mũi tên đầu `to`), **Bidirectional** (⇄ 2 đầu), có dấu ✓ ở mục hiện tại; icon nút
  toolbar đổi theo trạng thái. Thêm icon `minus`. CSS `.canvas-dir-menu/.canvas-dir-item`. Smoke-test: chọn
  edge → mở dropdown thấy 3 mục + ✓ Unidirectional; chọn Bidirectional → 2 marker arrow, dropdown đóng,
  autosave `fromEnd/toEnd=arrow`; không lỗi console. Typecheck + build sạch.
- 2026-06-12 (Phase 25d — Canvas edge label/menu fix theo phản hồi): (1) **label nằm đúng giữa line**:
  trước dùng Bézier t=0.5 (lệch) → đổi sang **điểm giữa theo arc-length** (`bezierArcMidpoint`, sample 24
  đoạn, đi nửa độ dài cung); foreignObject 200×32 + wrapper flex center → chip nằm chính giữa trên đường
  cong (verify distToLine=0). (2) thêm nút **Remove label (X)** trong edge menu khi edge có label (khớp
  Shale: trash·palette·zoom·⇄·X·pencil). (3) nút hướng mũi tên đổi icon **⇄ (arrow-left-right)**; toggle
  cho ra cả 2 đầu mũi tên (verify marker-start+end). Click label = chọn edge, double-click = sửa. Smoke-test:
  label center=0px lệch, direction→bidirectional, remove label ẩn nút + xoá label, autosave đúng, không lỗi
  console. Typecheck + build sạch.
- 2026-06-12 (Phase 25c — Canvas parity sâu, reverse-engineer Shale app theo yêu cầu): extract
  `shale.asar` (`app.css`/`i18n.js`) lấy đúng vocabulary menu Canvas (`actionRemove`/`actionSetColor`/
  `actionZoomToSelection`/`actionEditLabel`/arrow ends `none|arrow`) + xác nhận 6 màu preset = red/orange/
  yellow/green/cyan/purple (đã khớp). **(1) Selection menu kiểu Shale** nổi trên selection, hoạt động cho
  cả node lẫn **edge** (trước edge không có nút xoá → "ko xoá dc connector"): Remove, Set color (palette mở
  hàng swatch), Zoom to selection; riêng edge thêm **Arrow direction** (cycle toEnd→both→fromEnd→none) và
  **Edit label**. Vị trí menu tính từ bbox selection gồm cả endpoint của edge. **(2) Undo/redo**: stack
  serialized (≤200), `commit` đẩy history + clear redo; `undo`/`redo` + phím **⌘Z/⌘⇧Z/⌘Y**, nút ↶↷ trong
  thanh zoom (disabled khi rỗng), clear khi đổi file. Thêm icon `palette`+`zoom-in` (Lucide) vào Icon.tsx.
  Smoke-test: chọn edge → menu hiện đủ nút; Remove xoá edge, Undo phục hồi, Redo xoá lại; không lỗi console.
  Typecheck + build web sạch.
- 2026-06-12 (Phase 25b — Canvas UX theo phản hồi người dùng): (1) thanh **add** giữa-dưới giống Shale
  với 3 nút **Add card / Add card from note / Add image** (tách khỏi cụm zoom góc trái-dưới). "Add card from
  note" mở popup search liệt kê file vault (note + ảnh) → chèn file node tại tâm view; "Add image" mở file
  dialog → `api.upload` → chèn image node. (2) **Kéo nền để pan viewport** (trước phải giữ Space): kéo nền
  trống = pan, **Shift+kéo** = marquee chọn nhiều, click nền (không kéo) = bỏ chọn; con trỏ `grab`/`grabbing`.
  `setPointerCapture` bọc try/catch (robust với synthetic/inactive pointer). Smoke-test trình duyệt: pan đổi
  transform đúng delta, Add note chèn embed, Add image render image node, autosave ghi đủ text+2 file node,
  không lỗi console. Typecheck + build web sạch.
- 2026-06-12 (Phase 25 — Canvas FR-12, clone Shale Canvas): thêm `web/src/lib/canvas.ts` (đọc/ghi
  định dạng mở **JSON Canvas** `.canvas`, tab-indent y như Shale, parse an toàn về `{nodes:[],edges:[]}`,
  preset 6 màu, hình học edge Bézier theo side + auto-side + nearest-side, bbox/fit) và
  `web/src/components/CanvasView.tsx` (~620 dòng): khung vô hạn pan/zoom (wheel zoom tâm con trỏ, kéo nền/
  space+drag pan), lưới chấm nền co theo zoom; nodes DOM tuyệt đối trong layer transform, edges vẽ SVG (lớp
  dưới) đường cong + mũi tên `marker`; node **text** (Preview markdown / textarea edit), **file** (note=Preview
  embed, ảnh=`<img>`), **link** (card), **group** (nền mờ sau cùng); tạo card double-click nền / nút +, drag
  move nhóm, 8 resize handle, 4 chấm cạnh kéo tạo edge, double-click edge sửa label, marquee + Shift multi-
  select, toolbar màu/xóa nổi, Delete/Backspace xóa. Autosave debounce 900ms qua store `content`/`save`
  (`.canvas` đã trong `TEXT_RE`), không thêm API. Wire `Workspace` render CanvasView cho `.canvas`; store
  `newCanvas`; "New canvas" vào context menu FileTree (file/folder/vault root) + command palette. CSS
  `.canvas-*` trong shale.css. Typecheck + build web sạch; smoke-test trình duyệt (vault tạm): render
  group/edge mũi tên/label/embed note đúng, zoom-to-fit, tạo card + đổi màu, autosave ghi đúng JSON Canvas
  round-trip (giữ nguyên node/edge cũ), không lỗi console. PRD lên 1.0 + FR-12.
- 2026-06-12 (Security hardening — audit toàn repo): không có secret lộ trong git (history + tracked
  files sạch; `data/`/`.env`/`.claude/skills/` gitignored). Sửa 9 điểm: **(1)** bắt đổi pass khi còn
  dùng mặc định `123456` — `/auth/login`+`/me`+`/status` trả `mustChangePassword`, web chặn bằng
  `ForceChangePassword` (vẫn bind 0.0.0.0). **(2)** redact git PAT (`https://<token>@…`) khỏi mọi
  error trả client + log (`lib/redact.ts`, dùng trong `errorHandler`, `git.ts` sync/autosync).
  **(3)** `helmet` + CSP (script-src 'self'+nonce; KHÔNG `upgrade-insecure-requests` để giữ HTTP
  self-host; nonce cho inline script trang `/share`). **(4)** rate-limit `/auth/login` 10 lần/15
  phút/IP (`middleware/ratelimit.ts`). **(5/6)** validate plugin `id` (`^[a-zA-Z0-9._-]+$`) ở install
  (manifest.id remote) + serve asset → chặn path traversal đọc/ghi. **(7)** `/ws` yêu cầu cookie
  auth ở bước upgrade. **(8)** `resolveInVault` chặn segment `.git` (RCE qua hooks) + realpath guard
  chống symlink thoát vault. **(9)** đổi `vault.path` qua API phải nằm trong allowedRoots + là thư mục
  tồn tại. Typecheck + build sạch; smoke-test xác minh tất cả. PRD §Bảo mật cập nhật.
- 2026-06-12 (Phase 24 — Copy/Cut/Paste file & folder trong context menu file tree): store thêm
  `clipboard {path, mode}` + `setClipboard` (session-local). FileTree: `doClipboard('copy'|'cut')`
  set clipboard + toast; `doPaste` dán vào folder đích — Cut = `api.rename` (move, hỗ trợ folder,
  chặn dán vào chính nó/thư mục con, dán chỗ cũ = no-op), Copy = `api.copy` đệ quy với `uniqueChildName`
  né trùng tên. Menu file: Copy/Cut/Paste; menu folder: Copy/Cut/Paste. Row bị Cut mờ đi, Paste chỉ
  hiện khi có clipboard. Server: `vault.copy` (`fs.cp` recursive trả list file tạo ra) + route
  `POST /api/files/copy` (reindex `.md` mới, auto-commit); client `api.copy`. PRD 0.9 (FR-1 + API row).
  Bổ sung (M24.4): right-click vùng trống file tree ra menu app (New note/New folder/Paste vào vault root)
  thay vì menu native trình duyệt. Typecheck server + web sạch.
- 2026-06-12 (New folder không prompt + inline rename trong cây thư mục): action store
  `newFolder(dir?)` tạo thẳng folder "Untitled" (tự tăng "Untitled 1/2…" nếu trùng), expand
  ancestor + mở panel Files rồi đặt `renamingPath` = path mới. FileTree thêm component
  `RenameInput` (ô input bo viền accent thay cho `.name`): autofocus + chọn sẵn phần tên (giữ
  đuôi file), Enter/blur → `api.rename`, Escape → huỷ; stopPropagation để click/pointerdown
  không toggle/mở row. Store thêm state `renamingPath` + `setRenamingPath`. Menu "New folder"
  (FileTree) và nút New folder (Sidebar) gọi `newFolder()`, bỏ `prompt('Folder name')`. Tiện thể
  chuyển "Rename…" của file/folder sang inline rename (bỏ prompt path); giữ "Move to…" cho việc
  đổi thư mục. CSS `.tree-rename`. Typecheck + build web sạch.
- 2026-06-12 (New note không prompt + tab-bar controls không bị scrollbar che): (1) thêm action
  store `newNote(dir?)` tạo thẳng note "Untitled.md" (tự tăng "Untitled 1/2…" nếu trùng trong
  folder đích), body rỗng → inline-title hiện tên file như Shale, không còn `prompt('Note name')`.
  Thay mọi điểm gọi: ⌘N (App.tsx), Command palette, tab-bar "+", Sidebar Files header, context menu
  FileTree (New note trong folder → `newNote(node.path)`), FolderView header. Giữ prompt cho New
  folder và auto-create theo tên khi click wikilink chưa tồn tại. (2) Tab-bar: bọc danh sách tab
  vào `.tab-scroll` (overflow-x:auto, ẩn scrollbar `scrollbar-width:none`), các nút điều khiển
  (toggle trái/phải, "+" new note) gắn class `tab-ctl` flex-shrink:0 nằm ngoài vùng cuộn → không
  bị scrollbar nuốt chiều cao hay cuộn mất khi nhiều tab. Typecheck web sạch.
- 2026-06-12 (Phase 23 — Render HTML block): note import từ Trilium chứa full trang HTML (SingleFile)
  trong ` ```html ` fence. Yêu cầu nút render block. Lần đầu sửa nhầm `Preview.tsx` (component này
  giờ CHỈ dùng cho trang share — Reading mode thật là CodeMirror editor readonly, M18.14). Fix đúng:
  thêm `htmlPreviewField` (StateField widget) vào `livePreview.ts` + đăng ký ở `Editor.tsx`. Đặt nút
  trên đầu block (side:-1) vì CodeMirror ảo hoá DOM — nút sau block khổng lồ sẽ ngoài viewport. iframe
  sandbox `allow-scripts` không same-origin (cô lập). Giữ luôn nút ở `Preview.tsx` cho `/share`. Verify
  end-to-end bằng chrome-devtools (login pw 123456): nút hiện, click → iframe render đúng trang. Build sạch.
- 2026-06-12 (Folder deep-link → Folder view): mở URL trỏ folder (`/note/<folder>`) trước đây bị
  render như note rỗng (Editor) tên folder. Thêm `lib/tree.ts` (`findNode`/`isFolderPath`) + component
  `FolderView.tsx` liệt kê nội dung folder (folder con + note, sort folder trước; thumbnail ảnh; kéo-thả
  được; nút + tạo note trong folder). `store.openFile` phát hiện folder qua tree → bỏ qua `api.read` và
  không thêm vào Recent. Workspace render FolderView khi `isFolderPath(tree, activePath)`, ẩn nút ⋯
  (menu file không áp dụng cho folder). Typecheck + build sạch.
- 2026-06-12 (Phase 22 — Move file to… + context menu Bookmarks/Recent): tính năng "Move file to…"
  trước đây là `prompt()` gõ tay đường dẫn — thay bằng modal folder-picker kiểu Shale
  (`FolderPicker.tsx`, mount ở App cạnh ContextMenu): gõ lọc folder, ↑↓ chọn, ↵ move, ⇧↵ tạo folder
  mới theo tên gõ rồi move (vault.rename tự tạo thư mục cha), esc đóng. State qua `store.movePath`/
  `setMovePath` (không persist). Menu ⋯ (Workspace) và menu chuột phải file tree (FileTree) giờ chỉ
  gọi `setMovePath(path)`. Panel Bookmarks/Recent (`BookmarksPanel.tsx`) thêm `onContextMenu` →
  `openContextMenu` (trước đây right-click rơi vào menu native trình duyệt): Open/Open to right/
  Reveal/Move file to…/Bookmark/Copy path; Recent có thêm "Remove from recent" (`store.removeRecent`).
  Bổ sung: hàng Bookmark/Recent `draggable` (kéo vào folder file tree để move, dùng chung payload
  `text/wo-path`) + nút hover trên mỗi hàng (📁 Move / ✕ Remove). Typecheck + build web sạch.
- 2026-06-12 (Copy path → Copy URL path): menu chuột phải file (FileTree), menu ⋯ (Workspace) và
  panel Bookmarks/Recent đổi "Copy path" → "Copy URL path", copy deep-link đầy đủ
  `${location.origin}${pathToUrl(path)}` (vd `http://localhost:8787/note/...`) thay vì path vault.
  Menu chuột phải folder vẫn giữ "Copy path" (folder không có URL note). Typecheck + build sạch.
- 2026-06-12 (Toast cho "Rebuild search index"): lệnh reindex (~12s với vault 6000+ note) trước
  đây chạy im, không phản hồi UI. `notify()` (store.ts) thêm tham số `ms` (mặc định 2500, `0` =
  giữ tới khi bị thay). CommandPalette: hiện "Rebuilding search index…" (persistent) lúc bắt đầu,
  đổi thành "Search index rebuilt" khi xong (hoặc "Failed to rebuild…" nếu lỗi). Typecheck + build
  web sạch; output vào server/public nên chỉ cần reload, không restart server.
- 2026-06-11 (Fix "Path outside allowed roots" khi Browse vault): folder browser
  (`/api/settings/browse`) chỉ cho đi trong `vault.allowedRoots`, nhưng mặc định roots suy ra từ
  `sample-vault` nên vault ngoài đó (vd `~/ShaleVault-Trilium`) bị 403. Sửa gốc: thêm
  `ensureVaultBrowsable()` (services/settings.ts) tự thêm thư mục cha của vault vào `allowedRoots`
  khi chưa được phủ — gọi lúc lưu vault path (routes/settings.ts) và backfill khi `loadSettings`
  để chữa file cũ. Đã rebuild + restart server, settings tự heal (`allowedRoots` thêm `/Users/xnohat`).
- 2026-06-11 (Fix search trả 0 kết quả): server/data/qmd-index.json bị persist rỗng
  (`documentCount: 0`, có thể do build chạy lúc vault tạm không đọc được). `QmdEngine.restore()`
  load index rỗng đó rồi set `ready=true` → mọi truy vấn trả 0 và không bao giờ rebuild. Sửa: `restore()`
  coi index 0-doc là cache miss (`return false`) để `initSearch()` build lại từ vault. Đã reindex live
  (6048 docs). Typecheck server sạch.
- 2026-06-11 (M2.5 — Đổi mật khẩu + pass mặc định + override): mô hình auth mới. Pass đăng nhập
  mặc định `123456` (không cần bước setup); pass đã đổi lưu ở `auth.userPasswordHash` (rỗng = mặc
  định). `auth.passwordHash` (settings.json, sửa tay) và env `SHALE_PASSWORD` giờ là pass
  override khôi phục, login luôn chấp nhận. Server: `checkPassword` kiểm tra pass hiệu dụng + 2 nguồn
  override (`auth.ts`); endpoint `POST /auth/change-password` (requireAuth, verify pass cũ); bootstrap
  không seed pass nữa; `redactSettings` trả `hasCustomPassword`/`hasOverridePassword`. Migration trong
  `loadSettings`: file cũ có `passwordHash` → chuyển sang `userPasswordHash` (tránh backdoor 123456),
  persist lại. Web: `api.changePassword`, tab Settings→Account form đổi pass + cảnh báo đang dùng pass
  mặc định. Typecheck 2 workspace sạch. PRD FR-3 + data model cập nhật.
- 2026-06-11 (M19.7 — Mobile parity vòng 2): vá 3 lỗi mobile người dùng báo. (1) Menu "…" của note bị
  cắt dưới màn hình: `ContextMenu.tsx` clamp `x/y ≥ 8px` + ước lượng chiều cao chặn theo viewport (không
  còn đẩy top âm), CSS mobile thêm `max-height: 100dvh; overflow-y:auto` cho `.context-menu` (submenu
  hover desktop không ảnh hưởng vì media query) + rows 9px dễ chạm. (2) Nội dung note kéo ngang được
  (pan/lệch layout): khoá `overflow-x:hidden` + `max-width:100vw` trên `.cm-host`/`.markdown-preview`,
  chữ wrap `overflow-wrap:anywhere`, ảnh `max-width:100%`, bảng `display:block; overflow-x:auto`, code
  giữ cuộn trong; `.prop-key` min-width 92px + prop-row wrap. (3) Modal Settings & Version history tràn
  mép phải: `position:fixed; inset:0` full-screen, settings-nav thành strip cuộn ngang, `.setting-row`
  stack dọc + input full-width (override inline width 260/120), version-history list xếp trên preview,
  share dialog full-width; safe-area top cho nav/head. Build web sạch (7.4s).
- 2026-06-11 (Commit message mô tả): commit vault tự sinh title nêu rõ note nào đổi thay vì
  "Shale auto-sync" chung chung. `describeChanges(StatusResult)` gom file theo Added/Modified/
  Deleted/Renamed → subject 1 dòng (`Add <note>` / `Sync N notes (3 new, 2 edited): a, b, c +X more`)
  + body liệt kê từng path (cap 100). `commitAll()` dùng subject tự sinh khi không có message tay;
  bỏ message generic ở autosync/auto-commit-on-save/nút Commit. Phục vụ cả Version History UI.
- 2026-06-11 (Phase 21 — Pane ⋯ menu parity): bổ sung tính năng menu 3-chấm góc phải note cho khớp
  Shale app (theo yêu cầu người dùng). Mới: **Find/Replace** trong note (`@codemirror/search`,
  panel top, item "Find…" → `editorFind()`); **Reveal file in navigation** (`store.revealInTree`
  mở folder tổ tiên + scrollIntoView + flash, FileTree nghe `wo-reveal-file`, row có `data-path`);
  **Add file property** (chèn key rỗng vào frontmatter YAML, tạo block nếu chưa có); **Export to PDF**
  (Reading view → `window.print()` + CSS `@media print` chỉ in nội dung note); **Open version history**
  (server `git.log`/`git.showFile` + routes `/api/git/log|/show`, modal `VersionHistory.tsx` list
  commit + preview + Restore); **Open in new window** (`window.open(/note/<path>)`); **Backlinks in
  document** + **Open linked view** submenu (→ `setRightPanel`). Menu dựng lại theo thứ tự nhóm của
  Shale Desktop. Bỏ qua "Reveal in Finder"/"Open in default app" (desktop-only, không hợp web).
  Typecheck sạch cả 2 workspace. PRD bump 0.6 (FR-2/FR-4).
- 2026-06-11 (Deploy hardening cho open-source self-host): rà soát các điểm gãy khi deploy lên VPS
  sạch (gặp thực tế khi deploy lên Synology NAS). (1) `docker-compose.yml` hardcode `./sample-vault`
  + port → người tự host phải sửa file tracked, và mỗi lần redeploy clobber. Fix: chuyển sang
  `${VAULT_HOST_PATH:-./sample-vault}` / `${HTTP_BIND}:${HTTP_PORT}` / `${SHALE_WATCH}`, tham số
  để ở `.env` (git-ignored) → redeploy không mất cấu hình. (2) Watcher `ENOSPC`: VPS sạch
  `fs.inotify.max_user_watches=8192` < số file vault lớn → native watch chết. Fix: tách `startWatcher()`,
  thêm `.on('error')`, đụng `ENOSPC/EMFILE` thì tự `close()` + restart ở chế độ `usePolling`, log hướng
  dẫn nâng sysctl; env `SHALE_WATCH=polling` ép polling từ đầu. (3) `.env.example` viết lại theo
  luồng docker thật. (4) healthcheck `start_period=90s` cho index vault lớn lần đầu. README thêm mục
  "Deploy to a VPS" + lệnh sysctl. PRD ↑0.6, FR-9 mở rộng. typecheck server pass.
- 2026-06-15 (Git Sync fix — `index.lock` wedge / "phế hoàn toàn"): bug Git Sync chết hẳn → log lặp
  `fatal: Unable to create '/vault/.git/index.lock': File exists`. Root cause: **3 nguồn chạy git
  đồng thời trên CÙNG repo, không phối hợp**: autosync tick (30s), debounced commit-on-save (5s sau
  khi lưu), và route `/api/git/*` thủ công. Mỗi `git()` tạo **instance simple-git mới** nên task-queue
  per-instance không serialize chéo → 2 `git add .` đụng nhau trên `.git/index.lock`; 1 lệnh bị kill/
  crash giữa chừng để lại **stale lock** → mọi op sau đó chết vĩnh viễn. Fix (server/src/services/git.ts):
  (1) **`withGitLock`** — 1 async queue toàn cục, mọi op ghi (status/pull/push/commitAll/init/clone/sync)
  đi qua, không bao giờ overlap; op lỗi không "đầu độc" queue. Tách hàm public (wrap khoá) khỏi `*Impl`
  (chạy trong khoá, gọi nhau trực tiếp để khỏi deadlock). (2) **`clearStaleLocks`** ở đầu mỗi op — xoá
  `index.lock`/`HEAD.lock`/`config.lock` nếu mtime cũ ≥15s (đủ rộng để không giật lock của Shale-git
  ngoài đang chạy, đủ nhanh để tự lành sau crash). (3) **`timeout.block: 120s`** cho simple-git để op
  mạng chết không treo queue mãi. Prod (Synology): tìm thấy `index.lock` 0 byte, mtime cũ ~10h →
  xoá → `git status` chạy lại → `/api/git/sync` = `{ok:true, [Committed, Pulled, Pushed]}`. Deploy bản
  fix để không tái phát. Typecheck 2 workspace sạch.
- 2026-06-11 (Git Sync fix — `spawn EBADF`): bug "Git Sync ko chạy được" → lỗi `spawn EBADF`. Root
  cause KHÔNG ở git: **chokidar v4** trên macOS watch từng file qua kqueue → giữ **1 fd/file**, vault
  ~11k file làm process mở ~11k fd; khi `simple-git` spawn `git`, libuv hết fd dựng pipe stdio →
  `spawn EBADF` (repro: giữ 11k fd rồi spawn = đúng lỗi). Fix: hạ **chokidar ^3.6.0** (FSEvents trên
  mac = 1 fd cho cả cây; inotify per-dir trên Linux/Docker) → fd 11.003 → ~20. Thêm `--allow-unrelated-
  histories` vào `pull()` (vault init local vs remote có sẵn commit). Logging `[git]` ở routes + autosync
  (cho monitor). UI: log `<pre>` → **textarea cuộn, tích lũy, timestamp + Clear** (Settings ▸ GitHub Sync);
  nút **Sync now** trên Ribbon trái (chỉ hiện khi bật git sync, icon xoay khi sync, lỗi → notify).
  Reconcile 1 lần vault↔obsvault.git (lịch sử tách rời): union không mất dữ liệu (`merge -s ours
  --allow-unrelated-histories` nối lịch sử + restore 2.646 file chỉ-có-remote, local thắng khi trùng).
  Verify: `/api/git/sync` → `{ok:true, [Committed, Pulled, Pushed]}`, HEAD==origin/main, 0 file mất ở
  cả 2 phía. Backup refs `backup/pre-union-{local,remote}` trong vault (xóa được sau khi yên tâm).
- 2026-06-11 (Phase 19 — Mobile UI): làm mobile-friendly cho smartphone cảm ứng (tham chiếu Shale
  Mobile). `useIsMobile` (matchMedia 768px) + state cục bộ `mobileDrawer` (KHÔNG persist/broadcast →
  không đụng uistate sync desktop). CSS `@media ≤768px`: workspace full-width, ribbon+sidebar trái và
  right sidebar thành drawer overlay trượt (translateX) + backdrop mờ; hamburger (☰) trên tab-bar +
  edge-swipe mép trái/phải mở/đóng drawer; auto-đóng drawer khi mở note; touch targets ≥36–44px; ẩn
  crumbs+split để view-header không tràn; status bar ẩn nhường chỗ toolbar. Format toolbar `FormatToolbar`
  dùng chung qua `lib/activeEditor` (singleton EditorView): 14 nút bold/italic/heading/list/checklist/
  quote/link/[[ /code/tag/indent/outdent/undo/redo. Theo phản hồi người dùng: **bật cả trên desktop**
  (thanh in-flow dưới view-header); mobile neo trên bàn phím qua visualViewport. Viewport
  `viewport-fit=cover` + `interactive-widget=resizes-content` + safe-area insets. Verify Chrome
  390×844: drawer trái/phải trượt+backdrop, hamburger, toolbar Bold ghi `**` + Undo khôi phục, Reading
  ẩn toolbar; desktop 1440 không regression + toolbar Bold/Undo OK. typecheck + build web sạch.
- 2026-06-11 (đợt 5): đổi kiến trúc Reading mode theo yêu cầu — Reading = Live Preview editor
  readonly (một renderer duy nhất), kèm chevron fold callout + syntax highlight code (CM grammar)
  cho pipeline Preview còn lại. Verify: reading là .cm-editor contenteditable=false, callout/
  checkbox/fold/code/math/footnote/HTML render y hệt Live.
- 2026-06-11 (đợt 4): Reading mode parity với Live — dùng chung callout constants, KaTeX +
  mermaid + highlight + tag pill + comment strip + breaks:true + callout fold trong Reading.
  Debug sanitize bằng node repro: a.className bị defaultSchema giới hạn giá trị → filter entry.
  Verify Reading: 4 tag pill, 2 mark, 8 internal-link, 3 katex, 1 mermaid svg, 1 callout gập,
  17 icon callout.
- 2026-06-11 (đợt 3): sửa 4 lỗi editor (HTML table, inline footnote, code block padding +
  indented code guide, embed note title/khoảng trắng) + đồng bộ Reading mode với Live
  (task custom states, bullet, properties pill). Verify cả 2 chế độ bằng screenshot.
- 2026-06-11: Phase 18 đợt 2 — sửa 11 lỗi render người dùng báo khi đối chiếu note "Markdown Test"
  side-by-side với Shale app (M18.10): highlight style riêng hết màu đỏ escape; embed note
  transclusion thật + box "could not be found"; indent guides; quote lồng nhiều thanh; checkbox
  trong callout; callout fold +/- hoạt động (gập mặc định với -, toggle bằng chevron); code block
  màu palette Shale + nhãn ngôn ngữ; display math $$ render (KaTeX); HR hết margin thừa;
  inline-HTML line + mermaid render thật (lazy); block comment %% xám toàn khối. Thêm deps:
  katex, mermaid, @codemirror/language-data (đều lazy-load chunk riêng). Verify từng mục bằng
  screenshot Chrome trên vault thật; typecheck + build sạch.
- 2026-06-10: Phase 18 — sao chép markdown editor Shale Desktop theo docs/shale-desktop-internals.md.
  CSS token verbatim (accent HSL + ramp + heading sizes + bold-modifier 200 + callout RGB slots);
  DOM class chuẩn HyperMD-*/cm-*; LP thêm highlight/comment/math(KaTeX)/footref/blockid/HR/
  ẩn fence + escape; callout đủ 14 slot màu + icon lucide + title mặc định; wikilink luật §7
  (alias | đầu, NBSP+NFC, size param ảnh, label raw Note#Head); tag charset unicode chuẩn;
  hotkeys §4 (Mod+B/I/K/L/D, Mod+/, Mod+E, Alt+Enter, list continuation); suggester [[ + #
  với fuzzy scoring port nguyên công thức §9; line spacing đối chiếu app.css thật
  (heading padding-top --p-spacing, inline-title 0.5em). Verify Chrome vault thật side-by-side
  với Shale app: heading/highlight/tag pill/callout/task/code/footnote/math/suggester khớp;
  typecheck + build sạch; note test đã xoá.
- 2026-06-03: Khởi tạo PRD.md, IMPLEMENTATION_PLAN.md, CLAUDE.md.
- 2026-06-03: Hoàn tất Phase 0–10. Backend (auth, vault, QMD search, links/graph, git+LFS,
  API gate, plugins) + frontend Shale-like (ribbon/sidebar/tabs/editor/reading/search/
  backlinks/outline/graph/settings/command-palette). Build web+server sạch, typecheck pass.
- 2026-06-03: Smoke test pass — login, file tree, full-text + fielded search, backlinks,
  tags, agent API (list/read/write/append/search, 401 no-key, 403 sai scope), SPA served,
  git status (LFS available). Screenshot UI xác nhận editor + reading view + callout +
  properties + wikilinks render đúng.
- 2026-06-04: Phase 12 — Live Preview WYSIWYG, embeds/transclusion, context menu, drag&drop +
  paste image, quick switcher + hotkeys, bookmarks/recent/daily note, split pane,
  git auto-commit-on-save, code-split bundle.
- 2026-06-04: Phase 13 — đại tu UI theo phản hồi: bộ icon Lucide flat thay emoji, default Light
  theme, file tree chevron-only, vault footer, status bar góc phải, "Linked mentions". Screenshot
  đối chiếu ảnh Shale thật: editor light + properties block + linked mentions khớp.
- 2026-06-04: Resolve attachment/ảnh kiểu Shale: thêm file index toàn vault (basename→path,
  shortest-path); route /content fallback theo basename khi path không khớp. Image generic theo
  protocol — URL trình duyệt load được (http(s)/data/blob/file) load thẳng, còn lại (path tương đối
  hoặc bất kỳ scheme nào) resolve theo basename qua file index. Áp cho cả Live preview lẫn Reading.
  Verify: ảnh hiển thị inline (naturalWidth>0). Watcher cập nhật index khi add/unlink.
- 2026-06-04: Khắc phục OOM trên vault lớn (5.9k note): build index không giữ toàn bộ doc, cap body
  100k, debounce link-graph + loadTree, NODE_OPTIONS=--max-old-space-size=4096 (Dockerfile).
- 2026-06-04: Live Preview render Markdown chuẩn còn thiếu: link `[text](url)` (ẩn URL, click mở
  external/internal), ảnh `![alt](url)` (http/relative → <img>, scheme lạ như trilium-att:// →
  placeholder "🖼 tên"), URL có dấu cách. Thêm overlap-guard cho replace decoration (chống crash).
- 2026-06-04: Viết lại Graph view: canvas 2D + d3-force (Barnes-Hut), pan/zoom, hover/zoom mới hiện
  label, click mở note, mặc định ẩn orphan (689/5929 node có liên kết) + toggle. Hết lag. Sửa layout
  full-height (theme wrapper) + status bar neo vào đáy workspace (không đè right sidebar).
- 2026-06-04: Trỏ Shale vào vault Shale thật `/Users/xnohat/ShaleVault-Trilium`
  (5928 md, 27k files, 5.5GB). Ẩn dotfiles trong tree, folder mặc định thu gọn, con trỏ khởi tạo
  sau frontmatter, Properties render YAML list thành pill. Screenshot khớp ảnh Shale thật.
- 2026-06-04: Phase 14 — viết lại Live Preview thành WYSIWYG thật (heading/bold/italic/code/tag/
  callout render, ẩn syntax, chỉ lộ token tại con trỏ; sửa lỗi oneDark trên light). Thêm menu
  chuột phải editor (Format/Paragraph/Insert submenu + clipboard + search), mở rộng menu file tree,
  menu reading view. Screenshot xác nhận: bold render đậm khi con trỏ ở đoạn khác, submenu Format hiện đúng.
- 2026-06-04: Sửa render Markdown lệch Shale: (1) syntax Shale/wikilink/embed nằm trong inline
  code/code block (vd `` `![[file]]` ``) bị biến thành link — nay giữ literal ở cả Live (skip regex khi
  trùng node InlineCode/FencedCode/CodeBlock từ syntaxTree) lẫn Reading (stash code span trước khi
  preprocess, restore sau). (2) Bảng Markdown chưa render ở Live — thêm scanTables + TableWidget qua
  StateField `tableField` (block widget như frontmatter), inline render trong cell (code/bold/italic/
  link), lộ raw khi con trỏ trong bảng; plugin skip dòng thuộc bảng đã render để tránh chồng decoration.
  Verify: typecheck + build sạch, scanTables nhận đúng bảng README (header Type/Count, 10 dòng).
- 2026-06-05: Live Preview khớp Shale thêm: (1) external link http(s) có icon ↗ (SVG lucide) +
  gạch dưới; internal link/wikilink gạch dưới; link widget `inline-block` để text dính sau `]]` vẫn
  wrap được như Shale. (2) List: thu gọn khoảng trắng thừa sau marker (`-   Item`→`• Item`,
  `1.  x`→`1. x`). (3) Blockquote dùng màu chữ normal (trước bị muted). (4) Render HTML block thô
  (bảng CKEditor/Trilium `<table>`) qua StateField `htmlBlockField` + sanitize (bỏ script/on*/js: URL),
  click link trong HTML mở external/internal; plugin skip dòng trong HTML block đã render. Verify bằng
  Chrome DevTools trên vault thật: icon ↗ + gạch dưới link, list 1-space, blockquote chữ đậm, bảng HTML
  "Điểm Mạnh/Điểm Yếu" render kèm bullet + link tiktok/Google. Lưu ý: app Shale đang mở trên cùng
  vault tự convert vài bảng HTML→markdown và xoá file scratch giữa session — không phải do Shale
  (server read/write nguyên văn, code chỉ thêm decoration).
- 2026-06-05: Tinh chỉnh theo phản hồi: (1) Bảng markdown render `<br>` trong cell thành xuống dòng
  (appendInline thêm token `<br>`), header căn trái + valign top + style theo Shale table CSS vars
  (cả Live lẫn Reading). (2) Blockquote: viền trái màu tím `--interactive-accent` + padding-left 24px;
  fix bug padding bị CodeMirror `.cm-line` override bằng selector chuyên biệt `.cm-line.cm-blockquote`
  (tương tự `.cm-callout`) → chữ không còn dính vào viền. Verify Chrome DevTools: br=3 trong cell, th
  căn trái, blockquote border rgb(120,82,238) + padding 24px. Phải restart server 2 lần (minisearch
  vacuuming crash + OOM khi reindex lúc reload) — bug có sẵn, không liên quan thay đổi này.
- 2026-06-05: Table editor tương tác kiểu Shale (TableWidget viết lại). Cell click-to-edit
  (contenteditable lồng trong widget, focus hiện raw, blur/Enter commit; Escape huỷ), mỗi thao tác
  re-serialize model → replace range nguồn → tableField rebuild (DOM luôn đồng bộ). Hover hiện nút
  +column (cạnh phải) / +row (đáy). Chuột phải cell mở menu format (inject openContextMenu của store qua
  setLivePreviewMenuHandler): insert column trái/phải, insert row trên/dưới, move column/row, align
  column trái/giữa/phải (submenu), delete column/row. Bảng giờ LUÔN render widget (bỏ reveal-raw khi
  chọn) giống Shale — sửa nội dung qua cell, sửa raw qua Source mode. Verify Chrome DevTools trên
  note "Test Table": edit cell ghi đúng GFM ra file, +column 4→5, context menu đủ mục, delete column 5→4.
- 2026-06-05: Inline title (tên note) kiểu Shale hiện đầu thân note ở Live (block widget `inlineTitleField`
  ở pos 0, title bơm qua `setNoteTitle` từ Editor) lẫn Reading (Preview prepend `.inline-title`). Dedup:
  bỏ qua nếu note mở đầu bằng `# <tên>` trùng title (note Trilium lặp tiêu đề thành heading) → không hiện 2
  lần. Verify: "Test Table" (không heading) hiện title; "Trilium System Notes" (có `# Trilium System Notes`)
  KHÔNG hiện inline title (chỉ còn heading).
- 2026-06-05: Property editor tương tác kiểu Shale (FrontmatterWidget viết lại). Header "Properties",
  mỗi prop: icon theo kiểu (text=T / list=≣ / date=🗓 / number=# / checkbox=☑), key + value
  contenteditable (Enter/blur commit), list (tags/aliases/[...]) hiện pill có nút × xoá + nút "+" thêm
  item, nút × xoá prop khi hover, "+ Add property". Mỗi thao tác parse→serialize YAML→replace block
  frontmatter [0,blockEnd]. Frontmatter giờ LUÔN render widget (bỏ reveal-raw) giống Shale. Có quoting
  YAML khi value chứa ký tự đặc biệt. Verify Chrome DevTools: README hiện title/created icon đúng, Add
  property ghi `property:` ra file rồi xoá sạch, Trilium System Notes hiện aliases dạng pill + add.
- 2026-06-05: Property name suggester (dropdown) kiểu Shale khi Add property. Server: QmdEngine
  gom frontmatter key→type toàn vault (`propMeta` map, persist/restore cùng index), endpoint
  `GET /api/properties` trả {key,type,count} sort theo count; `inferPropType` phân loại
  text/list/number/checkbox/date/datetime, core props (tags/aliases/cssclasses) luôn = list và luôn
  có trong gợi ý. Web: `api.properties()` + inject `setLivePreviewPropertyProvider`; nút "+ Add property"
  mở input + dropdown lọc theo tên (loại key đã có), chọn gợi ý tạo prop đúng kiểu (list→pills). Fix:
  readProps loại trừ `.prop-newrow` (trước bị commit nhầm cả tên đang gõ). Verify Chrome DevTools:
  /api/properties trả 76 key (created 5938, aliases 5937…), dropdown lọc "tag"→tags/tag/taskTagNote,
  chọn "source" thêm đúng 1 prop ra file rồi xoá sạch. Phải xoá data/qmd-index.json + reindex để có propMeta.
- 2026-06-05: Hoàn thiện 3 mục còn lại. (1) Ổn định server: tắt minisearch `autoVacuum` (nguồn crash
  TreeIterator.dive khi discard/replace) ở newIndex + loadJSON; thêm guard process uncaughtException/
  unhandledRejection (log, không chết). (2) Table handle: thanh chọn cột (mép trên th) + hàng (mép trái
  ô đầu) — hover highlight cả cột/hàng (.cm-cell-hl), click mở menu format đúng phạm vi. (3) Property
  type registry kiểu Shale: service đọc/ghi `.shale/types.json` (format {types:{key:type}},
  text/multitext/number/checkbox/date/datetime/tags/aliases) + route GET/POST `/api/property-types`;
  web inject registry, chuột phải key/icon → menu "Property type" (6 kiểu, ✓ kiểu hiện tại) + Copy value
  + Remove; đổi kiểu persist types.json, nếu đổi list-ness thì convert YAML scalar↔list rồi commit, còn
  lại đổi icon tại chỗ. Verify Chrome DevTools: menu hiện đủ + ✓ Date&time cho created; đổi title→List ghi
  types.json {"title":"multitext"} + YAML thành list, revert→Text sạch; handle highlight 3 ô + mở menu.
- 2026-06-05: Value input theo property type (như Shale). `makeScalarField(dt,value)` dựng control
  đúng kiểu: text=span contenteditable, number=`<input type=number>`, checkbox=`<input type=checkbox>`,
  date=`<input type=date>`, datetime=`<input type=datetime-local>`. Mỗi field giữ `dataset.raw` =
  giá trị YAML chuẩn (readProps đọc raw → field không đụng tới không bị ghi đè, vd timestamp
  `…:48.273Z` giữ nguyên khi chỉ hiện `19:23`). Đổi kiểu scalar↔scalar swap control tại chỗ (fix: trước
  chỉ đổi icon). Verify Chrome DevTools: created→datetime picker (raw giữ giây/Z), dateNote (Shale set
  datetime trong types.json) cũng ra datetime picker — interop 2 chiều; cycle dateNote qua
  number/checkbox/date/text/datetime input đổi đúng; README sạch, types.json khớp.
- 2026-06-05: List property (tags…) sửa/thêm value kiểu Shale. Pill giờ contenteditable (click sửa,
  blur commit) + nút × xoá; nút "+" mở ô gõ + dropdown gợi ý value (tag vault qua `setLivePreviewTagProvider`
  → /api/tags, 1302 tag), lọc realtime, chọn hoặc Enter để thêm. Bỏ cap 12 ở Add-property suggester (giờ
  hiện hết ~72 key, cuộn được) — sửa khiếu nại "props ít". Dropdown value dùng position:fixed append body,
  anchor dưới input bằng getBoundingClientRect (sửa lỗi UI: trước bị đẩy xuống tạo khoảng trống + dropdown
  văng sang phải). flushActive trong mutate để không mất edit dở khi có thao tác khác. Verify Chrome
  DevTools: gap 0px, dropdown thẳng dưới input, lọc "linu"→linux/linuxjournal, chọn→`tags: - linux` ra
  file, sửa pill linux→linuxedit persist, xoá sạch; Add-property dropdown 72 mục.
- 2026-06-05: Graph view chuyển từ modal độc lập → mở trong workspace tab như Shale (sentinel
  path `graph://view`, render trong Workspace khi activePath là graph; setGraph/openGraph thêm-hoặc-
  kích-hoạt tab, lưu cùng workspace state). Thêm panel Filters overlay kiểu Shale (collapse từng
  section): Filters (search files, Tags/Attachments/Existing files only/Orphans toggle), Groups
  (New group: màu + query → tô node khớp), Display (Arrows, Text fade, Node size, Link thickness,
  Animate), Forces (Center/Repel/Link/Link distance slider 0..1 map sang d3-force). Backend mở rộng
  `graphData()`: trả node kèm `kind` (note/attachment/unresolved) + `tags`, sinh node attachment cho
  embed file đính kèm và node unresolved cho wikilink chưa có file → toggle hoạt động thật;
  buildLinkGraph lưu thêm rawLinks + tags. graphSettings persist qua /api/uistate. typecheck + build
  web sạch (414 modules).
- 2026-06-05: Fix Tags toggle gây trắng trang. Nguyên nhân: server 8787 đang chạy bản dist CŨ
  (chưa có tags) → `n.tags` = undefined; client làm `for (const tag of n.tags)` ném "undefined is not
  iterable" đồng bộ trong useEffect → React unmount cả cây (trắng, refresh không cứu vì tags:true đã
  persist). Sửa client: guard `n.tags ?? []` + bỏ qua node không tags, phân giải link sang tham chiếu
  node-object (loại bỏ khả năng forceLink ném "missing node"), bọc toàn bộ build trong try/catch →
  hiện overlay "Reset filters" thay vì trắng trang. Rebuild server (tsc) + restart `node
  server/dist/index.js` (PORT=8787 DATA_DIR=./data ALLOWED_ROOTS=/Users/xnohat; vault thật từ
  settings.json, log "sample-vault" là defaultVaultPath gây hiểu nhầm). Verify qua CDP (port 9223) trên
  vault thật: /api/graph trả 22718 node kèm kind+tags (3085 node có tag), bật Tags → tagsOn=true, KHÔNG
  lỗi/không crash, orphan 2533→1213 (note nối vào tag node). typecheck + build web+server sạch.
- 2026-06-05: Fix hiệu năng — server ghim ~88% CPU liên tục + Files panel kẹt "Loading...". 3 nguyên
  nhân O(toàn vault) chạy lặp: (1) chokidar KHÔNG ignore `.shale` → app Shale mở cùng vault ghi
  workspace.json/state liên tục → mỗi event broadcast `fs` → client refetch cả tree. (2) `listTree`
  `fs.stat()` từng file → 27k syscall mỗi lần fetch tree (UI không dùng size/mtime). (3) onChange + API
  reindex gọi `buildLinkGraph()` đọc+parse lại toàn bộ 5938 note mỗi lần 1 file đổi. Sửa: ignore
  `.shale` trong watcher; bỏ `fs.stat` trong listTree (chỉ dùng dirent); thêm
  `updateLinkGraphForFile(rel, removed)` cập nhật graph TĂNG TIẾN 1 file (watcher onChange + reindex
  của PUT content/rename/delete đều dùng; agent + /api/reindex vẫn full vì hiếm). Verify CDP trên vault
  thật: CPU 88%→0% idle, /api/files/ ~190ms, Files panel hết "Loading" (38 row). RSS ~1.1GB ổn định
  (MiniSearch + index, không tăng). typecheck + build server sạch.
- 2026-06-05: Graph nâng chất lượng + tương tác theo phản hồi (so Shale). (1) Click TAG node →
  search notes: store thêm `searchFor(q)` (set leftPanel=search + searchQuery), SearchPanel adopt
  searchQuery; GraphView onUp: note→openFile, tag→`searchFor('tag:'+name)`. Verify API: tag:license→50
  hits (note đầu "12min Lifetime License" khớp Shale), tag:Android→40. (2) Zoom mượt: bỏ React
  onWheel (passive, preventDefault bị bỏ qua) → native listener {passive:false}, scale liên tục
  `exp(-deltaY*speed)` thay vì bước cố định 1.1×; ctrlKey=pinch amplify. (3) Đồ hoạ sắc nét hơn: node
  radius đổi sang sqrt `(1.5+√deg*0.9)*(0.4+size)` (hết blob khổng lồ), thêm viền nền quanh node tách
  bạch, edges nhạt hairline (alpha 0.18+), label có halo nền (strokeText) dễ đọc. (4) Hiệu năng zoom:
  cull edge ngoài viewport (skip nếu 2 đầu cùng phía ngoài màn hình). typecheck + build web sạch.
- 2026-06-05: Graph layout & label fade theo phản hồi: (1) tăng lực đẩy (charge −66→−120), hub đẩy
  mạnh theo √deg, link dài hơn (67→100), distanceMax 480→1400, center nhẹ hơn, collide theo bán kính
  thật → graph nở thoáng, hết "hairball". (2) Line mảnh lại + đậm màu (đổi sang --text-faint, alpha
  ~0.7). (3) Label fade theo zoom (hub hiện trước, note nhỏ chỉ hiện khi zoom gần) thay vì hiện hết.
- 2026-06-05: Đổi renderer graph từ canvas-2D (CPU) sang **PixiJS WebGL (GPU)** như Shale (user
  chọn). Pixi v8 dynamic-import (chunk 246KB gzip, chỉ tải khi mở graph; bundle chính vẫn ~40KB).
  Kiến trúc: node = Sprite (texture tròn dùng chung, tint theo màu/nhóm, scale theo bán kính), edges =
  Graphics, label = lớp Text screen-space riêng (pool ≤400, halo nền, fade theo zoom). Pan/zoom = biến
  đổi camera trên world Container (world.position/scale) → KHÔNG vẽ lại hình học, mượt bất kể số node;
  chỉ vẽ lại geometry khi sim tick. Render on-demand (ticker.stop + app.render qua rAF batch). Giữ
  nguyên d3-force + panel Filters/Forces + click tag→search. Verify CDP vault thật: WebGL context sống
  (không lost), 0 lỗi console, scene rebuild đúng khi đổi filter (tags off→1258 node), screenshot xác
  nhận vẽ node/edge/label sắc nét. typecheck + build web sạch.
- 2026-06-06: Tinh chỉnh graph WebGL khớp Shale (qua nhiều vòng screenshot CDP): (1) Node size:
  sqrt CÓ CAP `(3+min(√deg,11))*(0.45+size)` → hub tag chỉ ~3.5× note (trước ~9×, blob khổng lồ),
  note có base nhìn rõ. (2) Label: ngưỡng theo bán kính màn hình hạ thấp + **greedy tránh chồng**
  (sort hover→deg, bỏ label nào đè label đã đặt, tối đa 220) → label sạch như Shale, hiện đúng tầm
  zoom thay vì hiện muộn/đè nhau. (3) Auto-fit theo VÙNG LÕI (median center + percentile 82% bán kính,
  bỏ outlier cụm orphan bay xa) → mức zoom mặc định hợp lý, không co graph thành chấm giữa màn hình;
  fit định kỳ khi đang dàn, dừng khi user pan/zoom. (4) Edge giữ ĐỘ DÀY CỐ ĐỊNH trên màn hình
  (width=base/k, vẽ lại khi zoom; pan vẫn thuần transform) → hết bị thành thanh xám to khi zoom sâu.
  Verify CDP nhiều mức zoom: line mảnh đều, label rõ không chồng (note+tag), node cân đối, tag cyan
  click→search. typecheck + build web sạch.
- 2026-06-06: Label theo phản hồi "hiện muộn + mờ": hạ ngưỡng rMin (1.1−fade) → label hiện ngay ở mức
  zoom fit mặc định; font 11→13 + fontWeight 600 + màu --text-normal (đậm/đen) + halo width 4 + ramp
  alpha nhanh → hết mờ. Verify CDP: ở cả mức fit lẫn zoom +2, label đậm-đen-to, không chồng (greedy
  vẫn tránh đè), hiện đầy đủ tag + tên note như Shale.
- 2026-06-06: Label fade mượt theo zoom như Shale: nới vùng ramp alpha (over ~4.5px bán kính màn
  hình) → label hiện mờ ở zoom xa rồi từ từ rõ dần khi zoom vào, hub rõ trước, note nhỏ rõ sau. Verify
  CDP: mức fit label mờ/đa cấp opacity, zoom +4 label rõ-đậm hoàn toàn.
- 2026-06-10: Navigation back/forward kiểu Shale (M9.10). Store thêm history stack (`history`/
  `histIndex`, cap 100) + `goBack`/`goForward`; openFile/openGraph push entry qua `pushHistory` (cắt
  nhánh forward, bỏ qua khi đang replay nhờ cờ `navByHistory`). View-header giờ render cho MỌI view
  (trước chỉ markdown) với 2 nút ←/→ góc trái, disabled+mờ khi hết chỗ lùi/tới; Graph view cũng có
  toolbar. Icon thêm arrow-left/arrow-right. typecheck cả 2 workspace + build web sạch.
- 2026-06-10: Search panel thêm filter/sort + sticky (M9.11). Khung query (input + nút match-case
  "Aa" + clear + options) gộp 1 box bo viền, `.search-head` `position: sticky; top:0` trong
  `.sidebar-body` → KHÔNG trôi khi cuộn kết quả (fix khiếu nại). Options panel (toggle qua nút
  sliders): Collapse results (ẩn snippet), Show more context (bỏ line-clamp). Dropdown Sort:
  Relevance (mặc định = thứ tự server) / File name A→Z / Z→A / Path — sort client-side. Match case
  lọc client theo free-text (bỏ operator tag:/path:). Nâng limit 50→100. Lưu ý: sort theo Modified/
  Created time CHƯA làm — search index không lưu mtime/ctime, cần thêm field server + reindex.
  typecheck + build web sạch. Chưa verify live (browser profile CDP đang bị chiếm).
- 2026-06-10: Bỏ cap cứng 100 kết quả search (phản hồi "tại sao luôn 100?"). Server: route bỏ
  Math.min(...,100), `limit<=0`/omitted → trả MỌI match; QmdEngine.search slice chỉ khi limit>0
  (agent API vẫn truyền limit nên không đổi). Client: api.search bỏ default 100 (gọi không limit),
  SearchPanel render TĂNG DẦN 50/lần qua IntersectionObserver (sentinel + rootMargin 300px), reset
  về 50 khi đổi query/sort/match-case, hiện "Showing X of Y…". Đếm giờ đúng tổng thật. Verify API
  trên vault thật: q=nginx → 166 hit (trước cắt 100), limit=100 vẫn cap 100. Restart server dist mới.
  typecheck + build web+server sạch.
- 2026-06-10: Fix khe hở phía trên khung search (kết quả lú ra trên ô tìm). Bỏ `position: sticky`
  trên `.search-head` (sticky trong `.sidebar-body` có padding-top → khe). Thay bằng layout cố định:
  `.search-panel` height 100% flex-column, `.search-head` flex-shrink:0 (đứng yên), `.search-results`
  flex:1 + overflow-y:auto tự cuộn riêng → đầu danh sách không thể đè lên khung. IntersectionObserver
  đổi root sang `.search-results` (ref) thay vì viewport. typecheck + build web sạch.
- 2026-06-10: Phase 16 (FR-10) — deep-link URL + public share. URL `/note/<path>` sync 2 chiều
  với tab đang mở (module `web/src/lib/urlsync.ts`: pushState khi đổi note, popstate → openFile,
  lần sync đầu replaceState; deep-link thắng workspace restore). Share public: `data/shares.json`
  (1 record/note, token 16-byte base64url), `/api/shares` CRUD + toggle enabled, `/public/shares/:id`
  trả {title, content} không lộ path, `/public/shares/:id/file` chỉ serve đúng file note nhúng
  (`![[...]]`/`![](...)`, resolve theo basename như files API, chặn `.md`). Trang `/share/<id>`
  render Reading view standalone (main.tsx branch trước App, không auth), wikilink trơ. UI: context
  menu "Copy public link" (FileTree), Settings → tab Sharing (search, Copy link, Disable/Enable,
  Delete; click path mở note). Rename note tự cập nhật share path. Verify end-to-end qua curl
  (401 file API vs 200 public, allowlist 404, disable→404, re-enable→200) + Chrome (trang share
  render ảnh nhúng trong context cô lập không cookie; deep-link mở đúng note; browser Back đổi note;
  tab Sharing hiển thị đủ controls). Typecheck + build sạch.
- 2026-06-10: M16.5 — password riêng cho từng share link. Server: `ShareRecord.passwordHash`
  (scrypt, tái dùng hash/verify của auth service; không bao giờ trả hash — API trả `hasPassword`),
  PATCH /api/shares/:id nhận {password: string|null} (set/xoá), POST /public/shares/:id/unlock
  đổi password lấy JWT cookie httpOnly scope `/public/shares/:id` TTL 12h (ảnh nhúng tự gửi cookie);
  GET content/file trả 401 {passwordRequired} khi chưa unlock. Web: PublicNote thêm form unlock
  (sai password báo lỗi, đúng → render); tab Sharing thêm nút "Password…/Password ✓" (prompt đặt/
  đổi/xoá) + badge "password-protected". Verify curl (set→401→unlock sai 401→unlock đúng→cookie
  →200 content+file, xoá password→200 lại, shares.json mode 600 chứa scrypt hash) + Chrome context
  cô lập (form hiện, sai báo lỗi, đúng mở note + ảnh load, tab Sharing đúng trạng thái).
- 2026-06-10: M16.6 — SSR + SEO cho trang share public. Server render `GET /share/:id` thành HTML
  hoàn chỉnh (route `sharepage.ts` mount trước static): nội dung note nằm ngay trong HTML (Google
  indexable, không cần JS), head đủ title / meta description (strip markdown ~160 ký tự) / canonical /
  og:type=article + og:site_name + og:title/description/url/image (ảnh đầu tiên note nhúng — URL
  tuyệt đối qua endpoint public, hoặc ảnh web đầu tiên) / twitter:card summary_large_image. Render
  bằng service `renderhtml.ts` — port pipeline unified/remark/rehype+sanitize từ web (giữ sync),
  deps thêm vào server workspace; CSS bundle của SPA được inline nên giao diện khớp Reading view.
  Share có password → SSR form unlock (noindex, không lộ nội dung/metadata; inline JS POST unlock
  rồi reload); cookie unlock đổi path '/' để cả /share/:id lẫn /public/shares/:id đều nhận. Bỏ trang
  React PublicNote (SSR thay thế), vite proxy thêm /share. Verify curl: locked → noindex + không leak,
  mở khoá → đủ meta + content + img + CSS inline, id sai → 404 noindex; Chrome context cô lập: form
  unlock sai báo lỗi, đúng → reload ra note y hệt Reading view. Typecheck + build sạch.
- 2026-06-10: Graph view — sửa layout lệch xa Shale (đồ thị bị tãi thành sợi, cụm rời bay
  tứ tán, hub tag thành "bồ công anh" gai): (1) thay `forceCenter` (chỉ tịnh tiến trọng tâm,
  không hút) bằng gravity thật `forceX`+`forceY` map theo slider Center force; (2) link strength
  chuyển sang adaptive kiểu d3 mặc định `slider/min(deg)` để cụm quanh hub nén thành đĩa đặc;
  (3) cap hệ số repel theo bậc (hub ~2× leaf thay vì ~8×) + distanceMax 900; (4) khởi tạo vị trí
  bằng xoắn ốc phyllotaxis thay vì cả 5.4k node trên một vòng tròn r=250; (5) link distance mặc
  định 100→50, alphaDecay 0.02; (6) node tag đổi màu xanh lá kiểu Shale. Verify Chrome trên
  vault thật 5.9k note: đồ thị tụ thành khối cầu liên kết với tag xanh phân bố đều, label/zoom
  ổn, console sạch. Typecheck + build sạch.
- 2026-06-10: Phase 17 (PRD 0.3) — pane menu (⋯) + đại tu Right sidebar theo phản hồi "thiếu menu
  3 chấm + thiếu chức năng sidebar phải". (1) Nút ⋯ "More options" trên view-header MỌI view:
  note = Split right/Split down + Bookmark + Copy public link + Make a copy + Rename/Move/Copy
  path/Delete + Close tab/Close other tabs; Graph = Copy screenshot (extract Pixi stage → PNG
  composite nền theme → clipboard; cần render lại vì WebGL không preserveDrawingBuffer) + Close
  tab. (2) Split pane 2 hướng: `splitDirection` right/down persist trong uistate, `.editor-area.
  split-down` flex-column. (3) Right sidebar thành tab strip icon kiểu Shale: Backlinks
  (Linked mentions + **Unlinked mentions**) · Outgoing links (resolved/unresolved, lọc attachment
  khỏi unresolved để không tạo nhầm note .md) · Tags (tái dùng TagsPanel, click → search tag:x
  đúng query) · Outline; `rightPanel` persist + sync. (4) Server: `/api/search/matches` thêm
  `phrase:true` → match cả cụm (unlinked mentions chính xác như Shale thay vì OR từng từ —
  verify curl: phrase=0 hit vs word-based=1679 trên cùng note). Icon mới: more-horizontal/rows/
  list/arrow-up-right/camera. Verify CDP trên vault thật: menu ⋯ note đủ 11 mục, Split down ra
  pane dưới có header+close, Copy screenshot → clipboard chứa image/png, tab strip đổi panel,
  unlinked mentions 30→0 sau phrase fix (title dài không xuất hiện verbatim), rightPanel khôi
  phục sau reload. Typecheck + build web+server sạch; restart server dist mới. Lưu ý môi trường:
  client cũ (bundle trước) của user đang mở /graph liên tục đẩy uistate ghi đè khi test — không
  phải bug code mới.
- 2026-06-10: Graph view — đồng bộ slider với đơn vị/mặc định gốc của Shale app: Text fade
  -3..3=0, Node size 0.1..5=1, Link thickness 0.1..5=1, Center force 0..1=0.52, Repel force
  0..20=10, Link force 0..1=1, Link distance 30..500=250 (map nội bộ về tham số d3 đã calibrate
  để mặc định cho ra layout như bản tune). Panel Filters mặc định collapsed — chỉ hiện cog icon
  như Shale. Migration: graphSettings cũ (thang 0..1) persist server-side được detect qua
  linkDistance ≤ 1 → reset display/forces về mặc định mới, giữ filters/groups. Verify Chrome:
  panel đóng + cog, mở panel slider đúng min/max/value, layout giữ khối cầu. Typecheck + build sạch.
- 2026-06-10: Graph view — port CHÍNH XÁC physics của Shale app bằng cách reverse-engineer
  shale.asar cài trên máy (sim.js = d3-force chạy trong worker + WASM, app.js = panel/renderer):
  charge = -repelSlider³ (mặc định 10 → -1000, distanceMin 30, theta .9, KHÔNG distanceMax);
  link distance = slider nguyên gốc (250); link strength = slider × 1/min(deg) (adaptive d3);
  gravity forceX/Y với strength = MJ easing (0.01^(1-e)-0.01)/0.99 → 0.52 ⇒ 0.1; collide bán kính
  cố định 60 strength 0.5; alphaDecay 1-0.001^(1/300); velocityDecay 0.4. Node radius theo
  getSize() của Shale: nodeSize × clamp(3√(deg+1), 8, 30). Cạnh vẽ độ dày cố định theo màn hình
  (lineSizeMult/scale) màu nhạt; node note màu xám (không phải accent). Kết quả: đồ thị co thành
  hình cầu một khối như app. Verify Chrome vault 5.9k note + typecheck/build sạch.
- 2026-06-10: Graph view — hoàn tất parity render với Shale app (đào tiếp renderer trong
  app.js): (1) node vẽ theo luật nodeScale = √(1/zoom) của Shale — bán kính màn hình =
  getSize()·√k nên zoom out node vẫn to gần chạm nhau thành đĩa tổ ong đặc, cạnh chìm phía sau
  (trước đó node co tuyến tính theo zoom → teo mất, chỉ còn thấy cạnh thành chùm "pháo hoa");
  (2) label dùng fade toàn cục textAlpha = clamp(log₂(zoom) − textFade, 0, 1) như app (mặc định:
  bắt đầu hiện sau zoom 1×, rõ hẳn ở 2×) thay vì ngưỡng theo bán kính từng node; (3) hit-test
  hover/click + mũi tên + nhân scale hover đồng bộ theo bán kính màn hình mới. Không copy code
  Shale — chỉ trích hằng số/công thức và viết lại trên d3-force (BSD). Verify Chrome side-by-side
  với app trên cùng vault: khối cầu cụm đặc tương đồng. Typecheck + build sạch.
- 2026-06-10: Reverse engineering toàn diện Shale Desktop 1.12.7 (extract shale.asar:
  app.js 3.6MB, app.css 588KB, main.js, worker.js, sim.js) bằng 4 agent song song. Ghi tri thức
  vào docs/shale-desktop-internals.md (22 mục): regex chính xác Markdown dialect (wikilink/
  callout/tag/block-id/footnote), luật link resolution 6 bước, schema đầy đủ .shale/* +
  workspace.json + graph.json + .canvas + .base, grammar search operators, thuật toán fuzzy có
  công thức điểm, hằng số d3-force graph (velocityDecay 0.6, repel −slider³, slider curve),
  cơ chế Live Preview/reading view (DOMPurify config, embed depth ≤5), 196 command id + hotkey
  mặc định, registry 31 core plugins, toàn bộ CSS design tokens 2 theme + DOM class + bảng
  14 nhóm callout. Dùng làm tài liệu gốc khi clone tính năng về sau.
- 2026-06-10: Graph view — sao chép hành vi viewport của Shale app: khởi tạo scale = 1 theo
  DEVICE pixel (CSS k = 1/devicePixelRatio), tâm spawn đặt giữa khung, KHÔNG auto zoom-to-fit
  (bỏ fitView chạy theo tick — chính nó làm mức zoom hai bên lệch nhau nên cùng một node thấy
  mật độ/khoảng cách khác nhau); node spawn "big bang" từ đĩa phyllotaxis nhỏ ở tâm và nở ra
  như app. Bật lại Orphans trong uistate đã lưu (mặc định Shale = on; 2.289 orphan lấp đầy
  khoảng trống giữa các cụm — thiếu chúng nên trước đó nhìn "rỗng" hơn app). Sau sửa: cùng mức
  zoom, khoảng cách node/cỡ node trùng app vì physics + luật render + viewport đều giống nhau.
  Verify Chrome zoom vào hub #FRT so với app. Typecheck + build sạch.
- 2026-06-10 (tiếp): Graph view — hoàn tất parity zoom/spacing/typography với Shale app
  (đào tiếp app.js + đọc toàn bộ sim.js): (1) mọi luật scale chuyển sang DEVICE pixel như app
  (bán kính node màn hình = getSize·√scale_device → trên Retina node nhỏ lại √dpr, khoảng cách
  cụm khớp app); (2) wheel zoom đúng công thức app: target ×= 1.5^(−ΔY/120), clamp [1/128, 8],
  zoom-in neo cursor / zoom-out neo tâm, scale lerp 15%/frame (mượt như app); (3) label theo
  đúng renderer app: fontSize 14 + getSize()/4, font stack ui-sans-serif…, scale = nodeScale
  (co theo √zoom như node), offset (getSize+5)·nodeScale, hover không nhỏ hơn 1/scale;
  textAlpha = clamp(log₂(scale_device) + 1 − fade, 0, 1) (trước thiếu +1 và dpr → label hiện
  muộn 4×); bỏ greedy declutter tự chế (app không có); (4) cạnh dày đúng lineSizeMult DEVICE px
  (trước dày gấp dpr lần), mũi tên fade theo clamp(2·(scale−0.3),0,1), size 2√mult/scale;
  (5) hover fade kiểu app: node/cạnh không nối với node hover mờ dần về alpha 0.2 (lerp 0.9/frame),
  cạnh nối đổi màu highlight; bỏ phóng to 1.25 khi hover (app không phóng); (6) sim.alpha(0.3)
  khi đổi forces (app post alpha .3); thêm hook window.__graphCam cho automated UI test.
  Verify trên Chrome vault thật 5.9k notes: khối cầu + vòng orphan tổ ong, label hiện đúng
  ngưỡng scale ~0.5–1, hover dim chuẩn, console sạch, typecheck + build sạch.
- 2026-06-11: Phase 20 (PRD 0.5) — Graph "Find node": ô search nổi góc trên-trái canvas, keyword
  match trên node đang hiển thị (label/path, AND mọi từ, rank tag-first>prefix>label>path+degree, top 50,
  kind tô màu tag xanh/attachment vàng/unresolved mờ + path phụ); click/Enter → flyTo: camera
  lerp pan+zoom 15%/frame (chung nhịp updateZoom Shale) về node ở scale ≥2, setHover highlight
  accent + dim không-liên-kết tới khi di chuột; wheel/drag hủy fly; Esc/clear đóng list. Verify
  CDP vault thật: gõ "docker" 50 kết quả đúng rank, click bay tới node centered scale 2.0, query
  tự xoá, console sạch. Typecheck + build sạch. PRD bump 0.5 (FR-2).
- 2026-06-11: M16.7 — Share dialog per-note + globe badge (phản hồi: "Copy public link" không cho
  biết note đã share). Component `ShareDialog.tsx` (modal): chưa share → nút Create public link;
  đã share → toggle pill bật/tắt, ô URL + Copy, Set/Change password, Delete link. Store thêm
  `shares` cache + `loadShares()` + `shareDialogPath` (load sau login, refresh sau mỗi thao tác);
  Settings → Sharing chuyển sang dùng store nên badge đồng bộ mọi nơi. Context menu file tree và
  menu ⋯ pane đổi item thành "Share…" (icon globe) mở dialog. File tree: note có share enabled hiện
  icon globe màu accent cạnh tên. Icon `globe` thêm vào bộ Lucide. Verify headless Chrome qua CDP
  (MCP bị phiên khác giữ): badge hiện đúng note share + màu accent, menu có "Share…", dialog mở đủ
  controls (URL đúng token, toggle on, Set password…, Delete). Typecheck + build sạch.

- 2026-11-29: boxed变量表22相关单元、11浏览器和Web类型通过，源Session/离屏来源/实际剪贴板/稳定公式身份已验收；AnyBlock多指令逗号分隔获答，引用C继续，未发版安装。

- 2026-12-20：完成 PRD 1.189 Agent 后端修复，desktop Agent 相关测试 121 项通过，codex-plus 网关同步 128 KiB 限制。

- 2026-12-27：完成 PRD 1.206（0.2.89）学习对话前缀缓存与跨轮上下文连续性优化（`developer` 静态前缀、动态记忆/技能增量、内联视觉图片顺序、内存跨轮工具历史、稳定工具排序、脱敏逐请求缓存诊断及 `codex-plus 0.3.68+` 协同），并全平台构建部署至 Mac / OMEN / ROG。
