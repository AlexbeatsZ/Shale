# PRD1.85 学术引用核心（进行中）

2026-11-29 Mac核心第一批：npm run build:core，academicReferences.test.ts 8项，web/server typecheck通过。
包含实际H1/0-x、每类型计数、嵌入公式、稳定fig及自定义带连字符Callout、别名、TableCaption相邻/空行和重复ID失败关闭。
UI/交互、所有历史测试新规则迁移、跨文档改型/事务、MCP与dry-run工具仍待后批。未写生产Vault、未发版/安装设备。


B2：core构建与web/server类型通过。核心/剪贴板/引用100、catalog16、图引用6、组合回归1、格式化10项通过。
16 academic/content-reference浏览器全部通过；随后offscreen API＋英文图注/表内图片3项通过。
实际按键输入全库/指定文件/~/Enter插入；读取Proof 2-1、Fig./Table 2-1与别名；选一个单词建range不扩大、保存/Undo/重开；格式化保留与复制重映射；共享API离屏建ID一次、复用、保存、拒绝过期model。
所有浏览器使用arm64 Chrome、隔离renderHarness/夹具、端口5184，无真实Vault或日用应用。
AnyBlock两指令分界未答，当前仅[|标题]是TableCaption；[one|two]保持原组合，不作为标题。
C自动改型事务与迁移工具尚未开始，旧浏览器/单元更广泛整合由最终统一验收补齐。
