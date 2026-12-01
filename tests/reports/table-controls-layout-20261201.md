# 表格右侧新增列控件对齐

日期：2026-12-01。设备：Mac。源码基线：0.1.122 的当前源码，独立分支 `codex/fix-table-column-control`。

## 复现与改动

用户截图中的右侧「+」从 Table 标题所在行开始，一直延伸到网格底部。旧样式使用 `.cm-table-frame` 的完整高度，而 frame 的 `table` 包含 caption。长标题夹具在旧源码上测到上边缘偏差 81.5px。

复用既有 CodeMirror `requestMeasure` 的 caption 测量，在 frame 写入局部 `--cm-table-caption-height`，按钮从该高度开始并固定到底部。只在变量变化时写入，保留读写分批。未改表格源码、标题编号、加列事务、加行和续写动作。

## 验证

- `npm --workspace web run typecheck`：通过。
- `npm run build`：通过，已有 Vite 动态导入/体积提示保留。
- 三个表格规格共 19 项 Chromium 测试通过：`table-controls-layout` 6 项、`table-caption-layout` 4 项、`render-table-lifetime` 9 项。新增用例覆盖正文/引用/Callout，只有编号/长标题，18/32px 字号，1480/820px 窗口，实际点击加列和撤销。
- 较广的 28 项初轮有 24 项通过、4 项失败。四项均在未修改基线上复现，失败位置和数值相同：Callout 图标横向距离 75.31255px、换行标题横向距离 34.718775px、宽图片 frame 636px、列拖动手柄挡住表格源码按钮。未把它们标记为本次修复或通过。
- Mac 生产目录包构建通过。固定 `Local Development Code Signing` 证书，identifier `io.github.alexbeatsz.shale`，`codesign -d -r-` 含 `certificate leaf`，`codesign --verify --deep --strict` 通过。
- `node tests/desktop-editor-reliability.mjs <Shale.app/Contents/MacOS/Shale>` 完整原生编辑器回归通过；新增断言直接比较右侧「+」与实际首行/末行边界，误差不超过 1px。使用隔离 Vault/profile 和 mock keychain，包含真实编辑、保存、撤销、退出重启。

本机浏览器为 Chrome 158，通过 `/usr/bin/arch -arm64` 启动。直接执行 universal Chrome 会走到缓慢的初始化路径；该失败不作为布局验收结果。

## 交付边界

主检出正被 0.1.122 统一发版任务持锁。本次在 `/tmp/.agents/shale-table-controls-20261201/source` 隔离完成，未修改该任务的暂存内容或正在打包的源码。发布与日用安装不能由源码/浏览器通过替代；正式发布和设备原位更新仍待统一交付。

本机详细输出与截图：`/tmp/.agents/shale-table-controls-20261201/{baseline,baseline-related,final}`。
