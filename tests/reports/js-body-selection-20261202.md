# JS 图源码保护与正文全选（2026-12-02，PRD 1.100）

## JS 图报错

截图的 `01项目/Bug.md` 只有一个 js-widget。外层 AsyncFunction 可以编译；
`payload.player` 的 `new Function` 编译失败。原始同版本 Copy Fix 3.5.0-local
内嵌资源可以编译，粘贴后的资源含 `... → …`，例如 `{...t,inline:!1}`
变成 `{…t,inline:!1}`。另一个启用的粘贴规则将 `\D[.,]\d+` 当作脚注尾号，
误删压缩 JS 参数、SVG 小数坐标和 CSS alpha。Worker 同样受影响。

修复复用已有 Markdown 语法及 ignore owner：正文粘贴规则保护完整代码块、
行内代码、HTML 与 YAML，保留既有列表/引用插入上下文。全文自定义正则也跳过
代码和 HTML。没有在运行时对任意脚本做标点猜测修补，没有修改独立 Copy Fix。

用原始同版本资源仅恢复 player/worker/css，保留原图程序、常量、状态和属性。
Mac 日用 0.1.128 的隔离 Vault/profile 中实际出现“金属电极 / 扩散层 /
溶液主体”SVG 图与说明，`data-export-state=ready`。该图没有滑块；没有把
其他合成程序的滑块验收当作原图交互验收。私有笔记与截屏不进 Git。
证据位于 Mac `/tmp/.agents/shale-js-shortcuts-20261202/native-recovery/`。

经实际 Shale 的 `shale_get_context` 读取用户站立规范后，使用正式
`shale_read_file` / `shale_propose_changes` 提交单项恢复候选：
`cf7be789-5764-47a1-8823-de86ad217f30`，标题“恢复 JS 图被粘贴改坏的内嵌运行资源”，
状态 `awaiting_user_review`。云端连接器返回 429，使用本机同一 operation owner，
未绕过审阅；没有直接覆盖笔记。长 JSON 行读取会截断，恢复候选用本机完整原文
与新鲜缓冲区前缀核对，再由完整 revision 和 expected_text 共同保护。

## Command+A 与常用快捷键

原生 fallback 之前把全选交给异步 WebContents DOM selection；正文与被替换
属性控件不构成可靠的源码选区，随后复制/剪切还需要等待 selectionchange。
现在键盘、右键菜单、桌面菜单共用 `selectDocumentBody`，直接在当前
CodeMirror 文档里从已闭合 frontmatter 的结束位置选到文末。重复全选不会扩大到
属性，无属性时选全文，只有属性时为空正文。原生 fallback 同步执行这个命令，
用户自定义绑定仍先执行。输入框/查找框/网页继续使用自己的全选。

Mac 图表 iframe 原先只识别实体 Ctrl+O/P，导致实际 Command+O 在第三张图
打开前失效。宿主仅传平台布尔值，图表按平台识别主修饰键，仍只允许已有
files/commands 两个入口，忽略组合输入与 AltGraph，没有增加任意宿主命令能力。

## 验证

- 842 项全量单元通过（包含合入的 TeX 补全、两个新增格式化保护用例）。
- Web/desktop 类型通过；Web/服务端生产构建与独立桌面 bundle 检查通过。
- 40 项 Chromium 通过：body-selection、keyboard-mapping、native-vim、javascript-widgets。
  覆盖三显示模式和 Vim Normal/Insert/Visual、连续全选、复制/剪切、共享历史、
  字段全选、代码块源码选区、真实粘贴后内嵌运行时执行、图表隔离/控件/主题。
- Mac 正式签名方式构建的 0.1.128 **验证包**：新 desktop-body-selection 全流程通过，
  包含正文全选、C/X/V/Z/Shift+Z/S/F、菜单、普通与 Vim Insert、保存字节回读、
  实际粘贴嵌套 JS 并渲染数值 0.52、图表 Command+O/P。
- Mac desktop-clipboard（`CLIPBOARD_OS_KEYS=1`）通过：地址栏及网页 input/textarea/
  contenteditable 的粘贴、全选复制、剪切、撤销、菜单、显式用户绑定优先；Vim 开关
  都通过。OS CGEvent 通道实际 Command+V 通过，不据此宣称实体键盘/IME验收。
- identifier `io.github.alexbeatsz.shale`，固定 `Local Development Code Signing`；
  `codesign -d -r-` 含 certificate leaf，deep/strict 校验通过。
- Mac 最终验证包 desktop-javascript-widgets 全部通过，包括原错误局部隔离、Canvas、控件、Mac图表焦点后的Command+O、宿主/API/网络拒绝。
- Mac 最终验证包完整后台 WebViewer 通过：访客热更新快捷键、原生菜单/剪贴板、网页拖放、侧栏、用户脚本导入/自动更新/权限、布局保存和正常退出。后台套件不覆盖物理原生焦点与全屏。

首次浏览器运行错误使用 universal Chrome 的慢启动路径，切换已有 arm64 包装器后
正常。另修正新测试在异步 reset/阅读模式切换之后焦点的时机和复用 React root 的
夹具错误；产品源码在最终 40 项验证期间未改动。

## 合并与交付

为避免日用 128 的 TeX 补全回退，已合入 `codex/tex-completion`，保留主线
输入法诊断、网页拖放修正与 PDF/原版 Tab。当前包仅用来验收；最终版本由正在
处理脚注/括号的对话统一构建发布并原位更新，避免不同批次互相覆盖。此报告本轮
不代表新的公开 Release 或设备安装已经完成。未做 Windows/Android 本轮原生回归。
