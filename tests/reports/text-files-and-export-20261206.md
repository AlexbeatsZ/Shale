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
- 完整WebViewer与生命周期、Windows包、公开Release与设备更新结果将在完成后追加。
