# TeX 补全撤销与候选列表（2026-12-01）

## 原因与行为

自动片段在最后字符落地前处理键入。上游 CodeMirror 的 isolateHistory 不控制 Shale DocumentSession；临时字符缺少 input.type 标记，Vim origin 又优先于 snippetGroup，导致一次撤销移除触发词。修复临时键入事件与操作优先级，保留原有片段引擎与数据。

`dd → \dd → undo → dd → redo → \dd` 在普通输入和 Vim Insert 通过。恢复旧 Vim 优先级后同一用例返回空公式（回归证据在 Mac 临时目录 baseline-history.log），证明用例覆盖原故障。

候选列表使用现有 @codemirror/autocomplete。命令取当前 MathJax 配置；字符串片段沿原路径/上下文/作用域过滤，确认后复用原片段占位符。上下键选择、Enter/Tab 确认、鼠标点击、Esc 关闭和 Ctrl+Space 唤起。Vim Insert 中第一次 Esc 仅关列表。公式外、文本/化学 opaque 参数、只读/IME/Vim Normal/Visual 不弹列表。设置 › 公式与片段 › TeX 下拉补全可即时切换；关闭不影响原自动片段。

## 验证

- 856 项单元、Web 类型和运行时依赖循环检查通过。
- 32 项首轮相关浏览器（TeX 片段/括号、Markdown Tab、写作选项）通过。
- 44 项最终组合浏览器通过，包含真实 Vim 引擎、开关热加载、片段占位符、撤销重做、Markdown Tab 与公式括号回归。
- Mac 正式包、Windows/Android 发布与部署尚未完成，不从浏览器结果推断日用安装已更新。

## 边界

任意正则不能枚举为有限候选；原正则片段继续自动展开。列表不在展示时执行用户替换函数。实际物理 IME 和 Android 触控本轮尚未验收。
