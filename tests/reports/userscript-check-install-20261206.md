# 手动用户脚本检查安装与自动调度专项（2026-12-06）

## 范围与实际归属

用户确认本需求指「内置浏览器的用户脚本更新」。唯一拥有者为桌面
`UserscriptService` → `UserscriptUpdater` → `UserscriptStore`，通过原生
preload 的 `userscripts:manage` IPC 连接设置页和命令面板。

当前仓库没有 Shale 应用本身的检查/自动安装入口，也没有 Android 用户脚本更新服务。
发布目录的更新清单不等同于运行中的应用更新器。本任务没有新增应用安装器，
没有更改版本、发布 Release、安装任何设备或操作 Mac 日用实例。

## 复现

旧 `service.ts` 将手动 `check` 转成 `updater.check(id, false)`；`false` 表示只下载、
暂存为 `available`，并不安装。旧调度用 `update.checkedAt` 比较默认 24 小时间隔，
而手动无更新、成功或失败都会重写此值。

先在旧实现上运行新增的两条回归，均稳定失败：

- 经真实 management action 手动检查，同权限远端为 2.0.0，安装版本仍为 1.0.0。
- 手动检查当前版本后启动调度，推进一分钟，只发生一次 metadata 请求；到期自动
  检查被手动时间戳阻止。

随后实现修复，两条回归通过，再扩展状态和真实 Electron 验证。

## 修改后的行为

- 单脚本、全部脚本、命令面板 `check` 与现有 `update` 动作共用检查并安装。
  自动开关仅决定定时任务，用户手动检查不受其限制。
- 同权限新版完整下载、资产校验及身份/版本校验后原位安装；ID、首次导入时间、
  启用/自动开关、原批准权限和 GM 数据保持。已下载候选直接复用。
- 权限/匹配范围扩展继续停在 `approval-required`，待审批源码与 `candidateId`
  不被再次手动或自动检查替换；`import-review` 也保持原样。
- `checkedAt` 表示最近成功检查，`autoCheckedAt` 专供成功的自动调度；手动检查、
  失败或取消不推迟自动检查。缺少自动时间的现有记录在下一分钟 tick 到期。
  自动失败下个分钟 tick 重试，成功后沿原 1–720 小时间隔。
- 同脚本并发共享一次检查/下载/安装，自动请求加入手动在途任务时记录本轮自动成功。
  并发修改继续由 revision CAS 保护。
- 审批安装保留检查时钟和 metadata 校验器；失败保持原版与旧校验器。
  stop 中止请求、等待在途操作和原子存储队列，迟到下载不写回，不将取消记为失败。
- 本流程不关闭 Shale、重启服务或刷新已打开网页。已加载网页继续运行原脚本，
  安装版本在下次网页加载时生效，沿原用户脚本生命周期。

## 已执行的验证

环境：Mac，本机仓库 Node/Vitest 与 Electron 45.5.0；所有写入和本地 HTTP 更新源
均位于测试创建的 `/tmp/.agents/shale-updater-unit-*` 或
`/tmp/.agents/shale-userscripts-*`，结束后自动清理。

| 检查 | 结果与覆盖 |
| --- | --- |
| `npx vitest run desktop/src/userscripts/updater.test.ts` | 22/22 通过；management check/update、单项/批量、两级开关、时间戳、200/304、成功间隔、失败下一 tick、已下载候选、权限审批、导入待审、身份/版本/资产失败、并发合并、并发编辑与取消 |
| `npx vitest run desktop/src` | 44/44 通过，5 个测试文件 |
| `npm --workspace desktop run typecheck` | 通过 |
| `npm --workspace web run typecheck` | 通过 |
| `node tests/desktop-userscripts.mjs` | 通过；真实 Electron net.request、service、生产 preload、真实 React UserscriptSettings 按钮、JSON 落盘、本地更新源和真实 60 秒自动定时器 |

真实 Electron 测试保留原运输层回归（跳转、权限与凭据过滤、HTTP 方法、大小限制、
超时/abort、cookies、存储重载及更新），并增加以下路径：

1. 实际单项「检查更新」按钮将 1.0.0 直接安装为 2.0.0，无待安装候选。
   原 ID、启用状态、自动开关与 GM 值保持。
2. 实际全部「检查更新」按钮收到 304，自动时间仍未设置。
3. 服务真实 60 秒定时器安装 3.0.0，证明此前手动检查没有阻止自动任务。
   后续手动 304 不移动本轮自动成功时间。
4. 4.0.0 增加 connect 权限，保持 3.0.0，重复检查保持同一审批候选；
   批准后安装 4.0.0，自动时间不变。
5. 5.0.0 metadata HTTP 503 保持 4.0.0 和自动时间，随后从实际全部检查按钮重试，
   安装 5.0.0。
6. 更新源保持响应未结束时调用该隔离 service 的 stop；Electron 请求被中止，
   在途操作结束，持久化 JSON 与取消前完全相同。窗口全程隐藏、未获得焦点。

## 交付边界与后续整合

本任务不改 `desktop/src/main.ts`、PRD、IMPLEMENTATION_PLAN、AGENTS 或月度日志，
遵守共享 main 协调边界。Mac 日用 Shale 和临时 54003 服务未触碰。

已经验证共享桌面更新代码与 Mac Electron 真实执行；本任务没有运行 Windows/Linux
原生包，没有 Android 适用服务，没有正式包或日用安装验收。正常宿主保存/关窗流程
未被此修复调用或修改；隔离 service 的取消和落盘通过，主窗口关闭闸门由原对话统一验证。
正式构建、完整 WebViewer/生命周期回归、版本发布与设备原位更新交由原对话统一交付。
