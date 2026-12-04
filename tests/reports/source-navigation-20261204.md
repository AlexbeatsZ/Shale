# 实时预览导航与源码选择修复（2026-12-04，PRD1.111）

## 结果与范围

用户已确认前轮方案并要求提交代码。本批实现并验证普通编辑/Vim进入渲染块源码、非空选区源码可见、
编辑态块ID保留淡色可选文本；阅读态继续隐藏。代码、设计、计划和回归记录同批提交。
没有改写日用笔记、引用身份、配置格式、输入法/代理设置，也没有原位安装或公开发布本批。

基线为main `7d32b05`。本轮主检出同时有PRD1.112侧栏任务及0.2.5候选版本改动，
本批Git只包含PRD1.111编辑器范围，保留另一任务的暂存区。Mac验收包从当时共享检出构建到独立
输出目录，包含侧栏候选；编辑器专项结论不当作侧栏功能或跨平台验收，版本号也不作为本批已发布证据。

## 实现

- markdown-core `selectionTouches`统一空光标含边界、非空选区严格交叠，不展开只贴边的相邻标记。
  公式、Mermaid/HTML、普通强调/链接/注释、实体与代码处理器消费同一规则，继续使用compositionSelection。
- `sourceNavigation.ts`读取当前CM装饰，仅对明确标记能自动展开源码的整块replacement使用
  相邻源码行候选；候选比默认可视移动近才接管。普通正文换行、页面移动和IME组合不改。
- 普通↑/↓/Shift键位和Vim实例的findPosV line适配共用候选，覆盖j/k、gj/gk、方向键、计数与Visual。
  关闭Vim/卸载时恢复自己的函数；保留文档边缘hitSide，不改全局原型。
- 公式、Mermaid、HTML、注册代码渲染器和多行隐藏注释明确加入自动源码导航。
  表格保留原单元格编辑和显式源码入口，折叠区域仍由既有显式折叠状态控制。
- 全部普通块ID由共享metadata登记，semanticDecorations在编辑态标为cm-blockid淡色文本，阅读态隐藏。
  删除livePreview里重复的公式ID/结构ID隐藏与逐行正则标色，避免多处覆盖。
- 更新原先要求“非空选区继续隐藏”的旧回归断言；跨模式像素比较明确排除本就不同的脚注及编辑态ID。

## 验证

| 检查 | 结果与边界 |
| --- | --- |
| 全量单元 | 136文件858项通过（原855+3选择交叠用例） |
| 代码处理器/生命周期/依赖单元 | 后续14项通过，未引入新的运行时导入环 |
| 最终干净服务浏览器 | 47项全通过：新增导航28、既有Vim14、源码显隐5 |
| 额外处理器/脚本/渲染批次 | 72项通过，含注册代码渲染器、异步输出、脚本隔离及修订后的选择规则；多行注释后另由最终47项补验 |
| 其他相关浏览器 | Callout可靠性/样式/改型、正文全选、行内公式及异步公式切换、元素/嵌入/表格生命周期等通过；扩展检查的6条旧断言单列下节 |
| 类型与构建 | Web、Desktop类型；Web/Server生产构建；Desktop主进程/服务器bundle通过 |
| 最终Mac隔离正式包 | 8项通过：公式/Mermaid/HTML ↑↓和Shift、块ID部分选择及系统剪贴板、改名/撤销/保存、两模式、Vim计数/Visual、保存后重启重开 |
| Mac签名 | 固定Local Development Code Signing；identifier io.github.alexbeatsz.shale；codesign -d -r-含certificate leaf；deep/strict通过 |
| 同批实包WebViewer | 完整后台回归通过，含guest隔离/导入/自动更新/系统剪贴板/持久化；物理原生焦点与全屏按该套件设计排除 |

Mac8项回执为`source-navigation-20261204/mac-checks.json`，截图为`mac-source-selection.png`。
原始全量复现与研究见`live-preview-navigation-research-20261204.md`，本次代码验收证据为同目录文件。
浏览器曾与core重建重叠的一轮因HMR/重复模块状态废弃；最终47项在打包结束、全新Vite服务上完整重跑。
实体输入法及Windows/Android没有在本批代验。

## 扩展检查中原有的6条失败

没有把这些断言改成通过，也没有因此更改无关主题/图片/字体功能。
使用Vite只读load覆盖，从git HEAD加载本批修改前的MarkdownView、blockLayout、inlineHtml、
livePreview、nativeVim、semanticDecorations及mathPresentation，保留当前其余工作区不变。
同样的断言分别重现相同失败；这只证明不是本批编辑器改动引入，不宣称这些旧用例已修复。

1. `render.spec.ts` MathJax资源检查仍要求请求`/svg/dynamic/`，当前字体资产路径没有该请求，实际公式已渲染。
2. `render.spec.ts`多滚动位置的两视图逐像素相等，在scroll500仍不等；移除脚注/ID后修复前也相同失败。
3. `theme-render.spec.ts`旧正文色rgb(34,34,34)与当前实际rgb(23,29,25)不同。
4. 同文件图片caption仍期望“图1-1 图一”，当前规则为“Fig. 0-1 图一”。
5. 同文件打印caption仍使用旧“图1-1 打印说明”。
6. 同文件旧resize断言只预期width，当前既有规则同时回写height=87。

## 后续

本批目标是提交已验证源码。公开Release、日用设备原位更新及Windows/Android验收另记，
不能由Mac隔离候选或其他并行版本的发布状态代替本批交付状态。
后续复用实现前重新审查docs/design/source-reveal.md、vim-input-method.md和对应块设计，
不直接复制Obsidian参考程序代码。
