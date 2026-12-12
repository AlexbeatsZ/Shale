# Shale 审查修复与验收

审查基线为 2026-12-10 的 main `92ea310c`，对应 Shale 0.2.12。此次修复覆盖原报告的 F01–F13，并修正在复查设置界面时发现的一处格式化说明显示问题。[原始审查报告](shale-review-2026-12-10.md)

本次交付版本为 Shale 0.2.13，Android build code 146，构建源码 `023a1c8d099696f40a23519012bcc9ff6812d2ab`。

## 原审查问题

| 项目 | 修复后的行为 |
| --- | --- |
| F01 审阅位置 | 接受或拒绝时，以当前候选和块 ID 读取编辑器已映射范围，并核对原文。前面插入或删除后仍修改正确的行。候选更新后，仍在页面上的旧按钮失效。 |
| F02 创建副本 | 文件树和标签菜单共用复制入口。按文件名生成同目录副本，排他创建，遇真实重名时顺延。适用于二进制附件、无扩展名文件和目录，失败显示错误。副本取已落盘内容。 |
| F03 普通文本与 Callout | Callout 引用改型只扫描 Markdown 会话和文档。Python 等普通文本里的引用形字符串保持原样。 |
| F04 迟到的协调 | 刷新与协调共用读取校验。等待读前和读后的写入结束，若保存基线或磁盘审阅候选已改变就重读。明确的审阅 CAS 拒绝也会使较早观察失效。 |
| F05 冲突后草稿 | 审阅期间继续输入或撤销会更新恢复草稿，切换或关闭标签以及应用进入后台会尝试提前保存。草稿写入和清理按同一会话串行。 |
| F06 草稿失败 | 审阅条按当前编辑版本显示待保存、成功或失败。失败可重试，并提示文本仍保留在会话中。冲突标签仍可关闭，整个应用关闭前仍要解决冲突。 |
| F07 真正的引用参与者 | 先计算 Markdown 补丁，再对实际会修改的文档检查冲突和移动锁。无关文档的冲突不阻止保存，重复定义和真实引用文档的冲突继续阻断。 |
| F08 精确读取 | 已知文件路径缺失时返回 404。文本客户端验证路径与 Vault，拒绝不匹配的响应。Wiki 链接和嵌入走显式目标解析，独立附件按路径读取。 |
| F09 Git 锁 | 状态查看禁用可选写锁，Shale 不再依据锁龄删除其他 Git 进程持有的锁。 |
| F10 Git 用户文件 | 自动冲突处理限制在明确列出的两种生成工作区快照。用户笔记、配置、脚本和手工暂存的冲突处理结果保留给 Git 的正常合并流程。 |
| F11 Git 拉取阶段 | 认证、网络或其他普通拉取错误报告失败阶段并停止当前推送。生成文件的合并自动处理只在确实适用时报告成功。 |
| F12 写作设置 | 公式片段路径和格式化字段使用 600 ms 自动保存，离开设置前刷新，失败草稿可重试或放弃。每个格式化字段保留自己的草稿，同批改动合并到规则补丁，沿用现有校验与持久化。 |
| F13 审阅提交重试 | 磁盘与同步审阅在最后一次提交失败时保留逐块选择，提供重试完成。磁盘提交沿用 Callout 引用、文件夹标签与 Vault 检查，以审阅 revision 写入，收到确认才清理冲突。 |

关闭标签后，本次运行内仍保留会话和撤销历史。副本继续取已落盘版本。草稿可从应用数据目录人工找回。应用内草稿列表和启动恢复提示仍待产品决定。

空远端首次发布仍需分别提交和推送。普通拉取找不到远端分支时会明确失败，一键同步停在拉取阶段。连接配置从新 Git 备份及冲突快照排除，既有 Git 历史未重写。

## 这次合并的共用逻辑

- 文件树和标签菜单通过同一文件操作分配副本名称，服务端统一负责排他创建。
- 文档刷新与磁盘协调共享读前、读后和已确认基线校验。文档注册表仍负责正式文件保存与草稿调度。
- 磁盘与同步审阅共享逐块决定后的完成状态与错误重试，沿用各自的写入或同步协议。
- 写作设置沿用现有草稿、提交、失败恢复和离开页面检查，继续由写作配置服务处理校验与写入。

这批聚焦上述故障路径。文件会话模块循环依赖、关闭标签后的有界缓存以及普通文本的 Markdown 派生开销仍是后续架构议题。

## 界面复查发现的问题

格式化规则说明中的本地化轻量标记原先以字面文本显示。设置搜索和详情现在按支持的格式呈现说明，并保留链接。该项独立于原审查的 13 组问题。[格式化规则说明](shale-review-remediation-evidence/formatter-help.png)

## 功能验收

- 合并后的核心构建与 Web、Server、Desktop 类型检查通过。Shale 全量单元在整合源码 `0a0ca26` 通过 147 个测试文件、976 项。随后格式化说明和窄屏测试调整合入，复验设置相关 9 项单元。联合 arm64 Chrome 55 项通过，包含冲突审阅、附件复制、Callout 引用、工作区标签与分屏、写作设置和文件读取。

- 82 项文档、草稿、工作区及真实 HTTP 路由的针对回归通过。用临时文件验证同名目标不替代缺失路径，显式链接解析仍可定位目标。对相同 revision 的写入确认、迟到的读取、草稿失败和清理顺序进行了受控验证。
- 5 项最终 arm64 Chrome 审阅专项通过。覆盖真实 CodeMirror 的前置插入或删除、候选替换、磁盘备份及写入失败后重试、同步解析失败后重试。Callout 预处理并发测试确认普通准备仍在运行时，磁盘审阅只在同一候选有效时完成，引用和源各写一次，目录标签实际进入源码。另 7 项 Callout 和 Review 生命周期回归通过。
- 用隔离临时库、真实 Git 和受控失败测试 Git 锁与冲突阶段。本地空裸远端探针确认普通拉取因缺少 ref 失败，一键同步保留本地提交并停在拉取阶段，另用独立提交和推送入口完成首次发布。Chrome 测试写作设置的保存边界、失焦前离开、写失败后重试、放弃与数值校验。
- 分别在宽屏和 430 px 窄屏下核对了失败状态、重试入口及成功后的工具条关闭。浏览器使用受控失败响应验证备份、文件写入和同步解析重试。

窄屏磁盘审阅失败状态的视觉验收未通过：剩余 0 块仍显示差异图例，原始错误直接外露，状态与操作层级不清。

## macOS 安装包专项

0.2.13 arm64 安装包通过固定证书 `Local Development Code Signing`、固定标识 `io.github.alexbeatsz.shale`、designated requirement 含 `certificate leaf` 及 deep/strict 签名验证。隔离 Vault 使用真实文本、PNG 与 `writing.jsonc`，三组专项通过。

- 文件副本保留原副本，新增文本与图片副本正确落盘。[文件副本](shale-review-remediation-evidence/mac-file-copies.png)
- 外部文件写入经 watcher 触发磁盘审阅。注入首次恢复草稿和磁盘版本备份的 507 错误，重试后完成审阅。[磁盘审阅](shale-review-remediation-evidence/mac-disk-review-retry.png)
- 写作设置失败保留草稿，重试后回读真实 JSONC。[写作设置](shale-review-remediation-evidence/mac-writing-settings-retry.png)

既有文本/文件操作专项在同一签名包通过 7 项。首次未启用该专项依赖的临时仓库 Git 配置，补齐夹具后全部通过。完整 WebViewer 和退出生命周期专项也通过，覆盖 macOS 后台 WebViewer 路径，原生焦点与全屏另行验收。

## Windows 安装包专项

在 OMEN 上从同一源码构建 0.2.13 x64 NSIS 安装包，使用隔离工作区在 Windows 会话 1 运行正式包。新增的副本、磁盘审阅和写作设置三组通过，文本及文件操作七项通过。完整 WebViewer 与生命周期通过，覆盖 Windows 原生焦点、全屏和实际剪贴板。磁盘审阅的失败条件由测试注入，成功路径在隔离磁盘写入文件和配置。

- [文件副本](shale-review-remediation-evidence/windows-file-copies.png)
- [审阅失败和重试入口](shale-review-remediation-evidence/windows-disk-review-retry.png)
- [写作设置重试入口](shale-review-remediation-evidence/windows-writing-settings-retry.png)

## Android 安装包

在 macOS arm64 隔离工作区重新准备运行时并编译 release，`lintVital` 通过。由 OMEN 使用既有生产证书签名，回读 APK 为 `io.github.alexbeatsz.shale`、0.2.13、code 146、arm64、非 debug。APK v3 验证通过，签名者与 0.2.12 一致。设备更新边界见下文。

## 正式发布

- 桌面稳定版为 Latest，标签 `v0.2.13`，Release 479051922。以匿名请求核对七项资产均已上传，`latest.yml` 和 `latest-mac.yml` 公开下载与发布输入逐字节一致。资产包括 `latest-mac.yml`、`latest.yml`、`Shale-0.2.13-mac-arm64.dmg`、`Shale-0.2.13-mac-arm64.zip`、`Shale-0.2.13-mac-arm64.zip.blockmap`、`Shale-0.2.13-win-x64-setup.exe`、`Shale-0.2.13-win-x64-setup.exe.blockmap`。[桌面 Release](https://github.com/AlexbeatsZ/Shale/releases/tag/v0.2.13)
- Android 以公开预发布交付，标签 `android-v0.2.13`，Release 479051958。匿名回读确认唯一资产 `Shale-0.2.13-android-arm64.apk` 已上传，144,641,291 字节。[Android Release](https://github.com/AlexbeatsZ/Shale/releases/tag/android-v0.2.13)
- 两个标签均直接指向构建源码 `023a1c8d099696f40a23519012bcc9ff6812d2ab`。

## 设备原位更新

| 设备 | 安装结果 | 数据与运行验收 |
| --- | --- | --- |
| Mac | 正常退出后，从 0.2.12 原位更新至 0.2.13。沿用固定证书与标识，designated requirement 含 `certificate leaf`，deep/strict 校验通过。 | 安装前后及重新启动后核对 28 份配置、工作区和脚本，逐字节一致。Vault 与标签、分屏身份保持，中央 11 个标签、右侧 1 个标签。新进程后台运行，`/healthz` HTTP 200。 |
| OMEN | 在 Windows 会话 1 从 0.2.12.0 原位更新至 0.2.13.0，安装器退出码 0。 | 58 份配置、工作区和脚本逐字节一致。隔离配置启动后 `/healthz` HTTP 200，关闭测试窗口后进程正常退出，日用 Shale 保持关闭。 |
| ROG | 在 Windows 会话 1 从 0.2.12.0 原位更新至 0.2.13.0，安装器退出码 0。 | 2 份配置、工作区和脚本逐字节一致。隔离配置启动后 `/healthz` HTTP 200，关闭测试窗口后进程正常退出，日用 Shale 保持关闭。 |
| Redmi K70 | ADB 未列出设备，本轮未更新。上次实测版本为 0.2.12。 | 本轮未回读当前版本、配置或进程状态。 |
| 平板 | 本轮未更新。 | 本轮未进行设备端验收。 |

两台 Windows 的本轮安装、隔离启动与验收临时目录和计划任务已清理，回读确认日用进程仍关闭。

Android 触屏及系统直接终止进程后的恢复仍待真机验收。桌面隔离测试覆盖受控的文件写入及同步解析失败。真实 Vault 的冲突以及真实远端的同步故障未在本次测试中触发。

## 0.2.13 发布后仍待处理

用隔离 Vault、现行服务接口和本地裸 Git 仓库复现两项既有问题：

- **空 Vault 克隆。** 保存 Git 设置会创建 `.shale/git.jsonc`。即使这是 Vault 中唯一的文件，`git.clone()` 仍会报 `Vault directory not empty; cannot clone into it`，且未创建 `.git`。同一裸远端的 `main` 可由系统 Git 成功克隆。
- **已有仓库首次启用远端备份。** 如果已有本地 Git 仓库缺少 `origin`，仅保存远端地址并启用原生同步后，首次备份会完成本地提交，随后报 `No such remote 'origin'`，远端没有产生新引用。在隔离库运行应用的「初始化仓库」可按保存地址补齐 `origin`。此操作保持原分支 HEAD，重试备份后普通仓库分支与设备备份分支均推送成功，原提交在两个分支上仍可达。

## 浏览器证据

- 正文前置插入后，审阅仍替换原来的差异行。[接受前](shale-review-remediation-evidence/review-hunk-mapped.png) · [接受后](shale-review-remediation-evidence/review-hunk-accepted.png)
- 磁盘写入失败后保留已选择内容，重试成功后工具条关闭。[宽屏失败](shale-review-remediation-evidence/disk-review-retry-wide.png) · [430 px 失败](shale-review-remediation-evidence/disk-review-retry-narrow.png) · [成功](shale-review-remediation-evidence/disk-review-saved.png)
- 同步解析失败后仍能重试，成功后工具条关闭。[失败](shale-review-remediation-evidence/sync-review-retry.png) · [成功](shale-review-remediation-evidence/sync-review-saved.png)
- 写作设置失败后显示草稿及恢复动作。[写入失败](shale-review-remediation-evidence/writing-failed-draft.png) · [恢复操作](shale-review-remediation-evidence/writing-draft-actions.png)
