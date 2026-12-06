# 文本、导出、拖放与同步反馈 — 2026-12-06

## 文本文件

前后端白名单原仅md/txt/json等，py/HTML及未知扩展名无法创建文档会话。PRD1.117共享分类让普通源码进入现有DocumentSession，CodeMirror language-data按完整文件名加载语法；独立字面编辑器保留保存、撤销、Vim和冲突审阅，不进入Markdown粘贴/格式化/执行。HTML/SVG保留源码/隔离阅读预览切换，链接悬停读取字面源码。含NUL或非无损UTF-8拒绝编辑，避免写坏二进制。

Mac固定签名0.2.10最终包隔离profile/Vault：Python/TXT/未知扩展名BOM与CRLF/HTML的实际键盘编辑、保存、撤销通过；Python/HTML产生语法高亮，HTML按钮在隔离预览可交互，再切源码通过。最初测试右/左悬浮侧栏遮挡菜单/HTML按钮，按实际可操作路径收起侧栏后通过，不将自动化遮挡当产品缺陷。

## 文件树拖放

旧0.2.9正式包实际鼠标复现两个问题：折叠目录悬停不展开，展开目录后代左侧缩进空白将drop交给根目录。修复集中在FileTree容器：实际命中行/包含的tree-item解析目标目录、统一高亮、550ms悬停展开、32px边缘滚动，结束/失焦清理；子/父自移动、多选仍由现有renamePath处理。

最终Mac包实际鼠标悬停展开并移入、展开目录缩进落点移入及高亮清理通过。悬浮侧栏过渡期间鼠标取坐标曾导致一次夹具失败，等待实际动画结束并在目标上二次微移后通过（原生dragover模拟需真实移动）。

## 同步显示

NativeSyncButton/StatusBar共用SyncActivity，固定16px图标槽、同一LoadingIndicator。空闲原生刷新/Git分支标识，忙碌均用既有无可见配字几何形变。实际最终包两处图标16px/同时出现两份同组件动画通过，原状态与操作各自保留。

## 网页交互图导出

原脚本属于独立tampermonkey-scripts与ai-chat-enhancer仓库。用户指定Chrome真实无机化学对话：SVG的Alt复制成功，返回完整36656字符程序/573常量；“结合选择性的数量级”和“氧缺陷与平均Cu氧化态”仅slider/数值无SVG，没有复制入口，已现场确认。实际本地交互图8.html的完整程序保留，但box size=10px与background=#…未被便携运行时处理，导致图例圆点无面积/颜色。

CopyFix3.5.4-local新增无SVG控件卡片同一入口，按控件tag/序号定位原程序树；共享size/字面色与SVG原宽度，保留完整程序及当前值。29复制回归及离线控件/SVG/再导出/当前值浏览器通过。实际HTML只在/tmp/.agents/shale-text-files-20261206/actual-export临时副本替换portable运行时，离线五个10×10px正确颜色圆点恢复，0页面错误并视觉核对。未改用户笔记、原HTML或截图，不公开私有样本。

## 验证与交付状态

- 885全量单元全部通过；追加NUL/非UTF-8损坏保护后textFile5项通过（合计886）。Web/Server类型与生产构建通过。
- 19相关浏览器通过：HTML附件/portable百分比宽度、源保护、正文选择/Vim与同步审阅。
- Mac正式包7组专项通过；固定证书/identifier/certificate leaf及deep/strict通过。
- Windows正式包同7组专项全部通过；完整Interactive Session1前台WebViewer（含原生焦点/全屏、系统剪贴板、网页笔记拖放、URL/文件导入及自动更新）与生命周期通过。Mac完整后台WebViewer/生命周期通过；后台检查不代替实体焦点/全屏验收。
- Android生产release及lintVital通过，原WebObsidian Personal签名、code143/0.2.10、非debuggable通过。


## 真实对话新入口验收

Chrome正式AI Chat Enhancer0.4.2启用后，用户指定对话的“氧缺陷与平均Cu氧化态”出现控件复制入口；Alt点击得到171410字符HTML。通过文本编辑保存临时样本后，断网打开原导出文件，初始x=0.10、氧6.90，调x=0.25后氧6.75/Cu+2.167，0页面错误。不是用合成程序替代实页验收。当前只挂载最近卡片，其余旧回帖虚拟化不宣称全部逐一验收。

Mac Shale停机后通过现有UserscriptStore更新0.4.2，原ID、开关、自动更新、原匹配/授权和6项GM值保持。Chrome管理器回读0.4.2启用，旧0.4.0随后已不见；该变化期间有并行人工/浏览器操作，未验证旧条目GM迁移，不宣称已保持。并行0.5.0已包含本修复，未覆盖其独立交付记录。独立CopyFix3.5.4-local和整合v0.4.2均正式发布。

## 发布与设备回执

桌面v0.2.10/latest Release471381606七资产、Android android-v0.2.10预发布Release471381340一生产APK（133288753字节）已公开；两标签均指向运行源码12b461d716b28cadf3682e067883ff35bf1a013f。上传网络EOF/超时后只经现有OMEN代理端口的临时SSH转发重试，无持久代理配置修改。公开下载及更新源结果见旁目录public-verification.json。

| 设备 | 版本 | 保持与验收 |
| --- | --- | --- |
| Mac | 0.2.10 | 25份配置/工作区逐字节保持，标签/激活路径保持；固定证书/identifier/certificate leaf/deep strict及当前进程health通过；脚本原身份更新0.4.2 |
| OMEN | 0.2.10 | 安装exit0，53份配置/工作区/脚本逐字节保持，日用保持关闭；未恢复暂停的真实同步 |
| ROG | 0.2.10 | 安装exit0，2份配置逐字节保持，日用保持关闭 |
| 平板6 Pro | 0.2.10/code143 | current-user install成功，24份配置/工作区与首装时间2026-11-23 23:32:04保持；新进程6832存在，服务健康回读超时 |
| Redmi K70 | 仍0.2.9 | 当前无线ADB离线，本轮未更新；不宣称手机完成验收 |

手机/平板逐项触屏及平板服务健康仍待设备可用后验收。Windows临时源码/依赖/安装包和一次性计划任务、Mac旧版包及临时签名副本已清理；真实笔记与原HTML未修改。旧HTML内嵌旧播放器，不会随脚本自动修复；已提供临时修正版，重新复制得到新版完整离线HTML。
