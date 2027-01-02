# 学习助手 MCP（远程 OAuth + 本机直连）

## 入口与部署

Mac Shale 0.2.84（2026-12-25 验证）移除旧原生 Context MCP 入口与 `mcp-tunnel`，统一为单一的「学习助手 MCP」服务，监听本机回环端口（默认 `127.0.0.1:18749`），同时提供两种入口：

1. **本机直连（Codex / Claude Code / 本机 MCP 客户端）**：访问 `http://127.0.0.1:<port>/mcp`，通过 `Authorization: Bearer <local-token>` 鉴权，无需公网域名或 OAuth。令牌单独保存在 `<profile>/agent-remote/local-token`（`0600`），可在右侧栏 MCP 面板或「文件 → 远程学习助手」一键复制配置或重置令牌。
2. **公网 OAuth HTTPS（ChatGPT / Claude 网页端等）**：在界面或配置中指定公网 HTTPS `origin` 并通过 Tailscale Funnel 等反向代理转发至该端口。公网只挂载 OAuth、配对流程与 `/mcp`，不挂载 Shale SPA、本机 API、WebSocket 或本地路由。

可在右侧栏 MCP 面板或「设置 → MCP」直接启用、修改端口与公网域名（留空则仅启用本机直连），也可使用脚本初始化（可选接入 `codex-plus`）：

```sh
node desktop/scripts/setup-agent-remote.mjs \
  --profile "$HOME/Library/Application Support/Shale" \
  --origin "https://example.invalid" \
  --plus "$HOME/Developer/codex-plus"
```

复用其他项目代码前，须重新审查 `docs/design/` 中的权限、本地审阅与 OAuth 边界。

## 连接与授权

1. **公网客户端**：支持动态客户端注册、PKCE S256 与受限回调（ChatGPT、Claude 及本机回环 OAuth 回调）。授权页需输入 Shale 本机生成的 10 分钟一次性配对码和连接别名。访问令牌有效期一小时，刷新时轮换令牌并将续期窗口向后延长 90 天。
2. **撤销与停用**：可在右侧栏 MCP 面板或「文件 → 远程学习助手」逐个撤销公网连接、重置本机令牌或实时停用监听。`access.json` 与 `local-token` 分开保存，启用本机直连不会破坏已配对的公网 OAuth 连接。

## 工具与权限边界

每次调用复核连接、仓库与本机学习助手权限；空闲 30 分钟释放会话与终端。HTTP 服务端 `requestTimeout` 为 360 秒，以兼容 `.ppt`/`.mojian` 首次导出、命令执行和委托模型推理。

- **原生笔记与审阅工具（绑定当前 Vault）**：`get_context`（读取 `Cmd+Shift+M` 上下文队列、当前活动笔记与 `.shale/mcp.jsonc` 常驻说明笔记）、`search_notes`（原生全文与拼音索引）、`read_note`（优先读未保存编辑器草稿并返回 `revision`）、`find_targets`（全局公式/图表/Callout `^id`）、`propose_changes`（提交单篇编辑/新建/重命名到右侧栏「候选修改」供人工逐块审阅，绝不直接写盘）、`get_change_status`。
- **通用文件、视觉与执行工具**：按当前四档权限提供 `read_file`、`view_image`、`view_document`（Shale 白板、PDF/PPT/PPTX 及 Mac 本机只读以上的 `.mojian`）、`list_dir`、`search_files`、`apply_patch`、`exec_command`、`write_stdin`、`save_artifact`、`tool_search`、已批准扩展，以及选配的 `codex_plus_models` / `codex_plus_ask`。
- **已为远程客户端裁剪**：移除只适合本地界面的 `update_plan`、`request_user_input` 以及容易与远程客户端内置联网冲突的 `web_search`。

### Shale 白板（0.2.101）

桌面原生学习助手和学习助手 MCP 共用工具。查看现有 [白板](whiteboard.md) 用 `view_document`，整板作为第 1 页。用 `info` 查询包围范围、块编号与格坐标，`read`、`search` 读取 Markdown 或定位文字，`render` 查看笔迹和文字布局。可按返回的归一化 `rect` 放大局部。预览在独立沙箱中绘制已保存的笔迹及 Markdown 源文，不执行 HTML 或外部引用，也不做手写 OCR。打开白板后由 Shale 的 MarkdownView 渲染各块。

询问与完全访问模式提供 `edit_board`。只操作当前仓库内已有白板。先按仓库相对路径调用 `action=state`，用返回的 `revision` 作为下一次写入的 `base_revision`。坐标、宽度以网格为单位，负值可用。用 `insert` 在指定格插入 Markdown，`update` 按编号修改，`move` 移动对象。用 `draw` 画自由笔、直线、矩形、圆、椭圆或箭头，`color=red` 表示红笔批注。用 `erase` 只擦除指定笔迹。每个预设保存为一笔。

写入沿用现有权限、窗口草稿核对和磁盘版本校验。遇到草稿不一致或版本改变，应等保存后重新读取。白板直接编辑使用 board-clean 请求，只查询各窗口是否有待保存、锁定或冲突的内容。客户端读取磁盘版本并生成范围修改，授权后提交 boardChanges。服务端按同一版本应用修改，写入前再查各窗口状态，保存时再次核对磁盘版本。整板无需通过候选审阅的草稿快照，也不作为本次写入请求的正文。候选审阅请求仍走原审阅流程。

### 墨笺笔记阅读（Mac）

`view_document` 沿用同名工具和现有参数，额外接受 `.mojian`。调用已安装的 `Mojian.app` 原生只读 PDF 导出，将结果只在内存中交给既有 PDF 阅读器；不改写 Vault 或墨笺源文件。页码为导出的物理分页，手写笔迹用 `render` 阅读，文本层使用 `read`/`search`（不承诺手写 OCR）。依赖笔记库隐藏资产，仅本机只读及以上权限可用。

## 回归验证

`node tests/desktop-agent-remote.mjs <实包可执行文件>` 使用隔离配置、临时仓库和随机回环端口，覆盖公网 OAuth、PKCE、本机直连 `local-token`、原生上下文/审阅工具（`read_note`/`propose_changes`/`get_change_status`）、旧工具剔除、权限降级、撤销、补丁、PDF 渲染、终端隔离与停用。
