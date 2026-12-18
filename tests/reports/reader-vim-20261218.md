# 阅读、学习对话和文件定位

2026-12-18，桌面 0.2.55，PRD 1.165。仅使用临时资料目录。用户在验收期间要求先不安装，Mac、OMEN 和 ROG 日用应用均不替换、不重启。

- 阅读视图的滚动容器在编辑器外壳内。原代码检查外壳是否在滚动容器中，导致绘制时每个按键都清掉解析状态。现在检查正文，释放可编辑 Vim 时保留只读模式标记。编辑与阅读切换测试验证只读标记、普通模式和原文。
- 学习对话和阅读使用独立 Vim 解析状态，共享笔记寄存器和系统剪贴板。命令只访问不可写的文档快照。按消息还原选区，跨消息保留空行，提问框不加载 Vim。宏、Ex 和写入不执行。表格内 0、^、$ 限定在格内，避免下一次 j 误跳过折行。
- tests/desktop-agent-vim.mjs 覆盖全页、半页、逐行、PageUp/Down、搜索、字符查找、计数、文本对象、块选高亮、跨问答可视选择、剪切转复制和原文回读。检查普通笔记粘贴、提问框输入、定位两次、右分屏定位和新建页侧栏状态。没有穷举全部 Vim 组合。
- 三端类型检查及 1172 项单元通过。浏览器首次启动超时，改为 arm64 启动系统 Chrome。回归先发现格内行首和旧阅读断言，修复后插件渲染用例曾超时，最终两套联合重跑 67 项通过。参见 tests/browser/native-vim.spec.ts 和 tests/browser/source-navigation.spec.ts。
- Mac arm64 0.2.55 固定证书 Local Development Code Signing、io.github.alexbeatsz.shale、certificate leaf、deep/strict 通过，未公证。签名包通过 agent-vim、agent-html-scroll、agent-outline、agent-switch、webviewer-lifecycle、webviewer。后台网页回归不含实体按键焦点或全屏。
- OMEN Windows x64 0.2.55 首轮独立包通过 agent-vim、agent-outline、agent-switch、webviewer-lifecycle、webviewer。该轮早于表格行首修正。最终包重新运行 agent-vim 通过，包含单元格内 0、^、$、dd 和分屏文件定位。Windows 安装包未签名。
