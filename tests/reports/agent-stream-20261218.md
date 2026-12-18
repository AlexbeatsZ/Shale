# 学习对话 0.2.38 · Mac arm64

## 流式排版

在签名包的隔离库里，让模拟服务分段发送内容。收到第一段后停住，核对加粗和表格。再发送行内和独立公式，保持连接不结束。原阅读器仍然挂载，两处 MathJax 和原表格同时可见，磁盘中只有问题。停止后草稿恢复，重启读回未完成片段。下图为停止按钮仍显示时的实际界面。

![分屏中的流式回答](agent-stream-20261218.png)

## 回归

- 169 个文件 1123 项单元通过。三端类型、生产构建、固定标识 io.github.alexbeatsz.shale、certificate leaf 和签名 deep strict 通过。未公证。
- tests/desktop-agent-page.mjs 覆盖流式分段、滚动、停止、重试、图片、工具纠错和折叠、记忆提取与整合、项目内新对话检索、模板与最近请求。首次测试选择器同时命中表格内嵌编辑器，限定外层后通过。
- tests/desktop-agent-switch.mjs 通过相对路径、同目录重名、默认强度和草稿保留。合成 codex-plus 测试通过重载再发送、图片回放、详略和逐条 Markdown 参数。早期断言未接受 YAML 引号，已修正。没有使用真实订阅推理。
- 本机 Chrome 通过 agent-model-picker.spec.ts 的浅深色、滑杆和键盘选择。桌面 WebViewer 后台通过，生命周期首次第 124 行切页超时，同包复跑通过。实体键盘和全屏未测。未发布 Windows 或 Android。
