# AGENTS.md — Shale

项目规则与结构以 [CLAUDE.md](CLAUDE.md) 为准；设计见 [PRD.md](PRD.md)，进度见 [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md)。本文件只保留继续工作需要的当前事实与跨模块经验，历史发版明细统一归档在 `docs/log/`（控制总字节，避免与全局 `~/.codex/AGENTS.md` 合并后超过 Codex 32 KB 截断上限）。

## Goal
个人使用的 Shale 原生桌面/Android 应用（fork 自 `xnohat/webobsidian`，远程 `AlexbeatsZ/Shale`）。
- **产品边界**：按用户配置执行 Shale 自己的功能。只根据操作所需的实际条件判断能否完成，不因猜测外部软件、插件或异常用法会发生冲突而提前禁用功能。保留对本次读写目标、权限、未保存内容和实际冲突的检查。
- 中央与两侧主页提供同样的打开和新建动作，打开内容时在各自标签栏原位替换当前 Homepage。中央使用顶部标签，两侧使用各自竖排标签，侧栏专有固定面板继续归侧栏。桌面端须保留网页浏览、用户脚本文件/URL 导入及自动检查更新。修改宿主或工作区时运行桌面网页浏览回归。删除或停用任一能力需要用户明确同意。设计见 `docs/design/workspace-sidebars.md` 和 `docs/design/web-viewer.md`。

## Repository Records
- **默认外观内置（2026-12-18）**：空白仓库无需 CSS 片段；STEM 的 `Theme.css`/`Hider.css` 已移除（保留可选 CSS 扩展）。页面 RGB 位移由设置中的浅色/深色页面分别控制。
- **不保留旧实现与兼容分支（2026-12-11 / 2026-11-26）**：新组件或模式接管后，在同次改动删除旧实现、内部兼容分支、回退路径及旧开关；配置/数据格式变更直接迁移，不保留旧格式兼容读取，确需兼容先询问用户。
- **配色与加载规范（2026-12-03）**：页面/Callout/内嵌层深色 RGB 每层 `+7`、浅色每层 `−5`；页面色与主题色分离，反色将白色映射到实际深色背景（见 `docs/design/page-colors.md`）。普通加载只显示旋转几何形变动画，不加“正在加载”等配字；不扩展无障碍设计工作。
- **正式产品交付标准（2026-12-03 / 2026-12-02）**：界面及交付预览不出现设计体系/组件库/分支名或实现说明文案；验收须检查实际展示内容。文档编辑/阅读/操作页明显变化先讨论；主页、设置、菜单、对话框可充分重构；桌面外壳紧凑，手机设置禁止桌面分类横向挤压。
- **部署预授权（2026-11-25）**：后续 Shale 构建、发布及已有设备原位更新无需再次确认。2027-01-02 用户重申直接更新，不询问安装时机。平板先备妥安装包，自动触发后台保存并检查同步，再原位安装、重启验收。保留现有数据和工作区，其他程序与代理配置权限边界不变。
- **日志提交（2026-11-15）**：本项目的 `AGENTS.md`、`docs/design/`、`docs/log/` 及验收记录一起提交并推送 GitHub（临时文件与密钥保持忽略）。

## Current State
- **仓库与身份**：远程 `AlexbeatsZ/Shale`；Mac 主检出 `/Users/meta/Developer/Shale`，OMEN 主检出 `C:\Users\Meta\source\repos\Shale`。原生 `identifier/applicationId=io.github.alexbeatsz.shale`，profile=`<appData>/Shale`，Vault 配置=`.shale/`，同步路径=`/shale-sync/v1/`。
- **0.2.113（PRD 1.236–1.240）** 白板支持浮动工具栏与小米笔短按右键、长按套索。 桌面订阅回答配合运行中的 codex-plus 0.3.70 及以上取消静默超时。 外观、编辑器和白板偏好通过 `.shale/ui.jsonc` 随库同步。 新建白板扩展名为 `.board`，已有 `.md` 白板继续按标记识别。两者共用读写和钉选。详见 [白板](docs/design/whiteboard.md)、[对话](docs/design/agent-page.md)。
- **各端当前版本（截至 2027-01-02）**：
  - **Mac arm64**：`0.2.112`（至 PRD 1.239，含全屏窗口控件、流式选区、稳定引用和跨端外观）。**Windows（OMEN / ROG）**：`0.2.89`（PRD 1.206，学习对话前缀缓存架构优化：`developer` 静态系统前缀、动态记忆/技能增量分离、跨轮内存工具历史与内联视觉图片顺序、稳定工具排序、逐请求脱敏缓存诊断及 `codex-plus 0.3.68+` `developerInput`/`orderedInput`/`turnState` 接入）。
  - **Android（小米平板 6 Pro）**：`0.2.113` / `versionCode=163`（至 PRD 1.240，原签名非调试 release，arm64，16KB 对齐，1792MiB 老生代上限），含分片检索、AndroidX 完成轮廓、分块绘制与擦除索引。K70 本次未更新，原签名密钥在 OMEN。
  - **ROG 独立同步服务**：`sync-server-v0.6.0` / `file-sync-core v0.4.0`，端口 `18744`，`workspaceId=76fcca29-885b-4dd1-832e-cfac4f07cc09`（同一数据根/凭据/回执必须保留）。
- **核心现状摘要**：
  - **Agent Page（0.2.63–0.2.76）**：统一格式 3（`@名称{参数}`）消息头；回答流式与保存均原样保留，不再自动套 `text` 围栏或因嵌入改写正文，阅读时仅等长恢复旧回答误加围栏；支持分批流式写入、生成中引用完整图表、`/compact`/`/rename`/`/dive`、动态 Topics 长期记忆、原生工具/MCP 与 sandbox 成品定位复制；macOS Agent/MCP 密文统一迁至固定签名 `mcp-keychain` 助手。
  - **编辑与排版（0.2.56–0.2.68）**：`noteTypography` 统一外置粗体/斜体/高亮尾标点；行内高亮为无底色实线框；支持显式/隐式内容引用与 PDF 分页引用、HTML/SVG/Mermaid 隔离渲染与交互导出、阅读/问答共用只读 Vim 及 macOS 输入法联动、标签阅读位置持久化（`uistate.json`）。升级 CodeMirror 时须复查 `scripts/patch-codemirror-view.mjs` 的独占行图表保留补丁。
  - **运行时与外壳**：Electron 45.5.0（Chromium 156），保留 WebViewer/用户脚本、原生文件同步 v2（含文件夹条目）与冲突审阅。
- **历史发版明细**：2026-11-23 至 2026-12-19 历次版本与验收记录已完整归档至 `docs/log/2026-11.md`、`docs/log/2026-12.md` 与 `tests/reports/`。

## Active Work
- **白板操作（PRD 1.240）** 工具栏手柄自由拖动，单击折叠与展开。小米笔默认上键短按右键、长按临时套索，钢笔可拖选框。避免对整板做跨手势的版本比较，按 ID 校验被修改的对象。见 [白板](docs/design/whiteboard.md) 与 tests/browser/whiteboard.spec.ts。
- **临时对话（PRD 1.223）** 新建只建立内存会话，首次提问或主动保存、命名、加入任务才写盘。初始化推理强度和其他默认值不能触发空文件保存。见 `docs/design/agent-page.md` 和 `tests/browser/file-defaults.spec.ts`。
- **页面导航（PRD 1.227）** 同一标签可加入多个颜色组，左侧一次只显示当前组和一个「新建」。Agent Page 只按普通分组切换，组内加号在实际同目录新建对话，其他页面新开主页。按住 Command（Windows/Linux 用 Ctrl）点击侧边或顶部加号，内容和目录不变，改在浮窗显示。顶部始终新建主页。改动新建流程时保留 `store.addGroupMember` 的组和栏位，回归 `tests/desktop-agent-switch.mjs`、`tests/browser/tab-groups.spec.ts` 与 `tests/browser/agent-floating.spec.ts`。见 [工作区](docs/design/workspace-sidebars.md) 和 [标题导航](docs/design/document-navigation.md)。
- **Agent 目录与任务（PRD 1.225）** 各层继承上级提示词、技能开关和记忆，只写当前层。/task 从当前目录向上选择 _Task/Task 名称.md。直属置顶只在新建时加入一次。唯一关联依据是对话的 agent-tasks 双链，任务正文在发送时读取，任务页维护反向引用。保留临时空页不写盘。见 docs/design/agent-page.md，回归 tests/desktop-agent-switch.mjs 与 tests/desktop-agent-stream-end.mjs。
- **模型指纹测试、Astra 快测与账户管理（2026-12-25）**：桌面 Agent Page 底部保留「额度」浮窗（内含「管理账户」入口），并并列「账户管理」与「测试」入口；设置 → 学习对话同样提供账户管理入口。账户管理页按 Shale MD3 令牌实现，通过 `agent:account-manage` 桥接 `codex-plus 0.3.67+` `/shale/v1/accounts`，完整覆盖账户池顺位、小组、模型分配、保留额度、临时加入、重置卡、Astra 快测与 `auth.json` 批量导入（显式屏蔽重启 Codex 的切号/登录）。模型测试允许 1–2 条有效样本输出 `PARTIAL` 排序与原始分。实包回归 `node tests/desktop-agent-model-test.mjs <Shale 可执行文件> <调试版 codex-plus>`，仅使用临时账号和本机模拟服务。
- **桌面恢复（2027-01-01）** 服务退出时保留原编辑器。渲染进程退出才从已保存状态恢复，勿重放学习请求。隔离实包运行 `node tests/desktop-renderer-recovery.mjs <exe>`，加 `SHALE_TEST_TRUSTED=1` 复查可信模式。
- **白板手写（PRD 1.226、1.229、1.233）** Android 自由笔用墨笺笔刷和 AndroidX 完成轮廓，预测不得进入文档。抬笔按落笔顺序提交，等 WebView 绘制就绪再撤原生笔迹。擦除与分块绘制共用空间索引。再点已选工具调参数，小米笔绑定在「设置 → 快捷键」。新笔迹行可带蓝色、笔触参数与 outline。旧端无法解析这些标记，跨端使用新笔迹前需更新读写端。详见 [白板](docs/design/whiteboard.md)，回归见 tests/browser/whiteboard.spec.ts。
- **白板浏览（PRD 1.235）** 右下角切换阅读模式，单指平移，双指只缩放。编辑时三色钢笔平铺，设置 → 编辑器可选四边位置。状态栏按内容靠右下，回归 tests/browser/tab-positions.spec.ts。
- **白板纸面（PRD 1.234）** 复用墨笺按内容向右下扩页的规则，纸面历史宽高记在本机工作区，保持单页 PDF 独立定界。见 [白板](docs/design/whiteboard.md)。
- **无限白板与 Agent 选区引用（2027-01-02）** 白板选区框新增“钉到 AI 对话”，只固定用户选中的文本块和笔迹，保留原 Markdown、坐标、压力、直线和颜色，不把整板自动上传。桌面实包 `tests/desktop-whiteboard.mjs` 已覆盖点击钉住、固定项展开和引用内容核对。
- **Android 大库（PRD 1.232）** 超过 16 MiB Markdown 时按页保存搜索词频，热启动只检查分片头。变更分词或字段时同步更新分片格式版本。详见 [中文搜索](docs/design/chinese-search.md)。
- **大库验收（2026-12-22）**：首次 healthz 成功后仍可能因延迟序列化耗尽内存。索引改动应在实包大库中等到 search index loaded，再跨过 30 秒缓存写入窗口，复核同一进程、实际笔记读取和全文搜索。
- **学习请求自动恢复（2026-12-22）**：每次模型推理单独管理请求失败和断流重连，禁止外层重跑工具，替换片段须等新流成功结束。实包回归 `node tests/desktop-agent-stream-end.mjs <exe>`。主页替换、图表显式引用和剪贴板图片重放已通过隔离回归。联调时等待文档落盘及工作区允许重载，不能跳过未保存保护。
- **对话中断与记忆（2026-12-22）**：插话保留本页公开处理过程，失败后重试或续写恢复图钉。跨项目移动后按来源问题 ID 跳过旧范围记忆，不自动搬迁。实包回归 `node tests/desktop-agent-interrupt.mjs <exe>`。
- **墨笺笔记阅读（2026-12-25，Mac 0.2.83 已部署）**：Mac `view_document` 复用 Mojian 0.3.4 的只读原生 PDF 导出，现有 info/read/search/render 不变；需本机读取权限，不新增 AI 工具。见 agent-remote-mcp.md。
- **统一学习助手 MCP（2026-12-25，Mac 0.2.84 已部署）**：移除旧原生 Context MCP（`/mcp`、stdio 与 `mcp-tunnel`），保留右侧栏「上下文（`Cmd+Shift+M`）」与「候选修改（diff 审阅）」及 `mcp-keychain`；远程学习助手 MCP 同时支持公网 OAuth HTTPS（ChatGPT/Claude 等）与本机 `127.0.0.1` 直连令牌（Codex/Claude Code），原生接入 `get_context`/`search_notes`/`read_note`/`find_targets`/`propose_changes`/`get_change_status`，移除不适合远程的 `update_plan`/`request_user_input`/`web_search`，放宽请求超时至 6 分钟，并在右侧栏与设置中提供图形化管理。见 [远程学习助手](docs/design/agent-remote-mcp.md)。
- **Agent 后端可靠性修复（2026-12-20）**：记忆敏感片段按候选过滤并保留数学/代码事实；完全访问支持选定本机/局域网网页与模型服务，提示词预算为 128 KiB；选定学习目录、技能、记忆和 MCP 目录支持软链，MCP 指纹基于解析后的启动配置；工作成品支持本轮工作/成品目录来源，完整访问恢复目录检索工具。desktop Agent 测试 121 项通过。
- **跨平台同步发版（2026-12-26 已同步至 0.2.87）**：Mac、Windows（OMEN 原 `0.2.52`、ROG 原 `0.2.59`）与 Android（K70 / 小米平板 6 Pro 原 `0.2.24` code 153）已统一基于 `d2be54d1` 更新部署至 `0.2.87`（Android `versionCode=154`），并公开 `v0.2.87`（桌面七资产 Latest）与 `android-v0.2.87`（预发布 APK）。ROG 独立 `sync-server` 仍运行 `0.6.0`（`73be0ac3` 对 `sync-server/backup.mjs` 的加固尚未单独重部署）。
- **Android 遗留与待验收**：`0.2.87`（code 154）已合入锁屏 `uptimeMillis` 启动超时与嵌入式 `spawn git EACCES` 修复，小米平板 6 Pro 冷启动 6685 路径索引与 `healthz` HTTP 200 通过且启动后无 `spawn git EACCES`；K70 更新时处于息屏休眠，待亮屏后自然验证冷启动。真机触控、PDF/图表显示、系统终止恢复与真实远端同步失败仍待验收。
- **OMEN 同步现场（用户 2026-11-26 要求暂停仅记录）**：OMEN 同步检查点 revision 445 与部分配置基线 469 冲突，连同两份 CSS 冲突保留待手动恢复，禁止自动覆盖。
- **未复现/待观察问题**：连续撤回白屏、实体 Fn 偶发失联、WebViewer 访客偶发卡死、ChatGPT 对话重启后偶发跳回主页（再现时用 `logs/ime.json` 或访客诊断续查，勿宣称已根治）。
- **待做/待定事项**：全文格式化 MCP 工具（接通 `web/src/lib/writing/format.ts` 并走审阅）；关闭标签历史保留/草稿找回的产品决定；真实 MCP 客户端遵守说明笔记及真实 Agent 账号 `mcp-keychain` 首次迁移待自然场景验证；旧本地审阅候选（`cf7be789...`、`0350f09d...`、`3b29206d...`）保留待用户审阅。
- **固定约束**：Tab 保持原版整行缩进（PRD 1.98 回退，未经明确要求不再改 Tab 语义）。

## Build / Run / Test
- **依赖与基础构建**：`npm ci && npm run build`；全量单测 `npx vitest run --testTimeout=30000`（先构建 core，勿与 core dist 写入并行；临时撤码后须先 `npm run build:core`）。
- **浏览器回归**：设 `RENDER_TEST_BROWSER='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'`（已有 core dist 可加 `RENDER_TEST_SKIP_CORE_BUILD=1`）。
- **关键原生实包回归**（使用一次性隔离 Vault/profile，键盘/焦点实包须串行跑）：
  - 滚动/流式保存/同步重载：`node tests/desktop-agent-stream-scroll.mjs <exe>` 与 `node tests/desktop-recent-scroll.mjs <exe> <Vault> <近期文件...>`（可选 `SHALE_SCROLL_SHOTS` 到临时目录，禁提交私人内容）。
  - 网页浏览与用户脚本：`node tests/desktop-webviewer.mjs <exe>`（Mac 默认隐藏后台，`SHALE_TEST_BACKGROUND=0` 跑原生前台焦点/全屏）。
  - 单页 PDF 导出：`node tests/desktop-export-pdf.mjs <exe>`，核对笔记、学习对话与白板的实际页数和内容。
  - PDF 分页：`npx playwright test --project=render pdf-identity pdf-toolbar pdf-virtual-zoom virtual-documents`。
  - JS 图表：`node tests/desktop-javascript-widgets.mjs <exe>`。
- **Mac 本机包（仅 arm64）**：`cd desktop && node scripts/build.mjs && CSC_IDENTITY_AUTO_DISCOVERY=false npx electron-builder --mac dir --arm64 --publish never`（产物在 `desktop/release/<ver>/mac-arm64/Shale.app`）。
- **Mac 发布与原位安装**：仅 arm64（勿打 x64/universal）；退出后替换 `/Applications/Shale.app`，通过 `codesign --verify --deep --strict` 后启动，用 `lsof -iTCP -sTCP:LISTEN | grep -i shale` 查端口并验证 `/healthz`。
- **GitHub Release**：`gh release` 显式传 `--repo AlexbeatsZ/Shale`，`--target` 用完整 SHA；先建空草稿再按 Release ID 上传资产，避免 `--clobber` 按 tag 误覆盖正式资产。
- **Windows / Android**：Windows 在 OMEN 用 `git archive <commit>` 导出到 `%TEMP%\.agents\shale-build-<ver>` 隔离构建，Session1 计划任务 `CloseMainWindow` 后静默安装 `/S`。Android 构建前先 `node android/scripts/prepare.mjs` 刷新 `.gen`（隔离构建需拷入 `android/.runtime` 与临时 `.signing`，构建后删 `.signing`）；仅手机包用 `./gradlew :app:assembleRelease -x requireTabletKey`。

## Durable Lessons
- **Electron `<webview>` 焦点与快捷键**：`<webview>` 存在时 `isFocused()`/`getFocusedWebContents()` 指向访客，判断宿主焦点须查宿主 DOM（`activeElement === 'WEBVIEW'`）。访客在独立进程收键盘和拖放：快捷键需主进程 `before-input-event` 转发，应用内拖动时给 webview 加 `pointer-events:none`。Electron 44+ `clipboard` 为 W3C 异步模型（测试用 `tests/support/electron-clipboard.mjs`）；Electron 45 不再把宿主 paste 等编辑动作转给聚焦 `<webview>`，须对访客 WebContents 直接执行。
- **Electron 菜单与重载**：Electron 33/45 的 role 菜单在 `accelerator` 为 `null/undefined` 时会补默认键，须显式传空字符串；Mac role selector 可能先于 click 执行，同目录动作须去 role 再转发。`reload` 须复用 `saveWorkspaceBeforeExit`。
- **输入法与焦点验收**：Playwright/CDP 按键不走 macOS TSM，IME 验收须用 CGEvent（HID tap）且确保目标在前台；Chromium 只为可编辑焦点建 IME 上下文，Vim 命令态借不可编辑焦点绕过输入法。
- **编辑器保存与同步安全**：保存基线用内容哈希而非 `mtime/inode`（HyperOS FUSE 会让 `mtime` 回跳）；409 须带原因，瞬时失败不判永久冲突，不一致一律备份进 diff 审阅。同步与后台任务不能依赖渲染器 WebSocket 存活，窗口确认闸门必须有零窗口策略，单文件冲突不得中止整轮同步。Android 共享存储拒绝 `link()`（EACCES），原子创建用 `textFile.ts` 的 `createWithoutReplace`。
- **界面与布局**：任何元素不得在某布局永久 `display:none`；同步/后台错误须常驻可见文字并带路径（不能只靠 hover `title`）。单边强调会暗示默认答案，设计文档记产品意图/约束/失败案例，具体令牌值以源码为准。
- **虚拟文档与重排**：章节就绪只看 `data-virtual-loading`（勿用宽泛 `[role=status]`）；缓存重挂载须等 CodeMirror `onReady`。CodeMirror `measure` 会在 wheel/touch 后改 `scrollTop`，用 `requestMeasure` + 合并微任务识别位移；导航锁期间禁累进锚点。
- **Worker / CSP / 隔离运行**：仅副作用导入的 Worker 可能被 tree-shake，须用真实打包入口；隔离来源带 `Origin:null`，仅放行固定只读 runtime 资产并覆盖生产 CSP；生成 Markdown 需 paint containment。
- **本机与 OMEN 构建坑**：
  - 本机代理 `127.0.0.1:7897`：`@electron/get` 需 `ELECTRON_GET_USE_PROXY=1` + `GLOBAL_AGENT_HTTPS_PROXY`；Node `fetch` 不读代理，`bundle-tunnel.mjs` 超时可先 curl 放进 `desktop/.gen/tunnel-downloads/`。
  - Node 26 下 `extract-zip` 解 tunnel zip 会挂起退出 13，改用系统 `unzip` 解到 `desktop/.gen/tunnel/<arch>/` 并写 `version.txt`。
  - OMEN `npm ci` 需 `HTTPS_PROXY/HTTP_PROXY=http://127.0.0.1:7897` + `ELECTRON_SKIP_BINARY_DOWNLOAD=1`；PowerShell 5.1 勿设 `$ErrorActionPreference='Stop'`，改查 `$LASTEXITCODE`。
  - Universal Chrome 若以 Rosetta x86_64 启动导致测试极慢，可用 `/usr/bin/arch -arm64` 包装脚本赋给 `RENDER_TEST_BROWSER`。
- **测试与 Shell 细节**：跑浏览器套件期间勿改源码（Vite HMR `?t=` 会造成双 store）；`String.replace` 插 `$$…$$` 须用函数替换；`/__render-test` 的 `reset` 后光标在 0；Mac 多选用 `Meta`（Control+点弹右键）；HTML5 拖放中途改 DOM 须同时取消 `dragenter`/`dragover`；zsh 默认 `noclobber`，覆盖重定向用 `>|`。

## Docs Index
- Agent Page / 本地对话与记忆：`docs/design/agent-page.md`、`agent-floating-window.md`
- 编辑器与写作：`docs/design/native-writing.md`、`editor-reliability.md`、`editor-disk-conflict.md`、`editor-tab-and-syntax.md`、`editor-line-numbers.md`、`source-reveal.md`、`heading-level-commands.md`、`typing-pointer-guard.md`
- 公式与引用/图表：`docs/design/native-math.md`、`native-equations.md`、`content-references.md`、`rendering-unification.md`、`native-javascript.md`、`link-navigation.md`
- 外观、Callout 与布局：`docs/design/page-colors.md`、`material-expressive.md`、`callout-styles.md`、`callout-lists.md`、`workspace-sidebars.md`、`hotkeys.md`、`configured-menus.md`
- 文件、同步与 MCP：`docs/design/file-sync.md`、`native-mcp.md`、`agent-remote-mcp.md`、`file-placement.md`、`text-files.md`、`attachment-cleanup.md`、`identity-migration.md`、`server-data-lifecycle.md`
- 浏览器、分页与虚拟文档：`docs/design/web-viewer.md`、`browser-userscripts.md`、`document-navigation.md`、`document-media-theme.md`、`virtual-documents.md`
- 输入法与平台运行时：`docs/design/vim-input-method.md`、`android-runtime.md`、`desktop-runtime.md`、`host-lifecycle.md`
- 按月工作日志：`docs/log/`（`2026-10.md`、`2026-11.md`、`2026-12.md`）
