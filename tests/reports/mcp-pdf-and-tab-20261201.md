# PDF MCP 与 Tab 主线合并验收（2026-12-01）

## 范围与源码

- PDF MCP 实现：`663a68a`（PRD1.97）。
- 用户追加要求：将 `fix/revert-tab-behavior` 合入主线部署。
- 合并：`83701f0`，双亲 `663a68a` / `7fb6f53`；本轮发布版本 0.1.127，PRD1.98。
- 0.1.126 已完成中间版五设备安装；用户追加合并后，其未公开 Release 草稿取消，统一交付 0.1.127。

## PDF 工具契约

| 工具 | 行为 |
| --- | --- |
| `shale_read_pdf_pages` | 1-based 指定页数组，最多20页；每页最多10000字符，总量50000，显式 truncated |
| `shale_render_pdf_pages` | 最多3页、width 320–1600；返回按页排序的原生 MCP JPEG image，structuredContent 不重复图片数据 |
| `shale_get_pdf_metadata` | 页数、文档信息、目录、当前分页的尺寸/旋转/标签；next_page 续查尺寸 |
| `shale_search_pdf_text` | 字面关键词、可选大小写，逐页计数和摘要；按最多100页的批次遍历全文，next_page 继续 |

全部为只读工具，仅支持可见 Vault 相对 PDF，经既有路径/真实路径校验；需要已打开的原生工作区。复用原有 PDF.js、Worker、资源生命周期和队列，不新增系统依赖，不打开/切换标签，不写原件。22秒处理时限，搜索在18秒后可返回已有页和续查位置。没有 OCR；扫描版文本可为空，页面图片仍可供视觉识别。HTTP、stdio、CLI 共用契约和操作分发。

## 自动与原生验证

- 合并后：840/840 单元，133/133文件通过；Web 类型、完整生产构建通过。
- 26项 Tab/引用/公式补全/表格浏览器通过。分支已有 Tip 默认标题断言与当前编号规范不一致，本轮不改；该单项未计入26项。
- PDF主体改动另有20项 PDF identity/toolbar/virtual zoom Chromium回归通过。首轮未指定arm64时 Chrome 启动慢导致 harness 超时；指定 `/usr/bin/arch -arm64` 后同项及全组通过，没有修改应用规避。
- Mac 0.1.127 固定证书 `Local Development Code Signing`、identifier `io.github.alexbeatsz.shale`、`certificate leaf` 及 deep/strict 验证通过。
- Mac 0.1.127 正式包实际键盘：段落行中 Tab 整行缩进、标题缩进、列表连子项缩进及撤销、引用前缀保留；段落/标题/引用 Shift+Tab 恢复并从磁盘回读。旧版语义的列表缩进可能改变解析归属，不能据此假定一次 Shift+Tab 一定恢复所有子项；本轮按用户要求原样恢复分支实现。
- Mac 0.1.127 MCP HTTP/stdio：11工具发现、页序、空白页、截断、元数据分页/目录/横竖页尺寸、搜索大小写/续查、JPEG尺寸与非空像素、越界/隐藏/穿越/软链接/非PDF/损坏PDF拒绝、错误后恢复均通过。
- Mac 正式包完整 WebViewer 后台回归通过（访客按键/剪贴板/用户脚本/自动更新/隔离/标签/退出）；此模式不代表实体输入法或前台全屏验收。
- Mac MCP launcher 回归验证无外部Node/PATH的stdio、HTTP、系统加密回读、Vault/配置不变和本地审阅约束。
- Windows 0.1.126 相同PDF正式包与完整 WebViewer通过；0.1.127 PDF/Tab 正式包通过。首轮 WebViewer 与另一个 0.1.128 隔离验收并行；清理本轮进程后串行复测和后台复测仍未通过，均停在 `.pane-drop-indicator`（desktop-webviewer.mjs:325），原因未定位，不能归结为并行焦点争用。失败留下的本轮隔离进程曾导致 NSIS 按既有任意 Shale.exe 防护拒绝安装（exit2），只清理本轮测试进程后由后续任务安装128成功。

## 设备与云端

- 桌面 `v0.1.127`（Release 464971499，七资产）及 `android-v0.1.127`（464971542，预发布签名非调试 APK）已公开，标签指向本轮合并源码；Mac arm64 与 Windows x64，Android arm64。
- Mac/ROG/K70/平板本轮已安装127，设置/工作区保留，Android首次安装时间保留。Mac127与K70127服务健康通过，平板127锁屏健康超时。OMEN安装127被隔离测试进程阻挡，随后独立TeX任务从126升级128。
- 收尾时独立 `codex/tex-completion` 已将本轮主线合入128并更新五设备。Mac实际安装128，OMEN/ROG安装回执128；后续版本包含本轮PDF/Tab，不回退到127。128的发布及其他功能由原任务负责，不能视为本轮127的发布结果。
- GPT既有Mac注册已执行刷新并重新打开工具详情，读回Read10/Write1，包含四个PDF工具；工具目录刷新通过，未声称在真实GPT对话内调用PDF已验收。Mac128原位更新后通过既有连接按钮恢复Tunnel。
- GPT既有Windows注册仍为旧 `obsidian_*` Read5/Write1，反复点击刷新均显示“无法更新应用。请重试”，尚未完成。使用Windows128正式包与隔离空Vault、原加密连接及Local State验证原Tunnel ready，不改日用Vault、不恢复OMEN同步；Tunnel ready不能等同于GPT目录刷新成功。保留原注册/身份/权限，没有删除或重新注册。

## 重复钥匙串提示核对

用户随后反馈 Shale Safe Storage 反复要求登录钥匙串密码。只读检查当前 `/Applications/Shale.app` 0.1.128，固定 Authority、identifier及certificate leaf与127一致，deep/strict通过，非ad-hoc。该项目钥匙串项的应用ACL当前显示 `/Applications/Shale.app (OK)`，证书要求匹配；但另有 `partition_id` ACL，列出多个历史cdhash及当前128的cdhash。这支持“本地证书无TeamIdentifier时，更新后仍遇到按构建哈希的访问检查”的判断；本轮未取得securityd对应弹窗日志，不能声称已经复现或修好。没有读取密钥值、删钥匙串项、改ACL或扩大任意应用访问。

证据（Mac）：`/tmp/.agents/shale-mcp-pdf-127/`；原生测试单独隔离库，不提交私人Vault或凭据。
