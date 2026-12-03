# 2026-12-03 加载动画配字修正

用户要求普通加载只显示几何形变动画，不添加“正在加载”等可见配字。本次没有扩展无障碍设计工作。

## 官方依据

- Google Android Compose Material 3 Expressive 文档 `Loading indicators` 的 default/contained 示例均只绘制动画；contained 版本增加容器。
  https://developer.android.com/develop/ui/compose/components/loading-indicator
- Google Material Components for Android 的 loading indicator 指南中，解剖由活动指示器与可选容器组成。
  https://github.com/material-components/material-components-android/blob/master/docs/components/LoadingIndicator.md

这些依据说明标准组件和默认示例没有配字，不代表 Google 所有产品的所有等待流程都禁止使用业务进度说明。

## 改动

- 去掉设置读取、图片取色、历史、回收站、附件、标签、用户脚本、自动化、同步与笔记打开时动画旁的可见等待文字。
- 文件树与PDF/连续文档缩略图的纯文字等待改用同一几何动画；插件加载状态同样使用动画。
- 错误内容与实际数量/阶段等业务信息保留。
- 预览GIF重新录制48帧，截取实际共享组件，无字幕；抽查PNG只有几何形状。
- Mac预览版本0.2.0-expressive.3，固定证书与identifier保持既定配置。

## 验证

- `npm --workspace web run build`：通过TypeScript与生产资源构建。
- 两项浏览器回归：共享组件形变/减少动态效果、实际历史请求的等待/消失；加载区域文本为空。均通过。
- 首轮直接启动universal Chrome在页面初始化超时，未进入断言；使用既有arm64启动入口后两项5.2秒通过。采集浏览器同样使用arm64入口。
- `codesign -d -r-`：identifier为`io.github.alexbeatsz.shale`且含`certificate leaf`；deep/strict验证通过。
- `tests/desktop-material.mjs`：生产包系统强调色、自定义主题、手机设置导航、后台窗口与正常退出通过。
- Windows/Android未重新构建；本次不涉及其原生桥。Mac日用安装不切换。

动图：[纯动画](material-expressive-20261202/geometric-loading.gif)；抽查帧：[PNG](material-expressive-20261202/geometric-loading.png)。

## 交付

`v0.2.0-expressive.3`已独立预发布（ID467567266，非latest/非draft），唯一Mac arm64 ZIP为160116381字节，API核对state为uploaded且与本地大小相符。Mac上传连接失败后通过OMEN现有工具上传同一签名包，远端临时包已清理，未修改持久凭据或代理配置。`npm run preview:material`已启动新版临时工作区，healthz返回200。
