# 编辑器六方向统一整合（桌面已交付，2026-11-29）

源码基线：六方向至435fea5、boxed6b50f9a、总协调增量/剪贴板8f248b9及本批跟进。
0.1.114正式包基线43a4e032095848456914416de95671dc7fb1cb70；Mac/OMEN/ROG已更新，Android APK已发但设备未连接。源码、原生测试和设备边界分别如下。

- core构建、Web/Server/Desktop类型通过。
- 全量129文件813单元通过（31.04s）；首次2个旧规则断言按具体note-ID及拒绝旧typed #^入口修正。
- 六方向相关150浏览器首次142通过/8失败；6处为旧ID/编号断言、1处为root误把PPT默认当PDF（已改回PPT初始无dark），1处为真实行内复制按钮覆盖字形。
- 修正后54相关用例全部通过（1.0m）；包含1个新操作覆盖。不同用例合计151个通过，不重复累加重跑。
- 行内按钮不遮挡字形，实际点击仍进入源码；原滚动坐标/字体/源码往返及复制操作通过。
- 原生图片夹具读当前.shale/blocks、.shale/embeds.css、真实固态笔记/附件路径；动态定位Bravais表、复用正式图片参数；英文caption/ID名称规则/Mac主键已更新。
- tests/desktop-editor-reliability.mjs在Mac和Windows实际正式包通过：自然FS→WS配置热更新、实际catalog引用、boxed建ID/保存/系统剪贴板、脚注、精确range及重启。等待目标data-document-id和剪贴板完成，避免初轮的旧编辑器/旧复制值误判。

## 正式包

- Mac arm64 0.1.114：固定 Local Development Code Signing、identifier、certificate leaf和deep/strict均通过。
- Mac编辑器和WebViewer、WebViewer生命周期通过；WebViewer使用隐藏窗口后台路径，不宣称本轮物理焦点/IME验证。
- 实际STEM只读副本中的14张晶格SVG、AnyBlock、图片参数/英文caption/名称别名、深色像素、PDF默认反色和普通/连续缩放锚点通过，rendererErrors为空。原始笔记/附件未被测试写入。
- Windows x64 0.1.114在OMEN Session1通过编辑器和完整WebViewer，receipt editor=0/webviewer=0。初轮引用显示失败为目标未挂载的夹具竞态；一次后台启动无服务进入停滞，停止仅该隔离进程，正常Windows窗口完整重跑通过。未停止或启动真实Windows日用实例。
- Android arm64 release assemble/lint通过，applicationId io.github.alexbeatsz.shale、versionName0.1.114/code114，原签名验证通过，无debuggable标志；临时签名副本已删除。

## 实际迁移和发布

- Mac235篇/29变更文件/324Callout ID/8处归位，停写后重新dry-run0问题并apply；OMEN382篇/27文件/279ID、ROG实际STEM386篇/27文件/279ID均0问题并apply。
- ROG已配置父Vault，父目录dry-run的12项问题来自配置不在父目录；确认父计划无STEM外变更，使用实际STEM配置生成的0问题计划，不更改用户Vault选择。
- 各计划与journal保留完整原文/next、拒绝后来编辑覆盖；Mac路径 /tmp/.agents/shale-editor-20261129/integration/vault-dry-run-delivery，Windows系统Temp/.agents/shale-editor-migration[-stem]-0.1.114。私有笔记备份未提交。
- 桌面Release ID462875203（v0.1.114/latest七资产）、Android ID462875216（android-v0.1.114预发布一APK），均按ID校验draft/完整目标SHA/资产名称大小与uploaded后发布。
- Mac/OMEN/ROG均从0.1.113更新为0.1.114；Machealthz正常、Vault与workspace相同；Windows配置/workspace/原关闭状态逐项保持。OMEN同步事故恢复仍暂停。

## 外部脚本

- Copy Fix3.4.12-local已发布；17单元及与renderer集成真实选择复制通过。
- Renderer0.3.1发布CI发现行内按钮遮挡题目点击，失败且没有Release资产；保留标签不改写，0.3.2移出行内字形后258单元、20/20扩展和9/9油猴通过并发布（CI46346330098）。Mac系统Chrome不能载入扩展worker，扩展结果采用实际发布CI，不把本地超时当成功。
- Mac日用Shale通过原生设置导入同身份ChatGPT窄资产并审阅其原两条matches/8grants/2connect，然后批准这一明确候选；没有批准旧0.3.0多站候选。Copy Fix通过正式检查/更新入口更新。
- 文件回读两脚本ID、GM值、enabled、autoUpdate、grants/connect/matches均保持，无pending；真实ChatGPT重载后可见原始mhchem公式及“复制公式TeX”按钮。

## 剩余边界

- K70尾网100.67.191.49在线但ADB5555拒绝，Mac/OMEN无USB设备或mDNS服务；平板100.124.237.82离线。已集中请求用户连接；两设备尚未安装114，不能宣称更新或触控/服务健康验收完成。
- 跨文档改型的失败保护/备份/Undo专项通过；统一内存提交+逐文件CAS，不宣称掉电跨文件原子。本轮未做原生崩溃注入；既有物理IME等未覆盖项目继续保留。

临时证据：integration/unit-final.log、browser-all.log/browser-followup.log及results；native-editor.png、native-images、native-editor.log/native-webviewer.log、editor-acceptance.json、mac-deployment.json、omen-deployment.json、rog-deployment.json。失败初轮日志保留作边界证据，不能与最终结果混淆。
