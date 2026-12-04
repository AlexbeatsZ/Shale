# 实时预览光标跳过与块 ID 可见性研究（2026-12-04）

## 结论与边界

用户反馈实时预览中按 ↓ 会越过公式，`^eq-…` 一类块 ID 难以看到和选择。
在 `12084fec5b2d2ab47bd47abb9383c1811e564f95`（版本文件 0.2.4）源码的真实
MarkdownView 开发夹具中复现。只研究与验证方案，没有修改生产编辑器、版本、日用程序或用户 Vault。
实测为 macOS 上 Chrome 中的真实 Playwright 按键；不声称已验收 Electron/Windows/Android。

这是两个协同缺陷：整行 replacement 的可视导航会越过源码；不少源码显隐判断只承认空选区，
一旦开始选择就重新隐藏标记。公式已经采用“选区交叠也展开”，而语义装饰/Mermaid/HTML仍用不同规则。

## 实测

共 21 个基线场景（7种样本 × ↓/Shift+↓/↑）、6个补充场景，以及9个仅在隔离页面注入的导航原型场景；
两轮页面运行均无 pageerror。原始状态含源码选区、DOM可见文本、块ID节点和复制处理器输出，
证据在本轮Codex输出 `shale-navigation-research.json`（Mac）。复制测试为 ClipboardEvent/DataTransfer，
不是系统剪贴板原生验收。所有原型均确认源码不变。

| 场景 | 当前行为 | 含义 |
| --- | --- | --- |
| `Above abc\n$$\nx+1\n$$\nBelow xyz`，从1:3按↓ | 到5:4，公式仍渲染 | 直接跳过第2–4行源码；↑也反向跳过 |
| 公式前后有空行 | 从公式前空行直接到公式后空行 | 空行不能解决进入公式的问题 |
| 同一多行公式 Shift+↓ | 端点一次到下方正文，公式随后展开 | 源码可被覆盖，但无法按期望逐行进入 |
| 多行公式的关闭行带 `^eq-example` | ↓可落到关闭行ID末端，公式仍不展开 | 落点随源码布局不同，不是每种公式都完全跳到正文 |
| `Content ^eq-example`，↓进入 Content 行 | ID保持隐藏 | 光标进入所在行不是其显隐条件 |
| 用→到ID起点，再 Shift+→ | 选中一个字符，但整个ID立刻隐藏 | 已选源码存在，DOM看不到选中的字符 |
| Shift+↓跨过完整ID | 源码选区和复制包含ID，DOM选区不含ID文字 | “看不见/看似跳过”不等于源码丢失 |
| 独占一行的ID | ↓落到ID末端并显示，Shift+↓则仍隐藏 | 不能宣称所有ID在任何导航方式下都不可进入 |
| Mermaid | ↓从1:3到6:4，↑反向越过 | 与公式同类的整块replacement导航问题 |
| 原生HTML块 | 本样本↓到文末；↑可进块起点 | HTML语法范围可包括后续未空行分隔的文本，方向也不对称 |
| 点击公式正文 | 进入公式源码 | 鼠标点击在该样本有效，用户本次指的是↓ |
| 单行/行内公式 | 本轮没有稳定复现同样的整块跳过 | 保留按实际范围判断，不能宣称所有公式均相同 |
| 源码模式 | ID可见 | 显隐缺陷在实时预览路径 |

位置为1开始的行号、0开始的列号。

## Shale实现证据

- `web/src/lib/blockLayout.ts:14`：`sourceBlockReplacement`以`Decoration.replace({block:true})`替换整块源码。
- `web/src/lib/livePreview.ts:841`：多行公式通过这条路径；`mathSourceVisible`要光标/选区进入公式范围才展开。
- 已安装`@codemirror/view`的`posAtCoords`在垂直导航时明确扫描并跳过非文本block（本轮dist/index.js:3767–3791）。
  当前MarkdownView没有与整块源码进入相配合的垂直导航处理，形成先跳过、因而永不展开的循环。
- `web/src/lib/semanticDecorations.ts:97`：把metadata中的全部blockIds统一建成空replacement；
  显隐沿`caretTouches`，不按所在行或对象的活动状态显示。
- `packages/markdown-core/src/syntax.ts:107`：`caretTouches`只承认`from===to`的空选区，
  因此一开始Shift选择，ID/链接定义/注释等共享路径就会重新满足隐藏条件。
  本轮实际验证ID，其余属于同代码路径的待验范围。
- `web/src/lib/writing/latex/editor_context/mathPresentation.ts:12`已经处理非空选区与公式范围交叠。
  `buildMermaid`依赖`caretTouches`；`buildHtmlBlocks`另有`r.empty`条件。三者并不一致。

## Obsidian 1.15.0只读对照

参考OMEN实际程序包`C:/Users/Meta/AppData/Roaming/obsidian/obsidian-1.15.0.asar`；
package.json读回版本1.15.0。app.js/app.css临时提取分析，未启动其程序或用户库，未复制其实现进Shale。
以下偏移均为app.js的UTF-16字符串偏移，混淆符号仅适用于该版本。

1. `Ehe`（2661419）注册高优先级ArrowUp/ArrowDown及shift处理。
   比较CM默认可视移动落点与相邻整块源码候选；候选更近时选择源码候选。
2. `O4.getNextPosUpDown`（1551765）检查相邻源码行被单个block decoration完整覆盖，
   返回保留源码列（按行长截断）的光标。不是把整篇文档的上下移动改成机械源码行导航。
3. `findPosV`（1906403）在Vim的line导航中使用同一候选机制；仅加普通键位修补会漏掉Vim路径。
4. `L9`（732962）/`kAe`（2650925）用选区范围交叠判断公式是否展开；不是只识别空光标。
5. `Yz`（2646798）的inline显隐也按范围交叠；标题/引用等另有整行活动判定。
6. blockid tokenizer保留源码token；所查实时预览replacement逻辑没有移除blockid。
   app.css给`span.cm-blockid`设置小字号、轻微上移和`--text-muted`，没有把它变为空replacement。
   据这些源码证据，建议Shale在编辑态保留淡色可选块ID；不能把程序包静态分析写成该版本实机操作已验收。

公开参考：
- [Obsidian官方视图与编辑模式说明](https://github.com/obsidianmd/obsidian-help/blob/master/en/Editing%20and%20formatting/Views%20and%20editing%20mode.md)
- [CodeMirror官方cursor实现](https://github.com/codemirror/view/blob/main/src/cursor.ts)

## 隔离原型结果

仅通过StateEffect.appendConfig给开发夹具临时增加高优先级键位，不修改仓库生产文件。
从实际decorations判断相邻整行replacement；只有候选比默认移动更近时才采用。

- 公式↓由1:3→5:4变为1:3→2:2，↑由5:3→1:2变为5:3→4:2；源码展开。
- Mermaid↓变为1:3→2:3，↑变为6:3→5:3；源码展开。
- HTML↓也可进入第2行源码。
- Shift+↓端点可停在相邻源码行，但Mermaid/HTML仍保持渲染，其DOM选择与源码选择不同。
  证明只补导航不足以完成修复，必须同时统一源码显隐与选择语义。
- 9种原型均未修改源码；没有将该临时原型视为生产实现、完整回归或正式交付。

## 建议实施规则（尚未实现）

1. 实时预览的↑/↓能够从相邻正文进入公式等可编辑整块源码；保持普通正文的可视行/自动换行导航。
2. Shift选区触及可编辑隐藏内容时保持可见，单字选择、跨行选择、鼠标拖选与复制处理的范围一致。
3. 参照Obsidian，编辑态的`^eq-…`及其他块ID保留淡色可选文本；阅读态继续隐藏。
   要共同处理同一关闭行、独立ID行和图片/表格/Callout ID，不能只补eq前缀。
4. 普通键位和Vim的垂直导航采用同一候选规则；既有显式源码退出、折叠、输入法固定选区、
   只读/阅读模式和共享DocumentSession继续各自遵守现有设计，不依靠改写笔记或额外添空行。
5. 后续实施前重新阅读`docs/design/source-reveal.md`、`native-math.md`、
   `reference-editor-layout.md`、`vim-input-method.md`及对应块设计；只借鉴行为和公开接口，
   不直接复制参考程序代码或跨项目设计。生产实现和正式包/设备验收另行记录。
