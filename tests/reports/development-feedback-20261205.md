# 开发笔记反馈修复 — 2026-12-05

来源：Shale实时缓冲`01项目/开发.md`（38行）及两张原截图；本轮追加要求为删除表后续写箭头、格式化使文末恰好一个空行。PRD1.116，桌面/Android0.2.9，Android code142。运行源码`cee9475fbc0f584bb063e26c982e343a27cc9ebd`；功能提交54e47aa、HTML布局补充8b1f310及cee9475，均已推送main。

## 用户反馈与最终行为

- 格式化可误改HTML程序及wiki/Markdown引用路径或属性：失败测试先验证，再统一保护HTML和引用范围；`.html`/`.htm`附件不进入Markdown格式化，即使被列入附加扩展名。本轮未直接改写用户HTML附件或开发笔记。
- 全宽HTML旁的ID原先会被flex挤成逐字竖排：ID占完整可读行。自定义HTML元素继承实际正文字号。显式`#height=300`表示300px滚动视口，未指定高度仍随内容测高。
- 图片与HTML四边四角均有连续命中区域；默认等比，Shift自由调整；尺寸与撤销沿用同一来源事务。相邻附件命中范围不互相覆盖。
- 表格右侧加列栏从表头实际顶部开始，到表底结束，不包含表题。删除“在表格后继续编辑”箭头，保留添加表内行的加号。原文件结尾规则默认开启，在所有其他格式化规则后执行；非空文档以恰好`\n\n`结束，即末尾一个空行。格式化后直接输入正文保持在表外。用户当前writing配置已启用此规则；显式关闭规则或忽略整篇格式化的设置仍受尊重。
- 行内公式没有按钮；独立行公式保留引用/源码工具，删除转换按钮。命令面板提供“切换光标所在公式的行内／独立行形式”，可在快捷键设置绑定。公式设置增加默认开启的“定界括号成对替换”：明确选中一个TeX定界括号并替换时同步另一端，可关闭；保留定界符家族、稳定eq身份和TeX物理行语义。

## 真实HTML样本与截图验收

只读复制用户`顺磁性（Paramagnetism）.html`到临时隔离库，最终签名正式包实际打开，未执行写回。

最初通用夹具通过，但真实样本的300px视口仍白屏。进一步查明旧portable player把声明`width="44%"`的SVG包装层及SVG的CSS宽度都设为100%，将相邻文字挤成单字列。宿主现在保留img投影的声明尺寸，并从已有SVG宽度恢复单SVG包装层的百分比宽度；不重写来源或重复运行程序。

最终实际截图已人工检查：图在左、正文在右，正文18px，300px高度有效，ID横向。235px宽时内容高度由约6363px降至1512.59375px；700px宽时1055.9375px。指标见[actual-html-metrics.json](development-feedback-20261205/actual-html-metrics.json)。原始截图含私人笔记，留在Mac `/tmp/.agents/shale-development-feedback-20261205/actual-html-final/html-layout.png`，不提交公开仓库。

## 网页输入的边界

只读核对OMEN安装的Obsidian1.15.0 app.js：同样使用webview，未找到专用IME重置，不能据此声称Obsidian不存在同类问题。Shale原代码在窗口先聚焦body、再聚焦输入框时丢掉补救意图；现将意图保留至首个可编辑focusin，等待有界两帧、保留选区，组合输入中不重置，并取消迟到回聚焦。

新增无CDP的原生测试：直接启动签名正式包，真实前台切换，CGEvent HID系统按键，原输入源/前台应用最终恢复。选择鼠须管后等待其就绪800ms，3/3轮均提交“你好”并收到composition。此前250ms过短曾产生`ni hao`/`ni好`，不能当作真实故障证据。相同测试在旧0.2.8也通过，因此只证明补齐的焦点路径及正常中文链路可用，**原先偶发无法输入与实体Fn切换仍未复现，不能认定彻底修复**。

## 验证

- 全量885单元（138文件）通过；Web/server/desktop类型和生产构建通过。
- 累计80项相关浏览器用例通过：首批78中一条旧测试与PRD1.105“下拉只列TeX命令”冲突，修正为Tab片段展开/占位符/平台撤销后通过；另新增2个SVG尺寸场景。最终源码15项相关专项重跑通过。
- Mac与Windows最终正式包各12组编辑器检查通过，包括图片/HTML共16方向拖动、比例/Shift自由、Undo精确源码、HTML高度/字体/状态、表外续写、公式命令、表格工具定位和30次撤销。检查记录见本报告同名目录。
- Mac完整后台WebViewer与生命周期回归通过；Windows Interactive Session1完整前台WebViewer与生命周期回归通过。Mac后台检查不冒充实体焦点/全屏验收；独立原生IME测试按上节记录。
- Mac固定证书`Local Development Code Signing`、identifier、`certificate leaf`、deep/strict签名通过。Android release/lintVital通过，沿用生产签名，非调试arm64 APK。

## 发布与已有设备

桌面`v0.2.9`正式/latest，Release470922391，七资产；Android `android-v0.2.9`预发布，Release470927082，一个133287977字节APK。两个tag均指向运行源码cee9475。所有资产uploaded，公开下载HEAD=200且长度一致；公开latest-mac.yml/latest.yml实际下载内容与最终构建逐字节相同。草稿阶段旧资产已移除，未公开旧构建。

| 设备 | 已安装版本 | 配置保持验证 | 启动/状态 |
| --- | --- | --- | --- |
| Mac | 0.2.9 | 18份逐字节保持；标签与激活文档保持 | 固定签名及当前进程healthz通过 |
| OMEN | 0.2.9（ProductVersion0.2.9.0） | 30份设置/工作区/脚本逐字节保持 | 安装exit0，保持原关闭状态 |
| ROG | 0.2.9（ProductVersion0.2.9.0） | 2份逐字节保持 | 安装exit0，保持未选库和原关闭状态 |
| Redmi K70 | 0.2.9/code142 | 15份配置/工作区逐字节保持，首装时间2026-11-23 23:30:54保持 | 当前进程与端点一致，healthz回读超时；未完成触屏验收 |
| 小米平板6 Pro | 0.2.9/code142 | 15份配置/工作区逐字节保持，首装时间2026-11-23 23:32:04保持 | 当前进程healthz=200；本轮未逐项触屏验收 |

Android一律`adb install -r --user current`，未改变应用身份。Windows初次回执误将四段ProductVersion与三段版本字符串比较，安装本身已成功；核对FileVersion后修正断言并重验，最终配置与关闭状态均保持。Android配置通过逐文件读回比较，未用tar目录遍历替代文件内容核验。

## 遗留与恢复入口

- 网页原偶发IME故障与实体Fn切换仍待实际失效现场；不能用本轮正常链路3次通过关闭该问题。
- K70服务健康回读超时；今后使用新的operations-endpoint及当前PID复核，不用安装前旧端点。本轮不解锁设备或修改电源/网络配置。
- 重复撤销白屏本轮仍未复现，不认定已修复。
- 发布/安装回执见[deployments.json](development-feedback-20261205/deployments.json)与[public-release-checks.json](development-feedback-20261205/public-release-checks.json)。临时证据根目录Mac `/tmp/.agents/shale-development-feedback-20261205`；临时源码/依赖、复制签名、旧包和回滚App在最终回读后清理。OMEN真实同步暂停及所有代理配置保持。
