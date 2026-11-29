# 编辑器与磁盘版本不一致（2026-11-28，PRD 1.81）

Knowledge: 用户原则——任何情况都不能拒绝保存或把未保存的编辑晾着；版本不一致必须进入 diff 审阅由用户决定（参照 Syncthing 保留两个版本）。起因是墨笺 Android 的同类事故，审查 Shale 后发现同样的死路。

## 事故形状（修复前）
- 编辑会话的保存基线是内容 SHA-256（`baseRevision`），**不用 mtime/inode**，HyperOS 的 mtime 回跳不会误拒保存。
- 但 `DocumentSession.persist()` 遇到**任意** 409 就永久置 `conflict`：同步发布的维护租约（对所有文档一律 409）、Vault 切换、磁盘版本变化都走同一标志。唯一出口是"会话不脏时 acceptExternal"，所以有未保存内容的会话永远解不开：自动保存停止、保存被拒、不能关闭标签/应用、同步因该路径"编辑器阻塞"而永远等待，也没有任何草稿落盘。
- 同步写入后编辑器只在 `change` 事件上刷新；文件被删除重建或仅大小写改名到达的是 `add`/`unlink`，会话保留旧基线，下次保存必然 409。

## 现在的规则
1. **409 带原因**：服务端 `REVISION_CONFLICT`（磁盘内容与基线不同，或文件已不存在）、`VAULT_BUSY`（维护租约，稍后重试）、`VAULT_CHANGED`。`ApiError.code` 传到客户端。只有 `REVISION_CONFLICT` 让会话进入 `conflict`；其余失败由注册表按 1→2→4→8→15 秒退避重试，首次失败提示一次，成功后提示"已保存"。
2. **conflict 不是死路**：注册表 `reconcile(path)` 读磁盘版本：
   - 会话不脏：采纳磁盘内容。
   - 磁盘等于本机文本，或等于会话基线（仅元数据/瞬时 409）：静默换基线，必要时立即重存。
   - 文件已删除：保留本机文本并重新创建（修改优先于删除，同 Syncthing），提示一次。
   - 真正不同：进入 **diff 审阅**（`web/src/lib/review/disk.ts`，与同步冲突、MCP 提案共用 `reviewExtension`）。红色是本机未保存内容，绿色是磁盘版本，逐块接受/拒绝，也可"接受剩余/保留本机剩余"。完成后先把被替换的磁盘版本备份，再以磁盘 revision 为基线写入。审阅期间又有磁盘变化，则再次进入新的审阅。
3. **未保存内容落盘**：保存失败或进入审阅时，文本写到应用数据目录 `drafts/<vault>/<path>/draft.txt`（`POST /api/drafts`，不在 Vault、不同步、维护租约期间也接受）；被替换的磁盘版本保存为 `disk-<时间>.txt`，每个笔记保留 20 份。保存成功后清除 draft。
4. **离开不被拦住**：处于审阅的笔记可切换/关闭标签（文本留在会话与草稿里，标签显示 ⚠）；关闭应用时仍要求先审阅，提示列出具体笔记。重命名/移动仍要求先处理。
5. **刷新来源**：`add` 与 `change` 事件、socket 重连、**回到前台**（5 秒节流）都会重读已打开的笔记；文件已删除时后台刷新保持文本，不报错。
6. **Ctrl+S**：保存前格式化失败只提示，仍保存原文。

## 同步侧
- 同步按"零窗口即无未保存缓冲"发布（`unattended`）。Android WebView 在后台被服务端 ping 断开后仍可能持有未保存文本，同步因此会写入该笔记；回到前台时上述 `reconcile` 把它变成 diff 审阅，而不是死路。
- `stageLocalFile` 在哈希前后签名（size/mtime/ctime/ino）不同时不再直接判"文件仍在写入"：再哈希一次，两次摘要一致且大小一致即接受。HyperOS FUSE 对未改动文件的 mtime/ctime 回跳不再造成长期推迟。
- 保留不变：文本无重叠块的自动三方合并（recovery 副本 + 提示，`file-sync.md` 自动处理一节）。

## 失败方案
- 把所有 409 当作 conflict、再依赖"以后会话不脏"自愈。
- 只在 `change` 事件刷新会话。
- 仅在 conflict 时弹一行 toast，没有可操作的审阅入口。

测试：`packages/markdown-core/src/session.test.ts`、`web/src/lib/documents.reconcile.test.ts`、`server/src/routes/drafts.test.ts`、`server/src/services/textFile.test.ts`、`tests/browser/disk-review.spec.ts`。
