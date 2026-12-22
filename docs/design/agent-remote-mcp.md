# 学习助手远程 MCP

## 入口与部署

Mac Shale 0.2.79（2026-12-22 验证）支持为多个 ChatGPT 账号提供同一个 HTTPS 地址。桌面主进程按本机配置启动独立的 Streamable HTTP 监听器，默认绑定 `127.0.0.1:18749`。Tailscale Funnel 将 HTTPS 请求转发给这个端口。公网只挂载 OAuth、配对流程与 `/mcp`，不挂载 Shale SPA、本机 API、WebSocket 或原生审阅 MCP。原生 MCP 的开关独立。

首次配置前确认当前打开的是要授权的仓库。使用已有 Node 运行时从项目根目录执行以下命令，把示例域名换成独占的 HTTPS 域名。已配置的机器不重复执行。

```sh
node desktop/scripts/setup-agent-remote.mjs \
  --profile "$HOME/Library/Application Support/Shale" \
  --origin "https://example.invalid" \
  --plus "$HOME/Developer/codex-plus"
```

脚本在桌面 profile 的 `agent-remote/` 内以独占方式创建配置，将入口绑定到当前仓库路径。省略 `--plus` 可不接入 codex-plus。安装包不携带任何已启用配置。公网转发需保留原始 Host，指向独立监听端口，不能指向 Shale 主服务。启动后从「文件 → 远程学习助手 → 复制 MCP 地址」取得 URL。Mac 须保持唤醒，Shale 需打开对应仓库，公网转发需在线。

## 连接与授权

1. 在 ChatGPT 创建使用该地址和 OAuth 的应用。服务器支持动态客户端注册、PKCE S256 和受限的 ChatGPT 回调。
2. 打开「连接 Shale」授权页后，在本机「文件 → 远程学习助手 → 复制一次性配对码（10 分钟）」生成配对码。在授权页填入别名与配对码。每个连接使用新码。不要在聊天、日志、URL 或仓库中存放配对码，使用后可覆盖剪贴板。
3. 每个连接有独立的标签、授权 ID 与令牌。配对码和授权码保存在进程内，落盘的访问令牌、刷新令牌和动态客户端密钥仅保存摘要。访问令牌有效期一小时，刷新时轮换令牌并将续期窗口向后延长 90 天。
4. 同一菜单可逐个撤销连接。停用远程学习助手会写入 `enabled: false` 并关闭监听器，已保存的授权仍保留。需要永久清除某个连接时先撤销。重新启用需在本机配置恢复 `enabled` 并重启。停用应用监听器后 Funnel 转发仍在，如确定该 HTTPS 端口仅供本服务使用，可用 `tailscale funnel --https=443 off` 一并关闭转发。

## 权限与数据边界

每次调用复核连接、仓库和本地学习权限。后台约每两秒复核活跃会话，空闲半小时释放运行时。切换仓库、变更权限和撤销连接会使相关缓存失效。操作前询问模式沿用本机确认，完全访问模式不追加本机确认。网页客户端仍可要求用户确认操作。

连接之间分开管理终端会话和工作目录，同一连接的多个会话共用工作目录。所有连接共享本机用户的文件和服务。完全访问可执行本机命令，并可能经扩展操作其他电脑。只配对可信账号，撤销不能撤回已完成的操作。

远程目录复用 `agentToolPrompts`、本地工具执行器、文档阅读器和已批准的扩展。计划与提问返回给当前聊天展示。本地对话历史、记忆和交互界面不自动迁移。原生 `shale_*` 工具不加入远程目录。

选配的 codex-plus 工具包校验启动配置指纹，默认本机根目录为用户主目录。其本地工具可涉及 Mac、OMEN 和 ROG。`codex_plus_models` 查询本机服务的模型与额度，`codex_plus_ask` 将本次传入的单个问题发给所选模型，可能消耗额度。它不自动附带会话历史、文件或工具记录。模型调用依赖本机 codex-plus 在线。

## 回归验证

`node tests/desktop-agent-remote.mjs <实包可执行文件>` 使用隔离配置、临时仓库和随机回环端口。可用 `SHALE_TEST_PLUS` 指定已有的 codex-plus 项目。覆盖 OAuth、PKCE、双连接、权限降级、撤销、补丁与成品、PDF 信息和渲染、终端续接及模型目录发现。单轮模型调用用模拟服务验证。公网回归需使用空闲且已转发的测试端口，并显式设置 `SHALE_TEST_PUBLIC=1`、`SHALE_TEST_ORIGIN` 和 `SHALE_TEST_PORT`。测试不登录用户的 ChatGPT 账号。
