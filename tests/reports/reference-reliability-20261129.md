# 引用可靠性专项（2026-11-29，Mac）

旧实现在新增回归中失败：内层目标返回 callout-outer；重复内层 ID 也退回父块；浏览器 [[^mc 无候选。
修复先选结构所有者再复用其 ID，明确种类仍可取父块；detail 纳入前端搜索。

执行：npm run build:core；npx vitest run packages/markdown-core/src/contentTargets.test.ts web/src/lib/contentReferences.test.ts --testTimeout=30000（40通过）；npm --workspace web run typecheck；content-references.spec.ts（11通过，arm64 Chrome/端口5184）。

浏览器覆盖全库/文件范围/嵌入的公式正文关键词、Enter插入稳定ID、内层公式/子Callout复制并复用、保存及reset重开原字节。无生产Vault、正式包或设备验收。PRD1.85计数与新ID语义尚未实现。
