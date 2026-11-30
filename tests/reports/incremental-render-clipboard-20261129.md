# 公式增量刷新与标题剪贴板（2026-11-29）

- 改前：math.test新增链接边界用例失败；浏览器链接取消后公式仍0个，首行标题真实鼠标拖选+Command+C得到不含#的文本。阅读模式该复制路径原本通过。
- 根因：增量数学缓存未把URL/LinkLabel/Markdown注释范围作为依赖；标题隐藏marker使可见首字符对应源码位置在#之后。
- 修复：沿语法范围比较失效，不强制刷新；仅渲染模式跨行完整标题起点补入marker，剪切按相同范围删除。

验证：core构建、43单元（math18+clipboard25）、Web类型通过；7新增浏览器和原clipboard4/source-syntax2共13项全部通过（11.7s）。
包含链接取消/注释拆分后立即渲染及Undo恢复排除；闭合括号输入、空对输入、实际Clipboard粘贴、保存重开；标题/强调/链接/代码补全；live/reading真实拖选复制；live剪切/Undo；部分标题精确复制、显式源码不扩张及H7跨行复制。

临时有限探针按14种上下文5882次单编辑，将增量结果与同文完整模型比较，无差异；该范围有限，不是所有编辑序列证明。
证据目录Mac：`/tmp/.agents/shale-editor-20261129/integration/new-feedback-before`及`new-feedback-verified`。前者保留真实失败trace，后者最终通过。

尚未进行本批正式包、物理输入法/触摸设备或实际Vault部署；统一整合继续。
