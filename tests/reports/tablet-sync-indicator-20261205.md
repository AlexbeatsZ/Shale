# 平板底部同步动画尺寸验收

2026-12-05 America/Los_Angeles。Android 0.2.7 / versionCode 140。

## 原因与修复

平板0.2.1真实同步时，底部状态栏裁切了远大于栏高的几何动画。原CSS只给自定义元素宿主设置28px宽高；组件宿主为display:contents，内部progressbar仍使用48px容器。

改为通过组件token设置实际内部容器与形状尺寸：普通48px/38px、紧凑28px/22.1667px，底部状态栏16px/12.6667px，保持原始38/48占比。组件JS使用parseFloat读取active-size，传明确px值，避免calc字符串被当作NaN。保留同一旋转形变、纯动画显示、同步错误和路径提示。

本包只含0.2.6稳定主线与本项CSS修复，未混入工作区中进行的PRD1.115编辑器功能。桌面应用与其他Android设备本轮未更新。

## 验证

- 隔离源码生产构建与Web/Server类型通过；Android release、lintVital、原签名v2校验通过，固定applicationId，BuildConfig.DEBUG=false，manifest无debuggable，沿用生产WebView调试关闭。
- 实际StatusBar/NativeSyncButton浏览器检查16组：深浅主题 × 847/1355/390/1480px × 粗/细指针。内部progressbar均16×16px，形状持续变化，无可见加载配字；空闲→同步→恢复状态底栏高度不变，错误文件路径可见，通用48px/紧凑28px同时通过。
- 夹具在切viewport后须等待useIsMobile响应，否则22/36px跨断点的状态变化会被误算成同步导致的高度变化；等待真实布局后最终16组通过。
- 真实小米平板6Pro：保留原包身份，adb install -r --user current原位更新0.2.1/code135→0.2.7/code140；首次安装时间仍2026-11-23 23:32:04。8份设置/工作区/笔记库配置逐字节保持。
- 真实竖屏同步截图已人工核对，动画完整留在底栏内。当前进程端点healthz为ok。横屏与浅色为浏览器布局验证，未旋转实机或改变用户系统主题。

## 交付

Android预发布android-v0.2.7已公开（Release470489775），唯一资产Shale-0.2.7-android-arm64.apk为133278345字节，uploaded/公开状态及标签源码目标已回读；原证书签名、非调试arm64。桌面latest保持既有版本。本机首轮上传停滞已中止；本次CLI改用HTTP/1限时重试成功，未改代理配置。

证据位于Mac /tmp/.agents/shale-sync-indicator-20261205/：browser-results-fine.json、browser-results-coarse.json、tablet-final-preservation.json、tablet-health.json、tablet-before-sync-0.png、tablet-final-sync-0.png。临时签名材料构建后删除，隔离源码/依赖及重复构建目录交付后清理。
