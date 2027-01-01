# Material 3 Expressive 前端

## 产品范围与依据

用户于 2026-11-26 要求在独立分支按 Google 设计规范试做前端，2026-12-03 批准合入正式版，桌面和 Android 使用共享渲染器。2026-12-02 澄清了改动范围。主页、设置、菜单和对话框可按 Material 重新组织。文档编辑、阅读和操作页面的现有规则优先，明显改变排版、布局或交互前先讨论。桌面外壳尽量紧凑，给正文留出空间。保留原生宿主、多分屏、标签拖动、桌面网页浏览和用户脚本等现有能力。交付证据见 [Material 与 Vim 联合发布](../../tests/reports/material-vim-delivery-20261203.md)。

按 Google 的组件语义和官方示例核对呈现与状态，再根据 Shale 的内容和操作密度选择合适的样式。社区组件是实现来源。应用和验收预览采用正式产品文案，只显示用户的内容、动作和状态。设计体系、组件库、分支和实现说明留在开发文档，第三方许可证随包交付。

- [Material 3 色彩角色](https://m3.material.io/styles/color/roles)、[排版](https://m3.material.io/styles/typography/type-scale-tokens)、[形状](https://m3.material.io/styles/shape/overview)、[运动](https://m3.material.io/styles/motion/overview)
- [按钮](https://m3.material.io/components/buttons/overview)、[导航栏](https://m3.material.io/components/navigation-rail/overview)、[加载组件](https://m3.material.io/components/loading-indicator/overview)

## 主页、工作区和设置

- 中央和侧栏主页提供相同的入口，打开内容时替换发起操作的主页。2026-12-03 用户要求移除欢迎文案，使新建笔记、打开文件、网页浏览器和关系图谱入口视觉一致。最近打开来自实际文件记录。标签和侧栏的归属、浮动侧栏无阴影以及正文宽度约束见 [工作区与侧栏](workspace-sidebars.md)。
- 手机设置先显示分类，再进入独立详情。系统返回或 Escape 逐层返回，避免挤压桌面的双栏布局。桌面保留紧凑的导航与内容双栏。搜索、即时设置保存和失败恢复见 [设置界面](settings-interface.md)。
- 公共界面覆盖原生控件和插件适配层、快捷键录入、菜单与子菜单、对话框、版本历史、回收站、附件清理、批量标签、审阅和模板等入口。选择项保留本来语义，例如多选用复选框，系统选择器继续由宿主处理。
- 主题对话框处理真实焦点、键盘取消与嵌套层级，关闭后还给触发控件焦点。中文输入法组合中的 Escape/Enter 不触发取消或提交。取消破坏性动作不写数据。窄屏可以滚动，长路径可读，底部动作可达。粗指针和手机布局的公共控件保留 48px 触控目标，样式更新后核对实际命中和可见键盘焦点。

## 界面排版

2026-12-11 用户要求同用途文字字号统一。按用途共用应用字阶，覆盖主页、侧栏、菜单、对话框、设置、状态栏和审阅，响应式布局沿用同一套字阶。笔记和审阅候选正文保持用户阅读预设，公式、代码、PDF、演示文档和关系图谱节点沿用各自内容排版。验收从正常应用入口测实际文字，覆盖宽窄布局以及改变正文字号后的审阅控件。

当前字阶定义在 [`material-expressive.css`](../../web/src/styles/material-expressive.css)。普通界面正文和动作标签使用 14/20，辅助信息 12/16，区段标题 16/24，页面或对话框标题 22/28，单位为字号／行高 px。该表述用于定位当前实现，角色之间的一致性才是验收目标。字体随包交付，应用使用本地 Roboto 和 Noto Sans SC，笔记字体仍由阅读预设决定。

## 审阅

冲突的两种选择由用户决定，控件呈现同等权重，说明各自的结果，同一对操作在各入口保持相同的相对顺序。2026-12-11 的单边实心与勾选看起来像默认答案，随后统一成等宽的整圈描边又产生视觉干扰。用户在 2026-12-12 指出圆形强调框的问题。审阅控件按动作语义匹配样式，区分成对决策、处理错误或结束流程、返回或切换内容。审阅范围、恢复草稿和写入状态见 [磁盘审阅](editor-disk-conflict.md#审阅界面与通知prd-1124)。

## 配色

正文灰阶与 Callout 语义色独立于应用强调色。2026-12-03 用户选定正文／嵌套层深色 RGB 各通道每层 +7、浅色每层 −5，图片和 PDF 反色把白色映射到所在实际深色背景。将正文和 Callout 同时映射成 Material surface 会让首层灰阶消失。原版测量、角色职责及反色测试见 [页面配色](page-colors.md)。

2026-12-07 用户确认操作提示使用 `inverse-surface` / `inverse-on-surface`。暗色主题下提示浅底深字，浅色主题下深底浅字。应用 Snackbar、插图提示和插件 Notice 使用同一配对，当前实现用 `inverse-primary` 表示其动作及忙碌状态。该决定替代 2026-12-04 要求深底浅字的记录。

支持默认、自定义及可用的系统配色。自定义支持取色器与预设色种。Android 12+ 从受原点限制的 MessagePort 获取公开系统色，保留已知色阶，缺失部分由 Material Color Utilities 补全。Mac/Windows 通过限于主应用 frame 的 IPC 获取系统强调色，以它作为色种。读取失败保留已保存的备用色并说明来源，不阻止启动。

## 加载与运动

- 用户指定持续旋转、在不规则几何之间形变的 Expressive Loading Indicator。普通等待只显示动画，不加「正在加载」「正在读取」「正在处理」等可见配字，验收动图也不加字幕。真实错误、数量和阶段按业务状态显示。原有非视觉标签和异步占位语义保留。Google Android 的默认和 contained 示例分别展示独立形变和带容器的形变，两者均无默认文字标签。
- 渲染器和原生启动采用同种几何效果。快速打开文档直接显示正文。只有加载指示器完成淡入，正文才从 85% 不透明度过渡到完全显示一次。隐藏页恢复和减少动态效果时跳过过渡。布局、光标和滚动位置保持稳定，网页访客按原过程渐进绘制。
- 标签上的未保存和冲突标记立即更新。底栏为保存指示器预留 16px，实际保存持续 350ms 才显示，结束或失败即移除。词数和字符数合并 200ms 内的输入更新。行内加载不撑高正文。
- 流式回答期间，浮窗忙碌标记和轮次定位即时显示。离底超过 160px 时显示回到底部按钮，回到 120px 以内时隐藏，避免内容高度微调导致反复切换。跟随滚动仍只在到达底部时恢复。
- 弹窗、菜单、提示条、抽屉、命令面板、设置和标签切换使用与任务相符的 Material 过渡。关闭业务、返回焦点和监听清理及时完成。退出画面不可交互，快速重开不复用过期状态，插件关闭不会抹去退出画面。过渡不打断网页访客、首屏工作区恢复或拖放。减少动态效果时停止持续形变并立即完成退出。

### 已复现的实现问题

- 平板底栏曾因自定义元素宿主为 `display: contents` 而继续绘制通用尺寸，单改宿主宽高无效。共享 [`material-loading.css`](../../web/src/styles/material-loading.css) 中的行内容器目前为 16px，内部形状同比缩放。库的 `active-size` 由 `parseFloat` 读取，须传解析后的 px 值。验收要测实际图形、内部容器和底栏高度。详见 [平板底栏验收](../../tests/reports/tablet-sync-indicator-20261205.md)。
- Loading Indicator 自带 SVG，不能把它计作已经绘制的文档图表。针对章节装载应检查实际章节状态。
- 手机侧栏的透明点击层关闭即移除。把遮罩画在这一层会截断退出淡出，所以当前由应用级样式保留退出遮罩。弹窗退出快照移除重复 ID 和可操作内容，活动媒体或网页宿主替换为静态占位。验收应包含快速重开、退出期间操作、子菜单视口定位及浅深模式配色。详见 [MD3 复查验收](../../tests/reports/md3-review-20261210.md)。

## 实现参考与维护

- 当前实现的密度、形状、字段状态和动效数值以 [`material-expressive.css`](../../web/src/styles/material-expressive.css)、[`material-settings.css`](../../web/src/styles/material-settings.css) 和 [`material-motion.css`](../../web/src/styles/material-motion.css) 为准。核验用实际控件、触控目标和内容空间。替换组件或模式时，同次删除被替代实现及内部兼容分支，保留现有能力和仍受支持的外部契约。
- Material 配色文件由 `npm --workspace web run generate:material` 用锁定的 [Material Color Utilities](https://github.com/material-foundation/material-color-utilities) 生成。0.4.0 在本机 Node 26 的原生 ESM 路径解析中缺少扩展名，无法直接运行该生成器。默认主题和运行时自定义主题沿用同一角色语义。图标使用本地打包的 [Material Symbols](https://github.com/google/material-design-icons)，已有笔记插件图标契约照常工作。
- 共享加载只引入 [m3e-elements](https://github.com/kyra-labs/m3exp-web) 的 Loading Indicator 及相关样式，避免全局 reset 和无关运行依赖。桌面无脚本启动页由 [`generate-startup-loader.mjs`](../../desktop/scripts/generate-startup-loader.mjs) 重现锁定组件的几何形变，依赖变更后重新生成。Android 启动采用原生 Material LoadingIndicator，依赖 AndroidX。桌面加载失败和 Android 启动页分别验收。字体、图标和加载代码运行时不依赖 CDN。
- `npm run preview:material` 启动已构建的 Mac arm64 实包，使用临时 profile、示例 Vault 和模拟钥匙串。浏览器确认窄屏、浅深色及减少动态效果，最终 Mac 实包确认网页浏览、脚本导入和自动更新。复用到其他项目时重新核对产品范围、密度和宿主行为。
