# Vim 快速返回 Insert 切英文

2026-12-03 America/Los_Angeles。PRD1.104，Mac本地0.1.132。

## 实际复现与参考

- 阅读 Obsidian 社区插件目录及 hideakitai/obsidian-vim-im-control、alonelur/vim-im-select-obsidian 的 main.ts。两者从 vim-mode-change / InsertLeave 执行切英文命令；前者允许禁用 InsertEnter 恢复。本轮参考事件行为，不复制 shell 配置与输入法恢复。
- 在已安装0.1.131启动隔离Vault/profile，记录 child_process.execFile 真正调用。Insert手动选鼠须管后，立即 Escape+i：仅调用 `im-select list`，没有调用macism，源仍为 `im.rime.inputmethod.Squirrel.Hans`。这证明不是“执行成功但候选框未消失”，而是切换被同owner Insert意图取消。
- 原先验收在 Escape 后等切换完成才按 i，且所谓快速用例从英文开始，漏掉这条失败路径；单元测试甚至把同owner取消作为预期。此次纠正预期并增加正式包回归。

## 修正

- 同一owner的Insert保留正在排队或枚举的英文切换。其他编辑器接管、release、前台或原生访客焦点丢失仍取消。
- 进程内复用输入源发现；设置显式列源会刷新，发现或切换失败失效缓存。macOS仍直接调用终端现有macism。
- 仅更新Mac到0.1.132；renderer/server/native助手不变，主进程由当前源码构建写入现有正式包的副本并固定身份重签。

## 验证与交付

- desktop类型通过；输入法服务15项单元通过，含同owner快速/延迟枚举、其他owner取消、缓存/失败刷新与访客/前台保护。
- 0.1.132隔离实包命令跟踪：立即 Escape+i 实际调用macism选择 `com.meta.keylayout.ABCNoOption`，Insert仍英文；随后系统CGEvent键入 nihao 得到字面 `nihao `。
- 完整Mac实包Vim通过；VIM_OS_KEYS开启，真实OS输入法通道在中文Insert键入 nihao+Space 得到“你好”，其余模式/命令行/共享历史/颜色/设置与访客迟到请求检查通过。测试恢复初始输入源并删除隔离Vault/profile。CGEvent不经过Karabiner，用户实体按键最终验收尚未代替。
- Mac131→132原位，固定 Local Development Code Signing / identifier io.github.alexbeatsz.shale，certificate leaf及deep/strict通过；启动health、Vault/设置/工作区保持。Windows仍130，不做与当前急用无关的升级。
- 完整前台WebViewer通过（导航/分栏/原生菜单与快捷键/全屏/用户脚本/更新/工作区恢复）。首次后台运行在右侧栏展开后地址栏焦点断言失败；本轮未改网页renderer或焦点逻辑，前台重跑通过，保留后台失败证据，不掩盖为全部运行通过。
- 运行源码9290e9ebcbc61b710dbd8fc62f98db4c180ca1c5已推送main。v0.1.132 Mac ZIP预发布已公开（Release467440874，draft=false、prerelease=true）；资产826264835名称、uploaded及184462758字节与本地一致。稳定latest130保持；临时App/asar/旧回滚包/上传ZIP已清理。

## 证据

Mac `/tmp/.agents/shale-vim-obsidian-20261203`：trace-132.log、native-vim.log、webviewer.log、mac-deployment.json。诊断脚本/上游读取缓存和临时签名App不提交；无用户笔记或凭据。
