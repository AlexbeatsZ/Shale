# 可编辑 Callout 类型、颜色与图标

## 目标与状态

PRD 1.85：类型定义独立于编译源码，在当前 Vault 的 `.shale/callouts.jsonc` 中编辑，保存后
自动应用。有自定义标题仍显示独立类型标签；不根据标题推断分类，不批量新增学术类型或改真实笔记。
2026-11-29 用户已批准“Proof 1-1 标题”，实际编号与类型配置已交付。五设备已更新至0.1.116；Mac实际Vault首次生成类型定义文件，未写颜色/图标覆盖。最终验收见 editor-integration-20261129 报告，Android完整运行另列。

## 文件与入口

设置 → 外观 → Callout 类型提供配置路径、外部打开、复制路径、重新加载及首次创建按钮。
读取/打开设置不创建文件；用户点击“创建配置文件”才生成含已有类型标签的 JSONC（不写颜色/图标，
避免覆盖实际主题）。已有文件永不因点击创建被覆盖，修改只在外部编辑器进行。

```jsonc
{
  "types": {
    "proof": {
      "label": "Proof",
      "color": "34, 197, 94",
      "icon": "lucide-check-circle"
    },
    "my-result": { "label": "Result" }
  }
}
```

类型键就是 `[!proof]` 的原始语义类型；读取时不区分大小写，不能有空白、方括号或竖线，大小写重复
键报错。label/color/icon 均可省略；标签缺省为类型名将连字符变空格并首字母大写。键与 label 分离，
编辑 label 不改变文档类型、ID 或引用。新键无需改源码/重新编译，服务端不把内置外观表当类型白名单。
未知字段、重复键、无效结构和空字符串给出行号错误，不默默采用拼写错误。没有 version 兼容分支。

- `label`：显示标签，用纯文本渲染，始终位于自定义标题前。
- `color`：RGB 三元组或 CSS 颜色，支持当前主题下的 `var(...)`。未指定时沿用主题与片段；显式值
  作为探针的行内自定义变量参与同一层叠（CSS `!important` 规则仍按正常层叠生效）。
- `icon`：Lucide 名称（可省略 lucide-）或 SVG 字符串。显式值优先，省略时沿用主题/片段。
  未识别的图标或无效颜色回落到内置外观；SVG 沿用现有净化流程。

这是新配置来源，不是旧格式兼容读取。既有 CSS 的自定义/覆盖能力继续存在，不迁移或删除 Theme.css。

## 共同解析与存储

`markdown-core/calloutConfiguration.ts` 提供路径常量、CalloutConfiguration 类型、JSONC 严格解析、
`calloutTypeDefinition(configuration, type)` 和创建样例。服务器、后续索引/引用消费者与渲染器复用
同一数据规则，没有渲染器专属类型清单或进程全局可变 registry。原有默认 slot 表移到共享模块，
仅负责外观回退，不限制自定义键。

`server/services/calloutConfiguration.ts` 的 `readCalloutConfiguration(expectedVault?)` 返回
`{ source, configuration }`，供其他服务直接复用。通过原有 VaultConfiguration/textFile 保证路径、
1 MiB、符号链接、Vault 身份、revision 和新建不覆盖检查；读取没有缓存旧 Vault 数据。`GET /api/callouts`
读取；`POST /api/callouts` 仅为显式首次创建，必须带捕获的 Vault 身份。无效文件返回400并保留原字节。
不增加数据库、目录树项或笔记索引条目。

## 热更新与生命周期

原 watcher 已识别 `.shale/`；原 WebSocket `vault-configuration-changed` 通道传递配置变更。
客户端仅对 callouts.jsonc 或其根目录事件合并80ms重读，一个 Vault 快照服务所有 Markdown 视图。
没有额外文件 watcher、输入时读取或每块 HTTP 请求。异步请求使用 generation/sequence，切 Vault
或卸载后不能把旧请求写回。无效配置保留本 Vault 上一次有效定义，设置显示错误并由应用通知；
切 Vault 清空定义，上一个 Vault 的有效结果不能跨库保留。重新加载按钮用于主动重读。

## 原生呈现与主题约定

原生容器只用 `md-callout`，不能加 `.callout` class：真实 Vault Theme.css 会给该类和
`.callout-title` 加 padding/flex/伪元素，破坏原生源码坐标。body 下的隐藏探针
`div.callout[data-callout=type]` 读取主题、片段与配置后的计算颜色/图标，原生标题沿用同一呈现路径。

```css
.callout[data-callout="my-result"] {
  --callout-color: 99, 102, 241;
  --callout-icon: lucide-book-open;
}
```

探针带当前 theme-light/theme-dark，颜色统一转为RGB三元组。图标解析仍为固定资产
（proof/think/tactic）→已有路径→懒加载Lucide；SVG经过DOMParser移除script/foreignObject/on*。
主题宿主class、head样式变化、link/style load、Lucide完成和类型配置快照变化均触发现有缓存失效；
仅颜色、图标或标签真正变化才调用refreshBlockViews。不观察编辑器子树。
带其他祖先限定的CSS选择器（例如 `.markdown-source-view .callout[...]`）仍不命中body下探针。
插件生成的 `.callout` HTML 继续由插件自己的标题/样式负责。

## 标题与引用方向接口

`CalloutHeadWidget` 只呈现 `markerFrom..titleFrom`，标签类为
`.cm-callout-type[data-callout-type="<规范化原始类型>"]`。widget equality包含解析后的label，确保
热更新重建标题。自定义标题继续是widget后面的原生 `.cm-callout-title` mark，类型、图标不写入
真实Markdown标题。编号方向在标签旁增加独立编号，使用实际type作计数/身份，复用共享定义获取label；
不要把label当类型键或ID前缀。透明 `>`、sourceLinePrefix、源码显隐和原生折叠/引用控件保持原契约。

用户已确认改型后自动同步修改ID和全部引用；事务及正式Vault迁移由后续引用阶段负责，本模块只管理
定义和外观，不触发笔记改型/身份迁移。重新使用本代码前必须重新审查本项目 docs/design/ 的坐标、
引用与会话设计，不应直接复制到其他项目。

## 验证与预览

专项 `tests/reports/callout-configuration-20261129.md`：16单元、前后端类型、11浏览器通过。
初批RenderHarness截图包含有标题/无标题、嵌套及MathJax公式，深浅两种主题；当时未伪造尚未实现的编号。
用户随后已批准排版，引用阶段接入实际编号，总协调已完成桌面正式包和设备更新。实际配置文件由总协调
按用户既有要求首次创建，保留主题外观；初批报告的“未部署/待审阅”仅描述当时批次。
