# Windows 网页拖放回归（2026-12-01）

## 结论

故障位于回归测试的固定落点，未发现应用拖放实现故障。只改 `tests/desktop-webviewer.mjs` 和项目记录，不改变应用逻辑、不重新构建发布或替换现有0.1.128。GPT注册及钥匙串不在本次修复范围。

## 正式包复现

- OMEN Windows已安装0.1.128，隔离Vault/profile，`--use-mock-keychain`，Session1前台，实际Playwright鼠标拖动。
- 原25%落点约 `(319.75, 268.625)`，`document.elementFromPoint` 命中 `.sidebar-resizer`，不是网页。
- 真实事件表明 `dragstart` 成功，自定义 `application/x-shale-tab` 数据及 `body.is-app-dragging` 正常；移动途经树/侧栏，最后一步 `(325,274)` 才进入 `.webviewer-content`，没有后续dragover。
- 旧测试随即等待 `.pane-drop-indicator`，5秒失败。该证据解释旧Windows127和128回归的相同失败点；不是已证明的焦点争用。

## 修复

- 以左右侧栏实际边界和网页边界求露出的左半区域，留16px边距，选其中点作为落点。
- 明确验证区域非空，并用 `elementFromPoint` 验证落点属于网页内容，避开悬浮侧栏/调整柄。
- 保留实际鼠标分步拖动，断言指示器可见、松手后笔记选中/正文显示、全局拖动态清除，以及切回网页。
- 左半区域仍对应替换当前页，未把落点改到会新建分屏的右半/下半，也未用派发合成drop代替交互。

## 验证

- Windows 0.1.128完整前台 `desktop-webviewer` 通过：包括原生guest快捷键、配置热更新、右键菜单/剪贴板、网页正文拖入笔记、三处标签/主页、侧栏几何、隔离/导航、脚本文件及URL导入、真实调度自动更新、扩权审阅、布局恢复及正常退出。
- Mac 0.1.128同一脚本完整默认后台模式通过；后台模式不代表实体输入法、物理原生焦点或全屏验收。
- 两端使用原已安装正式包，未修改真实Vault/profile。测试使用模拟钥匙串；本轮未请求钥匙串密码。剪贴板通过既有support保存/恢复。
- `node --check tests/desktop-webviewer.mjs`、`git diff --check`通过。仅修改回归脚本，无需重跑应用全量单元/重新打包。

## 证据与清理

Mac证据 `/tmp/.agents/shale-webviewer-drop-20261201/windows-before.log` 和 `windows-after.log`；Windows原始日志为PowerShell UTF-16。失败隔离库 `shale-webviewer-6fKKSm` 的残留进程/文件及本轮临时计划任务在完成后定向清理，未清理其他任务的128构建目录。
