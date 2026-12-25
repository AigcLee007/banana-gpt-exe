# 艾特智绘工作台第一阶段交付记录

2026-12-26 本机核对。开发分支 `codex/workbench-v1`，本阶段基线 `b2a7ae5`，客户端代码至 `e9ce754`，包版本沿用 `0.4.6-banana.28`。

**八项桌面功能已接入 Windows 体验版。** 已用真实 Electron 窗口、系统加密存储、工作台工具和随包 Codex App Server 验证流程。测试脚本模拟了本站授权、模型回复和用量。正式版新增线路仍关闭，本轮没有发起真实计费请求。原计划的 S1–S5 与 P01–P09 继续按[总计划](superpowers/plans/2026-12-23-workbench.md)验收。

## 从一个任务开始

1. 在本次开发机上双击 `output/workbench/phase-one/启动工作台.cmd`。它打开本机独立体验版，不安装、不检查更新。首次使用时没有预置账户。
2. 点击「连接本站 API Key」，输入本站 Key 并「验证并保存」。关闭面板，在输入框下方选择标有工具能力的模型，切换至「智能体」。菜单由本站授权和桌面登记的线路共同决定。
3. 点击右栏「填入核算示例」。示例只进入空草稿，可修改后再发送。发送和手动继续均可能产生费用。
4. 查看回复下的计划、工具记录与模型请求明细。可接着问另一轮，也可在模型运行中停止。重启后选择模型与执行模式，点击「继续本轮」。若原请求可能已计费，请先核对本站账单。
5. 需要项目资料时，在「素材」添加项目文字文件，发送前勾选本次授权。换模型或重新继续时，按需重新授权。已经出现在历史问答中的文字仍属于可见上下文。

可直接使用这个例子。

> 请先列计划，再用计算工具核对 6 盒春茶每盒 7 元的总价。写一句不超过 20 个字的宣传语，调用文字工具核对字数，最后更新计划并汇总。

检查点包括计划更新、计算结果为 42、宣传语字数与检查工具一致，最后一条回复说明实际完成情况。具体工具顺序取决于模型。离线查看 `output/workbench/phase-one/实机验收.html` 可浏览 15 张截图，无需登录。

## 八项能力

| 需求 | 客户端行为 | 证据与边界 |
| --- | --- | --- |
| Codex App Server | 主进程启动固定的 `0.180.0-alpha.5.1` 核心，完成 stdio 初始化、独立临时线程、模型请求、动态工具、流式输出、中断与退出 | [宿主](../electron/workbench/codex.cjs)和[回传](../electron/workbench/codexStream.cjs)。启动前核对可执行文件，不使用系统 PATH。主进程通过仅本机可达的临时代理转发本站请求。子进程不持有本站 Key |
| Claude 原生工具 | Messages 流式解析工具参数，保留原始内容块，按 `tool_use_id` 返回 `tool_result`，计入缓存读取与写入 | [Messages 适配器](../electron/workbench/providers/messages.cjs)。界面实测计划、查资料、计算与计划更新 |
| Gemini 原生工具 | 使用 `streamGenerateContent`，保留原始 parts、已有签名和调用标识，回传 `functionResponse`，支持无参函数 | [Gemini 适配器](../electron/workbench/providers/gemini.cjs)。界面实测文字检查和从长历史回查原文 |
| 单一本站 API Key | 同一次登录用于三条线路。主进程固定访问 `vip.aittco.com`，每次模型 POST 前重新查询授权，换号或撤权后停止原流程 | [连接](../electron/workbench/connection.cjs)与[请求](../electron/workbench/agentText.cjs)。只向界面返回掩码、能力和脱敏明细 |
| 多轮上下文 | 按账户、项目和任务取已成功问答。原生工具块在本次调度内保持协议要求的顺序与关联。其他任务、未发送的草稿和失败轮次不充当成功历史 | [上下文](../electron/workbench/taskContext.cjs)与[工作区存储](../electron/workbench/workspaceStorage.cjs) |
| 自主规划与连续执行 | 多步骤任务引导模型列计划、连续调工具并根据结果修订。用户可看每步状态和工具结果并随时停止 | [调度器](../electron/workbench/taskAgent.cjs)与[工具集](../electron/workbench/taskTools.cjs)。允许更新计划、计算、检查文字、检索和阅读历史。授权后增加资料列表、搜索与阅读 |
| 压缩与任务恢复 | 本机提取早期要求和历史摘录，保留最近完整问答。可按实际轮次和位置回读原文。重启后从加密检查点恢复可见计划、工具摘要、部分回复和请求计数 | [执行记录](../src/workbench/TaskRun.tsx)。只在用户确认后继续，沿用原轮次。用可见内容接续，不持久化厂商的隐藏推理或私有线程 |
| 模型切换与能力识别 | 区分仅对话、工具、仅智能体和核心未就绪。可在下一轮换模型，也可在中断后换模型继续。无授权不发送，不自动改用其他线路 | [模型菜单](../src/workbench/TextChat.tsx)与[任务控制](../src/workbench/useTextWorkspace.ts)。按准确的本站模型 ID 匹配登记能力，未知 ID 不猜测协议 |

### 可用范围与用量

- [预览目录](../electron/workbench/providers/preview.cjs)登记了 `claude-sonnet-5-6`、`gemini-4-neon` 和 `gpt-6.3-astra`。它们是本站线路 ID。Claude 和 Gemini 分别使用原生请求与工具回传格式，GPT 的智能体模式使用 Codex。此处的协议名称只说明客户端行为，实际供应商还需上游证明。保留原有两条 GPT 对话线路。
- 预览目录只在独立体验包或显式源码预览中生效。正式包使用[正式清单](../electron/workbench/providers/verified.cjs)，仍未新增线路。预览包使用单独的用户资料目录并关闭更新。
- 每次智能体执行最多 8 轮工具、16 次工具调用、9 次模型请求、5 分钟。累计已报告用量达到 65,536 token 时不再继续调工具。限额按已返回数字判断，不能保证单次请求的实际金额。手动继续是新的一次执行，界面累计本轮的请求和已报告用量。
- 每项任务保留最近 64 轮执行记录，每轮最多保留最近 32 条工具摘要和 32 条请求明细。请求编号只记录 SHA-256 的前 16 个十六进制字符。HTTP 状态只说明收到了响应头，用量与实际费用以本站账单为准。
- 最近的问答按约 36,000 字节装入上下文，更早的问答压缩为最多约 8,000 字节的摘录。较长的中断回复有独立的加密恢复副本，按 128 Ki 个 UTF-16 代码单元截取首尾。手动接续仅带约 1,200 个代码单元的回复摘录。意外退出可能丢失尚未落盘的尾部。
- 第一期基线未开放目录写入或终端，保留原有创作入口和确认流程。[第二阶段](workbench-phase-two.md)已在 Windows 体验版接入项目读写、受限 Node 终端、测试修复、Git 差异审阅和安全撤销。任意系统命令、浏览器与系统窗口操作仍未开放。

## Windows 实测

| 检查 | 结果 | 本机证据，均在 `output/workbench/phase-one/` |
| --- | --- | --- |
| 全量单测及构建 | 180 个文件通过，2,623 项通过，3 项仅 Linux 发布测试在 Windows 跳过。原工作区构建和单独的干净构建通过 | `all-final.log`、`build-final.log`、`clean-vite.log` |
| 构建与存储脚本 | 26 项通过，包含平台指纹、打包开关、安装包清单、SQLite 写入中断和协议检查 | `scripts-final.log` |
| 真实 Codex 进程 | 15 项通过，含动态工具、无权工具拒绝、断流、主动取消、503 不重试、授权变化和手动恢复 | `host-final.log` |
| Electron 专项 | 源码版和独立体验包各通过两个场景。覆盖同一账户三种引擎、长历史回查、资料授权、停止、任务切换、进程被强制关闭和连续重启 | `native-final.log`、`packed-final.log`、`screens/` |
| 完整 Playwright 回归 | 首轮 66 项通过，1 项因选择器同时匹配用量注释与中断提示而失败。`d768b39` 限定断言范围，定向复验后全量 67 项连续通过 | `regression-final.log` |
| 启动与报告 | 从 `.cmd` 启动，确认窗口响应、独立资料目录和正常关闭。验收页在 1440、390 像素宽度逐张加载，翻页与键盘切换正常 | `launcher.json`、`实机验收.html` |
| Windows 两种包 | 各 145 个应用文件逐字节核对，核实核心、声明和预览标记。正式配置 NSIS 的内嵌文件与更新清单通过校验 | `preview-check-final.log`、`nsis-check-final.log` |
| 正式线路放行 | `check-probes.mjs` 返回 1，三份报告均缺四类证据，未放行 | `probe-final.log` |

本次单独构建目录按锁文件安装依赖，干净构建排除先前窗口仍在引用的历史资源。构建仍提示 Browserslist 数据较旧和部分分块较大。Windows 固定核心大小为 412,363,568 字节，校验值见[核心来源和许可](licenses/workbench-runtime.md)。

- Windows 体验程序位于 `%LOCALAPPDATA%\AittcoWorkbench\PhaseOne\win-unpacked\艾特智绘工作台体验版.exe`，需保留同目录资源。
- 正式配置的本机未签名测试包位于 `%LOCALAPPDATA%\AittcoWorkbench\PhaseOneBuild-e9ce754\release\aittco-0.4.6-banana.28-win-x64.exe`，227,090,235 字节。SHA-256 为 `34d40e2057334a9f4b92154f073a883a9ff4fafbbc95c0a7d5232e1c61cdb733`。仅核对内容，未在本机安装或升级。该包不用于体验新增线路。

### 复验方法

在独立检出目录按锁文件安装依赖后运行。`workbench:prepare` 首次运行需取得固定核心归档。下面的测试拦截本站调用，不需输入真实 Key。

```powershell
npm.cmd run workbench:prepare -- win32-x64
npm.cmd run build
npm.cmd test -- --maxWorkers=3
node --test scripts/workbench/*.test.mjs scripts/workbench/checkpoint.integration.mjs
node --test scripts/workbench/codex-host.integration.mjs
node --test scripts/workbench/phase-one.integration.mjs
npx.cmd playwright test -c e2e/workbench/playwright.config.ts --workers=1 --output output/workbench/phase-one/retest
npm.cmd run workbench:pack
$env:WORKBENCH_PACKED_EXE = (Resolve-Path -LiteralPath 'output/workbench/agent-preview/win-unpacked/艾特智绘工作台体验版.exe').Path
node --test scripts/workbench/phase-one.integration.mjs
Remove-Item Env:WORKBENCH_PACKED_EXE
```

源码体验使用 `npm.cmd run workbench:agent`。启动后的实际应用连接本站，首次使用需在窗口中自行输入 Key。不要把凭据写入命令、日志或报告。

## 后续验收

1. [S0 临时宿主对账](workbench-s0.md#消费核对)已有普通账户 48 笔记录，45 笔扣费，累计 0.266038 元，原 10 元额度余 9.733962 元。本轮新增 0 元。该历史结果不能替代当前体验包与真实网关的联测。
2. 三家均需补受限账户拒绝 `denied`、撤销账户拒绝 `revoked`、请求级原生上游路由 `native` 和商业使用权 `usageRights`。有合规测试条件后按[模型子计划](superpowers/plans/2026-12-23-workbench-models.md)复验上游中断、计费和本版实际任务，核对脱敏报告后再审定正式清单。
3. Windows 干净安装、升级、实际系统隔离、物理断电，以及 macOS Apple 芯片和 Intel 的构建、安装与运行待测。测试包不能替代三平台签收。
4. 当前仅开发分支备份。未改动网页和模型目录服务，无需部署。未合并到 `main`、递增版本、打标签、正式发布或切换下载清单。后续按[发布流程](../版本更新说明.md)单独办理。
