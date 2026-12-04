# 页面灰阶与反色正式部署验收

2026-12-03 America/Los_Angeles，Shale 0.2.2 / Android code136，PRD1.108。
用户在修复提交后明确要求部署。正式包源码为 `e8e7f0c37688ea05b0ce359aabdf2a03f93c91b8`。

## 内容与验证

- 深色页面/Callout/内嵌层 RGB 为30/37/44，浅色255/250/245；页面色与主题强调色分离，其他正文角色沿用原版职责。
- `npm run build`、Desktop类型检查通过，852项单元全通过。全量首次运行发现先前Vim焦点修复的Electron模拟对象缺少`isDestroyed`与异步`executeJavaScript`，已补齐夹具并重新全量通过；未改运行时代码。
- Mac最终0.2.2正式包：6主题组合、正文/Callout/彩底/PDF白色像素映射、打印取消反色、阅读/源码/实时预览及完整后台WebViewer通过。后台组不含物理原生焦点/全屏。
- Windows最终0.2.2正式包：同样6主题组合、8项颜色/反色记录及完整前台WebViewer通过，含原生焦点/全屏。Callout颜色刷新在下一帧，测试等待实际CSS结果后取样；Windows取像素使用可见窗口，避免隐藏窗口截图等稳定性超时。
- Android原证书、v2签名、包名、arm64、version136、BuildConfig.DEBUG=false和manifest无debuggable标志通过；临时签名副本已清理。
- Mac与Windows深浅截图已实际查看，内容无设计体系或开发分支说明。截图和像素记录见`page-colors-deployment-20261203/`。原研究细节见`page-colors-20261203.md`。
- Mac固定`Local Development Code Signing`，稳定identifier与`certificate leaf`，候选及已安装包deep/strict通过。

## 发布

- 桌面`v0.2.2`为latest，Release468629343/七资产；`android-v0.2.2`为公开预发布，Release468629362/一生产APK。两标签均指向上述正式包源码，资产名称、原构建字节大小、uploaded状态、公开及latest状态已回读。

## 设备

| 设备 | 原位更新 | 回读 |
| --- | --- | --- |
| Mac | 0.2.1→0.2.2 | 启动、服务健康、Vault、设置、工作区和用户脚本保持 |
| OMEN | 0.2.1→0.2.2 | 安装返回0，配置、工作区、原关闭状态保持 |
| ROG | 0.2.1→0.2.2 | 安装返回0，配置、工作区、原关闭状态保持 |
| Redmi K70 | 0.2.1→0.2.2 | 首装时间、设置及工作区保留，启动与当前进程服务健康通过 |
| 小米平板6 Pro | 按用户要求跳过 | 尾网离线、ADB不可达；保留0.2.1及原数据 |

K70的ADB中继整包传输先后120/480秒超时；旧版保持。改由手机内置curl用48.7秒直接下载同一公开Release APK，再通过ADB执行`pm install -r --user current`，沿用同样PackageInstaller更新与用户参数，避免再次中继整包；不卸载、不清数据、不改代理或调试设置。

部署脚本、日志和原始回执在Mac `/tmp/.agents/shale-022-deploy/`。不使用Mac窄屏代替Android触屏验收。

临时构建、安装包副本、Mac旧回退包及手机临时APK均已清理。正式验收证据和设备回执已归档；未做Android触屏/配色逐项复测，未重启独立同步服务或恢复暂停的OMEN同步。
