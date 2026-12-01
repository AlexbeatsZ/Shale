# 交互图复制与 HTML 附件验收（2026-12-01）

## 已验证行为

- 独立 Copy Fix 3.5.0-local 默认复制完整 DIL 的 js-widget；Alt+点击复制独立 HTML，Shift+点击复制当前 SVG，复制按钮所有状态都是图标。
- 27 脚本单元覆盖控件状态、完整程序及常量、离线资源、围栏/脚本闭合转义、无程序明确失败、原 SVG/公式/回复复制回归。
- 独立 Chromium 合成 Hylleraas 程序由 0.52 调到 0.1，SVG 曲线及标签实际更新；鼠标拖动、嵌入运行、原生 SVG 子节点、导出后重开当前状态通过。
- Shale 856 单元、31 相关 Chromium、Web/服务端类型、生产构建通过。五个转换单元覆盖上传使用配置目录、单次撤销、映射外部编辑、内部编辑保护、上传失败及 HTML 约束。
- Mac 0.1.125 正式 arm64 包：隔离 Vault/profile 中粘贴渲染、0.52→0.1 联动、文件图标无文字、附件自动进入 attachments、原位 `![[attachments/…html]]`、HTML 内继续 0.1→0.3 联动、保存和撤销恢复 js-widget 全部通过。
- Mac identifier 为 io.github.alexbeatsz.shale，固定 Local Development Code Signing 证书，designated requirement 含 certificate leaf，deep/strict 校验通过。

- Mac 最终正式包完整 WebViewer 后台回归通过，包括访客快捷键配置热更新、原生菜单剪贴板、拖放、侧栏布局、用户脚本导入/自动更新/权限审阅与正常退出；不代表物理焦点和全屏验收。

## 执行边界

js-widget 继续使用原有 opaque frame 和不允许网络/Worker 的 CSP。HTML 导出通过点击触发的私有通道；父应用负责上传和文档编辑，图表没有 Vault 写权限。独立 HTML 和附件预览仅允许离线资源。专用 HTML 响应 `sandbox allow-scripts`，本地访问中间件仅接受同源父应用 iframe 对 HTML preview 的 GET；其他 iframe、opaque Origin、错误 Referer 均拒绝。应用主 CSP 不变。

## 尚未验证

真实登录 ChatGPT 页面的 React 私有 props 程序提取尚未验收；当前测试的程序及 fiber 都是合成数据，不能宣称用户截图的原回复已经成功复制。Chrome 篡改猴安装未回读。未知 DIL 组件明确报错；动态 TeX 没有同值 MathML 快照时显示源码。设备发布/安装结果另记录，不能由源码测试推断设备已更新。

## 设备与脚本交付

- Copy Fix 3.5.0-local 已在独立仓库发布，Raw 与发布源码一致；Mac 原 UserscriptUpdater 安装后 ID、启用/自动更新设置、原授权与 GM 存储保持。
- Mac、OMEN、ROG、小米平板 6 Pro 已原位读回 Shale 0.1.125。三台桌面原配置和工作区保持，Windows 两台保持关闭。Mac 启动与健康通过。平板使用 `adb install -r --user current`，首次安装时间/设置/工作区保持，锁屏健康仍超时。K70 无 ADB，未更新。
- Windows 最终正式包完整 WebViewer（含原生焦点/全屏）及 JavaScript 图表隔离、控件、Canvas、拒绝宿主/API/网络均通过。
- Android code125 / arm64-v8a / 非调试 APK 通过 apksigner，Gradle assembleRelease 与 lintRelease 通过。
- 桌面 v0.1.125/latest 七个资产（Release 464824035）、Android android-v0.1.125 预发布一签名 APK（464824060）已公开；标签均指向运行源码 37482087a60ff733b72726593387555c1faebe60，资产名/数量/尺寸/上传状态与 latest 回读通过。
- 上传曾在本机通道超时，改用仅转发 GitHub TLS 的临时 ROG SSH 通道完成，随后关闭；未修改代理配置。
