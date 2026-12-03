# Vim 单向切英文

2026-12-02，America/Los_Angeles。PRD1.102，桌面0.1.130。

## 原因与最终规则

- 用户反馈按 `i` 回到插入模式时可能被中文输入法截获，要求普通/命令模式使用英文，退出不切回中文。
- Shale 的桌面 InputMethodService 原先保存完整输入源/开关/转换状态，并在 Insert、release、切换分栏、访客获得焦点和关闭时恢复；独立 terminal-ime 的修改不会影响 Shale。本轮修正 Shale 自身。
- 普通/可视/Vim命令行入口选择英文；Insert、失焦、设置、禁用、访客交接与关闭仅释放所有权，不再查询/保存/恢复输入法。在 Insert 手动选中文后继续使用中文，下一次普通模式再切英文。
- 串行执行原生请求，最新模式意图在排队时立即生效；失效的普通模式请求在源枚举后再次复核所有者、前台窗口和原生编辑器焦点。旧所有者的 release 不取消新所有者。已开始的原生切换无法召回，但只会选择英文。
- 保留既有输入源选择、默认关闭 Vim、共享撤销/重做/保存、颜色、设置和用户数据；无需安装系统输入法或改全局配置。Android不提供此原生自动化，本次仅发桌面。

## 验证

- 133个单元文件、845项通过；输入法服务13项覆盖仅英文请求、手动中文、快速切换/取消、分栏旧所有者、前台/访客保护、失败重试和关闭释放。IPC生产主进程测试保留本地主框架校验，并断言Insert/release没有追加原生选择。
- 12项Vim Chromium通过，新增 `:`、`/`、`?` 面板焦点/英文请求断言；原有模式、原生光标/选区、颜色、共享历史与片段均通过。首轮Chrome通用二进制启动超时，强制arm64后正常；新增测试首轮少带vimEnabled使夹具自行关闭Vim，修正完整设置事件后通过。
- core/server/web/desktop类型、生产构建通过。
- Mac0.1.130正式dir包Vim通过：鼠须管手动中文→Esc英文→i保持英文、快速切换、Vim命令行英文、设置/禁用不恢复、访客获得焦点后阻止迟到普通模式请求，以及undo/redo、:w、光标颜色/设置持久化。
- Mac最终签名固定Local Development Code Signing，identifier `io.github.alexbeatsz.shale`，certificate leaf与deep/strict通过。原生助手仍沿用原固定身份。
- 原生测试只用隔离Vault/profile、mock keychain并标记已迁移；finally恢复测试前的OS输入源。不把CDP键入及源ID回读冒充实体键盘/CJK候选组合验收。
- Windows0.1.130正式包Vim验收通过，英文布局4090409/中文8040804，原始中文开关及转换状态在测试finally恢复。Windows完整前台WebViewer通过；Mac完整后台WebViewer通过，后台路径不代表物理焦点/全屏验收。

## 发布与日用更新

- 运行源码5352ed1a342282377999be61e78722ebabf2157a，桌面v0.1.130已公开为latest（Release467346423）。七资产名称/大小/uploaded、版本tag完整SHA和latest入口均已核验。未发Android包。
- Mac129→130：固定签名/identifier/certificate leaf/deep/strict、启动health通过，Vault、设置与工作区关键字段保持，已删除临时回滚App。
- OMEN/ROG129→130：安装器退出0，安装文件版本130，配置/工作区保持，两台均保留原关闭状态；未恢复OMEN暂停的同步现场。
- 大文件直连上传遇到408/SSL断开，失败资产未留uploaded占位；仅重传请求使用既有代理，未修改代理配置。ROG慢速Mac传输停止后改OMEN直接传输，完整安装与版本回读通过。
- 真实实体键盘经过CJK候选/组合的最终手感仍需用户试用；自动化已确认服务与两端正式包没有中文恢复调用。

## 证据

Mac `/tmp/.agents/shale-vim-english-only-20261202`：unit.log、browser-passed、build.log、mac-package.log、mac-vim.log、mac-webviewer.log、windows-native.log、mac/omen/rog-deployment.json、release-verified.json。不提交完整临时配置、用户笔记或构建缓存。
