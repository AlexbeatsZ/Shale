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

## 紧凑密度约定（2026-12-02）

用户明确要求最大化正文空间。Material 的颜色、状态与形状规则不等于必须放大所有桌面布局；本产品采用键鼠紧凑密度，触摸另设目标，不能把本节的产品尺寸称为 Google 强制要求。

后续澄清：文档的编辑、阅读、操作页面以用户现有规范为优先，明显改变排版、布局或交互前先讨论；主页、设置、菜单及对话框可以按 Material 重新组织，不能只换颜色和圆角。桌面外壳的紧凑约定继续生效。

| 区域 | 桌面基线 |
| --- | --- |
| 两侧图标栏 / 默认面板宽度 | 44 px / 左 280 px、右 300 px |
| 顶部标签 / 状态栏 | 32 px / 22 px |
| 工具按钮 / 普通字段与动作 | 28 px / 32 px |
| 文件树 / 设置导航项 | 28 px / 32 px |
| 设置标题栏 / 标题字阶 | 44 px / 20 px |

浮动侧栏只用边框分层，无阴影、透明背景或外围留白。正文不再为装饰圆角留 8 px 边距。Material 配对色彩、selected/hover/focus/disabled 状态继续覆盖所有公共控件；内容字体仍由用户设置。

深层界面范围包括所有内置设置页与展开项、原生与插件适配按钮/搜索/字段、快捷键录入、文件/目录选择、菜单与子菜单、版本历史、回收站、附件清理、标签批量操作、审阅、插件 Modal/SuggestModal/ConfirmationModal 与模板输入。批量选择的 checkbox 不能误画成设置开关。应用的删除确认、回退确认与重命名复用现有 Modal 体系，不再调用不可主题化的浏览器 confirm/prompt。系统文件选择器仍由宿主负责。

正式版在共享 `workspaceTabMenu` 上使用主题对话框，因此中央与侧栏遵循同一套文件动作。附件清理沿现有命令直接将未引用图片移入回收站，状态经现有通知反馈。笔记加载由 `MarkdownDocument` 提供，沿用连续文档的状态标记。

2026-12-04：操作提示（含插入图片和 body 挂载的插件 Notice）使用当前主题的
surface-container-high / on-surface 配对，暗色下保持深底浅字。此处不使用 inverse-surface，
其在暗色主题下会产生用户指出的浅色提示底。

共享 Modal 使用 dialog 语义、焦点循环与返回焦点；Escape 只关闭当前层，中文输入法组合中的 Escape/Enter 不触发取消/提交。取消破坏性动作不能发出写入请求。窄屏保证内部滚动、长路径换行与可达的底部动作；粗指针与移动布局保留 48 px 交互目标。

## 设置导航与控件

手机设置使用全屏分类列表，每项显示图标、名称、摘要和进入箭头；进入独立详情页后隐藏分类，顶部显示返回及当前页名称。返回键/Escape 先返回分类，再关闭设置；桌面保持导航与内容双栏。禁止把桌面分类挤成手机横向滚动按钮。

手机的单选偏好以“名称 + 当前值”整行呈现，点按打开单选对话框，保留原 select 的状态与持久化事件。开关与说明并排，较长文本/数字字段单独排列；快捷键录入与高级配置维持自己的业务语义。内层弹框取消不得关闭设置详情。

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

2026-12-05：通用加载容器48px、紧凑加载28px；底部同步加载单独为16px，适用于平板横竖屏、手机和桌面。通过组件的容器宽高与active-size三个token一起缩放，维持38/48的形状占比。自定义元素宿主为display:contents，不能只改宿主width/height；必须核对内部progressbar/SVG实际尺寸。该版本JS以parseFloat读取active-size，自定义属性不能传calc表达式，三种尺寸提供明确px值。同步前后底栏高度保持，现有错误与路径文字保留。

普通等待只显示动画，不添加“正在加载”“正在读取”“正在处理”等可见配字，也不在演示动图里加字幕。组件原有的非视觉标签不产生屏幕文字。错误原因、有实际数量/阶段的进度与完成结果继续按业务需要显示。

2026-12-03 核对 Google Android 官方 `LoadingIndicator` 的 default/contained 示例及 Material Components loading indicator 解剖：默认示例只有形变动画，容器版本增加容器；没有默认文字标签。

## 实现边界

复用本模块到其他项目时须重新审查本设计文档的范围、密度和宿主约束，不能直接照搬。

- 产品文案只表达用户的内容、动作与状态。设计体系、组件库、分支或实现名称不得作为主页、示例笔记、加载动画、设置说明的展示标签；开发与预览说明留在开发文档/启动终端，许可证仍依法保留。验收图片与动图同样遵守，不人为添加技术字幕。
- `material-tokens.css` 为生成文件，不能手改；公共控件与布局在 `material-expressive.css`。旧样式继续承担编辑器/阅读器的内容排版，M3 覆盖层通过语义角色映射已有 CSS 变量。
- 只导入社区库的 Loading Indicator 入口与对应 CSS，避免引入 React Aria/Motion 和整套组件全局 reset。
- 字体、图标和加载代码随包交付，运行不依赖 CDN。
- 窄屏、深浅色与减少动态效果需真实浏览器验证；桌面网页浏览/脚本导入与自动更新必须使用最终 Mac 包回归。
- 不把这一实验宣称为 Google 官方实现或完整合规认证。未逐一验收的次级对话框与插件自定义 UI 应明确记录。

## 预览与维护

- `npm run preview:material`：启动已构建的 Mac arm64 实包，使用临时 profile、示例 Vault 和模拟钥匙串；关闭后清理全部预览数据。
- `npm --workspace web run generate:material`：用锁定的 Google MCU 0.3.0 重建色板。0.4.0 在本机 Node 26 的原生 ESM 路径解析中缺少扩展名，不能直接运行此生成器；不能因此手调颜色。
- 新增字体与组件的第三方许可证随 `web/public/licenses/material-expressive.txt` 打包，图标来源与原许可证保留在 `web/src/assets/icons/material-symbols/`。
