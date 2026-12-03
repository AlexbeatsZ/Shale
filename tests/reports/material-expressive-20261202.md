# Material 3 Expressive 紧凑工作区与设置重构

日期：2026-12-02。分支：`codex/material-3-expressive`。预览版本：`0.2.0-expressive.2`。

## 用户约定与改动

文档编辑、阅读与操作页面的明显变化先讨论，继续遵循既有行为和排版规范；主页、设置、菜单及对话框允许按 Material 重新组织。桌面图标栏/标签栏/状态栏恢复44/32/22px，左右默认面板280/300px，无侧栏阴影和装饰边距。

手机设置不再使用横向分类条，改为全屏分类列表→独立详情→单选弹窗；返回/Escape逐层退回。单选行展示当前值，开关与说明并排，输入字段按内容分行；桌面保留紧凑双栏。遍历18个内置设置页及展开项，同时统一插件适配控件、文件导入、快捷键录入、文件夹选择、历史版本、回收站、标签预览、附件扫描和操作审阅。

删除/还原/重命名复用既有Modal，并补充对话框语义、焦点循环、返回焦点和IME保护。实际回归覆盖批量删除与回收站取消后不发DELETE，历史还原取消保留父窗口。

主题来源支持默认/自定义/系统：自选种子、预设颜色、从本地图片量化取色；Google MCU生成完整深浅角色。Android12+读取系统公开accent/neutral色板，保留其已知tone；Mac/Windows读取系统强调色。能力缺失/失败明确回退到已存备用色；恢复前台或手动刷新重读。图片不上传，不持久保存原图。

编辑器和同步原有几何加载保留；设置读取、历史/回收站、脚本、自动化、标签、附件处理共用Expressive旋转形变组件，仅在真实异步状态挂载。录屏GIF由实际浏览器组件48帧生成，非手绘模拟。

逐页打开设置发现三个YAML规则以相同类名缓存，导致重复去重选项及格式/排序选项缺失；改为以构造器身份缓存，确保68个规则alias唯一。开发StrictMode卸载后已失效的功能设置请求也不再误报错误。

## 验证

| 层级 | 结果 |
| --- | --- |
| 浏览器 | 30项通过：18设置页×4窗口宽度×2主题、展开项、单选持久化、手机返回、主题取色与重开、内部形变加载、按钮家族、标签/历史/回收站/附件/审阅、分组标签与Vim/快捷键/粘贴 |
| 单元 | 16项通过：完整68规则身份、格式化、配色角色/对比度/Android实际tone保留、设置来源与种子校验/保存 |
| 类型 | Web、Server、Desktop TypeScript均通过 |
| 生产构建 | 共享core/Web/Server与Mac宿主打包通过 |
| Android | 全部Java宿主源码以现有Android35 SDK编译通过，使用临时BuildConfig；没有构建/签发/安装APK |
| Mac签名 | 固定`Local Development Code Signing`、identifier `io.github.alexbeatsz.shale`、designated requirement包含`certificate leaf`；deep/strict通过 |
| Mac实包主题 | 真实系统强调色IPC、生产CSP下动态CSS、种子主题、手机设置导航、隐藏无焦点及正常退出通过 |
| Mac完整WebViewer | 主页、中央/侧栏网页、拖放替换、隔离、导航、脚本文件/URL导入、自动更新、权限审阅、布局恢复与正常退出通过 |

浏览器使用现有Chrome的arm64入口。原生测试使用一次性Vault/profile和mock-keychain，不触碰日用资料。完整WebViewer本轮为Mac后台路径，物理焦点/全屏/输入法不算通过。

## 预览

- 手机分类：[浅色](material-expressive-20261202/phone-settings-home.png)、[深色](material-expressive-20261202/phone-settings-home-dark.png)
- 手机详情：[外观](material-expressive-20261202/phone-appearance.png)、[原生包界面设置](material-expressive-20261202/native-phone-interface.png)、[单选弹窗](material-expressive-20261202/phone-theme-choice.png)
- 桌面：[主页](material-expressive-20261202/home-light-1440.png)、[文档紧凑外壳](material-expressive-20261202/editor-light-desktop.png)、[自定义紫色](material-expressive-20261202/custom-purple-desktop.png)
- 内层：[格式化](material-expressive-20261202/settings-light-formatting.png)、[快捷键录入](material-expressive-20261202/hotkey-recorder-dark.png)、[标签源码预览](material-expressive-20261202/tags-light.png)、[历史](material-expressive-20261202/history-light.png)、[附件扫描](material-expressive-20261202/cleanup-light.png)、[审阅](material-expressive-20261202/review-light.png)
- 动画：[实际几何形变加载GIF](material-expressive-20261202/geometric-loading.gif)

运行`npm run preview:material`打开签名Mac实包，临时示例库/profile在退出后清理。日用安装不切换。

## 实测边界

Android系统资源读取已实现并编译，Pixel/OEM真机动态配色与物理触控尚未实测；Windows强调色代码通过类型检查，未构建Windows包。普通浏览器无系统强调色API时明确回退。第三方插件自定义DOM和用户CSS仍可能自行覆盖样式，不能声称全部外部插件完成Material重构。

## 发布与启动

源码`e7cbc7a8959e77f33e699780cae0d66cc6ea77a6`已推送当前实验分支。
`v0.2.0-expressive.2`独立预发布完成：发行ID467299619，唯一资产
`Shale-0.2.0-expressive.2-mac-arm64.zip`，165873410字节，API确认
state=uploaded、draft=false、prerelease=true；不标记latest。发布后正式latest仍为v0.1.127。

本机最终签名包在补验备用色编辑仍保持system来源后重新构建，Mac主题专项和完整后台WebViewer再次通过；ZIP由此最终包生成。
`npm run preview:material`已打开0.2.0-expressive.2，临时库/profile健康检查返回200/ok。
预览窗口供用户继续审阅，退出后由入口脚本清理临时数据。
