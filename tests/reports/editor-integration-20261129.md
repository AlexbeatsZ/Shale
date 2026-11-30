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

## 0.1.115范围纠正与优先Mac交付（2026-11-29）

用户指出0.1.114误把浏览器公式复制需求实施到了Markdown原生组件，且实际中文字形大小不同。
该原生按钮确属误实现；desktop/src/userscripts、WebViewer/preload相对113无改动，宿主未接入
脚本执行。纠正源码41cfbda移除原生复制/选择UI，保留编号/引用/source，并以原TeX字体家族
对应正文MathJax_Main/MathJax_Math，按实际CSS ex与官方SVG output scale统一em。

- 64相关浏览器通过：4字号、live/reading、4种中文公式实际绘制宽高，英文正体E宽度/墨迹
  基线、预览/打印/编号/配置失效/异步替换/输入历史与复制标题。此前旧ex估值的18px中文字形
  宽度差约4.97px，原实现回放失败，纠正后小于0.25px。不能用CSS font-size相等代替实际字形。
- Web类型与生产构建通过。Mac正式arm64目录包固定证书/identifier/certificate leaf及deep strict
  通过，用户要求优先部署后原位安装115并正常启动，healthz ok，Vault/7标签/分屏工作区关键字段
  与退出后快照一致。原生日用截图已目视确认MD复制按钮消失。
- 外部Renderer0.3.3发布CI262单元/20扩展/10油猴通过，Mac经原更新器实际抓取，不是内置源码。
  新增desktop-userscript-formula独立临时库测试：原包WebViewer默认拒绝navigator.clipboard时
  按钮与Alt点击仍把完整aligned/mhchem源码写入OS剪贴板，MD宿主无alr-math/GM接口。
- 用户随后要求仅跨行公式显示按钮，独立Renderer0.3.4源码/tag已推，262单元/10油猴及
  默认/ChatGPT双profile同payload通过；发布CI262单元/20扩展/10油猴全部通过；Mac0.1.115原更新器实际抓取034并刷新，GM/ID/原授权范围回读保持。
- Windows/Android旧115候选仅表标题，未发布/安装。已改以同一41cfbda源码补丁重建，须在
  最终完成后回填发布/更新状态。Android仍无ADB，不宣称完成。Mac未因此等待其他设备。

证据在Mac /tmp/.agents/shale-editor-20261129/integration/：font-regression、
chinese-before-causal、mac-deployment-115.json；真实笔记、迁移plan和回执不提交。

### 0.1.115最终交付回执

- 桌面v0.1.115/latest七资产，Release ID462918968；android-v0.1.115预发布一APK，ID462918967。两tag均指向完整41cfbda0a0c157249f7e7c83bd304402c9fd808c，按Release-ID核对draft/名称/大小/uploaded后发布，未覆盖114资产。
- Mac/OMEN/ROG均已原位115。Mac固定证书/identifier/certificate leaf/deep strict、正常启动和healthz通过；两Windows安装退出0，配置/工作区逐文本保持，仍为原关闭状态。
- Windows最终候选原生编辑器与外部034脚本guest专项均退出0；后者在宿主默认拒绝navigator.clipboard时实际按钮/Alt点击完整TeX，MD宿主无注入。0.1.114完整WebViewer验收作为未改guest链路基线，本115未重复宣称完整前台/IME回归。
- Android release/lint成功，aapt回读io.github.alexbeatsz.shale/code115/arm64、non-debug和原签名验证通过；Mac ADB/MDNS当前仍无设备，K70/平板尚未安装。
- 独立Renderer0.3.4已正式发布，Mac原更新器抓取且页面重新加载；GM/ID/开关/原matches/grants/connect保持。不是Shale内置代码，Markdown误加UI已撤回。
- 当前Mac包/115产物保留；已清理旧113/114重复构建和临时回滚App，Windows隔离源码/安装器在保存验收/部署回执后清理。迁移原文/journal与私有证据保留，不同步到公开仓库。

## 0.1.116 continued original-feedback delivery

- Rechecked the original six directions. Existing numbering/reference/range/boxed,
  footnote editing, image resize/paste, H7/outline and quote/multiline math work is
  delivered. The concrete remaining Callout source-exit path was reproduced with
  real title Backspace and failed Escape before the new fix.
- Runtime source edb8c42a25f5c6252ec1f65aabf82f73fc9c7b18; 40 related browser cases,
  Web typecheck and production builds passed. Mac fixed certificate/identifier/leaf
  and deep strict passed; Mac and Windows packaged editor acceptance both passed.
- Desktop v0.1.116/latest ID462947160 has exactly seven assets. Mac/OMEN/ROG are
  installed 116; Mac health and workspace checks passed; Windows receipt exit0 and
  exact config/workspace/closed state preservation passed.
- Both Android devices reappeared through mDNS: tablet 192.168.31.191:44095,
  K70's new port 192.168.31.118:37491. Read-only source snapshots produced zero-issue
  plans: tablet230 notes/29 files/324IDs; K70226 notes/27 files/279IDs. App stopped,
  every source compared against its original, each staged file compared again and
  renamed, journal completed. Full originals/next and device-target plans remain
  in integration/tablet-116 and k70-116 under the private task temp directory.
- adb install -r --user current succeeded on both. versionName0.1.116/code116,
  original firstInstallTime (tablet Nov23 23:32:04, K70 Nov23 23:30:54), semantic
  settings and complete workspace JSON were preserved. Both devices are locked;
  fresh native endpoint PIDs exist, but forwarded health checks time out. No unlock,
  power-policy change, full mobile editing/sync or physical IME claim is made.
- Signed non-debug arm64 APK build/lint/signature passed. android-v0.1.116 ID462949882
  is now public with the single exact-size uploaded asset and tag edb8c42. Primary gh
  upload stalled; direct HTTP/1.1 failed TLS/reset/low-speed/deadline checks. A temporary
  loopback SSH local forward through the existing OMEN connection completed the same
  end-to-end HTTPS request (SNI/certificate verification unchanged), then was closed.
  No system/user proxy, credentials or application network settings were changed.
- The requested actual Mac .shale/callouts.jsonc was generated from the existing
  first-create template with wx (no overwrite), matching the selected Vault. Only
  default labels were written; theme color/icon fallbacks remain.

Current evidence: integration/mac-deployment-116.json, omen-deployment-116.json,
rog-deployment-116.json, windows-editor-acceptance-116.json, native-editor-116.png,
Android per-device deployment.json and migration journals; release-116.json records
only completed publication phases. Temporary Windows build copies and installers
were removed after receipt preservation. Real OMEN sync recovery remains paused.
