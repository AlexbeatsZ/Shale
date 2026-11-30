# PRD1.85 学术引用源码专项

## C：稳定改型、逗号指令及离线迁移

2026-11-29，Mac arm64，main上的隔离测试；未接触真实Vault、未构建发布包、未安装设备。

- core构建、Web/Server类型与git diff --check通过。
- 71单元通过：Session 10、BlockEffects 6、referenceEdits 6、academicReferences 10、links 2、equations 9、Callout事务7、前端Block模型3、catalog/路由16、离线迁移2。
- 34个不同浏览器通过。最后两批为16和20项（公式嵌入2项重叠），并非36个不同用例。
  包含9引用/范围/搜索/具体类型、4真实改型、13嵌入编辑、5异步补全预览、1带标题exTable、
  1表格公式引用刷新和1公式引用悬停。
- 改型用真实输入proof→tip与proof→custom-proof，光标在标记内不查询引用来源，离开标记或
  显式保存只触发一次；source ID/跨文档别名与嵌入同时变化。真实Command+Z/Shift+Command+Z
  验证反向与重做；含连字符类型不会在Undo后不断扩大ID名称。
- 单元实际构造dirty引用文档、磁盘冲突、同文件及跨文件目标碰撞、参考来源部分读取失败、
  保存失败；保留用户未保存文字，拒绝覆盖，先备份所有草稿，释放成功租约/锁。Session批量通知
  发生在所有内存模型完成之后。Markdown编码URL、代码/注释排除与完整名称也验证。
- AnyBlock已有非表格多指令改为[one,two]；带标题[one,two|Measurements]及个人exTable真实执行，
  caption与独立图片属性/编号/父Session回写共存，不再被TableCaption语法吞掉。
- 旧类型#^拼写运行时拒绝；无ID公式仍可用[[~^eq/指定文件搜索并创建全局引用，五项异步
  预览失败/取消/缓存验证通过。与eq固定前缀同名的Callout按真实kind显示，不被误作公式。
- 离线工具在临时Vault实际执行dry-run→apply→restore，BOM/CRLF原样恢复；range路径引用、
  callout旧ID/全部语法引用和已知管道多指令被改写，代码样本和[|~]保留。后来编辑、歧义标题、
  未解析旧引用阻止应用，不做全局regex替换。真实库尚未生成或执行计划。

浏览器证据目录（Mac）：

- `/tmp/.agents/shale-editor-20261129/numbering-references/c-final-scope`（16通过）
- `/tmp/.agents/shale-editor-20261129/numbering-references/c-final-regression`（20通过）
- `/tmp/.agents/shale-editor-20261129/numbering-references/c-retype-final`（来源全局重复检查后，4真实改型用例重跑通过）

旧嵌入测试最初因期待“phys (1-1)”与原5控件断言失败，已按英文Eq.规则改预期，控件断言限定
嵌入自己的控制组以排除公式新复制按钮；对应测试重跑通过。初始化均成功，不把这些旧断言记成产品回归。

保存边界：同步内存批次和逐文件CAS写入，不是跨文件磁盘原子提交。写入前均保存草稿，单项失败
保留待重试；中断/重启的整组恢复、真实catalog/正式包/设备与全库迁移由总协调统一验收。
迁移命令与接口见docs/design/content-references.md。无待用户决定的产品规则。

## A/B 历史批次

2026-11-29 Mac核心第一批：npm run build:core，academicReferences.test.ts 8项，web/server typecheck通过。
包含实际H1/0-x、每类型计数、嵌入公式、稳定fig及自定义带连字符Callout、别名、TableCaption相邻/空行和重复ID失败关闭。
UI/交互、所有历史测试新规则迁移、跨文档改型/事务、MCP与dry-run工具仍待后批。未写生产Vault、未发版/安装设备。


B2：core构建与web/server类型通过。核心/剪贴板/引用100、catalog16、图引用6、组合回归1、格式化10项通过。
16 academic/content-reference浏览器全部通过；随后offscreen API＋英文图注/表内图片3项通过。
实际按键输入全库/指定文件/~/Enter插入；读取Proof 2-1、Fig./Table 2-1与别名；选一个单词建range不扩大、保存/Undo/重开；格式化保留与复制重映射；共享API离屏建ID一次、复用、保存、拒绝过期model。
所有浏览器使用arm64 Chrome、隔离renderHarness/夹具、端口5184，无真实Vault或日用应用。
AnyBlock两指令分界未答，当前仅[|标题]是TableCaption；[one|two]保持原组合，不作为标题。
C自动改型事务与迁移工具尚未开始，旧浏览器/单元更广泛整合由最终统一验收补齐。
