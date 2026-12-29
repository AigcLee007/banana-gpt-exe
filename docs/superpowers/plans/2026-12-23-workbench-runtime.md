# 艾特智绘桌面执行与权限 Implementation Plan

### 2026-12-28 · 当前决定

- [x] 冻结 P07.5，[遗留问题转维护](../../workbench-p075.md)。暂停真实模型验收和 Token 专项，恢复 P08。下方旧记录仅供追溯。

### 2026-12-28 · P07.5 第十四次工程验收

- [x] 文档写入后明确选择交付或恢复工具。三项均交付后，针对重复核验、测试名和文档证据缺失、指定复验误报补入回归。保留原生内核和审批范围。见[第十四次验收](../../workbench-p075.md)。末轮修正仅离线验证，P08 暂停。

### 2026-12-27 · P07.5 第十三次工程验收

- [x] 两项检查后核对 README 缺失证据。连续三轮查阅后提示补交或说明具体缺口，保留版本控制、审批和工具恢复。新增目录保护、聚焦与文档阶段回归。见[第十三次验收](../../workbench-p075.md)。优化后线上效果待验。P08 暂停。

### 2026-12-27 · P07.5 原生内核调用链

- [x] 仅 Codex 编程路径按成功配对省略摘要重复项，压缩后恢复。隔次回退仍指向未交付文档。新增两组原生测试，核对最终无工具答复、验证时序及待办。见[调用链与对照](../../workbench-p075.md)。P08 暂停。

### 2026-12-27 · P07.5 模型与编程权限

- [x] 核对项目绑定、四档审批可用条件和切换 GPT 后撤销写入授权。隔离命令限制继续生效。见[模型与权限验收](../../workbench-p075.md)。P08 暂停。

### 2026-12-27 · P07.5 断线恢复和长上下文

- [x] 绑定续接项目，按本轮文件记录核对版本和编辑指纹，压缩重复工具历史。见[第三次联测记录](../../workbench-p075.md)。
- [x] 核对历史命令退出状态，阻止自动重放不明操作。模型用量不明时锁定当前任务并请求确认。用本机摘要回传缓解长任务请求膨胀。见[终端续接与计费确认](../../workbench-p075.md)。
- [x] GPT-6.3 Astra 8 包工程真实联测 80/80，分段交付、独立构建与报表复测通过。见[第四次验收](../../workbench-p075.md)。
- [x] 长任务规划、写入与检查记忆、循环引导、任务卡和原生核心离线收尾。真实单指令工程独立复验 5 项测试及 13 组外部输入通过，见[第五次验收](../../workbench-p075.md)。
- [x] 额度恢复后单指令完整交付通过。新增 26 次，累计 47/120，模型独立修复测试、交付 README 并总结。独立复验通过，已切换新版体验窗口。见[第六次验收](../../workbench-p075.md)。
- [x] 工作台源码副本两轮单指令联测，首轮完成并独立复验，次轮探索停滞，累计 120/120。文档检查证据、上下文压缩、交替重读提示与隔离服务 Responses 预占对账通过离线测试。见[第七次验收](../../workbench-p075.md)。
- [x] 版本化搜索片段与重复阅读引导。独立源码副本三轮均写入并修复，交叉测试各通过 11 项。新授权 120/120 已用完。见[第八次验收](../../workbench-p075.md)。
- [x] 离线复现压缩后按匹配原文修改文件、测试及构建后计划倒退，保留尚未交付的事项。
- [x] `151e8b1` 自主收尾离线回放通过。保留已验证计划、核对 README、区分文档修改前的验证，预扣失败时显示本地阶段记录。见[离线验收](../../workbench-p075.md)。
- [x] [第九次真实验收](../../workbench-p075.md)三轮独立单指令自主收尾 3/3。实发 122/180 次，验证后共 19 次、128344 Token。未合入副本。
- [x] [第十次真实验收](../../workbench-p075.md)三类任务共 100/180 次，搜索接口自行补齐位置和长度，独立功能复验 3/3，验证后均未重跑命令。
- [x] [多文档离线验收](../../workbench-p075.md)按路径核对交付物，区分不可读与缺失，覆盖跨层解构别名。原生回放拦下提前收尾。五轮可变 JSON 减少 48.8%，实际 Token 待复测。
- [x] [第十一次真实验收](../../workbench-p075.md)三类任务实发 79 次，搜索预扣失败时停用入口。完成独立副本复验和计划被拒后重复读取的离线回放，`3b6eadb` 保留计划纠正提示。
- [x] [第十二次真实验收](../../workbench-p075.md)补充测试密钥额度后，GPT-6.3 Astra 三项各一条指令，独立复验和完整交付 3/3。90 次请求均成功。已核实预扣失败时的错误类别，未取得历史逐笔账本。
- [x] `245d5db` 同版本写入的短摘录及等效回退计划检测。`e990f28` 保留文档写入前后的验证范围和收尾提示，后者仅离线回归。
- [ ] 平均收尾 10.3 次，合计 115442 Token，比第十次少 28.0%。继续减少搜索、订单写文档前后的重复读取，目标平均不超过 5 次、用量减半。单文件禁读范围、上游幂等及实账仍待核对，P08 暂停。

### 2026-12-27 · P07.5 已有项目故障修复

- [x] 在上轮 npm 双包项目副本复现独立交付故障。真实 GPT-6.3 Astra 两轮完成多文件修复、重建及验收。工作台修复授权本机 Node 拒绝 dist 入口的问题，新增失败、两处版本化写入和重建回读回归。见[验收说明](../../workbench-p075.md)。
- [ ] 接续验证中断恢复、重复写入防护及大工程排错。P08 仍暂停。

### 2026-12-27 · P07.5 通用终端与多包项目

- [x] workspace_command 支持目录校验、PowerShell、CMD 控制台、pnpm、Yarn 与 npm 工作区命令。三个双包工程及真实模型 npm 工程均已验收。见[终端说明与联测](../../workbench-p075.md)。
- [ ] 后续可验证 Yarn Berry、长任务断点恢复及跨平台终端。P08 保持暂停。

### 2026-12-27 · P07.5 本机终端

- [x] 授权绑定窗口、任务、目录、模型和账户。project_command 在真实项目根目录执行，使用 Windows 作业对象管理进程树，支持撤权、前台取消和服务停止。增加输出过滤、日志和命令范围测试。见[操作范围](../../workbench-p075.md)。
- [ ] 服务异常恢复和 macOS 仍待验证。通用终端和多包进度见上。

### 2026-12-26 · P07.5 项目审批

- [x] 主进程签发仅当前窗口、工具会话、目录、账户和模型可用的内存授权，复用一次性操作快照、预算和冲突检查。取消、撤销、跨窗口、空任务和真实隔离执行已覆盖。见[操作范围](../../workbench-p075.md)。
- [ ] 待实际网关与跨平台验收。P08 继续暂停。

### 2026-12-26 · P07.5 输入区调整

- [x] 任务桥接透传低、中、高思考强度，主进程校验后仅对 GPT Responses 请求写入 reasoning.effort。权限和预算仍按本轮处理。
- [ ] 真网关推理档位、实际费用与 macOS 体验仍待验证。P08 暂停。详见[工作台进度](../../workbench-progress.md)。

### 2026-12-26 · P07.5 持续执行

- [x] `dae58dd` 删除 Agent 固定轮次、工具次数、累计令牌上限及只读三轮截停。使用模型请求及流式事件重置空闲计时。未放宽权限和单次消息保护。
- [x] 完整工具回合按体积折叠，重复动作与结果形成循环时要求总结。通过真实 Codex 核心 41 次工具调用，Claude 模拟网关 45 次不同文件读取。原问题、计划与最近证据跨压缩保留。
- [x] 续接用加密检查点绑定任务，重新核对授权和目录身份，重读最近文件并标记版本变化。历史审批不能自动执行。
- [x] `46b6ca0` 本轮预算界面、预估与预留、预算暂停、冷启动保留已用和手动续接。详见[验收范围](../../workbench-p075.md)。
- [ ] 真实多模型价格、长时间外场任务与多端账单验证尚待完成。

### 2026-12-26 · 项目只读问答修复（历史）

- [x] `6b56baa` 进度问题优先读最新记录，普通只读调查预留回答机会，终止后禁止工具执行。修正文档认证示例误拦，不放宽凭据过滤。
- [x] GPT-6.3 Astra 桌面模拟网关验证单次请求、超限完整答案和刷新恢复。Claude、Gemini 覆盖预读，额外测试超限摘录和违规调用。见[交接记录](../../workbench-progress.md)。
- [ ] 另行验证真实网关不同模型的回答质量、用量与账单。P07 跨平台和 P06 生产计费仍未验收。

### 2026-12-26 · P07 Windows 电脑操作与 P06 计费保障

- [x] `905f15f` Windows x64 记事本逐项授权和定向控制，通过真实窗口探针与体验包授权前暂停接管测试，见[记录](../../workbench-p07.md)。
- [ ] 继续验证人工授权至项目文件保存回读、多屏和缩放、敏感弹窗、辅助进程签名与 Mac TextEdit。

### 2026-12-26 · 第二阶段，编程执行

- [x] R2/R4 `d2da4c8` 将目录与暂停状态按账户和项目加密保存在本机。切换任务释放当前访问凭证，目标任务保存成功后为其项目重新验证目录和祖先身份。重启自动恢复，路径被替换时要求重新选择。旧版未持久化的绑定首次需重选。
- [x] R2/R4 `39137be`、`ce7c58d`、`aa92340` 在主进程选择说明、清单、入口、中文相对路径和少量源码。项目概览预读最多 3 个文件、24,000 字节 JSON。纯文字请求不声明工具，工具模型可补查。识别到明确拒读的请求会去掉项目摘录和目录工具，持久关闭使用暂停或解绑。
- [x] R2/R4 `ea2f844`、`695e6bd`、`5ac38d7` 为 Codex、Claude、Gemini 接入项目工具。当前已打开的项目默认只读，编辑和命令须另选编程执行并逐项确认。手动操作用 `d5029a8`、`0cf48d9` 共用执行与审批逻辑，独立返回结果。
- [x] R5 在真实 Windows 项目验证文件版本、补丁、Node 进程、测试修复、Git 审阅和重启后撤销。按[第二阶段交付记录](../../workbench-phase-two.md)复验。
- [ ] macOS 写入和进程隔离、完整网络与多平台验证、真实付费线路和安装环境仍待验收。

### 2026-12-26 · 第一阶段，接通智能体

- [x] R1/R3 用已选本站账户和当前任务的加密历史，在主窗口接通原生多轮工具调度。`0eaf229`、`b8dd5ce`、`37903c7`、`1085ed9` 覆盖计划、计算、文字检查、历史查询和本轮授权的资料工具。
- [x] R4 使用固定核心、隔离的临时线程和主进程转发服务。`dd09639`、`ee0a692`、`4293b5f`、`15aeed5`、`5c8215e` 覆盖核心来源、协议、打包、权限变化和指纹检查。真实 Windows 进程通过模拟网关测试。
- [x] R9 `8ccb563`、`7caa399`、`41ef4e4`、`a8ff247`、`5ab977c`、`eace713`、`e9ce754` 覆盖加密检查点、上下文压缩、异常退出、同轮续做和换模型交接。未确认的请求不会在重启时自动发送。执行期间阻止更新安装。
- [ ] 第一期未开放的目录和操作审批在二期接入 Windows。三平台干净安装、物理断电和真实上游中断尚未签收。恢复使用本机可见状态，未复用厂商隐藏线程。详见[交付记录](../../workbench-phase-one.md)。

### 2026-12-25 · 全面迁移，本机阶段

- [x] R1/R3 按账户、会话、原项目和任务隔离后台图片，冷启只恢复待确认参数。跨项目视频可按原回执继续或暂停查询。见[功能对照表](../../workbench-v1-parity.md)。
- [ ] 混合媒体统一调度、远端取消与幂等、强制断电及磁盘耗尽待验。详见[业务验收记录](../../workbench-native-acceptance.md)。

### 2026-12-25 · V1.0 核心创作体验进展

- [x] 按账号、项目和任务加密保存计划、图片、视频与画布表单。切页丢弃费用确认，重启不重放生成。`credentials.test.ts`、`v1-layout` 与 `v1-plan` 核对。
- [x] 本机或文字模型规划，限定图像和视频两种工具。逐步确认、图片串行排队、后台按号续查 H3，任务中心按项目展示。
- [ ] 实际计费查单、用户撤销凭据、跨任务持久调度与崩溃恢复仍需独立验收。参考[对照表](../../workbench-v1-parity.md)。

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 用户只配置本站 Key，在已授权的项目内对话、改代码、运行测试、检查页面和操作指定应用，随时能停止并知道哪些动作已经发生。

**Architecture:** 主进程持有凭据、项目授权、运行日志和最终决策权。Codex 与通用引擎分别在受约束的独立进程工作，文件、命令、预览、系统自动化和插件各有独立权限。界面消费同一串可重放的事件。

**Tech Stack:** Electron 主进程 CommonJS、现有 React/TypeScript、Vitest、SQLite、Codex App Server stdio、原生模型适配器、独立 Chromium 与平台辅助进程。

---

[返回总计划](2026-12-23-workbench.md) · [模型与网关](2026-12-23-workbench-models.md)

## S0 实机记录

- [x] 2026-12-25 [Windows 本机复核](../../workbench-s0.md#windows-本机复核)完成安装包内容核验和 84 项本机专项。Codex 测试宿主的任务、审批、转发前中断和恢复已对账。
- [ ] Windows x64 隔离机安装后复核文件与进程树、两类符号链接、网络和窗口授权。两种 Mac 架构分别实测。在相应平台通过前保持真实本机工具关闭。

## 范围与交付顺序

以 `5e4c1d8` 为仓库调查基点。下文均为拟实施工作，代码块给出优先锁定行为的红绿测试和对应最小契约。**契约测试通过只表示接口可接线，必须另过每节的真机和故障用例。** 所有新增路径相对于仓库根目录。先固定文件边界，除特别说明外，测试文件都放在 `src/workbench/runtime/`，因为 `vite.config.ts` 限定了 Vitest 发现范围。

| 任务 | 依赖 | 预计工程人日 | 独立可验证产物 |
| --- | --- | ---: | --- |
| R0 | 确定事件名称 | 5–7 | 安装版可发起、取消和重放本地无副作用任务 |
| R1 | R0 | 8–12 | 密钥迁移，旧图视频查询不丢失 |
| R2 | R0、R1 | 10–15 | 工作区沙箱、不可复用的审批、越界拒绝 |
| R3 | R0、R1，网关验证与目录 | 8–12 | Claude / Gemini 原生多轮对话与工具回传 |
| R4 | R2，Codex 兼容实测 | 6–10 | 随包运行官方核心，用户无需额外安装命令行 |
| R5 | R2，可与 R3、R4 并行 | 9–13 | 本地文件、终端、Git 变更和安全撤销 |
| R6 | R2、R5 | 6–10 | 隔离网页预览与浏览器自动检查 |
| R7 | R2、R6 | 14–20 | Windows 和两种 Mac 架构的独立应用实操 |
| R8 | R2、R3 或 R4 | 6–9 | 可信扩展发现、安装、调用与撤权 |
| R9 | R0–R8，图视频工具 | 8–12 | 崩溃恢复、并发互斥、更新保护及全链路回归 |

合计 80–120 人日，含桌面子系统集成测试。假设可复用成熟平台隔离实现、有 Windows x64 和两种 Mac 实机。若受限执行或安装版系统授权无法满足下述负例，优先交付已验证能力并标记未通过项，单独重估，不以扩大权限换进度。每个任务先写指定测试，在出现预期红灯后增加最小实现，跑绿，再落实接线和整体验收，单独提交该任务列出的改动。不要整库暂存。

## R0　建立受限 IPC 和可重放事件

2026-12-23 已接通受限的本地自检。仅启用开关且通过 `app://local/index.html` 加载的主框架可启动。主进程只接受固定的虚拟项目、只读权限、空输入和随机任务 ID。未开放项目选择、审批与工具调用，开发服务器无运行桥。SQLite 仅初始化空库 v1，未识别的数据库版本拒绝打开。现有测试覆盖事务回滚、重放、重复或错序事件、终态失败、更新互斥与重启恢复。已在 Windows 隔离目录强制结束自检进程并连续恢复两次，确认中断只记录一次。第二进程退出后首个进程的任务继续完成。仍需真实授权、媒体账本集成及 Mac 验证。

Windows 本地调试包复验方式如下。以独立目录保存输出，避免覆盖现有 release 目录。

```powershell
npm run desktop:pack -- --config.directories.output=output/workbench/r1-verified --publish never
$env:WORKBENCH_PACKED_EXE = (Resolve-Path 'output/workbench/r1-verified/win-unpacked/艾特智绘.exe').Path
try {
  npx playwright test -c e2e/workbench/playwright.config.ts connection.spec.ts recovery.spec.ts runtime.spec.ts --output output/workbench/packed-tests
} finally {
  Remove-Item Env:WORKBENCH_PACKED_EXE
}
```

**新建** `src/workbench/runtime/contracts.ts`、`electron/workbench/ipc.cjs`、`electron/workbench/journal.cjs`、`electron/workbench/runtime.cjs`。**修改** `electron/main.cjs`、`electron/preload.cjs`。现有更新通道在 `electron/desktop-updater.cjs` 中校验来源，可复用主窗口和主框架匹配逻辑。

- [x] 在 `src/workbench/runtime/ipc.test.ts` 写以下测试，执行 `npx vitest run src/workbench/runtime/ipc.test.ts`，首轮应找不到模块。

```ts
import { createRequire } from 'node:module'
import { expect, it } from 'vitest'
const { trusted } = createRequire(import.meta.url)('../../../electron/workbench/ipc.cjs')
it('仅接受安装版主框架，预览页即使使用相同标题也无权限', () => {
  const frame = { url: 'app://local/index.html' }
  const main = { mainFrame: frame, isDestroyed: () => false }
  expect(trusted({ sender: main, senderFrame: frame }, main)).toBe(true)
  expect(trusted({ sender: main, senderFrame: { ...frame } }, main)).toBe(false)
  frame.url = 'http://127.0.0.1:5173/'
  expect(trusted({ sender: main, senderFrame: frame }, main)).toBe(false)
})
```

- [x] 在 `ipc.cjs` 写来源校验并原命令复跑，期望 1 项通过。保留现有 `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`。开发服务器只装测试桥，真实执行在打包或专门的本地安装版调试。

```js
function trusted(event, main) {
  return Boolean(main && !main.isDestroyed() && event.sender === main &&
    event.senderFrame && event.senderFrame === main.mainFrame &&
    event.senderFrame.url === 'app://local/index.html')
}
module.exports = { trusted }
```

- [ ] 在 `contracts.ts` 固化以下接口。与模型子计划 M4 集成时，在同一 `WorkbenchBridge` 追加 `listModels(req: {profileId: string, refresh?: boolean}): Promise<import("../models/selection").ModelDescriptor[]>`。引擎选择使用主进程 `providers/directory.cjs` 的 `resolveModel({profileId,modelId})`。主进程校验字段类型、长度、未知字段、项目归属、线程与模型权限，绑定调用窗口和运行代次。拒绝通过参数注入路径、地址、凭据或任意 IPC 通道。项目 ID 由主进程生成，取消选择返回 null。未选择目录的纯对话可指定虚拟项目，不能使用本机工具。

```ts
export interface WorkbenchEvent {
  runId: string
  seq: number
  kind: string
  payload: Record<string, unknown>
}
export interface RunRequest {
  profileId: string
  modelId: string
  projectId: string
  threadId: string
  runId: string
  input: string
  attachmentIds?: string[]
  mode: 'chat' | 'plan' | 'code' | 'agent'
  permission: 'default' | 'readOnly' | 'ask'
}
export type Decision = { runId: string, approvalId: string, decision: 'accept' | 'decline' }
export interface WorkbenchBridge {
  start(request: RunRequest): Promise<{ runId: string }>
  stop(runId: string): Promise<void>
  decide(answer: Decision): Promise<void>
  replay(runId: string, afterSeq: number): Promise<WorkbenchEvent[]>
  chooseProject(): Promise<{ projectId: string, label: string } | null>
  onEvent(listener: (event: WorkbenchEvent) => void): () => void
}
declare global { interface Window { workbench?: WorkbenchBridge } }
```

- [ ] 在受信 preload 只暴露上面的方法。每个调用使用固定 `workbench:` 前缀加方法名，事件单独用 `workbench:event`，剥离 Electron 事件对象，返回精确退订函数。导航离开、窗口关闭及用户切换使旧订阅和未处理审批失效。Web 降级为已有入口，无桌面执行 API。
- [ ] `journal.cjs` 在 `app.getPath('userData')/workbench/runtime.sqlite` 建单写入队列，先用三种安装包验证 `node:sqlite` 的模块、事务、打包可用性。不可用时切换能在三平台验证的 SQLite 驱动并重新做打包测试。与媒体账本共用连接和事务。迁移在副本试跑，事务内更新版本，数据库失败阻止新执行。

```sql
CREATE TABLE IF NOT EXISTS runs(
  run_id TEXT PRIMARY KEY, project_id TEXT NOT NULL, thread_id TEXT NOT NULL,
  profile_id TEXT NOT NULL, model_id TEXT NOT NULL, state TEXT NOT NULL,
  last_seq INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS events(
  run_id TEXT NOT NULL REFERENCES runs(run_id), seq INTEGER NOT NULL,
  kind TEXT NOT NULL, payload_json TEXT NOT NULL, PRIMARY KEY(run_id, seq)
);
CREATE TABLE IF NOT EXISTS effects(
  run_id TEXT NOT NULL REFERENCES runs(run_id), tool_call_id TEXT NOT NULL,
  state TEXT NOT NULL, result_ref TEXT, PRIMARY KEY(run_id, tool_call_id)
);
```

- [ ] 每个事件事务内递增 `last_seq`、写入已脱敏事件和任务状态，提交后通知；主键冲突不重复执行。补齐日志读写测试，模拟进程在提交前、提交后广播前、重复广播时退出，重放后序号严格递增且事件不重。应用重开先取快照再追增量，遇缺号按 `afterSeq` 补齐。
- [ ] 以 `npm run desktop:pack` 产生的本平台调试包检查主页面收发与取消，预览窗口、子框架、非主窗口伪造请求均应拒绝。提交建议 `feat: add scoped workbench bridge and durable events`。

| kind | payload 最小字段 | 约束 |
| --- | --- | --- |
| `run.started`、`text.delta` | 前者 threadId、modelId、engine，后者 text | 只传用户可见内容 |
| `tool.started`、`tool.progress`、`tool.completed`、`tool.failed` | toolCallId、tool、summary | 输出限长，错误使用公共错误码 |
| `approval.requested`、`approval.resolved` | approvalId、toolCallId、操作摘要或 decision | 绑定本次运行，禁止自动代答 |
| `files.changed`、`terminal.output`、`preview.ready` | 分别为相对路径清单 files、脱敏 text、previewId 和展示用地址 | 预览地址不等于执行授权 |
| `media.updated`、`usage.updated` | mediaTaskId、toolCallId、status、assetIds 或 usage、estimatedCredits | 未知费用不写成零 |
| `run.paused` | reason | 配额、失联、结果未知、权限变化可暂停 |
| `run.completed`、`run.cancelled`、`run.failed` | summary 或 code | 终态互斥，晚到结果只更新独立媒体记录 |

## R1　凭据迁移必须先于真实工具

- [x] 第 47 批 `36742fe` Windows 模拟经典统一账户中途停止、撤权、重启后提示中断并要求重新选择。恢复时未观察到主进程自动 POST。

- [x] 第 46 批 `eaaf063`、`2c397b8` 经典 Agent 显式选择工作台账户统一提交文字、标题与生图。旧配置可为空，失败不回退。仅 JSON，搜索关闭，分开扣费模式仍保留。

2026-12-23 已落实工作台独立凭据库、系统加密失败处理、历史版本引用、断开清除、固定站点模型查询以及本地任务按凭据代次隔离。已将 Codex 提示记忆改成配置 ID 并提升 Zustand 持久化版本至 3，旧提示可能重新出现。这里只清理提示中的冗余凭据，不更改已有配置和任务的认证数据。旧版实际请求尚未迁移，不能宣称全站凭据迁移完成。

第四批在 Windows 原生桌面完成以下准备，实际迁移和请求授权仍按下方未勾选项推进。

- [x] 启动前只读统计旧配置，连接窗口按需检查历史视频。仅用户明确选择时复用当前匹配的本站配置，验证相同 Key 保留草稿和任务。
- [x] 主进程凭据库支持按来源冻结历史版本，覆盖重启、冲突和清除。尚未对存量任务执行冻结。
- [x] 工作区备份按字段筛选元数据，过滤嵌套认证对象，拒绝畸形媒体引用，保留正常文本及文件。

第五批接入手动只读续查。历史记录仍保留旧 Key，首次查询时核对本站任务和当前已加密保存的 Key 后冻结版本，断开工作台时随工作台凭据删除。此流程不覆盖自动轮询和下载。

- [x] 注册固定本站 H3 进度查询，只允许 GET，禁止重定向，丢弃原始响应和错误正文。连接窗口支持选择待处理任务，密钥不匹配时不联网，授权失败提示重新验证。模拟重启仅复用同一快照，不提交生成任务。

第六批接入原生工作台的 H3 自动续查。旧任务记录仍需原 Key，尚未迁移或删除。真实站点的下载响应和跳转方式未核验。

- [x] 打开视频创作页时复用已有恢复循环，本站普通 H3 任务通过主进程 GET 查询和下载。已有快照时校验来源、任务和原密钥，工作台断开后仍用旧任务原密钥，不自动保存新凭据。下载只接收本站直接返回的 MP4 或 WebM 文件头，拒绝重定向，限制 128 MiB 和 120 秒。其他适配器和网页保持原请求路径。

第七批为原生桌面提供按任务主动迁移。未授权的旧任务、旧配置和新建任务维持原流程，尚未全量迁移。仅开启工作台的新版桌面可以恢复加密任务，旧版不能直接续查，暂不支持回滚后重新授权。

- [x] 核对本站 H3 任务与当前持久连接相符，主进程使用系统加密生成只绑定该配置和本地、远端任务 ID 的密文，读回校验成功才交给 IndexedDB 单事务替换。任务自身持有密文，断开工作台不影响恢复。终态移除任务密文，删除记录时一并删除。此前手动查询建立的工作台快照仍按断开连接规则删除。
- [x] 在任务写入队列中处理迁移，保护取消和收藏操作。覆盖读回失败、任务替换、工作台关闭和系统授权不可用。在授权不可用时暂停续查，重新授权后再进视频创作页。

第八批在启用工作台的原生桌面为普通本站 H3 新建任务启用加密。旧版设置仍保留原 Key，提交继续使用现有适配器。授权失败后改为保留任务、显式重新授权。

- [x] 提交前验证系统加密读回，排队记录不写原 Key。提交成功后先保存远端 ID 和待授权标记，再将绑定该任务的密文写回，提交后加密失败不重复生成。远端受理到本地保存 ID 之间仍有中断窗口。
- [x] 已加密任务遇到 401、403 或系统无法解密时暂停。连接窗口使用当前已持久化的本站 Key 发起只读查询，校验响应状态、远端 ID 和连接代次，成功后才替换凭据。失败保留原记录。未覆盖真实网关和旧版本回滚。

第九批处理提交中断。未引入服务端幂等接口或自动发现远端 ID，用户仍需从本站记录取得原 ID，并人工核对时间、提示词。匹配 ID 和访问权限不能证明远端任务对应本地原提示词。

- [x] 本站桌面 H3 提交出现网络中断、超时、5xx、无效响应或冷启动缺失任务 ID 时显示提交结果待确认。已拿到 ID 后写入失败优先重试本地保存，持久失败提供 ID 和手动保存入口，禁止自动重提。
- [x] 视频详情支持用已保存的工作台连接核对用户输入的远端 ID。确认原站点、ID 和授权后，在单个事务中检查重复关联并保存任务密文。仅恢复查询和下载，不发起新的生成请求。

第十批迁移本站 H3 提交。仅启用工作台且非托管的原生桌面客户端使用此路径。旧版配置仍由渲染进程读取并传入原 Key，尚未完成凭据引用迁移。

- [x] 主进程固定向本站 `/v1/videos` 发送一次 POST，校验模型、帧角色及素材，重建 JSON 或 multipart，请求超时 120 秒。首尾帧 JSON 或参考文件合计上限 128 MiB。按本地 ID 取消本次网络请求，不能撤销服务端已受理的任务。
- [x] 发送前在本地 SQLite 原子登记任务 ID 摘要，写入失败不发送，同一 ID 即使重启也不再次发送。收到有效远端 ID 后尝试加密保存回执，保存失败仍返回已知 ID。回执按配置和本地 ID 绑定，7 天内可读，过期密文在下一次登记时清除，保留摘要和登记时间。详情页只预填，关联仍由用户确认并执行只读核对。没有回执时继续手工输入。不同本地 ID 和跨设备请求仍需网关幂等支持。

第十一批为原生桌面本站 H3 提供显式的工作台扣费账户选择。用户未选择时保留原 API 配置，不修改旧设置，其他线路和托管入口不显示该选项。

- [x] 勾选「使用工作台密钥」后，主进程核对系统加密能力，只返回掩码和本次连接的临时账户标识。界面无需旧 Key 即可提交。标识不写入视频任务或草稿，不能与明文 Key 混传。只在内存有效的登录不用于此入口。
- [x] 批次开始前及每个 POST 前分别检查账户。断开、重新连接、切换密钥后旧标识失效，拒绝转用其他账户。请求发出后保留实际提交密钥的任务密文，加密失败则保留远端 ID 并暂停等待授权。已验证模拟换 Key、断开、旧任务续查和任务存储。本站真实计费、Mac 授权与其他线路迁移仍待验证。

第十二批接入原生桌面图库 GPT-Image-2 官转、稳定优质、4K 专线和特价四条本站 Images 线路。仅用户选中「使用工作台密钥」时启用。其他图像协议、Agent、网页和托管配置继续走原路径。

- [x] 主进程向本站固定的 `/v1/images/generations` 和 `/v1/images/edits` 发送 JSON 或表单，校验模型、参数、参考图顺序和遮罩，拒绝重定向。生图临时账户与 H3 分开绑定，连接失效或重选模型后需重新确认。任务只保存工作台标记，不保存临时账户标识或密钥。
- [x] 保留四条线路原有的非流式请求，要求 PNG 的 b64_json，兼容服务端主动返回的 SSE 预览和完成事件。不跟随远端图片 URL。素材合计和响应分别限制 128 MiB，最多 16 张输入图和 1 张遮罩。删除或超时时中止本地请求，主进程最多等待 10 分钟。单进程按本地 ID 防重，禁止工作台任务直接通过旧配置重试。服务端受理后不能保证撤回或退款。
- [x] 模拟 Windows 账户切换、无旧密钥生成、上传参考图编辑、流式回传和入库。遮罩顺序和取消用单元测试验证。未验证真实线路、Mac、跨进程重启查单或服务端幂等。后续仍需迁移其他生图适配器。

第十三批为原生工作台图库接入四条本站 Gemini 原生线路。仅在用户明确选择工作台密钥时启用。网页、Agent、托管配置和旧密钥入口维持原有路径。

- [x] Nano Banana Pro 特价与 2.1 特价支持 1K、2K、4K。主进程固定请求模型，2.1 特价从 `nano-banana-2.1-L` 映射为 `gemini-nano-banana-2.1`。Nano Banana 3 官转与稳定线路沿用目录中的独立前缀和模型 ID，支持 8K、搜索、透明背景、思考等级，8K 禁止分层。
- [x] 主进程校验生成参数、参考图格式和尺寸，仅发送 Bearer 请求头，不将 Key 放入 URL。使用固定的 `generateContent` 路径，不接受任意工具、远程素材、重定向或额外请求字段。响应只返回候选中的 PNG、JPEG、WebP 内嵌图片，最多 32 张，排除思考片段并去重。图库保留每张图的格式和请求尺寸。遮罩编辑提交前拦截并提示改用参考图。
- [x] 模拟验证四条线路参数、失效账户拒绝、超出尺寸限制、多图、重复提交与无效响应。未验证真实网关能否仅凭 Bearer 受理、真实扣费或 Mac 系统授权。T3 与 Visionary 使用独立的 Images 请求体，尚未迁移。

第十四批为原生工作台图库接入 Nano Banana Pro、2.1 各自的官方 T3、官方优质和稳定线路。仅用户明确选择工作台密钥时使用，旧配置、Agent 和网页仍沿用各自的适配器。

- [x] 主进程按线路和尺寸确定计费模型，T3 及官方优质在 4K 使用专用后缀。文生图和参考图均使用 `/v1/images/generations`，由主进程补齐像素、比例和兼容参考字段。稳定线路的文生图走生成接口，参考图改用 `/v1/images/edits` 的 JSON 请求。拒绝 8K、遮罩和远程输入链接。参考图编码合计最多 128 MiB，T3 类最多 16 张，稳定 Pro 和 2.1 分别最多 13 和 9 张，稳定单张解码上限 20 MiB。
- [x] 接收内嵌图片，结果链接复用 `electron/visionary-result.cjs` 限定的两个域名和路径，逐跳检查，下载不发送账户凭据或 Cookie。签名地址不通过 IPC 返回。仅接受 PNG、JPEG、WebP 下载结果，单次下载超时 15 秒。失败不重提，用户需核对本站记录。未验证真实网关、跨重启恢复或其他结果域名。

- [x] 第二十九批 R1 在原生桌面「工作台连接」增加主动余额查询。`queryBalance()` 不接收参数，主进程从当前凭据读取密钥，固定访问本站 `/v1/dashboard/billing/subscription` 和 `/v1/dashboard/billing/usage`，沿用每美元 12.5 积分、分别向下取整和美分兼容。只返回总计、已用、剩余积分。模拟账单异常、密钥同尾号替换、迟到响应与移除通过。未接真实账单，经典设置页和网页仍沿用旧配置。

- [x] 第三十批 R1 在原生桌面经典 Agent 显式选择工作台账户。仅接受既有 `gpt-6-astra` 和 `gpt-6.1-sol`，提交前查询本站模型权限，固定 `/v1/responses` 非流式文字请求，最多 101 条消息、512 KiB 文字。只返回答复正文。模拟测试覆盖多轮、模型变更、账户失效、停止、迟到回复和工具拒绝。工作台与旧配置对话分开，标题本地生成。未验证真实线路和费用。
- [x] 第三十一批 R1 经典 Agent 工作台纯文本请求启用流式返回并兼容 JSON。主进程解析分段 UTF-8，只转发正文，检查完成事件和最终文字，屏蔽跨片段回显的密钥。通过原窗口、请求 ID 和控制器隔离，界面每 40 毫秒合并更新。模拟验证首段可见、手动停止、切换账户、迟到片段、异常截断和旧窗口失效。未验证真实网关。
- [x] 第三十二批 R1 `efcf17b` 在 Windows Electron 模拟网关验证经典 Agent 工作台纯文本对话重载和重启。保留成功历史及已保存的部分正文，空回复和缺少助手消息也显示一次中断提示。重新选账户前禁发，无自动重提，后续请求排除中断轮次。未验证断电、真实计费或 Mac。
- [x] 第三十三批 R1 `bb06efa` 新增显式 `importProfile`。只允许当前本站非托管配置通过专用导入入口，验证后必须持久加密并回读。模拟同 Key 重启重复导入、加密不可用、回读失败回滚。旧配置暂留给依赖它的请求，不代表迁移完成。
- [x] 第三十四批 R1 `0dff2bf`、`0e19530` 新版工作台新增独立加密快照。主进程用系统加密的本地随机值与本站密钥区分工作区，拒绝旧会话写入。未持久授权不启用，断开后保留密文，重新验证同一密钥后恢复。测试覆盖同尾号账户、重启、过期写入、损坏回读和发送前保存失败。
- [x] 第三十五批 R1 `7f09cfa` 将正文拆为独立加密任务行，索引保存项目、草稿、任务属性和正文引用。旧 v1 在首次成功保存时事务迁移，模拟写入失败后可重试。已验证编辑草稿不改正文行、修改一项只替换该项正文、缺行拒绝加载。旧版客户端无法读取 v2。
- [x] 复核 `src/lib/api.ts` 旧余额查询、`src/lib/agentApi.ts` 经典请求、`src/lib/videoApi.ts` 非工作台分支仍使用旧配置，`SettingsModal.tsx` 仍允许显式带 Key 分享。不能统一删除旧密钥。
- [x] 第三十六批 R1 `b7bf920` 设置页显式选择工作台账户额度，通过 `queryBalance()` 使用主进程凭据，无 Key 输入也可查询。失败不回退旧配置，切换配置或关闭设置丢弃迟到结果。网页和手动查询旧 Key 的路径保留。模拟账单通过，未接真实账单。
- [x] 第三十六批 `53352b7` 已保存工作区的当前任务通过 `saveDraft` 单独传输草稿，校验会话、任务、长度、工作区字节上限和敏感输入。保存失败重试全量。Windows Electron 首轮 1 MiB 正文、11 组 IPC 与加密保存往返中位数为完整 24.8 ms、草稿 8.7 ms，复跑分别为 15.9 ms 和 6.1 ms，回读一致。未含渲染耗时。
- [x] 第三十七批 R1 `4e69d58` 经典 Agent 选工作台账户发纯文本时使用固定本站无 Key 配置，不复制旧线路和服务商请求头。保留原资格检查和旧配置，工具、视频等路径仍待迁移。
- [x] 第三十七批 R1 `035accd` 区分重载中断、账户失效和用户停止。重载时即使旧页面先收到中断也保留部分回复，重启后标记中断且不自动重发。Windows 模拟回归后额外连续复跑 3 次通过。
- [x] 第三十七批 R1 `7fa8b33` 通过 `saveReply` 只传末轮新增文字、状态和错误，核对工作区会话、任务、轮数、运行状态、字符偏移及容量。事务失败回滚，未确认、写入重叠或改写已存前缀时回退全量。已测 1 MiB 历史下两段正文间保存草稿和回读。
- [x] 第三十九批 R1 `09cc839` `workspaceStorage.cjs` 保留 v1/v2 读取。运行中使用 v3 加密索引和有序分段，校验账户、任务、父引用、轮数及偏移。最多保留 32 段，下一段或结束时事务合并，所有任务合并后写回 v2。旧客户端无法读未合并的 v3。单测覆盖两个 1 MiB 历史、草稿、重开、回滚、缺段拒绝。`3fe5dcc` Windows Electron 验证 1 MiB 历史下重开、续写和草稿一致。
- [x] 第三十九批 R1 `cf55a1c` 经典 Agent 在新对话中可显式选择工作台账户供 `generate_image`、`generate_image_batch` 使用，复用支持的本站图库线路。工具配置不带旧 Key，对话只保存模式标记，切号或模型不匹配拒绝，结果异常中止后续循环，禁止直接重试。独立纯文本模式保持不变。模拟单测覆盖两类工具，Windows Electron 验证选择及互斥。
- [x] 第四十批 `4a94c54`、`03a799d` 验证经典 Agent 单图、批量工具与不同文字账户的隔离，失败无重发。工具模式的文字、标题和搜索仍待迁移。
- [x] 第 77–79 批 `3a3f601`、`837f8f9`、`8f2e7c5` 记录 1 MiB 长回复写盘耗时，按增量核算 JSON 字节，覆盖跨段代理对、转义和错误字段。Windows 首次持久化前等待系统加密配置写入，强制退出后两次重启验证第 32、33、34 段、草稿和单次中断，无自动重发。
- [x] 第 83 批 `19c6145` 在第 33 段合并删除旧行时结束独立 SQLite 测试进程。重开后完整性通过，恢复 32 段和草稿，再次合并只剩一条 v2 历史。测试编码仅用于合成数据。
- [x] 第 86 批 `61d0fd9` 两个任务交错追加，模拟第 33 段合并写入失败，验证事务回滚、重试与历史行数。所有任务合并后索引才恢复 v2。Windows 强制结束测试进程，连续两次重启保留两个任务的前缀和草稿。
- [x] 第 88 批 `0ce5bdf` 登录验证可独立中止，写入前核对取消状态。取消导入不撤销原账户，旧请求完成不能覆盖重试。连接验证和 Windows 配置等待均有离线用例。
- [ ] 工作区仍限 16 MiB，发送前和元数据变更仍传完整工作区。补充物理断电、Mac 和旧客户端降级验证，尤其是未合并的 v3。
- [ ] 其余 Agent 工具、联网、图像和旧配置迁移仍待完成。

**新建** `electron/workbench/credentials.cjs`、`electron/workbench/transport.cjs`、`src/workbench/runtime/migrateCredentials.ts`。**修改** `src/main.tsx`、`src/store.ts`、`src/videoStore.ts`、`src/lib/apiProfiles.ts`、`src/lib/videoTypes.ts`、`src/lib/videoDb.ts`、`src/lib/localWorkspaceData.ts`、`src/components/SettingsModal.tsx` 和下列请求入口。

- [x] 先写 `src/workbench/runtime/credentials.test.ts`，运行 `npx vitest run src/workbench/runtime/credentials.test.ts`，预期首次缺模块。

```ts
import { createRequire } from 'node:module'
import { expect, it } from 'vitest'
const { snapshot } = createRequire(import.meta.url)('../../../electron/workbench/credentials.cjs')
it('只导出凭据版本引用', () => {
  const result = snapshot({ profileId: 'p', apiKey: 'test-only', headers: { key: 'test-only' } }, 'version1')
  expect(result).toEqual({ profileId: 'p', credentialRef: 'version1' })
})
```

- [x] 给 `credentials.cjs` 先加以下输出投影，原命令跑绿。生产中仅主进程签发引用并验证归属，不能信任界面传来的引用。

```js
function snapshot({ profileId }, credentialRef) {
  if (!profileId || !credentialRef) throw new Error('CREDENTIAL_REQUIRED')
  return { profileId, credentialRef }
}
module.exports = { snapshot }
```

- [ ] 另设 `window.workbenchCredentials.save` 和 `window.workbenchCredentials.remove` 的单向窄接口，只接受可信主框架和用户明确授权的配置变更，不含读取原文方法。主进程用系统凭据能力或 Electron 安全存储加密受限本地库，每个配置、站点来源、历史凭据版本独立。受信界面单向保存，返回掩码和引用，不提供取回原文接口。不可用时允许重新输入后仅在内存使用，不能降级写入明文。Mac 需覆盖当前 ad-hoc 包升级后再次授权、拒绝钥匙串访问的场景。
- [ ] 在 `src/main.tsx` 导入 `startApp` **之前**执行桌面迁移，避免 store 初始化写回。扫描 localStorage 的 `gpt-image-playground`，包括顶层和各 Profile 的 `apiKey`，以及 `src/store.ts:637,1601` 把地址和 Key 拼入的 `dismissedCodexCliPrompts`。将该提示记忆改为按配置 ID 保存。托管配置、普通网页和桌面配置分开验证。
- [ ] 用 `src/lib/db.ts` 既有数据库读取 `videoTasks` 中的 `apiProfile.apiKey`（`src/videoStore.ts:403–442`），按旧任务冻结凭据版本。图库 `tasks` 已有 `apiProfileId`，保留远端 ID、输出引用及历史，清理旧导入中意外夹带的凭据和原始响应里的认证字段。对 `agentConversations`、导入导出包、报错与日志复用同一脱敏出口。不要覆盖用户撰写的正常文字或删除图片。
- [ ] 迁移按「加密写入、读回校验、替换本地记录、清除旧副本、标记完成」推进，分批保存进度。先冻结任务恢复，按存储源做幂等检查。模拟每步断电，重启只补未完成步骤。失败不删源数据、不启用新执行器，提供重试和恢复说明。回滚旧版时要求重新输入，不写回明文。
- [ ] `transport.cjs` 根据注册的 `profileId`、可选 `credentialRef`、`endpointId`、`params` 组装请求，限制协议、站点、路径、方法和重定向。`credentialRef` 只能由主进程解析与传递，挂起的任务按创建时冻结的版本查询。每次确认配置未被替换，跨源下载不携带认证。禁止按 `src/lib/desktopApiFetch.ts` 传入的任意目标注入本站 Key。账单、标题、图片、升级、视频轮询均需从仅检查 `apiKey.trim()` 迁移为识别已保存凭据。
- [ ] 覆盖 `src/lib/api.ts`、`src/lib/agentApi.ts`、`src/lib/openaiCompatibleImageApi.ts`、`src/lib/midjourneyImageApi.ts`、`src/lib/upscaleApi.ts`、`src/lib/falAiImageApi.ts`、`src/lib/videoApi.ts`、`src/lib/videoAdapters/{grok,h3,omni,sd,sdMedia,wan}.ts`，并回归 `src/lib/urlSettings.ts` 的导入和设置分享。SDK 必须持 Key 时移入主进程控制的网络代理，工具进程和网页预览拿不到密钥。运行 `npm test`，模拟密钥不出现在持久化、导出、日志、子进程环境和预览请求中；旧远程任务只读续查，失效提示重授权。提交建议 `feat: migrate desktop credentials and authorize registered requests`。

## R2　工作区边界和一次性审批

- [x] 第二阶段 `projects.cjs`、`codeSession.cjs`、`taskAgent.cjs`、`ipc.cjs` 实际接入目录选择、主窗口校验和项目撤权。工具名称和权限由主进程控制。授权项目内容后才将目录工具交给模型，写入和执行每次单独确认，60 秒有效。操作前复核目录、目标版本、账户、窗口与停止信号。拒绝、超时、重放、任务切换和版本变化均有测试。
- [x] Windows x64 用独立 AppContainer 和作业对象运行隔离副本。实测相邻哨兵文件、IPv4 回环、超时及停止。不可用时没有普通进程回退。早期预检记录保留如下，平台整体签收仍以实机覆盖范围为准。

**新建** `electron/workbench/projects.cjs`、`electron/workbench/policy.cjs`、`electron/workbench/sandbox.cjs`、`electron/workbench/approval.cjs`，由 `runtime.cjs` 统一调用。

S0 第十五批完成离线预检。策略、审批、目录模块各自首次运行均因缺模块失败，随后共 30 项通过。目录测试使用模拟系统对话框和本机临时目录。仅检查已有文件元数据，审批队列仅在内存中存在，默认 60 秒过期。尚未接入运行时、IPC 或真实工具。

S0 第十六批已将项目预检、策略和审批组合为主进程离线授权上下文。只模拟单个已有文件的 read 和 patch。运行时和账户模块提供撤销信号，切项目、登出、停止、日志终态失败和窗口事件都经过测试。选目录对话框及窗口事件用模拟对象，项目元数据来自 Windows 临时目录。两个独立 Node 进程验证旧审批不能跨进程使用。生产 IPC 继续拒绝选目录和审批，未接入工具执行。

S0 第十七批完成离线沙箱预检。审批队列默认保留 60 秒，沙箱授权最多有效 10 秒，两者都有效才能通过。探针必须保持原到期时间，重新申请授权不能沿用已失效的审批。当前没有生产探针，未通过实机验证的平台一律禁用。

- [x] `src/workbench/runtime/sandbox.test.ts` 用模拟 Windows 和 macOS 报告验证任务、项目及账户绑定，缺少进程树、文件或网络隔离证据时拒绝授权。联测预检和审批回复，覆盖时钟回退、到期、探针更新与撤销。运行 `npx vitest run src/workbench/runtime/sandbox.test.ts`，23 项通过。
- [x] 在 Windows x64 临时 AppContainer 和作业对象中验证项目读写、兄弟目录拒绝、子进程继承边界与关闭作业回收进程。脚本 `scripts/workbench/windows-isolation.integration.mjs` 通过 1 项。回环连接只观察到超时，未作为网络隔离证据。
- [x] 第十八批增加 `windows-evidence.mjs` 只读摘要。Windows x64 使用系统 .NET Framework 编译器运行 `node --test scripts/workbench/windows-evidence.test.mjs scripts/workbench/windows-isolation.integration.mjs`，4 项报告测试与 1 项实机测试通过。普通进程前后连接成功，受限进程 3 秒超时。仅检查临时项目及相邻哨兵文件。报告不能用于发放沙箱授权。
- [x] 第十九批 `node --test scripts/workbench/windows-snapshot.integration.mjs` 在 Windows x64 普通进程中验证固定临时项目的 12 个场景。模拟审批等待后逐级打开项目、子目录与目标，检查卷号、文件索引、创建时间、重解析属性、链接数和同一句柄上的 SHA-256。覆盖目录与文件替换、联接点、硬链接、原地改写、文件消失、写入占用、类型变化和超出实验上限 64 KiB。匹配时验证持有句柄期间不能改名或写入，释放后恢复。只回传状态，未接入生产工具。
- [x] 第二十批 `node --test scripts/workbench/windows-review.integration.mjs` 在临时 AppContainer 内联测只读项目、文件身份与内容复核、审批撤销和进程回收。9 个场景通过。使用实际 `authorization.cjs` 和审批队列，租约、项目版本映射、账户和窗口事件由测试提供。受限进程先验证不能创建项目文件，只在独立控制目录写状态。停止、切账户、切项目、窗口销毁均触发关闭作业并释放句柄。单次决策后由测试显式撤权。未向模型返回文件内容。
- [x] 第二十一批 `node --test scripts/workbench/windows-review.integration.mjs` 在等待审批及持有句柄时分别测试断线、指令截断后断线、无输入超时、半条指令超时、非法指令和主控异常退出。诊断协议只接受有换行的短指令。超时测试缩短为 1.5 秒，不修改产品审批时限。崩溃测试由独立监护进程强制结束持有作业的测试主控，等待受限进程退出并清理临时配置。12 个新增场景均确认文件能再次写入和改名。未模拟整个桌面应用崩溃或断电。
- [x] 第二十二批在固定临时项目增加一层 `workspace`，普通进程与 AppContainer 均识别保留原项目、仅替换上层目录的情况，旧审批被拒绝。普通进程另测指回原目录的联接点。暂停在上层句柄打开后、项目打开前，实测仅请求属性仍允许改名，追加 `FILE_LIST_DIRECTORY` 后本机拒绝上层及项目改名，释放后恢复。仅诊断脚本向临时目录授予读取权限，不能据此开放用户项目的上层目录。
- [x] 第二十三批在 Windows 临时项目中由作业主控独占上层目录检查职责。首次检查后释放句柄，等待审批结束时重新打开并核对身份，持有到工作进程退出。目录消失、替换或改成联接点时未发出复核指令。AppContainer 只读测试项目，无法列出上层目录、读取上层哨兵文件或写入项目。控制目录独立可写。异常退出后验证上层目录可改名。仍为固定样例，项目内获授的读取范围大于单个目标文件。
- [x] 第二十四批 `windows-review.integration.mjs` 移除对整个临时项目的读取授权。主控在审批前读取固定样例计算指纹，复核期间锁定目录及文件。Node 联测在 `auth.resolve` 接受后发送一次 `read`，主控复制同一只读句柄给受限进程。实测句柄内容正确、写入拒绝，交付前后无法按路径列目录或读取目标、邻居及模拟 `.env`。文件消失或占用、目标变化、提前或重复读取均无新增交付。仅为固定样例，租约与版本映射仍为模拟，诊断主控信任测试管道。
- [x] 第二十五批验证受限进程取得句柄、核对长度后等待读取时的回收。新增 10 项覆盖任务、账户、项目、窗口撤权，以及断线、截断、超时、半条指令、重复交付和主控崩溃。检查进程退出、读取标记未产生、文件与上层目录恢复改名。`consume` 是协作测试的同步点，句柄交付时已具备读取能力，无法依赖此同步点约束其他程序或撤回已读内容。
- [x] 第二十六批 `authorization.cjs` 增加只读审批 `prepareRead`，消耗审批回复后返回一次性检查函数，在交付指令发送前复核目标版本、策略和租约。`windows-review.integration.mjs` 使用 `sandbox.cjs`、模拟时钟和能力报告，覆盖审批中到期、交付前墙钟或单调时钟到期、关闭租约、停止任务、作业或网络证据失效、检查文件期间到期。8 个新增场景均未交付句柄。未开放生产 IPC。
- [x] 第二十七批 `sandbox.cjs` 复核后按两种时钟剩余时间的较小值向下取整。Windows 离线主控在回复 `match` 前开始计时，复制只读句柄前检查 UTC 和单调计时，保守计入整个往返。实测剩余 100 毫秒、延迟 200 毫秒补换行时拒绝交付，另拒绝 7 种无效期限。检查和 `DuplicateHandle` 仍非原子操作，未开放生产工具。
- [x] 第二十八批 Windows `review-split` 主控确认收到读取指令前缀后，模拟停止任务、账户或项目撤权、窗口销毁、主框架导航、渲染进程退出和输入断连。撤权时关闭未写完的管道，不再拼接 `stop`。7 个中断场景均未交付句柄，锁释放且工作进程退出，正常分段补全的只读对照通过。仅用于离线联测。
- [x] 第 71 批 Windows 独立专项 88 通过，2 项跳过。验证相邻目录拒绝和进程树退出。`354d41e` 校验 Electron 工作台开关、渲染沙箱、上下文隔离和原始 IPC 不暴露。
- [ ] 文件与目录符号链接实验因本机创建权限不足跳过，需在具备权限的 Windows 环境复跑。继续验证其他重解析类型、网络限制、安装包和 macOS 隔离。路径预检结果不能作为打开文件的授权。

- [x] 编写 `src/workbench/runtime/policy.test.ts`，运行 `npx vitest run src/workbench/runtime/policy.test.ts`，预期首次缺模块。

```ts
import { createRequire } from 'node:module'
import { expect, it } from 'vitest'
const { verdict } = createRequire(import.meta.url)('../../../electron/workbench/policy.cjs')
it('拒绝越界，计划模式不产生文件，审批不能提高授权上限', () => {
  const req = { mode: 'plan', permission: 'default', tool: 'patch', allowed: true }
  expect(verdict(req)).toBe('deny')
  expect(verdict({ ...req, mode: 'agent' })).toBe('ask')
  expect(verdict({ ...req, mode: 'agent', tool: 'read', allowed: false })).toBe('deny')
  expect(verdict({ ...req, mode: 'agent', tool: 'new-tool' })).toBe('deny')
})
```

- [x] 给 `policy.cjs` 增加最小决策函数并复跑。此处 `allowed` 必须由主进程综合项目、工作区、账户、模型、系统权限、预算和沙箱状态计算，IPC/模型不能提供。

```js
function verdict({ mode, permission, tool, allowed }) {
  if (allowed !== true || !['plan', 'agent', 'code'].includes(mode)) return 'deny'
  if (!['default', 'readOnly', 'ask'].includes(permission)) return 'deny'
  if (['read', 'diff', 'list'].includes(tool)) return permission === 'ask' ? 'ask' : 'allow'
  if (mode === 'plan' || permission === 'readOnly') return 'deny'
  const review = ['patch', 'shell', 'gitWrite', 'network', 'browser', 'desktop', 'media', 'mcp', 'export']
  return review.includes(tool) ? 'ask' : 'deny'
}
module.exports = { verdict }
```

- [x] 第三十六批 R2 `e1cf8c0` 主进程 `projectSelection` 绑定当前工作区会话与任务。用临时目录、模拟对话框验证切换、归档、重开、完整保存失败和登出均撤销既有预检及待返回对话框。固定项目保留预检。未开放渲染端选择、读写或执行。
- [x] 第三十七批 R2 `d142283` 系统选框绑定主窗口。主进程持有临时路径，校验工作区会话和当前任务，只回传名称。撤销、离开、重开和切换后丢弃迟到结果。Windows 联测使用模拟选框，真实文件工具仍关闭。
- [x] 第三十八批 R2 `ed3b5e7` 的 `previewProject` 仅接受当前会话和任务。限制首层最多检查 200 项、返回 50 项，过滤点开头、部分敏感名称、链接和多硬链接文件。预览前后复核目录链身份，撤销后丢弃迟到结果。Windows 验证临时目录替换、junction、硬链接、上限和拒绝渲染端路径。仅限元数据展示，不提供原子隔离或文件访问授权。
- [x] 第 80–81 批 `bcc9513`、`f014eb3` 区分扫描与显示上限，关闭目录后逐项复查可见条目。已测千项目录、过滤后截断、文件被编辑、替换或新增硬链接时丢弃预览并撤销绑定。路径复查不能提供原子隔离。
- [ ] `chooseProject` 继续验证主进程持有的根目录与真实文件身份。拒绝以磁盘根、凭据目录、系统目录或未授权的其他项目作为普通输入。检查规范路径、目标父目录、符号链接、NTFS junction、重解析点、大小写和重命名竞态。执行前重验文件身份，无法证明目标仍在范围内则拒绝。
- [ ] 默认项目读仅限已选项目的非敏感文件。对话模式禁本机工具；计划模式可分析和生成变更建议，不创建文件。写入、命令、上传、外发、付费、系统控制分别展示目标、参数、差异、费用、权限及实际影响。审批记录绑定运行、工具调用、参数、目标状态、时限和窗口；参数变化、超时、重放、取消、撤权必须拒绝。对外提交、删除与支付永远保留单次确认。
- [ ] Windows 选用受限令牌、文件访问边界与作业对象控制进程树，macOS 评估受限 helper 或隔离虚拟环境，分别验证目录读取、写入、网络和进程控制。单设工作目录、限制命令名称或 Electron 渲染沙箱均不能作为命令隔离证据。无法建立隔离时保留只读分析与差异预览，禁止执行。
- [ ] 用临时项目、兄弟目录和唯一测试哨兵文件验证两个引擎、MCP、定时任务与子进程均不能读取或覆盖兄弟目录、权限库、系统配置；网络默认拒绝，审批后只允许指定目标。拒绝或停机后没有子进程继续写入。保留各平台脱敏审计和拒绝截图。提交建议 `feat: enforce project scopes and single-use approvals`。

## R3　通用引擎与原生多轮

- [x] 第 46 批 `agent-tools.spec.ts` 隔离验证经典 Responses 两次生图回传及后续历史。通用引擎和其他协议仍待接入。

- [x] 第四十二至四十四批 `8a167b1`、`db02e7a`、`4e05f9e` 在 `agentText.cjs` 复用受限纯文本调度。三个适配器分别校验 Responses 完成事件、Messages 内容块与 end_turn、Gemini 唯一候选与 STOP。仅提交成功历史与当前问题，复用主进程停止、超时、分片凭据保护。`general.test.ts` 离线验证 18 项。
- [x] 第 48–50 批 `e012021`、`7f8ebff`、`69712e8` 主进程三协议工具定义、原生回传和多轮调度。`general.test.ts` 等 3 文件 51 项通过，使用模拟网关与测试执行器，未增加 IPC。按每轮返回用量累计后检查预算，不能提前保证真实费用上限。
- [x] 第 51–54 批 `db361de`、`8cff8ce`、`e5754a6`、`74d7c99` 在主进程用 Ajv 校验可信定义及整批参数。失败通知同批执行器取消，忽略迟到结果。三协议用量不明时停止，切换任务或项目后旧调用失效。离线定向测试分别通过 49、52、68、84 项。取消依赖执行器配合，已发生的操作无法撤回。
- [x] 第 56–60 批渲染进程离线示例复用 WorkbenchEvent，验证乱序、停止、失败与暂停后继续。未开放 IPC 或真实本机工具。
- [x] 第 61–65 批 `4774319`、`a7bbeb8`、`8899106`、`1a92c37`、`5a49ea0` 将固定离线示例接入主进程 SQLite 日志，校验主框架、运行编号与情景，验证缺口补齐、重启中断和禁止自动重发。
- [x] 第 75 批 `5f36bde` 复现暂停后强制退出时 SQLite 有记录、终端无提示。示例启动和暂停时刷新 DOM 存储。独立测试进程被强制关闭后连续两次启动，只有一次中断，无二次执行。物理断电待测。
- [x] 第 76 批 `1d66c19` 主进程限制固定示例的任务归属，切走再返回须手动继续暂停项。17 个名额满时同事务取消同账户最早创建的暂停项并新建，冲突回滚。覆盖暂停、恢复、取消、完成写入失败与重启重读。仅模拟写入故障。
- [ ] 补真实断电测试。四种固定示例未连接通用引擎。
- [x] 三协议本站成功路径见 [M0](2026-12-23-workbench-models.md)。工作台已接入暂停恢复、界面进度、同一轮的模型切换和可见上下文。原生工具块只在本次执行内沿用。
- [ ] 完成 M0 剩余的受限分组和真实路由验收。需要保留供应商原生会话的场景另行验证。

**新建** `electron/workbench/general.cjs`、`electron/workbench/providers/messages.cjs`、`electron/workbench/providers/gemini.cjs`、`electron/workbench/providers/responses.cjs`。网关子计划已定义的目录和传输代码直接复用，禁止在 UI 各写一套。

- [x] 在 `src/workbench/runtime/general.test.ts` 验证缺少工具能力时不提交请求，运行 `npx vitest run src/workbench/runtime/general.test.ts` 通过。

```ts
import { createRequire } from 'node:module'
import { expect, it } from 'vitest'
const { canUseTools } = createRequire(import.meta.url)('../../../electron/workbench/general.cjs')
it('允许原生 Messages 工具，拒绝不支持工具的聊天线路', () => {
  const m = { modelId: 'test', displayName: 'Test', protocol: 'messages', capabilities: ['text','stream'], engines: ['general'] }
  expect(canUseTools(m)).toBe(false)
  expect(canUseTools({ ...m, capabilities: ['text','stream','tools'] })).toBe(true)
})
```

- [x] 写 `general.cjs` 初始能力判断，原命令复跑通过。模型来自主进程按 Key 与渠道筛选的目录。

```js
function canUseTools(m) {
  return m.engines.includes('general') && ['responses', 'messages', 'gemini'].includes(m.protocol)
    && ['text','stream','tools'].every(x => m.capabilities.includes(x))
}
module.exports = { canUseTools }
```

- [x] 实现独立适配器的请求组装、流解析、调用结果回传和用量映射。Responses 保留调用 ID，Messages 匹配 `tool_use`、`tool_result` 和原始内容块次序，Gemini 按当前线路保留完整原生函数调用部分、签名及结果。原生历史仅留在本次调度，返回可见文字和用量统计。
- [x] 无工具能力时仅开放对话，按登记的线路能力使用流式请求。参数完整且收到原生完成事件才可调度工具。每轮检查运行代次、预算、时间和取消，工具结果与请求匹配后反馈给同一路线。达到限额暂停，不自动切换模型。
- [x] 换模型保留可见问答、资料摘录、计划、工具结果摘要和请求记录。当前任务重新授权后可查阅项目文字资料。
- [ ] 原生持久会话映射、跨厂商文件句柄移交未开放。当前使用任务和轮次关联各次执行。
- [ ] 离线测试分别回放三家脱敏样本，覆盖 UTF-8 分片、并发乱序结果、同一 ID 重播、中途断流、超额和主动取消。联网验收复用网关子计划的许可测试账户，三家各完成一次「读项目 → 生成差异 → 授权写入 → 回读验证」，记录模型、协议、工具调用数、耗用和停止原因。提交建议 `feat: run provider-native multi-turn tool sessions`。

## R4　集成 Codex App Server

以下代码块是立项示例。实际实现由 `codex.cjs`、`codexStream.cjs` 和 `coreBinary.cjs` 分工，测试见 `codexHost.test.ts`、`codexStream.test.ts`、`scripts/workbench/codex-host.integration.mjs`。

- [x] 锁定[三平台版本、来源、声明和校验值](../../licenses/workbench-runtime.md)。构建按架构校验后作为 `extraResources` 随包，运行只用对应资源的绝对路径，启动前重新校验，失败不搜索全局安装。
- [x] 主进程为单轮创建临时配置和本机回环服务。通过 stdio 初始化、启动临时线程、开始轮次、映射增量、分派已登记动态工具、中断并关闭。本站凭据只由主进程用于请求本站。未授权的程序、文件和联网工具均拒绝。
- [x] 在体验版校验 Responses、Codex 能力及核心状态。核验失败不自动改为普通对话。菜单和错误提示引导用户自行选择可用项。

**新建** `electron/workbench/codex.cjs`、`electron/workbench/codex-events.cjs`、`build/workbench-binaries.cjs`、`docs/licenses/workbench-runtime.md`。**修改** `build/desktop-updates.cjs`、`.github/workflows/desktop-build.yml`。

- [ ] 将网关 M0/M1 结果固化为引擎允许名单。在 `src/workbench/runtime/codex.test.ts` 写测试，执行 `npx vitest run src/workbench/runtime/codex.test.ts`，首轮模块缺失。

```ts
import { createRequire } from 'node:module'
import { expect, it } from 'vitest'
const { launch } = createRequire(import.meta.url)('../../../electron/workbench/codex.cjs')
it('运行独立 app-server，不能传入不支持的协议', () => {
  const m = { protocol: 'responses', engines: ['codex'], capabilities: ['text','stream','tools'] }
  expect(launch(m)).toEqual(['app-server'])
  expect(() => launch({ ...m, protocol: 'messages' })).toThrow('CODEX_UNAVAILABLE')
})
```

- [x] 实现基础参数选择并复跑测试。未通过线路不隐藏失败原因，只在用户确认且通用引擎验证可用时新开通用会话。

```js
function launch(m) {
  if (m.protocol !== 'responses' || !m.engines.includes('codex') ||
      !['text','stream','tools'].every(x => m.capabilities.includes(x))) {
    throw new Error('CODEX_UNAVAILABLE')
  }
  return ['app-server']
}
module.exports = { launch }
```

- [ ] 在没有全局 Node、Codex 或上游账号的干净安装环境中完成首轮，覆盖 Windows x64 与 macOS 双架构。
- [ ] 原生线程持久化和写入审批须配合 R2 单独验证。当前仅开放本阶段的受限工具，原生审批请求一律拒绝。
- [ ] 统一执行策略取产品策略与引擎限制的交集。原生内置命令、写文件、网络访问必须逐项验证可限制、可观察、可中止，否则关闭该能力。产品工具通过受限适配器或 MCP 接入同一审批与账本，不能绕过 R2。真实测试拒绝一次写入后文件不变，再批准一次完成测试；断进程后恢复原线程不重复写入。提交建议 `feat: bundle gated Codex app server for desktop`。

## R5　文件差异、终端和 Git

**实际文件** `electron/workbench/tools/` 下的 `files.cjs`、`terminal.cjs`、`git.cjs`、`WindowsFiles.cs`、`WindowsTerminal.cs`，以及 `electron/workbench/checkpoints.cjs`、`codeSession.cjs`、`localCode.cjs`。

- [x] `src/workbench/runtime/checkpoints.test.ts` 覆盖自有改动、人工变动、其他运行号和未知版本，已通过。实际复验可运行 `npm test -- src/workbench/runtime/checkpoints.test.ts`。

```ts
import { createRequire } from 'node:module'
import { expect, it } from 'vitest'
const { canUndo } = createRequire(import.meta.url)('../../../electron/workbench/checkpoints.cjs')
it('只撤销当前仍匹配的自有改动', () => {
  const p = { runId: 'r1', afterVersion: 'v2' }
  expect(canUndo(p,'r1','v2')).toBe(true)
  expect(canUndo(p,'r1','human-change')).toBe(false)
  expect(canUndo(p,'r2','v2')).toBe(false)
})
```

- [x] 实现检查并复跑。版本由执行层生成，含目录、文件身份及内容指纹。系统确认前筛查冲突，逐项恢复前重新检查路径、权限和版本。

```js
function canUndo(point, runId, currentVersion) {
  return point.runId === runId && Boolean(point.afterVersion) && point.afterVersion === currentVersion
}
module.exports = { canUndo }
```

- [x] `f5d1781`、`cc6118b`、`d935f4d` 支持 UTF-8、BOM、换行处理、唯一文本替换及新建。Windows 在 NTFS 事务内检查句柄和内容再写入。授权前展示补丁，提交前加密记录原文与版本。
- [x] `c874416`、`118236a`、`3d8abe2`、`68aaefd` 支持无 Git 的本地快照、同轮连续修改合并、重启撤销和部分失败反馈。实测未刷新时在外部追加文字，只撤销仍匹配的文件。大补丁可按需读取，记录有容量上限。
- [x] `47ef638`、`b521917`、`4e16bf7`、`5b64d60` 支持结构化 Node 命令、进程树限制、实时 stdout/stderr、停止、耗时和退出码。标明跳过文件、零测试、失败统计及截断。模型与本地输出分别限长。
- [x] `6cdbfba`、`5d92720`、`63ba742` 只读处理标准 Git 工作区，分开列出暂存、未暂存、未跟踪和工作台修改，显示行数和补丁。整目录删除、BOM、换行规则和原始行数已覆盖。修复、复测、人工追加及撤销后验证原有改动和索引字节。
- [ ] 其余文件编码、macOS、依赖安装、服务端口释放及更广泛的进程与网络验收保留。暂存、提交、分支切换或推送须单独授权，当前工作台没有提供这些操作。

## R6　隔离预览与网页操作

- [x] P05 静态子场景 `f531290` 仅编译受限标签，使用禁止脚本、限制资源来源的 Chromium iframe 检查 1280 和 390 两种宽度，回读解码与试播状态。未开放任意 URL 或站点服务，下列 R6 通用原生预览任务保留。

**新建** `electron/workbench/preview.cjs`、`electron/workbench/tools/browser.cjs`、`src/workbench/runtime/previewBounds.ts`。

- [ ] 在 `src/workbench/runtime/preview.test.ts` 先写 URL 入口测试，执行 `npx vitest run src/workbench/runtime/preview.test.ts`，首轮缺模块。

```ts
import { createRequire } from 'node:module'
import { expect, it } from 'vitest'
const { samePreview } = createRequire(import.meta.url)('../../../electron/workbench/preview.cjs')
it('只放行本次启动的回环服务', () => {
  expect(samePreview('http://127.0.0.1:5400/',5400)).toBe(true)
  expect(samePreview('http://127.0.0.1:5401/',5400)).toBe(false)
  expect(samePreview('app://local/index.html',5400)).toBe(false)
})
```

- [ ] 写初筛并原命令复跑，端口来自受信进程实际绑定记录，停止后立即失效。

```js
function samePreview(raw, port) {
  try {
    const u = new URL(raw)
    return Number.isInteger(port) && port > 0 && port <= 65535 &&
      !u.username && !u.password && u.origin === new URL('http://127.0.0.1:' + port).origin
  } catch { return false }
}
module.exports = { samePreview }
```

- [ ] 右侧预览使用隔离 `WebContentsView` 和独立临时会话，禁 Node、主窗口 preload、持久 Cookie、特权协议、弹出窗口及默认下载。主进程限制导航、重定向、子资源、WebSocket 和其他端口，外部站点另获批准。切换标签、弹窗审批、收起预览时隐藏原生视图，缩放改变后重算位置。用户项目不能通过预览读取桌面 API 或主体窗口会话。
- [ ] 单独隔离的 Chromium 自动化环境按同一网络策略执行开页、查找、输入、点击、截图和断言。用真实文件夹里的示例站点验证桌面和移动尺寸切换、刷新、自动化任务与右侧展示的是同一份构建。端口占用时重新分配，禁止接管无关服务。页面里的指令视为不可信数据，不得自行触发上传、提交或命令。
- [ ] 人工触发页面重定向、下载、访问另一回环端口和发送 IPC，全部拒绝。服务停止后 UI 显示已停止，不能继续显示“运行中”。提交建议 `feat: isolate preview and browser tools`。

## R7　真实操作系统窗口控制

**新建** `electron/workbench/tools/desktop.cjs`、`native/workbench/windows/WindowAgent.csproj`、`native/workbench/windows/Program.cs`、`native/workbench/macos/Package.swift`、`native/workbench/macos/Sources/WindowAgent/main.swift`。**修改** `build/workbench-binaries.cjs`，按 R4 的安装包边界安装辅助进程。

- [x] 编写 `src/workbench/runtime/desktop.test.ts`，运行 `npx vitest run src/workbench/runtime/desktop.test.ts`，首轮缺模块。

```ts
import { createRequire } from 'node:module'
import { expect, it } from 'vitest'
const { actionable } = createRequire(import.meta.url)('../../../electron/workbench/tools/desktop.cjs')
it('焦点转移、截图过期、敏感输入全部停止', () => {
  const permit = { target: 'w1', frame: 7 }
  const live = { target: 'w1', frame: 7, sensitive: false, granted: true }
  expect(actionable(permit, live)).toBe(true)
  expect(actionable(permit, { ...live, target:'w2' })).toBe(false)
  expect(actionable(permit, { ...live, frame:8 })).toBe(false)
  expect(actionable(permit, { ...live, sensitive:true })).toBe(false)
})
```

- [x] 实现单次动作前检查并复跑。此处 `target` 需包含系统进程身份和窗口生命周期，`frame` 为当前观察版本。

```js
function actionable(permit, live) {
  return live.granted === true && live.sensitive === false &&
    Boolean(permit.target) && permit.target === live.target &&
    Number.isSafeInteger(permit.frame) && permit.frame === live.frame
}
module.exports = { actionable }
```

- [ ] 先针对 Windows x64 做授权窗口的 UI Automation 读取、定位和动作执行，再完成 macOS arm64/x64 的辅助功能接口和按需屏幕录制授权。优先结构化控件，必要时才获取授权窗口截图并单独说明发送范围。默认不上传整屏、不存截图、剪贴板或键入原文。权限被拒时允许其余工作继续并提供系统授权入口。
- [ ] 分开授权观察、截图上传、点击、键入与文件保存。拒绝密码区域、支付凭据、系统授权弹窗、管理员窗口和未授权软件。置顶显示正在控制的目标、暂停和紧急停止，人工接管、失焦、窗口遮挡、DPI 变化或窗口身份失效均先暂停再重新观察。所有动作有超时、步数限制和脱敏审计，不复用历史点击。
- [ ] 真机用记事本 / 文本编辑创建空白文档，在授权窗口输入指定测试句，确认后另存到项目目录，回读校验。第二次中途切换到另一窗口并按停止，另一窗口不应收到任何字符。复测 Windows 100%/150% 缩放、多屏、Mac Retina、首次拒绝及重启升级后的权限失效。浏览器自动化成功不能替代本项。提交建议 `feat: add consented Windows and macOS window actions`。

## R8　MCP、Skills 与工具授权

- [x] 2026-12-29 · `3acf9d0` 固定本地 MCP 文字统计服务。先授权当前资料，再显式连接、列出工具并点击统计。只向子进程传正文，主进程校验协议版本、工具名和返回的数值，5 秒超时，响应上限 8192 字符。通过实际 stdio 进程和桌面验证。超时、断开、错误工具名、过大输出、撤权和旧句柄有回归。关闭面板断开 MCP，重新打开需要重新连接。
- [ ] 仅开放随应用提供的服务。未开放自定义命令、第三方安装或远程连接，未把工具交给模型自动调用。

- [x] 2026-12-28 · P08 首批。内置「项目资料汇编」绑定当前会话、项目和任务。主进程只读取授权的不可变副本，每次运行核对授权号与项目。撤权、切换任务或移除已选资料使旧授权失效。没有为技能开放命令、写项目、网络或模型工具。注册表交集函数单独测试，当前内置技能直接通过资料存储核对项目。
- [ ] 统一外部注册表、受限 MCP 接入、安装生命周期及媒体技能仍待完成。

**新建** `electron/workbench/tools/registry.cjs`、`electron/workbench/mcp.cjs`、`electron/workbench/skills.cjs`。

- [x] 编写 `src/workbench/runtime/registry.test.ts` 并执行 `npx vitest run src/workbench/runtime/registry.test.ts`，首轮缺模块。

```ts
import { createRequire } from 'node:module'
import { expect, it } from 'vitest'
const { effective } = createRequire(import.meta.url)('../../../electron/workbench/tools/registry.cjs')
it('技能不能扩大项目授权', () => {
  expect(effective(['read','shell','desktop'],['read','shell'],['read'])).toEqual(['read'])
})
```

- [x] 在 `registry.cjs` 求授权交集并复跑。
- [ ] 外部工具的最终动作仍须经过 R2 审批。

```js
function effective(requested, project, installed) {
  return [...new Set(requested)].filter(x => project.includes(x) && installed.includes(x))
}
module.exports = { effective }
```

- [ ] 统一注册产品内置工具和 MCP 工具，固定来源、版本、名称空间、参数与返回值上限、超时和取消语义。MCP 本地进程走同一受限执行器，远程连接使用独立授权，禁止透传本站 Key。技能只可描述流程，导入技能不自动执行命令或安装依赖。扩展更新新增权限须重新授权。
- [ ] 对无害本地测试工具做安装、列举、调用、超时、断开、撤权、卸载及重启测试，旧会话再次调用应失败。模拟工具输出诱导扩大权限、覆盖内置工具、跨项目读取，均无副作用。首个内置技能串联授权项目读取、素材生成和预览，图视频调用使用相同工具编号和计费账本。提交建议 `feat: register scoped MCP tools and skills`。

## R9　恢复、中断、并发与升级保护

- [x] 2026-12-29 · `9ee618e` 在主进程统计文档转换、MCP 连接及调用，渲染层报告空闲也不能覆盖。测试用模拟更新器确认忙时拒绝，撤权后丢弃迟到结果，显式重试才走安装。连接空闲不阻止更新。
- [x] 2026-12-29 · `482f8fa` 安装前复核文件，阻止并发安装和校验期间开始的任务。损坏缓存要求重新下载，同步报错和异步失败均有回归。
- [x] 2026-12-29 · 更新器按卷估算下载、临时和安装空间，安装前复查。写入交接记录后模拟退出，旧版启动要求重新检查并确认，新版启动清除记录。NSIS 空间拦截及隔离重装通过。
- [x] 2026-12-29 · 恢复已落盘未改名记录，启动自动检查与手动提前检查去重，保留安装确认。Windows 本机及托管机均通过三轮写入首文件后异常退出、受控重装。
- [ ] 硬断电以及程序缺失后的自动恢复待验。Intel Mac 托管迁移通过，Apple Silicon 复测待分配，签名和真实钥匙串待核。

**新建** `electron/workbench/recovery.cjs`、`electron/workbench/locks.cjs`。**修改** `electron/main.cjs`、`electron/desktop-updater.cjs`、`src/lib/desktopUpdater.ts`、`src/lib/desktopWorkActivity.ts`、`src/lib/desktopUpdateController.test.ts`。

- [ ] 编写 `src/workbench/runtime/recovery.test.ts` 并执行 `npx vitest run src/workbench/runtime/recovery.test.ts`，首轮缺模块。

```ts
import { createRequire } from 'node:module'
import { expect, it } from 'vitest'
const { recover, busy } = createRequire(import.meta.url)('../../../electron/workbench/recovery.cjs')
it('不重放未知扣费或写入，界面空闲不能覆盖后台忙碌', () => {
  expect(recover({ state:'dispatched' })).toBe('pause')
  expect(recover({ state:'dispatched', remoteId:'job' })).toBe('query')
  expect(recover({ state:'completed' })).toBe('reuse')
  expect(busy(false, 1)).toBe(true)
  expect(busy(false, 0)).toBe(false)
})
```

- [ ] 写恢复分类，原命令复跑通过。`remoteId` 仅在存在受验证的只读查询能力时由相应工具提供。

```js
function recover(effect) {
  if (effect.state === 'completed') return 'reuse'
  return effect.state === 'dispatched' && effect.remoteId ? 'query' : 'pause'
}
function busy(rendererBusy, activeLeases) {
  return rendererBusy !== false || activeLeases !== 0
}
module.exports = { recover, busy }
```

- [ ] 每次副作用先用 `(runId,toolCallId)` 占位、落实审批后写 `dispatched`，再外部执行；结果落库后才通知。中断后复用结果、只读追查或等待用户核实，未知写入、扣费、提交、按键均不自动重试。等待审批时崩溃须作废原审批。停止本地任务与远端已受理任务分开显示，远端仍在运行时不假称已取消。
- [ ] 对同一项目的并发写操作上锁，多任务可并行只读，独立写入可使用单独工作区。桌面输入全局独占。子 Agent 和定时任务继承更严格的预算与权限，不能替用户批准。重启后启动新的执行代次，旧响应不能覆盖新状态。
- [ ] 保留 `src/lib/desktopUpdater.ts` 现有图片、视频、Agent、上传判断。主进程独立统计执行租约（审批、命令、浏览器操作、原生控制、迁移及写入），不被渲染层的 `setBusy(false)` 覆盖。安装锁与新任务接收原子互斥。应用退出先撤权、结束进程树、关闭预览再落终态。更新安装仅由用户明确点击发起。
- [ ] 依次执行 `npx vitest run src/workbench/runtime src/lib/desktopUpdateController.test.ts`、`npm test`、`npm run build`、`npm run desktop:pack`，预期均退出 0。分别在安装版测试关闭窗口、任务中断、更新下载完成后仍有工作、结束后显式安装、无网重启、同任务双击与重复工具回调，确认不丢作品、不重复计费。提交建议 `test: enforce recovery and update interlocks`。

## 联调证据与交付边界

- [x] Windows 离线 · `3cb31f9`、`c0be38f`、`5253a93` 验证账户分区、项目文件加密、有效任务核对和延迟结果自动入库。`66624b6` 隔离工作台专用原件。见[原生功能验收清单](../../workbench-native-acceptance.md)。图片历史与媒体原件仍使用浏览器本机存储，不作为全库加密或物理断电验收。

- [ ] 以总计划批准的三张图核对「云岫茶社」操作链。真实运行使用同一已授权项目，逐项核对实际文件、测试退出码、预览源、账单与事件。示意图里的数字和名称只在视觉夹具固定，线上按实际返回展示。
- [ ] 在 `docs/releases/workbench-runtime-acceptance.md` 保存每个平台和架构的构建提交、核心版本、授权状态、正反例编号、脱敏日志摘要、结果和已知限制。至少覆盖拒绝、取消、崩溃、凭据轮换、离线、配额和恢复。外部模型与系统权限未实测的行单独标明，不作通过处理。
- [ ] 失败回退按「停发新任务 → 等待或停止已有执行 → 释放权限和进程 → 关闭故障工具或引擎 → 恢复已验证配置」执行。保留素材、用户文件、账本和加密凭据，不把未完成动作自动转给另一个引擎。生产发布与版本清单严格按总计划及 [版本更新说明](../../../版本更新说明.md) 处理。
