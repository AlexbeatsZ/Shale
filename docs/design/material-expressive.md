# Material 3 Expressive 前端

## 范围与依据

2026-11-26 起在 `codex/material-3-expressive` 上独立预览。2026-12-03 用户批准合入正式版，桌面与 Android 使用同一套渲染器。沿用当前主线的文档、分屏、同步与原生宿主。

官方规范是依据，社区实现仅作为经过核对的组件移植来源。Material 规范允许产品选择主题颜色和适合内容的排版，不表示每个组件都必须使用花朵或持续运动。

| 项目 | 来源与采用方式 |
| --- | --- |
| 色彩角色 | Google Material Color Utilities `SchemeTonalSpot`，seed `#456B55`，标准对比度 0，自动生成深浅两套角色；`web/scripts/generate-material-theme.mjs` 可重现 |
| 排版 | Material 3 type scale；Roboto variable 本地打包，中文沿用本地 Noto Sans SC；文档阅读字体与字号保持用户设置 |
| 图标 | Google Material Symbols Rounded 的官方 SVG，应用 UI 使用本地路径；笔记内插件/Lucide 图标契约不变 |
| 形状 | 4/8/12/16/20/28/32px 与 full 形状；强调动作使用胶囊，surface 使用大圆角，列表选中使用 secondary container |
| 状态 | primary/on-primary、container/on-container 成对；hover 8%、focus/press 10% 状态层，明显的键盘焦点；禁用与普通态区分 |
| 加载 | `@kyralabs/m3e-elements` 的 Loading Indicator，源于 AndroidX/Compose 几何形变；使用真实忙碌状态，不在空闲主页循环播放；减少动态效果时固定形状 |
| 自适应 | 窄屏保留既有侧栏抽屉，48px 触控目标；侧栏内主页与中央主页提供相同动作；桌面保留所有分屏/标签拖动 |

参考来源：

- https://m3.material.io/styles/color/roles
- https://m3.material.io/styles/typography/type-scale-tokens
- https://m3.material.io/styles/shape/overview
- https://m3.material.io/styles/motion/overview
- https://m3.material.io/components/navigation-rail/overview
- https://m3.material.io/components/buttons/overview
- https://m3.material.io/components/loading-indicator/overview
- https://github.com/material-foundation/material-color-utilities
- https://github.com/google/material-design-icons
- https://github.com/kyra-labs/m3exp-web

## 界面组织

中央和侧栏 Homepage 使用同一组入口。新建笔记、打开文件、网页浏览器与关系图谱采用同样的底色、图标尺寸、圆角和高度。桌面中央排两列，侧栏及窄窗排一列；文字只保留操作名称和已有快捷键。中央最近打开使用实际文件记录。

顶部标签沿用原有 DOM 和拖动身份，仅改视觉密度与选中状态。两侧浮动面板沿用当前开关/抽屉语义，竖排按钮使用选中容器；桌面隐藏文字标签，保留 title/aria-label。文件树与文档正文保持各自滚动。

设置采用导航列表、圆角分组与 Material switch；搜索/命令面板使用 surface container high。原生系统标题栏仍服从桌面宿主，设置对话框使用一致的可聚焦关闭按钮。

## 界面排版（PRD 1.124）

按文字用途选择统一字阶。桌面、侧栏和手机使用相同字号、行高与字重，响应式布局通过容器、间距、换行和目标尺寸调整密度。每个变量包含字体、字重、字号和行高，交互控件及编辑器内嵌的界面区域显式使用各自角色。

| 用途 | 共享变量 | 字重 | 字号 / 行高 |
| --- | --- | --- | --- |
| 普通说明、文件列表、输入值 | `--ui-type-body` | 400 | 14 / 20 px |
| 按钮、设置分类和重点状态 | `--ui-type-label` | 500 | 14 / 20 px |
| 次要说明、快捷键、状态栏、数量 | `--ui-type-support` | 400 | 12 / 16 px |
| 设置分组、侧栏和列表段标题 | `--ui-type-section` | 500 | 16 / 24 px |
| 设置页面和应用对话框标题 | `--ui-type-title` | 400 | 22 / 28 px |

笔记内容及审阅候选正文使用用户阅读预设。公式、代码、PDF、演示文档和关系图谱节点沿用对应的内容排版。验收从正常应用入口测量实际使用的字号、行高和字重，覆盖主页、设置、侧栏、菜单、对话框、状态栏和审阅，验证正文字号变化时审阅控件的角色值保持一致。

## 紧凑密度约定（2026-12-02）

用户明确要求最大化正文空间。Material 的颜色、状态与形状规则不等于必须放大所有桌面布局；本产品采用键鼠紧凑密度，触摸另设目标，不能把本节的产品尺寸称为 Google 强制要求。

后续澄清：文档的编辑、阅读、操作页面以用户现有规范为优先，明显改变排版、布局或交互前先讨论；主页、设置、菜单及对话框可以按 Material 重新组织，不能只换颜色和圆角。桌面外壳的紧凑约定继续生效。

| 区域 | 桌面基线 |
| --- | --- |
| 两侧图标栏 / 默认面板宽度 | 44 px / 左 280 px、右 300 px |
| 顶部标签 / 状态栏 | 32 px / 22 px |
| 工具按钮 / 普通字段与动作 | 28 px / 32 px |
| 文件树 / 设置导航项 | 28 px / 32 px |
| 设置标题栏 / 页标题字阶 | 44 px / 22 px（400 / 28px） |

浮动侧栏只用边框分层，无阴影、透明背景或外围留白。正文不再为装饰圆角留 8 px 边距。Material 配对色彩、selected/hover/focus/disabled 状态继续覆盖所有公共控件；内容字体仍由用户设置。

深层界面范围包括所有内置设置页与展开项、原生与插件适配按钮/搜索/字段、快捷键录入、文件/目录选择、菜单与子菜单、版本历史、回收站、附件清理、标签批量操作、审阅、插件 Modal/SuggestModal/ConfirmationModal 与模板输入。批量选择的 checkbox 不能误画成设置开关。应用的删除确认、回退确认与重命名复用现有 Modal 体系，不再调用不可主题化的浏览器 confirm/prompt。系统文件选择器仍由宿主负责。

正式版在共享 `workspaceTabMenu` 上使用主题对话框，因此中央与侧栏遵循同一套文件动作。附件清理沿现有命令直接将未引用图片移入回收站，状态经现有通知反馈。笔记加载由 `MarkdownDocument` 提供，沿用连续文档的状态标记。

2026-12-07 用户澄清此前将标准反色误认为缺陷，明确改为 `inverse-surface` /
`inverse-on-surface`：暗色主题下浅底深字，浅色主题下深底浅字。操作提示包含应用
Snackbar、插入图片提示和 body 挂载的插件 Notice；动作与忙碌动画使用 `inverse-primary`。
该决定替代 2026-12-04 的深底浅字约定。

共享 Modal 使用 dialog 语义、焦点循环与返回焦点；Escape 只关闭当前层，中文输入法组合中的 Escape/Enter 不触发取消/提交。取消破坏性动作不能发出写入请求。窄屏保证内部滚动、长路径换行与可达的底部动作；粗指针与移动布局保留 48 px 交互目标。

## 设置导航与控件

手机设置使用全屏分类列表，每项显示图标、名称、摘要和进入箭头；进入独立详情页后隐藏分类，顶部显示返回及当前页名称。返回键/Escape 先返回分类，再关闭设置；桌面保持导航与内容双栏。禁止把桌面分类挤成手机横向滚动按钮。

手机的单选偏好以“名称 + 当前值”整行呈现，点按打开单选对话框，保留原 select 的状态与持久化事件。开关与说明并排，较长文本/数字字段单独排列；快捷键录入与高级配置维持自己的业务语义。内层弹框取消不得关闭设置详情。

## 公共控件与运动（PRD 1.121）

- 普通对话框统一 28px 容器与底部文字按钮；错误/破坏性动作沿用 error 角色。
  文本和数字字段采用透明底、4px 圆角的 Outlined 形式，聚焦时用内侧 2px primary
  描边，不改变字段尺寸。搜索栏单独使用 full 形状和 surface-container-high。
- 图标栏选中背景使用 full 形状。hover/press 为 8%/10% 状态层，普通键盘控件焦点为
  3px secondary；文本字段保留自己的聚焦描边。形状只使用上述刻度，保留文档标签原形态。
- 设置与关系图谱开关共用颜色、描边和把手规则。桌面保留 36×22px 紧凑轨道，
  把手为 12/16px（关闭/开启），按压为 18px；触摸轨道为 52×32px，按压把手为 28px。
- `material-motion.css` 集中定义 standard/emphasized 曲线和 50–500ms 时长。
  开关位移使用已锁定 m3e-tokens 1.8.0 的 fast spatial spring（damping .6、stiffness
  800、420ms），支持 `linear()` 的宿主采用采样弹簧曲线，旧 WebView 用 cubic-bezier
  回退；透明度和色彩不使用会过冲的空间弹簧。
- 弹窗使用缩放/位移加淡入，菜单从锚点边缘展开，提示条缩放加淡入，退出均短淡出。
  Modal 的业务关闭、返回焦点和监听清理立即执行；React 弹层与插件 Modal 保留 inert
  快照完成退出。快照移除 id/name、禁用交互并将音视频/网页等活动宿主替换为空框，快速重开清理同实例
  快照，不能因退出动画再执行确认。插件 `onClose` 清空内容不会抹去退出画面。
- 侧栏进入 400ms emphasized-decelerate、退出 200ms emphasized-accelerate。
  手机 scrim 使用与对话框一致的 32% scrim 角色，由 `.app.mobile::after` 持续绘制并淡出；
  透明的点击层关闭后移除，不能把遮罩画在该层而截断退出。浮动侧栏无阴影。
- 手机设置分类与详情用方向明确的共享 X 轴转场，回收站和版本历史用全屏上下转场。
  中央标签内容仅对新显示的页做透明度淡入，不重新挂载、缩放或改变测量几何；首次恢复、
  拖放落点及网页 guest 跳过此效果，避免打断拖放与网页渐进绘制。
- 减少动态效果时停止持续形变并立即完成退出，不延长关闭和业务动作。浏览器回归必须
  覆盖退出期间不能重复操作、快速重开、含子菜单的视口定位和实际深浅色配对；未跑实包
  不能宣称原生访客或其他平台验收通过。

## 动态配色

2026-12-03 用户指出正文灰底和 Callout 配色不能被公共主题替换。现有映射将页面和 Callout
都映射成 surface，导致第一层灰阶消失。页面色、主题色和 Callout 语义色的职责及八种算法对照见
`docs/design/page-colors.md`。用户已选择RGB深色每层+7、浅色每层−5；正文恢复原版中性角色，
公共主题继续沿用MCU配对角色，主页保持官方surface。八种研究方案不写入日用配置。

`ui.themeColorSource` 为 default/custom/system，`ui.themeSeed` 为有效六位 HEX；由现有设置服务保存，不复制配置。默认配色沿用生成文件，自定义和系统主题由同一 Google MCU 0.3.0 动态生成全部深浅角色。

- 自定义：颜色选择器、六个种子预设、从本地图片提取。图片经 MCU 量化评分，只保存种子色，不上传或保存原图。
- Android 12+：通过受原点限制的现有 MessagePort 读取系统 accent1/2/3、neutral1/2 的公开 tone 资源；保留系统各已知 tone，MCU 补全中间 surface tone。无需读壁纸权限；不假设所有 OEM 都提供完整色板。
- Mac/Windows：受主应用 frame 限制的 IPC 读取系统强调色，再作为种子生成 Material 主题，不能称为复制了 Android 壁纸色板。其他桌面/普通浏览器无可用源时明确显示状态并使用已保存备用色。
- 恢复前台及用户点击刷新时重新读取系统；配色读取失败不阻止工作区启动。

## 加载

用户明确指定持续旋转、在不规则几何之间形变的 Expressive Loading Indicator。编辑器、同步、设置读取、版本历史、回收站、用户脚本、自动化、批量标签和附件处理共用现有 `LoadingIndicator`，不新增另一套转圈实现；只在实际异步状态期间挂载，减少动态效果时停止形变。

`LoadingIndicator` 与非 React 的 `createLoadingElement` 共用 `material-loading.css`。
通用/紧凑/行内容器分别为 48/28/16px，active-size 为 38/22.1667/12.6667px，
维持 38/48 的形状占比。16px 行内尺寸用于底部同步、保存、文档内公式/图表、查询块、
链接预览、脚注与工具栏，不扩大正文行高。自定义元素宿主为 display:contents，不能
只改宿主 width/height；须核对内部 progressbar/SVG 的实际尺寸。库以 parseFloat
读取 active-size，三种尺寸均传明确 px 值，不能传 calc()。同步前后底栏高度保持。

普通加载延迟 150ms 才淡入，快速完成的等待不闪现动画。笔记、文本、PDF 与分页内容
替换加载占位后只做一次透明度淡入，结束即清除样式；隐藏页重显不重复，不重新布局、
重建编辑器或改变光标。网页 guest 继续渐进绘制，不在加载末尾再次淡入。
所有既有 role、aria 标签和异步/章节占位标记保留；检查图表是否已渲染时排除加载动画
自己的 SVG，不能将动画误认为图表。

桌面无脚本启动页由 `desktop/scripts/generate-startup-loader.mjs` 从锁定的 m3e
七形状及弹簧时序生成 `desktop/src/startupLoader.ts`，用 CSS polygon/rotate
复现同一序列。升级 m3e 依赖后必须重新生成和检查；不能手改生成文件。Android 启动页
使用 Material 1.13.0 原生 LoadingIndicator，因此启用 AndroidX。两者均保留真实失败
信息，普通启动只展示动画。渲染器测试不能替代启动页或 Android 实机验收。

普通等待只显示动画，不添加“正在加载”“正在读取”“正在处理”等可见配字，也不在演示动图里加字幕。组件原有的非视觉标签不产生屏幕文字。错误原因、有实际数量/阶段的进度与完成结果继续按业务需要显示。

2026-12-03 核对 Google Android 官方 `LoadingIndicator` 的 default/contained 示例及 Material Components loading indicator 解剖：默认示例只有形变动画，容器版本增加容器；没有默认文字标签。

## 实现边界

复用本模块到其他项目时须重新审查本设计文档的范围、密度和宿主约束，不能直接照搬。

- 产品文案只表达用户的内容、动作与状态。设计体系、组件库、分支或实现名称不得作为主页、示例笔记、加载动画、设置说明的展示标签；开发与预览说明留在开发文档/启动终端，许可证仍依法保留。验收图片与动图同样遵守，不人为添加技术字幕。
- `material-tokens.css` 为生成文件，不能手改；公共控件与布局在 `material-expressive.css`。编辑器与阅读器维护正文排版，界面控件通过语义角色取色。新组件或模式接管时，同次删除被替代实现、内部兼容分支和回退开关，继续提供现行产品功能及外部契约。
- 磁盘、原生同步和 MCP 正文审阅共用工具条外壳。内嵌工具条使用应用字体和实际界面底色配对，普通错误文字对比度至少 4.5:1。操作贴近相应状态。没有推荐答案的冲突双方、逐块或批量接受与拒绝、笔记操作接受与拒绝，使用相同描边与尺寸并排展示，不给单侧添加勾选图标。完成审阅或重试提交保留实心主按钮；返回、关闭与源码切换使用文字按钮。候选内容继续使用阅读字体和正文排版，主编辑器的移动键盘留白不传递至候选内容。
- 只导入社区库的 Loading Indicator 入口与对应 CSS，避免引入 React Aria/Motion 和整套组件全局 reset。
- 字体、图标和加载代码随包交付，运行不依赖 CDN。
- 窄屏、深浅色与减少动态效果需真实浏览器验证；桌面网页浏览/脚本导入与自动更新必须使用最终 Mac 包回归。
- 不把这一实验宣称为 Google 官方实现或完整合规认证。未逐一验收的次级对话框与插件自定义 UI 应明确记录。

## 预览与维护

- `npm run preview:material`：启动已构建的 Mac arm64 实包，使用临时 profile、示例 Vault 和模拟钥匙串；关闭后清理全部预览数据。
- `npm --workspace web run generate:material`：用锁定的 Google MCU 0.3.0 重建色板。0.4.0 在本机 Node 26 的原生 ESM 路径解析中缺少扩展名，不能直接运行此生成器；不能因此手调颜色。
- 新增字体与组件的第三方许可证随 `web/public/licenses/material-expressive.txt` 打包，图标来源与原许可证保留在 `web/src/assets/icons/material-symbols/`。
