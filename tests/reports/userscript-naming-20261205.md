# 用户脚本命名与设备迁移 — 2026-12-05

## 范围和发布

用户指定四个脚本统一命名、仓库和更新链接：Site Timezone 1.0.1、AI Chat Enhancer 0.4.0、Dark Mode 2.1.4-dr4.9.128、Chaoxing Plus 1.1.2。独立仓库分别为 AlexbeatsZ/site-timezone、ai-chat-enhancer、dark-mode、chaoxing-plus；全部已发布。整合脚本保留旧发布文件别名供更新过渡。Android 私有仓库改为 ai-chat-enhancer-xposed，签名正式版 0.2.0/code2 已发布。手机按用户最新范围明确跳过。

## 桌面浏览器

Mac Chrome、OMEN、ROG 的官方 Tampermonkey 管理器回读四个正式显示名称和版本。Windows 通过用户指定的 Codex Local Tools MCP 操作原生 UI；Site Timezone 使用原编辑器的“文件 → 检查更新”迁移旧中文名称，避免创建第二条目。OMEN 原超星未连接仓库，使用保持旧安装身份的迁移文件覆盖，后续地址指向独立仓库；ROG 原本无超星，已新装。OMEN/ROG 独立 Copy Fix 在整合版成功安装后停用。LinkSwift 未变。

## 日用 Shale 配置

- Mac 原日用仅含整合 Renderer 0.3.10。正常退出应用后，以项目现有 UserscriptStore/prepareBundle API 导入公开 0.4.0 ChatGPT 范围正式资产。先在临时副本预演，再写入正式配置；未编辑 Chrome Profile 或其他浏览器私有数据库。
- Mac 保留原 ID userscript-84cde1a9、enabled=true、autoUpdate=true、全局间隔和 6 项 GM 值，更新和下载链接指向 ai-chat-enhancer。已恢复启动，日用 healthz=200。
- OMEN 两份已有 Shale 用户脚本配置均将 Renderer 0.2.1 更新至同一 0.4.0 资产，并删除独立 Copy Fix。原 Renderer ID、enabled=true、autoUpdate=false、原值保持；两份配置中的时区/Hider 脚本及其值逐项相等。应用正常退出后迁移，保持原关闭状态。
- ROG 无 Shale 用户脚本存储，没有创建 Vault 或导入额外脚本。
- 沿用原 @name/@namespace 作为安装身份；正式显示名称在本脚本的本地化 metadata 中为 AI Chat Enhancer。

## 正式包回归

对安装在 /Applications/Shale.app 的正式包运行 tests/desktop-userscript-formula.mjs，显式传入公开 0.4.0 ChatGPT 范围正式资产，使用隔离 profile/Vault 和后台窗口。全部通过：

- 展示公式同时提供带定界符与纯 TeX 两个按钮，系统剪贴板内容精确；Alt+点击带定界符。
- 网页剪贴板权限返回 NotAllowedError 时，原生 copy 回退仍成功，无残留 textarea。
- 正文、表格、正文的完整回复复制保留 Markdown 边界。
- Markdown 宿主保持 GM/公式运行时隔离。隔离测试配置清理，系统剪贴板由测试恢复。

这是外部脚本部署，本轮没有更改 Shale 应用版本或程序代码。

## 平板

Xiaomi Pad 6 Pro 已安装 AI Chat Enhancer 0.2.0/code2 签名正式模块，包名/签名/ChatGPT user0 作用域/首次安装时间保留。针对 ChatGPT 1.2026.328/code2632815 重新观察复制栈并更新映射，整条混合回复恢复标题、行内/表格/列表公式和两空格 Python 缩进，独立代码复制逐字相等。17 JVM、13 Chromium、lint、Debug/Release 构建通过；正式进程加载两个适配器，无调试接收器或临时亮屏标记，原 ClipData 已恢复，stay-on=0。

平板浏览器四个 JS 已迁移并通过 ChromeXt 官方详情页逐项回读版本：Site Timezone 1.0.1、AI Chat Enhancer 0.4.0、Dark Mode 2.1.4-dr4.9.128、Chaoxing Plus 1.1.2。初始管理页错误在模块重载后刷新恢复，安装确认不落盘则由临时暂停 chrome1dm 下载捕获模块解决；最后已恢复该模块并重启 Chrome，四项仍在。旧 Site/Dark 安装身份保留，原设置由 ChromeXt 默认 keep_storage 更新语义继承；未直接读写浏览器数据库。Dark Mode 私有认证与同步地址原样保留，内联同版同步核心，原私有更新文件同步新主体；认证只读请求 HTTP200。LinkSwift 保留。ChromeXt 只显示基础 @name，不显示本地化名称，因此列表保留旧安装名称，仓库/文件/更新元数据已规范。手机未安装、未迁移。
