# 编辑器六方向统一整合（进行中，2026-11-29）

源码基线：六方向至435fea5、boxed6b50f9a、总协调增量/剪贴板8f248b9及本批跟进。
最近已安装/发布仍0.1.113，本文源码测试不代表正式包或设备交付。

- core构建、Web/Server/Desktop类型通过。
- 全量129文件813单元通过（31.04s）；首次2个旧规则断言按具体note-ID及拒绝旧typed #^入口修正。
- 六方向相关150浏览器首次142通过/8失败；6处为旧ID/编号断言、1处为root误把PPT默认当PDF（已改回PPT初始无dark），1处为真实行内复制按钮覆盖字形。
- 修正后54相关用例全部通过（1.0m）；包含1个新操作覆盖。不同用例合计151个通过，不重复累加重跑。
- 行内按钮不遮挡字形，实际点击仍进入源码；原滚动坐标/字体/源码往返及复制操作通过。
- 原生图片夹具读当前.shale/blocks、.shale/embeds.css、真实固态笔记/附件路径；动态定位Bravais表、复用正式图片参数；英文caption/ID名称规则/Mac主键已更新。
- 新tests/desktop-editor-reliability.mjs准备自然FS→WS配置热更新、实际catalog引用、boxed建ID/保存/剪贴板、脚注、精确range及重启。两原生脚本node --check通过，实际正式包尚待跑。

真实库仅只读dry-run：STEM235篇，29文件324Callout ID，8处标题/中间锚点规范归位，issues=0。
计划：`/tmp/.agents/shale-editor-20261129/integration/vault-dry-run-final/plan.json`；真实apply尚未执行。
唯一所有者检查/新目标解析检查、BOM/CRLF与apply→restore/后来编辑拒绝均在隔离库验证。

本机临时证据：integration/unit-final.log、browser-all.log与browser-followup.log及对应results。
后续：签名正式包及原生WebViewer/编辑器/用户脚本，停写后真实等价迁移，Release与已有设备原位更新。
