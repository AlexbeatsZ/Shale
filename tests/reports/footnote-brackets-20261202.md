# 手写脚注编辑与正文括号专项

日期：2026-12-02（America/Los_Angeles）。Mac主检出，PRD1.101，目标版本0.1.129。

## 原始复现与改动

- 修改前手动输入`[^1]`后点击没有编辑框；正文输入`(`与`[`仅插入左括号，三项原始回归均失败。
- 实时预览普通点击脚注上标直接编辑；缺少定义时按最新DocumentSession补建同ID定义。重复定义禁写，开放片段不能越界新建；追加先验证既有Markdown解析模型，未闭合代码围栏时保持原文并提示。
- 悬停预览提供缺失定义编辑入口；阅读点击导航、修饰键打开、定义编号和多处回跳保持原导航。
- 正文/TeX安装同一CodeMirror closeBrackets，包含英文及常用中文括号、选区包裹、越过自动插入的右括号；Backspace/Delete删除空配对。TeX个人片段先处理，保留VISUAL、占位符及Tab原版语义。转义和多字符粘贴不被改写。

## 浏览器与静态验证

- core/server/web/desktop类型检查、生产构建通过；133个单元文件、842个用例通过。
- 100个不同Chromium用例通过：auto-brackets19、footnote-direct-click6、既有footnote-editing13、latex-personal-snippets20、latex-brackets4、native-vim11、navigation18、body-selection9。
- 首轮56/57通过，新增测试误用macOS非主修饰键重做，改为实际Meta并显式断言恢复源码后通过。第二组57/58通过，旧导航测试仍期望实时预览点击立即定位；按新交互经过编辑窗“定位定义”后，原回跳/高亮断言通过。
- 覆盖手写标记→点击→空定义→多段编辑→保存→重开、重复引用/非数字ID、缺失/重复定义、两级撤销、未闭合代码块拒写、组合期间外部更新保留输入、触摸模拟、正文/公式嵌套括号、中英文、TeX片段优先级、Vim Normal与Insert、共享撤销/重做、源码保存重开。
- 浏览器的组合事件与触摸为模拟；不代表实体输入法或Android触屏验收。

## 正式包与交付

进行中；正式包签名、Mac/Windows输入、WebViewer、公开发布及设备回读完成后补充。当前日用安装仍128。

## 证据

Mac `/tmp/.agents/shale-footnote-brackets-20261202/`：baseline、baseline-footnote、focused、final-browser、browser-followup。临时截图/完整用户笔记不提交GitHub。共享锁遵守原子目录交接；前序JS/正文全选已提交1ba855f，未重置或覆盖其改动。
