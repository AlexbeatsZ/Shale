# 图内文字与公式 · 0.2.41 Mac arm64

## 验收

用光化学回答中的基态、激发态和光子标签制作隔离样例。在正式签名包的学习对话中逐段返回图形，检查闭合前的源码、闭合后的 Mermaid 节点和连线、独立 SVG、切换主题、停止后重启恢复。另用弹簧示例测试 HTML 内嵌 SVG、滑杆、图形保存和源码。没有向真实模型发送问题。

![流式回答与右侧笔记](diagram-math-dark-20261218.png)

Chrome 对同一嵌套分式同时检查节点和连线，核对边框、实际高度和宽度。正文尺寸由 18 改为 22，核对独立 SVG、Mermaid；更新宏后四种投影都出现分式结构，动态改变 SVG 标签后只保留新输出。HTML code 中的美元表达式与 Python 代码保持原样。下图里的两层分式仅用于测试高度。

![嵌套分式、独立 SVG、HTML 和代码](diagram-math-fractions-20261218.png)

- 1132 项单元、三端类型、生产构建通过。Chrome 最终 19 项图形、缓存、隔离、延迟切换和缩放专项通过。HTML 测试夹具改用与服务器一致的回调替换，避免美元符号改变注入内容。
- 扩大回归时有六项失败，在 0.2.40 同样失败。async-media-transition 两项窄嵌入读取空元素，theme-render 四项涉及界面前景色、图注、打印图注及图片缩放。旧版隔离目录另有 Vite 字体路径限制。未修改这些无关断言。
- 桌面 agent-page、javascript-widgets、webviewer 与 webviewer-lifecycle 通过。固定证书、标识、deep strict 均通过，未公证。Mac 安装后 healthz 200，desktop-config、settings 和 uistate 文件与正常退出时相同。只替换 STEM 的 System.md 绘图段，保留此前的正文规则和历史回答。
- 只验收 Mac arm64。Mermaid 饼图等未调用公式接口的图型、SVG 路径文字与多段独立定位的 tspan 无完整混排保证。外部打开保存的原始文件不包含 Shale 运行时。
