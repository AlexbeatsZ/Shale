# Shale 0.2.14 审阅、界面排版与交付验收

2026-12-12，PRD 1.124，桌面及 Android 0.2.14，Android 版本代码 147。三个最终正式包的构建提交为 `d73c929f7a42dc9253ec7584e05f39bd594917f1`。[设计文档复查](design-review-20261212.md) · [排版、拖放和 Git 的上一轮专项](review-typography-git-20261211.md)

## 本次改动

- 磁盘、原生同步和 MCP 的正文审阅使用共用工具条。恢复草稿与最终提交各有状态，提交失败后保留决定并允许重试，后台与行内入口各自承接反馈。逐块、批量、MCP 笔记操作和文件级冲突统一顺序，拒绝或保留在左，接受或采用在右。
- 关联同步文件进入「整组同步冲突」，列出其他受影响文件并整组决定。文件树的批量选择以文字标明结果，显示范围和覆盖后果后才提交。320 CSS px 下确认按钮可见并可操作，文件级短差异可完整显示。
- 主页、菜单、左右侧栏、设置、对话框、状态栏和审阅使用共用界面字阶，笔记与候选正文继续使用阅读设置。工作区内部拖放统一路径载荷，Callout 引用仍走原保存检查，Git 连接可处理此前的空仓库配置与缺少 `origin`。

## Material 3 对照和取舍

- Material Web 的普通按钮有 elevated、filled、filled tonal、outlined 和 text 五种外观。官方示例用明确的文字说明操作，图标按表达需要附加。Shale 在没有推荐答案的两项之间选用了等权文字按钮，静止时透明无描边，完成和重试提交使用有底色的主动作。控件共用状态颜色和键盘焦点反馈。按钮顺序和文字标签来自 Shale 的审阅流程。[Material Web Buttons](https://material-web.dev/components/button/)
- 官方用图标按钮表达工具栏等紧凑空间里的辅助操作。Shale 继续在工具栏保留清除、关闭及视图类图标，文件树「全部保留本机」「全部采用服务器」则需要用可见文字直接给出后果。[Material Web Icon Buttons](https://material-web.dev/components/icon-button/)
- 官方类型比例把字体家族、字号、行高和字重按角色成组。Shale 用同一个界面字体栈 `Roboto Variable`、`Noto Sans SC`、`sans-serif`，实测角色如下。数值是这一版本的实现记录。[Material Web Typography](https://material-web.dev/theming/typography/)

| Shale 字阶 | 实测字号 / 行高，字重 | 使用位置 |
| --- | --- | --- |
| 标题 | 22 / 28 px，400 | 设置、对话框标题 |
| 分区标题 | 16 / 24 px，500 | 侧栏、设置分区、主页最近文件 |
| 界面正文 | 14 / 20 px，400 | 行内容、菜单、设置搜索 |
| 控件标签 | 14 / 20 px，500 | 动作按钮、审阅状态标题 |
| 辅助文字 | 12 / 16 px，400 | 状态细节、行说明、状态栏 |

## 浏览器和截图

- 最终修复后全量 Vitest 991 项通过。共享核心与生产构建，以及 Web、Server 和 Desktop 类型检查通过。
- 最终版本在 Mac arm64 的 Google Chrome 52 项回归通过。19 项覆盖磁盘审阅、滚动与位置映射、候选生命周期、真实 MCP 操作、文件树及同步重试。33 项覆盖普通与插件按钮、主页、Material 动效、设置、关联文件面板、应用排版和 Git 克隆。
- 同一成对选择在桌面 1440、窄屏 390 和 320 CSS px 的深浅主题下位置和视觉权重一致。实测两项同一基线、点击范围有间隔、静止无按钮描边或背景、窄屏至少 48 CSS px。正文候选实测随阅读字号从 26 变到 18 px，动作标签仍为 14 px。源码切换、两个选择之间的空隙和关闭确认均未触发写入。
- MCP 文件操作使用隔离后端，核对接受后才创建或改名、写入字节准确，拒绝或目标已变化时不改写。连接区标题与连接按钮有各自的名称，连接失败和重试用真实点击验证。
- 关联同步场景使用真实应用入口和隔离后端，定向替换文件同步冲突与决策响应。检查 320 CSS px 的整组说明和红绿差异均完整可见，选择后只发送一条含两条路径的整组请求，编辑器没有提交正文写入，隔离笔记文件原文保持。文件树批量场景验证默认焦点为取消，Enter 取消不发送请求，显式确认才发送批量决定。
- 首轮 Windows 实包发现 Git 克隆在真实浏览器连接下返回 `VAULT_BUSY`。客户端把申请维护租约的克隆自己计为未完成写入，服务端因此收到拒绝。修复让客户端和服务端共用维护请求分类。新增独立 Chromium 用例从 Git 设置保存非默认分支和本地裸远端，在真实 WebSocket 上确认维护请求、空阻塞列表及释放，再核对 HTTP 200、设置、克隆内容及文件树打开。该用例通过。

会话输出 `outputs/buttons-verified/` 含 30 张 Chrome 截图，包括四个实际界面在三个宽度与深浅主题下的 24 张图。对应前缀为 `typography-review`、`settings-general`、`mcp-file-review` 和 `sync-file-review`。另有 `disk-review-failure-narrow.png`、`sync-batch-confirm-320.png`、桌面文件树及其他状态。Material 3 对照和截图结论限于这次复核的部件、状态与视口。

## 正式包与设备验收

- macOS arm64 构建产出 DMG、ZIP、块映射和更新清单。签名使用 `Local Development Code Signing`，标识 `io.github.alexbeatsz.shale`，designated requirement 含 `certificate leaf`，deep/strict 校验通过。隔离正式包通过文件副本、磁盘审阅草稿及重试、写作配置持久化、工作区生命周期、WebViewer 后台，以及纯 ASCII 与中文含空格路径的 Git 克隆。WebViewer 覆盖真实访客事件、脚本安装及手动和自动更新，物理焦点与全屏不在后台测试范围。
- Mac 正式包的 MCP 连接、回环 HTTP 与内置 stdio、笔记候选及凭据加解密通过隔离复验。stdio 使用无 Node 的 PATH。复制配置由测试捕获进程内的剪贴板写入参数。在线 Tunnel 注册和 ChatGPT 连接未在本轮验收。
- Windows x64 在 OMEN 从相同源码完成生产构建和 NSIS 打包，安装包文件版本为 0.2.14，三项桌面资产与构建回执一致。Windows 会话 1 以隔离工作区运行最终正式包，文件副本与审阅重试等专项、WebViewer、生命周期、MCP、ASCII 路径 Git 克隆和中文含空格路径 Git 克隆六组通过。WebViewer 覆盖实际系统剪贴板、窗口焦点和全屏，MCP 使用正常窗口模式完成截图。另保存不同主题与视口的六张 Windows 审阅截图。
- Android 在 Mac 隔离环境完成 release 编译和 `lintVitalRelease`，由 OMEN 的既有生产证书进行 APK v3 签名。正式 APK 验证为 `io.github.alexbeatsz.shale`、arm64、非调试、0.2.14、版本代码 147。

## GitHub 发布

- 桌面稳定版 `v0.2.14` 已公开并标为 Latest，Release 479401990。七个资产包含 macOS DMG、ZIP 与块映射，Windows x64 安装包与块映射，以及两个更新清单。匿名回读 `/releases/latest` 命中桌面版，两个清单公开下载内容与构建输入逐字节一致。[桌面版发布](https://github.com/AlexbeatsZ/Shale/releases/tag/v0.2.14)
- Android `android-v0.2.14` 为公开预发布，Release 479402022。匿名回读确认唯一资产 `Shale-0.2.14-android-arm64.apk` 已上传，144,645,387 字节。[Android 预发布](https://github.com/AlexbeatsZ/Shale/releases/tag/android-v0.2.14)
- 两个公开标签均精确指向 `d73c929f7a42dc9253ec7584e05f39bd594917f1`，八项资产名称、大小与状态均复验。首次候选只存在于草稿中，查明克隆问题后按草稿 ID 清理。最终草稿中一次 Mac ZIP 上传超时，只删除了该失败请求的占位，重新上传后按正式资产回读。

## 日用设备

| 设备 | 原位安装 | 验收 |
| --- | --- | --- |
| Mac | 0.2.13 → 0.2.14 | 固定签名复验。安装及重新启动前后 18 份设置、工作区和脚本逐字节一致。Vault 与工作区身份保持，后台运行，`healthz` HTTP 200。启动瞬间激活窗口，验收时已恢复到后台。 |
| OMEN | 0.2.13.0 → 0.2.14.0 | Windows 会话 1 安装成功，58 份现有设置、工作区和脚本逐字节一致。隔离配置启动 `healthz` HTTP 200，正常退出，日用程序保持关闭。 |
| ROG | 0.2.13.0 → 0.2.14.0 | Windows 会话 1 安装成功，2 份现有配置逐字节一致。隔离配置启动 `healthz` HTTP 200，正常退出，日用程序保持关闭。 |
| Redmi K70 | 0.2.12（145）→ 0.2.14（147） | 原 Vault、设置和 5 个标签保留。锁屏两次启动均未通过，索引已建立，应用进程端口已监听，设备内请求 `healthz` 仍超时。窗口停在原生启动失败页，未创建 WebView，待解锁后重试。 |
| 小米 Pad 6 Pro | 0.2.10（143）→ 0.2.14（147） | 通过桌面启动入口冷启动并创建 WebView，当前进程 `healthz` HTTP 200，原 Vault 和 9 个标签保留。启动后平板 `hotkeys.jsonc` 的校验和及大小发生变化，回读时与手机该文件一致。另有两份 WebView 偏好变化，三份文件均保留启动后的状态。 |

首发时 K70 未被 ADB 枚举，Pad 6 Pro 显示离线。2026-12-12 两台设备上线后，使用已公开的 v3 生产签名 APK 通过 `adb install -r --user current` 原位更新当前用户（用户 0）。两台均保留原 UID、生产签名身份和首次安装时间。安装后首次启动前与安装前相比，每台各 26 份文件的 `cksum` 一致，涵盖设置、工作区状态、应用偏好及 `.shale/` 下两级内的文件。

两台设备的服务日志仍反复报告 `spawn git EACCES`，Android Git 备份未验证成功。日用 Vault 的真实远端同步失败与 Android 物理触控未验收，Chromium 窄屏结果来自 CSS 视口。
