# boxed 变量表专项（2026-11-29）

源码与专项完成，尚未正式打包/发布/更新设备。本报告不代表物理Android触控或原生输入法验收。

- 13 boxed筛选 + 9既有公式单元通过；前序方向已完成core构建。
- 总协调接手后Web typecheck通过；11个浏览器用例全部通过（14.1s）。
- 命令：`RENDER_TEST_BROWSER=/tmp/.agents/shale-editor-20261129/images/chrome-arm64 RENDER_TEST_SKIP_CORE_BUILD=1 RENDER_TEST_PORT=5184 RENDER_TEST_OUTPUT_DIR=/tmp/.agents/shale-editor-20261129/boxed-variables/root-verified npx playwright test --project=render tests/browser/boxed-equations.spec.ts`。

已验证：全文仅收真实boxed展示公式（注释/转义/verb/代码/行内排除），实际H1编号，普通长文跳转
至真实正文视口，引用按钮真实剪贴板/一次建ID/保存/未保存正文保留，冲突锁定可见，保存失败保留
草稿和旧剪贴板，连续分组全部10章含未挂载来源并排除其他分组/PDF，分组切换迟到读取隔离，
来源缺失错误可见，配置/宏刷新，窄屏CDP触控三按钮可用。新增稳定身份回归检查两条相同TeX
在前置正文编辑和建ID后SVG节点不重挂载、第一条改TeX后第二条仍保留自身预览和提示。

使用正常公式缓存与源码定义上下文。行身份跟随Session精确补丁，未增加全文差异扫描或全库索引。

截图（Mac临时证据）在上方输出目录results中：boxed-panel.png、boxed-touch.png、
boxed-continuous-target.png；已目视检查普通及窄触控图，筛选夹具中的无效TeX只用于验证排除规则。

后续统一整合：正式包工作区/侧栏状态恢复、原生WebViewer与用户脚本、各设备更新。
