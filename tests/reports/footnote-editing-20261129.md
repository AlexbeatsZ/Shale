# 脚注插入与编辑专项（PRD 1.84）

日期：2026-11-29。设备：Mac 主检出 `/Users/meta/Developer/Shale`；个人仓库 main。
最近发布保持 0.1.113，本批仅源码与隔离 harness，不操作真实 Vault 或日用应用。

## 用户反馈与只读对照

用户在本方向明确：“插入编辑不好写，你去逆向看看 ob 的 exe，看看我们缺啥功能”。
只读访问 OMEN `%APPDATA%/obsidian/obsidian-1.15.0.asar`（package.json 1.15.0），
临时分析其 app.js；未运行或改写 Obsidian 笔记/设置。UTF-16 字符偏移：

| 入口 | 偏移 | 确认的行为及 Shale 差异 |
| --- | --- | --- |
| insertFootnote | 2259073 | 插入后正文光标保持，立即开可编辑浮窗；Shale 原命令把光标移到文末定义 |
| `$I` footnote suggester | 2463339 附近 | `[^` 按原 ID/正文复用，空查询允许新建；Shale 缺此入口 |
| footnotes:open / Footnotes pane | 3015753 附近 | 原版另有可编辑侧栏；本批记录差异，没有扩大工作区范围实现 |

代码独立实现，没有复制闭源程序。开源行为参考：
[markdown-it-footnote](https://github.com/markdown-it/markdown-it-footnote/blob/master/index.mjs)；
原版公开说明：[Footnotes view](https://obsidian.md/help/plugins/footnotes)。
文档/开源对照不替代本地运行验收。

## 修复与接口

- `editor:insert-footnote`、编辑器插入菜单、补全新建共用 `insertFootnote`。一次事务写引用与定义，
  保留正文光标；修复原文末分支通过 fmtInsert 替换选中文本的不一致。立即打开可编辑正文浮窗。
- 新增 `editor:edit-footnote`；既有脚注预览/上下文菜单提供“编辑脚注”。原始点击定位、修饰键
  打开、阅读文末投影和逐处回跳仍走原导航体系。
- `[^` 在既有 suggester 内按 ID 或正文筛选当前完整模型，插入已有标记或新建；排除 wiki、
  代码、数学、注释、定义标记及转义。行内脚注不提供复用 ID。
- `footnoteBody/changeFootnoteBody` 从既有 grammar 定义投影正文；续行写回源容器缩进，最小
  差量保留范围外原字节，校验新模型身份/边界。没有新建 parser、持久化脚注文档或公共引用格式。
- 浮窗沿原 DocumentSession 版本、保存、Undo/Redo。缺失/重复定义与冲突/锁状态不接受旧范围写入。
  无效或组合输入遇外部编辑会保留 textarea 文本，不被刷新、再次打开、定位或 Esc 静默覆盖；
  明确提供“复制当前输入”和“放弃输入并恢复原文”。

## 已运行验证

1. `npm run build:core`：通过。
2. `npx vitest run packages/markdown-core/src/footnoteBody.test.ts packages/markdown-core/src/footnotes.test.ts web/src/lib/embedProjection.test.ts --testTimeout=30000`：3 文件 / 30 用例通过。
3. `npm --workspace web run typecheck`：通过。首轮组合事件使用 DOM 属性触发 TS 错误，已改为
   addEventListener，修正后重复检查通过。
4. 浏览器使用既有 arm64 Chrome 入口、独立端口 5184，`RENDER_TEST_SKIP_CORE_BUILD=1`：
   新增 footnote-editing 13 用例与既有 navigation 6 个脚注用例，19 个不同用例通过。
   完整相关 18 项通过后，最后补充“组合期间定义删除”及输入保留三项再通过。

浏览器实际覆盖：插入→焦点正文编辑→多段/list 输入→返回原位置继续写→save→reset 重开；
重复引用/定义顺序不一致/非数字 ID 的实际定位与第二处返回；编辑后的编号与位置刷新；
阅读和实时预览进入编辑；callout 内多段缩进；共享撤销/重做；缺失/重复定义；补全键盘选择；
430px 移动布局 touch tap 新建/编辑/返回；无效行内输入与外部更新/再次打开/定位；
compositionstart→外部编辑或定义删除→compositionend→再次更新，保留输入并明确恢复。

截图目检：浮窗位于正文附近，按钮、Markdown 正文与提示可读，阅读侧同步渲染。证据仅在 Mac
`/tmp/.agents/shale-editor-20261129/footnotes/verified/results/`，后续输入边界补验证据在
`/tmp/.agents/shale-editor-20261129/footnotes/composition-final/`。不把临时截图/第三方程序源码提交。

## 未验证与交接

- 未构建/安装正式包；未运行六方向广泛回归、WebViewer/用户脚本或设备更新，由总协调统一完成。
- 组合事件和触控是浏览器模拟，不代表真实物理 IME、手机/平板软键盘及设备触摸验收。
- 专用脚注侧栏与内嵌片段中新建脚注未实现；已有普通笔记脚注为本批范围。
- 公共 `footnotes`、fragment、原 ID/显示编号和通用内容引用体系不变。共享改动集中在
  MarkdownView/nativeEditorCommands/suggest/linkPreview，后序方向须局部合并并保留脚注入口。
- 当前批次完成后由总协调交给公式 Shale → 引用可靠性 → H7/大纲，统一测试发布。
