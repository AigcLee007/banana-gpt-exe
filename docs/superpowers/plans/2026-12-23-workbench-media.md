# 艾特智绘工作台 · 创作工具与复合任务 Implementation Plan

### 2026-12-25 · 全面迁移，本机阶段

- [x] C2/C3 已接入 Sunburst、Nano Banana 3 高级项、Midjourney 原单查询、Seedream 双线、Grok、Omni、SD Media。支持历史归档、项目文件摘录、图文复用与项目视频转参考。见[功能对照表](../../workbench-v1-parity.md)。
- [ ] 特定格式与调色、线上多图产物、临时公开上传链路、真实价格和异常账单待验。详见[业务验收记录](../../workbench-native-acceptance.md)。

### 2026-12-25 · V1.0 核心创作体验进展

- [x] 新版 GPT 图片遮罩与画质、图片压缩和批量转码、H3 多参考及估价联动、截帧、本机画布转参考图与项目文件统一整理。离线协议与本机解码见[对照表](../../workbench-v1-parity.md)。
- [ ] 上游输出格式、Midjourney、非 H3 适配器、真实成片与账单、超大素材及断电恢复待验。

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让 GPT、Claude、Gemini 在同一项目里调用图片、视频和文档工具，把结果交给代码和浏览器工具继续工作，并保留现有创作入口与历史。

**Architecture:** 主进程统一核权、核价、登记任务和分发事件。现有图片与视频适配器继续处理模型差异，原文件仍由现有素材库管理。工作台只保存引用，授权导出时才生成一份项目文件。

**Tech Stack:** React、Zustand、TypeScript、IndexedDB、Electron、SQLite、Vitest、Node 测试运行器。

---

[返回总计划](2026-12-23-workbench.md) · [最终界面验收基准](../specs/2026-12-23-workbench/README.md) · [模型与网关](2026-12-23-workbench-models.md) · [执行器与权限](2026-12-23-workbench-runtime.md)

## 边界与依赖

C1 已完成旧版数据基线和媒体投影契约测试，路由与运行时联调待验收。按仓库 `5e4c1d8` 设计。建议安排 22–31 人日，其中 C1 为 2–3 人日，C2–C3 为 5–7 人日，C4–C5 为 7–9 人日，C6 为 5–8 人日，C7 为 3–4 人日。估算假设通用任务管理、桌面打包和三家原生协议由其他子计划提供。可先用替身完成目录、报价与故障测试，接入真实计费依赖网关实测。

| 责任 | 新增位置 | 复用和修改的现有位置 |
| --- | --- | --- |
| 模式隔离、项目素材绑定 | `src/workbench/media/contracts.ts`、`src/workbench/media/assets.ts` | `src/App.tsx` 的模式分发、`src/store.ts` 的清理与恢复、`src/videoStore.ts`、`src/videoAssetStore.ts` |
| 账本、费用与事件 | `electron/workbench/media/ledger.cjs`、`electron/workbench/media/schema.sql`、`src/workbench/media/quote.ts` | 运行时提供的 `electron/workbench/journal.cjs`、`credentials.cjs` 和 `transport.cjs`，均在 `electron/workbench/` |
| 图、视频工具 | `src/workbench/media/image.ts`、`src/workbench/media/video.ts`、`electron/workbench/media/tools.cjs` | `src/lib/api.ts`、`src/lib/imageApiShared.ts`、`src/lib/videoApi.ts`、`src/lib/videoModels.ts` 及 `src/lib/videoAdapters/` |
| 隔离导出与文档 | `electron/workbench/media/export.cjs`、`electron/workbench/documents/` | 执行层授权的项目目录、审批和审计机制 |
| 复合场景验证 | `scripts/workbench/yunxiu-e2e.mjs`、`src/workbench/media/journey.test.ts` | 主计划的桌面测试启动器和三张验收图 |

### 统一工具约定

主进程从当前会话注入 `projectId`、`threadId`、`runId`、`toolCallId`、`profileId`、`modelId`，不得采信模型返回的归属信息。这里的 `modelId` 是主对话模型。生成任务另记已获授权的 `mediaModelId` 和线路，不覆盖用户的默认模型。

| 工具 | 模型可传的参数 | 返回及限制 |
| --- | --- | --- |
| `generate_image` | `prompt, mediaModelId, size, count, referenceAssetIds` | 每个计费单元单独登记；返回本地任务号，完成后返回全部素材 ID |
| `generate_video` | `prompt, mediaModelId, mode, duration, resolution, referenceAssetIds` | 先返回任务号，生成和下载分阶段展示 |
| `get_media_task` | `mediaTaskId` | 只读本地状态；后台按模型间隔轮询，同一任务同时最多一个请求 |
| `export_asset` | `assetId, relativePath` | 仅向已授权工作区写入；返回相对路径、实际 MIME 与字节数 |
| `read_document`、`write_document` | 读取用 `relativePath`；写入用 `relativePath, format, blocks` | 仅读写当前项目授权文件，向模型返回必要文本或输出路径 |

- [x] 第三十九批兼容验证 `cf55a1c` 经典 Agent 单图和批量工具支持显式工作台生图账户。复用已支持的图库适配器，单测验证失效拒绝与失败不自动重发。新版工作台媒体工具注册和真实扣费仍待验证。
- [x] 第四十批 `4a94c54`、`03a799d` 用隔离的 Windows Electron 配置导入模拟账户。旧文字账户调用工具，图片走工作台账户。单图一次，批量两次，模拟 502 后停止，断开后禁止继续发送。未核实实际账单。

四个媒体工具统一注册到受控工具集合。简易 Agent 仍使用自己已有的 `generate_image`、`generate_image_batch`、`continue_generation`。禁止把两个同名工具同时发给同一轮模型。工具参数按白名单拒绝额外字段。新旧工作区切换、模型改选及重启不得改变已提交任务所使用的 `credentialRef`。

## C1 · 固定旧入口和数据基线

**改动点**　`src/App.tsx:76,211–228`、`src/types.ts:6,192`、`src/store.ts:3968,4327`。新增 `src/workbench/media/contracts.ts` 与同目录 `contracts.test.ts`。

- [x] 在干净的测试用户目录中先跑 `npm test -- src/store.workspaceHydration.test.ts src/store.test.ts src/videoStore.test.ts src/videoAssetStore.test.ts src/lib/agentApi.test.ts`。记录现有失败；用测试数据预置收藏、遮罩、Agent 分支、视频草稿及未完任务。不要清空使用者的浏览器数据。
- [x] 先在 `contracts.test.ts` 固定原生任务投影及终态契约。运行 `npm test -- src/workbench/media/contracts.test.ts`，预期缺少 `./contracts`。

```ts
import { expect, it } from 'vitest'
import { canPublish, type MediaProjection } from './contracts'

it('生成完成且素材可读取才允许在工作台展示成功', () => {
  const task: MediaProjection = {
    toolCallId: 'c', mediaTaskId: 'm', status: 'saving', assetIds: ['a'],
  }
  expect(canPublish(task)).toBe(false)
  expect(canPublish({ ...task, status: 'done', assetIds: [] })).toBe(false)
  expect(canPublish({ ...task, status: 'done' })).toBe(true)
})
```

- [x] 在 `contracts.ts` 建立窄类型。
- [ ] 运行时以 `WorkbenchEvent` 的 `kind = 'media.updated'` 携带此投影，`runId` 和单调递增 `seq` 由公共日志层补齐。前端按 `runId + seq` 去重，检测间隙后从日志补播。

```ts
export type MediaProjection = {
  toolCallId: string
  mediaTaskId: string
  status: 'approval' | 'reserved' | 'submitting' | 'unknown' | 'polling'
    | 'saving' | 'done' | 'failed' | 'canceled' | 'needs_auth'
  assetIds: string[]
  estimatedCredits?: number
  progress?: number
}
export function canPublish(task: MediaProjection) {
  return task.status === 'done' && task.assetIds.length > 0
}
```

- [ ] 通过 UI 子计划的工作台路由接入。保持旧 `AppMode`、原 `sourceMode` 和旧持久化键，允许在设置中返回旧界面。旧 Web 版继续显示图库、视频、简易 Agent。工作台不得挂载第二套原输入栏、详情弹窗、轮询器和更新监听器。
- [ ] 切换四个工作区并重启，核对旧输入框草稿、参考图、收藏、历史任务数量及原模型线路。工作台关闭时复跑首条命令；开启时加跑契约测试，全部通过后拟提交 `test: preserve studio flows and define workbench media events`。

2026-12-23 验证记录：隔离临时用户目录和内存存储，旧版 5 文件 196 项全部通过。新增契约测试先确认缺少 `./contracts`，实现后连同旧版 6 文件共 208 项通过。覆盖三种旧模式切换时的收藏、进行中任务和 Agent 分支，以及重载后的遮罩、参考图和视频草稿。尚未验证四工作区的桌面重启。

## C2 · 素材权限与数据保留

**改动点**　`src/workbench/media/assets.ts`、`assets.test.ts`、`src/store.ts:893,2139,2774,4889,4945`、`src/lib/videoDb.ts:51`、`src/videoAssetStore.ts`。现有库 `src/lib/db.ts:8–60` 为 IndexedDB v9，不提升旧库版本来保存工作台私有状态。

- [x] 第 99 批 `cbcb6fd` 添加 `assets.test.ts`。首次因模块缺失而失败，补齐实现后与视频、工作区回归共 5 文件 16 项通过。

```ts
import { it, expect } from 'vitest'
import { resolveAsset } from './assets'

it('同名素材不能跨项目引用，失效记录不回填', () => {
  const ref = { projectId: 'tea', assetId: 'a', storage: 'images' as const, storageId: 'h' }
  expect(resolveAsset(ref, 'tea', true)).toEqual(['images','h'])
  expect(resolveAsset(ref, 'other', true)).toBeNull()
  expect(resolveAsset(ref, 'tea', false)).toBeNull()
  expect(resolveAsset({ ...ref, removedAt: 0 }, 'tea', true)).toBeNull()
})
```

- [x] 第 99 批写入 `assets.ts`。`resolveAsset` 检查引用和项目，`resolveOwnedAsset` 按图片 `image:` 和视频 `media:` 分别核对现有本机归属。仅为离线测试的独立函数，未向界面或 IPC 开放。
- [ ] 从可信主进程取得已授权的项目绑定，与页面 `src/lib/portalAssetOwnership.ts` 联合校验。`allowed` 不能来自模型或任意 IPC 参数。本机归属表缺少记录时沿用旧库兼容行为，不能据此推断项目授权。

```ts
export interface AssetLink {
  projectId: string
  assetId: string
  storage: 'images' | 'media'
  storageId: string
  removedAt?: number
}
export function resolveAsset(link: AssetLink, projectId: string, allowed: boolean) {
  if (!allowed || link.projectId !== projectId || link.removedAt != null) return null
  return [link.storage, link.storageId] as const
}
```

- [x] 第 100 批 `64b1000` 在 v1 日志库增建 `project_assets`，以当前登录和任务作用域绑定，重启保留移除标志，双项目引用、换号和旧日志升级测试通过。仅主进程内部可用。
- [x] 第 105 批 `5c18eaa` 两种桌面入口共用只读删除检查，覆盖单图、视频及封面、批量清空。保存中暂缓清理，读取失败保留并警告。跨库并发保护和完整旧库引用核对待补。
- [x] 第 106 批 `9655f87` 使用浏览器 IndexedDB 验证按已授权引用读取历史图、旧视频和封面元数据，跳过已移除记录，不复制源文件。尚未连接界面或批量写回项目。
- [ ] 完成项目素材实体接入与历史回填。已在 C3 的日志库新增项目引用表，主键为 `(projectId, assetId)`，索引为 `(storage, storageId)`。记录来源任务、输出序号、所属账号、MIME、宽高、时长和封面引用。同一原始素材可由多个项目显式引用，不复制大图。历史图片通过 `ensureGalleryImageAsset` 接入，历史视频经 `normalizeVideoAsset` 接入；恢复时跳过已移除记录。
- [ ] 在启动孤图清理前先读取全部有效的项目引用及尚未提交完成的临时引用；对 `src/store.ts` 各删除入口和 `deleteMedia` 统一检查。若引用索引无法读取，保留文件并报告索引故障。仅解除最后一个项目绑定也必须核对原图库、视频、草稿和 Agent 的引用。
- [ ] 用一个相同图片绑定两个项目，删除一个会话、重新开启客户端、删除另一个项目，依次验证源图可读、封面可读、未跨项目泄露。运行 `npm test -- src/workbench/media/assets.test.ts src/lib/videoAssetBridge.test.ts src/lib/videoAssetLibrary.test.ts src/store.workspaceHydration.test.ts src/videoAssetStore.test.ts`。拟提交 `feat: bind studio assets to projects without duplicating media`。

- [x] 第 108–110 批 `46b4ad6`、`435cd04`、`a791396` 通过当前会话和任务读取本项目未移除的绑定，每组 12 项。本机复核归属、分辨率和存储记录，按需显示缩略图及视频封面。界面未开放绑定操作。
- [x] 第 112–113 批 `6a8178b`、`e8816a0` 在同一主进程登记删除中的源、封面及整库清空，覆盖重叠操作、窗口归属、事务失败和重开日志。丢失结束通知时保持拦截至进程退出。仍需覆盖多进程和删除后使用过期验证结果绑定的情况。
- [x] 第 117 批 `e3df03e` 项目面板读取原件前后分别复核主进程返回的项目、素材和存储标识及本地归属。过期绑定不可打开，切换项目卸载播放器。覆盖本地 PNG、WebM 和撤销绑定，未涉及跨进程删除互斥或新增绑定。
- [x] 第 114–115 批 `f6a52f5`、`0b748ff` 对本地 WebM 解码并按需回填视频索引和 JPEG 封面。IndexedDB 事务复核移除状态、来源时间、类型、大小和可用哈希，保留已有字段，不重写媒体原件。
- [x] 第 118 批 `e188c27` 两个 Node 进程共用 `runtime.sqlite.retention`。删除登记与绑定提交在同一独立库上串行，经典模式只读运行日志。仅原进程和窗口能结束删除。绑定前清理已确定退出的进程记录，无法确认时保留保护。`bind(verify)` 在调用可信校验回调前取得版本，回调结束后复核任务和版本。期间任何删除开始或结束均需重新校验，包括无关素材。旧版客户端不参与保护，不能据此推断降级安全。
- [x] 第 118 批 `130d9c5` 按当前项目已绑定清单逐页检查去重，复用历史图片索引和视频封面修复，不复制原件。中途停止不回滚已完成的索引修复。切换任务丢弃旧进度。统计表示本次读取的条目，列表并发修改时需重新检查。
- [x] Windows 离线 · `8b340ad`、`403f840`、`5253a93`、`66624b6` 实测原生图片参考、部分失败和取消，H3 文生、单图、首尾帧与重启播放。项目图片可复用作参考图和视频首帧。自动绑定限定当前任务、原件摘要、短时单次许可，重复核对原件。
- [ ] 真实付费出图、视频、查单和商业线路授权待验。图片中断后禁止自动重新提交。
- [x] 第 146–150 批 `d5e4cbe`、`d8aadfd`、`d98e0a9`、`c5dd8f4` 复核项目原图后作为背景，PNG / JPEG 导出，静态海报转无声 VP8 WebM，导出前校验尺寸和时长。用户可显式将成片及索引写入同一事务，未自动绑定项目。缺索引 WebM 绑定后重启可读。
- [x] 第 121–125 `84c6cfb` 至 `1714ba6` 缺索引视频显式绑定补录、不可用说明、本机分页、当前组筛选及下载前复核。136–145 `b276b79` 至 `02a2cab` 离线图片与短片组件单测通过，未接模型。
- [x] 第 120 批 `810622b`、`4a5b65d` 隔离预加载读取本机未托管原件并解码，主进程在 bind 回调内经单次消息端口重新校验预览摘要、当前会话与任务。相同项目跨任务去重。仅显式重选恢复已解除的本机引用，普通回放仍不可恢复。离线 PNG、WebM 与双项目视频重启验证通过，未测试删除整个项目。
- [ ] 接入未绑定历史实体迁移和其他视频格式。缺少稳定时间和大小时仅在内存预览。相同时间、大小且无哈希的替换仍需更强的来源标识。

## C3 · 扣费确认、去重和故障恢复

- [x] 2026-12-26 · 本机图片、视频确认仅能使用一次，支持单批预估上限，按项目提示未决请求。离线测试覆盖拒绝、超限、提交后断流和重启。跨进程预算和上游幂等仍待完成。

**改动点**　新增 `electron/workbench/media/schema.sql`、`ledger.cjs`、`ledger.test.cjs`、`src/workbench/media/quote.ts`、`quote.test.ts`。复用 `src/lib/bananaModels.ts:446–480`、`src/lib/videoModels.ts:380–404`。SQLite 沿用运行时连接和写队列。打包时同步纳入 SQL 文件。

- [x] 第 101 批 `7ada54c` 验证缺模块后补齐实现，两个测试通过。在 `quote.test.ts` 写入下列测试，运行 `npm test -- src/workbench/media/quote.test.ts`，预期缺少报价函数。

```ts
import { expect, it } from 'vitest'
import { reserve } from './quote'

it('未知报价、超支与小数积分', () => {
  expect(reserve(10000, 2500, 7.5)).toBe('allow')
  expect(reserve(10000, 2501, 7.5)).toBe('over')
  expect(reserve(10000, 0, 0)).toBe('unknown')
  expect(reserve(10000, 0, undefined)).toBe('unknown')
})
```

- [x] 第 101 批在 `quote.ts` 定义展示逻辑，按十进制移位再向上取整。
- [ ] 主进程依据获准费率与标准化参数独立复算，不能直接使用页面传来的数字。以下整数单位是千分之一积分，超出精度的价格按上限取整。

```ts
export function reserve(limit: number, usedAndHeld: number, credits?: number) {
  if (![limit, usedAndHeld].every(v => Number.isSafeInteger(v) && v >= 0)) return 'unknown'
  if (credits == null || !Number.isFinite(credits) || credits <= 0) return 'unknown'
  return Math.ceil(credits * 1000) <= limit - usedAndHeld ? 'allow' : 'over'
}
```

- [ ] 严格区分整组计费、按张计费、按秒计费、固定请求价、参考素材成本与数量。Midjourney 一组按 `pricePerTaskCredits`，禁止把一组按一张收费。缺少真实时长或额度时显示「价格未知」，预算受限的任务暂停。约定超支、换线路、上传至第三方、批量加量均重新确认。单独显示文本用量、媒体预估、实扣及未结算任务；只有账单回执可以标为实扣，余额差不能替代回执。
- [x] 第 102 批 `e33db8c` 用 `ledger.cjs` 实现恢复决策。测试放在 `src/workbench/media/ledger.test.ts` 随 Vitest 运行，避免测试进入桌面包。首次缺模块，补齐后通过。

```js
const test = require('node:test')
const assert = require('node:assert/strict')
const { recover } = require('./ledger.cjs')
test('不确定提交和已受理任务都不重发', () => {
  assert.equal(recover('submitting', null), 'reconcile')
  assert.equal(recover('submitting', 'remote-a'), 'poll')
  assert.equal(recover('saving', 'remote-a'), 'save')
  assert.equal(recover('canceled', 'remote-a'), 'stop')
})
```

```js
function recover(status, remoteTaskId) {
  if (['done','failed','canceled'].includes(status)) return 'stop'
  if (status === 'needs_auth') return 'reauthorize'
  if (status === 'saving') return 'save'
  if (remoteTaskId) return 'poll'
  if (['unknown','polling','submitting'].includes(status)) return 'reconcile'
  return 'review'
}
module.exports = { recover }
```

- [x] 第 103 批 `b939211` 创建 `workbench_media` 和两个唯一约束，按账号、项目、任务只读恢复未结束记录。测试使用本机临时库，未接远端。
- [x] 第 104 批 `b91ddc6` 在已有 `project_assets` 上迁移 `media_task_id` 和输出序号唯一索引，校验账号、项目、任务、来源运行及保存状态。移除后仍阻止重复登记，历史无任务号的引用保留。
- [x] 第 116 批 `f6a2019` 使用离线审批记录验证 `BEGIN IMMEDIATE` 内按运行锁额、扣除已有占用和实扣、核验模型及价格版本、重复动作返回原任务号、撤销及账号变化拒绝。两个日志连接顺序争用同一额度，未发起网络请求。批准记录仅由测试写入，规范请求生成、审批入口、真实提交与对账仍未接通。
- [ ] 每次付费请求由主进程分配独立 `mediaTaskId`，一轮工具产生多个计费请求时先拆分并固定 `ordinal`，同一个请求返回多张图片只登记一笔。

```sql
CREATE TABLE IF NOT EXISTS workbench_media (
  mediaTaskId TEXT PRIMARY KEY, projectId TEXT NOT NULL, threadId TEXT NOT NULL,
  runId TEXT NOT NULL, toolCallId TEXT NOT NULL, ordinal INTEGER NOT NULL,
  profileId TEXT NOT NULL, credentialRef TEXT NOT NULL, mediaModelId TEXT NOT NULL,
  adapter TEXT NOT NULL, requestRevision TEXT NOT NULL, approvedActionId TEXT NOT NULL,
  remoteTaskId TEXT,
  status TEXT NOT NULL, heldMilli INTEGER NOT NULL CHECK (heldMilli >= 0),
  chargedMilli INTEGER, localTaskId TEXT NOT NULL,
  UNIQUE (runId, toolCallId, ordinal), UNIQUE (runId, approvedActionId, ordinal)
);
CREATE TABLE IF NOT EXISTS project_media (
  projectId TEXT NOT NULL, assetId TEXT NOT NULL, ownerId TEXT NOT NULL,
  storage TEXT NOT NULL CHECK (storage IN ('images','media')), storageId TEXT NOT NULL,
  mediaTaskId TEXT, outputIndex INTEGER, metadataJson TEXT NOT NULL, removedAt INTEGER,
  PRIMARY KEY (projectId,assetId), UNIQUE (mediaTaskId,outputIndex)
);
CREATE INDEX IF NOT EXISTS project_media_storage ON project_media(storage,storageId);
```

- [ ] 在日志事务中锁定本次预算、复核审批快照、比较不可变规范请求、登记任务并提交事务，之后才发送请求。计费字段保留批准时的模型、版本与价格依据；审批快照不得包含凭据。重复调用返回原号，传入参数不同则拒绝。同一动作因换模型或重连生成新 `toolCallId` 时，根据已批准的动作编号找回原 `mediaTaskId`，只有用户新发起的「重新生成」才能开新账。
- [ ] 先提交 `submitting`，再调用远端，拿到远端号后立即写入。断线且无远端号时标为 `unknown`，保留预算占用，提示「可能已扣费，正在核对」，只能查询账单或人工核对。若网关已验证支持幂等键，发送同一 `mediaTaskId`。不能以本地去重宣称上游恰好一次收费。
- [ ] 覆盖双击、两个并发工具共用最后一笔额度、撤销审批、账号切换、下载失败、进程在受理后退出。断言并发重复仅有一次生成 POST，已受理后的恢复为零次生成 POST。复跑两条测试命令，拟提交 `feat: persist approved media dispatch and reconcile uncertain submissions`。

## C4 · 生图和素材保存

**改动点**　`src/workbench/media/image.ts`、`image.test.ts`、`electron/workbench/media/tools.cjs`、`src/lib/api.ts:20`、`src/lib/imageApiShared.ts:44`、`src/store.ts:3645,4327`、`src/lib/db.ts:393`。

- [ ] 写入 `image.test.ts`，运行 `npm test -- src/workbench/media/image.test.ts`。首次预期找不到 `saveImages`。

```ts
import { expect, it } from 'vitest'
import { saveImages } from './image'
it('按原顺序登记模型实际返回的全部图片', async () => {
  const ids = await saveImages({ images: ['a','b'] }, async (url, index) => index + ':' + url)
  expect(ids).toEqual(['0:a','1:b'])
  await expect(saveImages({ images: [] }, async () => '')).rejects.toThrow('未返回')
})
```

- [ ] 在 `image.ts` 拆出保存步骤，将每个结果和输出序号传给同一持久化函数，避免在失败重试时新建工具调用。

```ts
import type { CallApiResult } from '../../lib/api'
export async function saveImages(
  result: CallApiResult, persist: (url: string, index: number) => Promise<string>,
) {
  if (!result.images.length) throw new Error('未返回图片')
  const ids: string[] = []
  for (const [index, data] of result.images.entries()) {
    const id = await persist(data, index)
    if (!id) throw new Error('图片未写入素材库')
    ids.push(id)
  }
  return ids
}
```

- [ ] 从当前图库流程提取无界面依赖的请求构造与结果入库。固定参数克隆和模型 ID，调用 `callImageApi`，禁止向用户正在编辑的输入框写入参数并模拟点击。桌面模式替换请求末端为运行时签发的窄能力调用，旧版 `apiKey.trim()` 校验改为检查凭据引用，Web 保持原鉴权。禁止将工作台打开任意域名的能力交给自定义配置。
- [ ] 将图片计费拆分点与真实 POST 对齐。尤其核对多张并发、接口降级自动重试、Midjourney 整组及自定义异步任务。对工作台禁用可能产生第二次计费的隐式重发。使用 `onMidjourneyTaskEnqueued` 在轮询前持久化任务号，恢复走 `resumeMidjourneyTaskId`。Fal 和自定义队列必须经原恢复路径续查；未验证的工作台线路不开放，原图库路径保留。
- [ ] 每张最终图先经 `storeImage(data, 'generated')`，写入原 `TaskRecord.outputImages`，再调用 `ensureGalleryImageAsset` 和 C2 的引用登记。接入素材前检查真实解码、权限和 `removedAt`。流式中间图只供预览；不足张数时显示实际结果，不自动补单。SQLite 与 IndexedDB 无跨库事务，先登记稳定 `localTaskId`，每次储存后更新原记录。重启按原任务找回结果并补齐缺失引用，不能用新请求替代丢失图片。
- [ ] 用固定图样本验证透明、参考图、遮罩、多张和异步恢复。运行 `npm test -- src/workbench/media/image.test.ts src/lib/api.test.ts src/lib/agentApi.test.ts src/lib/midjourneyImageApi.test.ts src/lib/midjourneyFast.test.ts src/lib/falAiImageApi.test.ts`，预期旧请求参数不变，桌面日志不含原始凭据。拟提交 `feat: connect image tools to gallery persistence`。

## C5 · 异步视频、取消与恢复

- [x] 2026-12-26 · 网络恢复时已受理视频按原号查询，跳过手动暂停任务。独立体验包重启未新增 POST。

**改动点**　`src/workbench/media/video.ts`、`video.test.ts`、`src/videoStore.ts:397–462,574–667`、`src/lib/videoTypes.ts:12,82`、`src/lib/videoApi.ts:124–180`、`src/lib/desktopWorkActivity.ts`、`src/lib/desktopUpdater.ts:39`。

- [ ] 在 `video.test.ts` 固定五秒短片预检。运行 `npm test -- src/workbench/media/video.test.ts`，预期缺少 `planClip`。

```ts
import { expect, it } from 'vitest'
import { planClip } from './video'
it('保留活动线路的 5 秒需求，禁止偷偷切换时长', () => {
  expect(planClip('MiniMax-H3', 5).duration).toBe(5)
  expect(() => planClip('MiniMax-H3', 99)).toThrow('时长')
  expect(() => planClip('missing', 5)).toThrow('线路')
})
```

- [ ] 在 `video.ts` 先完成验收样例的图生视频校验。上线时按实际选定的 `mode`、分辨率、参考项、数量和账号权限逐项检查。被规范化后与用户要求不同的字段必须返回审批界面。

```ts
import { getVideoModelDefinition, isVideoModelUnavailable, normalizeVideoParams } from '../../lib/videoModels'
export function planClip(model: string, seconds: number) {
  const def = getVideoModelDefinition(model)
  if (!def?.modes.i2v || isVideoModelUnavailable(model)) throw new Error('线路不可用')
  const params = normalizeVideoParams({ duration: seconds, n: 1 }, model, 'i2v')
  if (params.duration !== seconds) throw new Error('不支持此时长')
  return params
}
```

- [ ] `generate_video` 通过 `resolveVideoAssetToMediaReference` 获取已授权的参考图。只传活动模式需要的帧和素材。将 `videoStore.ts` 的提交逻辑提取成接收显式输入的函数，原草稿和工具共用。已有 `queueTaskWrite`、`startPolling`、`getActiveTask` 仍负责串行落库、轮询和取消代次。保留 h3、grok、omni、sd、wan、sdMedia 六个适配器。
- [ ] 顺序为预检与审批 → 本地记录 → 单次提交 → 保存 `remoteTaskId` → 返回 `mediaTaskId` → 定时查询 → 下载 → 本地校验与保存 → 生成封面与项目引用 → 发完成事件。运行时代理对旧视频全部适配器统一处理鉴权，拒绝向第三方直链注入站点凭据。不要因为工作台与视频页同时打开而启动第二套轮询。
- [ ] 区分本地停止、上游已取消、远端已成功但下载失败。后两者不得自动再生成。历史恢复条件从 `t.apiProfile` 调整为桌面有效引用或 Web 原配置，冻结的凭据失效显示「重新授权」。下载或保存中断后重查原号；本地已储存时复用 `outputVideoId`。迟到的回调不可恢复已删除任务，清理前核查共享引用。
- [ ] 等待审批、提交、轮询、下载、导出等执行中的工作向主进程汇报忙状态；明确暂停并写完恢复点后才可释放。执行 `npm test -- src/workbench/media/video.test.ts src/videoStore.test.ts src/lib/videoApi.test.ts src/lib/videoApiCancellation.test.ts src/lib/videoModels.test.ts src/lib/desktopUpdater.test.ts src/lib/desktopWorkActivity.test.ts`。现场重启恢复一次，核对只出现一次 POST、一个视频结果。拟提交 `feat: share resumable video jobs with desktop agents`。

## C6 · 安全导出与办公工具

### 2026-12-29 · P08 本地文档

- [x] `01952a2`、`8f4ed5b`。素材库「添加文档」支持 DOCX、XLSX、PPTX、文本型 PDF，保存提取的 UTF-8 文字副本。技能中心下载 Word、Excel、PPTX 和 PDF，PPTX 首页可指定一张 2 MiB 内、边长不超过 4096 的 PNG。只生成新文件。Excel 导出按来源、行号、正文写为文字，读入时保留数值的原始文本，不计算公式或还原格式。
- [x] 独立 Electron 沙箱无预加载或 Node 权限，只放行本地解析页面和打包脚本。输入上限 8 MiB、输出文字 128 KiB、超时 15 秒，Office 限 512 项、声明解压总计 24 MiB、单项 8 MiB、4096 行，PDF、工作表和幻灯片最多 100 页或张。拒绝损坏、宏、外链、超限、公式和加密等样本。空保护标记和打印机元数据可兼容。扫描 PDF 提示先做 OCR。
- [x] 使用现有 fflate、浏览器 DOMParser 和 Chromium 打印。新增构建依赖 pptxgenjs 4.0.1（MIT，约 373 KB）和 pdfjs-dist 5.4.624（Apache-2.0，主模块约 445 KB、工作模块约 1030 KB、Adobe 字符映射约 1571 KB）。按需加载，相关许可随 dist/licenses 保留，不分发系统字体。Windows 实测，Mac 待补。
- [x] 运行 `node --test electron/workbench/documents/documents.test.cjs` 和 `e2e/workbench/skill-center.spec.ts`。独立 python-docx、openpyxl、python-pptx、PyMuPDF 库回读四种输出并反向生成第三方样本。验证云岫春茶、销量 10 与 20、三页幻灯片和首页配图 2:1 比例、两页中文 PDF。未做 Office、Acrobat 人工排版签收。
- [ ] 复杂表格和版式往返、任意样式编辑、扫描识别不在本批。后续核对平台差异和更多异常样本。

- [x] 2026-12-28 · P08 首批。使用现有 fflate 从用户授权的纯文字副本生成新 DOCX、XLSX。Word 保留来源标题、段落和制表符，Excel 按来源、行号、正文分列，全部写成普通文字。单次最多 8 份、128 KiB、4096 行。通过 ZIP 内部关系和独立 python-docx、openpyxl 回读，覆盖「云岫春茶」、中文、特殊字符、文本 10 和 20 转数值合计 30、等号文本未变成公式。验证库只放在本地测试目录，不进入安装包。
- [x] 首批之后已接入隔离读取和独立库回读，详见上文。

- [x] 2026-12-26 · Windows NTFS 官网导出经独立确认后在单个事务中新建四份文件。仅支持约定文件名和绑定素材，不覆盖或撤销已有文件。

**改动点**　`electron/workbench/media/export.cjs`、`electron/workbench/documents/policy.cjs`、`office.cjs`、`pdf.cjs`、`documents.test.cjs`，后三个文件与 `policy.cjs` 同目录。若采用下列依赖，同步更新 `package.json`、`package-lock.json` 与正式桌面打包白名单。

- [x] 先在 `documents.test.cjs` 约束导出名称，执行 `node --test electron/workbench/documents/documents.test.cjs`，预期找不到 `./policy.cjs`。

```js
const test = require('node:test')
const assert = require('node:assert/strict')
const { documentType } = require('./policy.cjs')
test('只接受约定格式，拒绝伪装后缀和带宏类型', () => {
  assert.equal(documentType('春茶报价.XLSX'), 'xlsx')
  for (const path of ['a.xlsm','a.docx.exe','a.pdf:payload','a.pdf.','a.doc']) {
    assert.equal(documentType(path), null)
  }
})
```

- [ ] 在 `policy.cjs` 添加后缀判断。后缀过滤仅是第一步，读取时还要识别文件头、解包后的内容类型和外部关系。

```js
const { extname } = require('node:path')
function documentType(path) {
  const ext = extname(path).toLowerCase().slice(1)
  return ['docx','xlsx','pptx','pdf'].includes(ext) ? ext : null
}
module.exports = { documentType }
```

- [ ] `export_asset` 先校验项目归属与允许导出的二进制类型，再走运行时工作区写入接口，阻止绝对路径、父目录跳转、符号链接及 Windows 联接越界。新文件写入旁侧临时文件，校验字节数后原子替换；覆盖前展示原路径与新路径并建立可撤销快照。失败清理临时文件，原件保持可读。导出和远端生成分别审批。
- [ ] 办公工具以隔离子进程处理，默认禁止联网、宏、活跃脚本和外部引用。读取仅提取标题、段落、表格、幻灯片文本、文本型 PDF 分页内容。对压缩包条目、解压总量、页数和执行时间设置限额；超限、加密、扫描件或格式异常返回可操作原因。编辑默认写新副本并保留原件。普通文本以文本类型落表，不能因提示词以等号开头而自动执行公式。
- [ ] 先用现有 `fflate` 解包 Office 样本验证内部关系，评估 DOCX、XLSX、PPTX、PDF 对应的生成和读取库。候选为 `docx`、`exceljs`、`pptxgenjs`、`pdf-lib`、`pdfjs-dist`，依赖选定前检查许可证、打包尺寸、中文字体嵌入权利及三平台兼容性。按实际采用的库锁定版本。验收内容是常见文档读写，不承诺 OCR、宏或复杂排版无损往返。
- [ ] 样本集使用包含「云岫春茶」的 DOCX、两行销量且合计 30 的 XLSX、三页含产品图的 PPTX、两页中文文本 PDF。逐份写入、回读、用独立阅读器打开，核对中文未乱码、图片无裁切、表格数值一致。补测越界写入、同名覆盖拒绝、导出中断、压缩炸弹限额。复跑上面的 Node 测试及 `npm run build`，拟提交 `feat: add scoped media export and document tools`。

## C7 · 云岫茶社端到端验收

- [x] 2026-12-26 · 云岫真实联测，四笔 1.627144 元。原始 MP4 5.175 秒，官网副本完整播放 4.992 秒，独立浏览器两种视口通过。详见 [联测记录](../../workbench-p06.md)。

- [x] 2026-12-26 · `7734f9c` 通过 [Windows 离线验收](../../workbench-p05.md)。下方离线检查由 `e2e/workbench/yunxiu.spec.ts` 实际驱动，专用命令 `node scripts/workbench/yunxiu-e2e.mjs --offline`。使用两张不同的画布图和五秒 VP9 测试片。单独批准静态首页写入和 Node 测试。完整素材通过 ZIP 导出。

**改动点**　新增 `src/workbench/media/journey.test.ts`、`scripts/workbench/yunxiu-report.mjs`、`scripts/workbench/yunxiu-e2e.mjs`、`scripts/workbench/fixtures/yunxiu/`。固定数据截图和真实生成验收分开保存。离线展示复用 `docs/superpowers/specs/2026-12-23-workbench/` 的 `yunxiu-art.svg`、`yunxiu-tin.svg` 和 `spring-leaf.svg`，最后一张仅作视频封面。另备五秒可解码的测试片，静态封面不能作为播放证据。三张客户端 PNG 仅用于比对。

- [ ] 先在 `journey.test.ts` 为验收器写正负样本，运行 `npm test -- src/workbench/media/journey.test.ts`，首次应因缺少验收模块而失败。普通 CI 不依赖残留的 `output/`。

```ts
import { expect, it } from 'vitest'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

it('拦截重启重发、测试未通过和越权发布', async () => {
  const file = pathToFileURL(resolve('scripts/workbench/yunxiu-report.mjs')).href
  const { verify } = await import(/* @vite-ignore */ file)
  const ok = {
    generatedKinds: ['image','image','video'], createRequests: 3,
    createRequestsAfterRestart: 0, readableAssets: 3, videoDuration: 5,
    desktopVerified: true, mobileVerified: true, testsPassed: true, publishRequests: 0,
  }
  expect(() => verify(ok)).not.toThrow()
  for (const change of [{ createRequestsAfterRestart: 1 }, { testsPassed: false }, { publishRequests: 1 }]) {
    expect(() => verify({ ...ok, ...change })).toThrow()
  }
})
```

- [ ] 在 `scripts/workbench/yunxiu-report.mjs` 添加独立断言。仅测试夹具选择两笔独立图片请求，实际批量计费按 C3 的计费单元核对。

```js
import assert from 'node:assert/strict'
export function verify(report) {
  assert.deepEqual(report.generatedKinds, ['image','image','video'])
  assert.equal(report.createRequests, 3)
  assert.equal(report.createRequestsAfterRestart, 0)
  assert.equal(report.readableAssets, 3)
  assert.ok(Number.isFinite(report.videoDuration) && Math.abs(report.videoDuration - 5) < 0.1)
  for (const key of ['desktopVerified','mobileVerified','testsPassed']) assert.equal(report[key], true)
  assert.equal(report.publishRequests, 0)
}
```

- [ ] 建立测试目录、隔离 Electron 用户数据、固定页面和测试脚本，脚本的 `--offline` 模式仅启动本机模拟接口，拒绝所有外网流量。通过桌面真实 IPC、素材存储、调度、受控文件写入、测试命令和内置浏览器运行，记录从模拟服务请求计数、磁盘回读、媒体解码、两种浏览器截图获得的证据。调用 `verify(report)` 验证本次实际采集的报告，断言失败时进程非零退出。运行 `node scripts/workbench/yunxiu-e2e.mjs --offline`，预期返回 0，并在 `output/workbench/yunxiu/` 写入本轮报告和截图。
- [ ] 按下表执行人工验收。流程无误后运行 `npm test`、`npm run build`、`node --test electron/workbench/media/ledger.test.cjs electron/workbench/documents/documents.test.cjs`。拟提交 `test: verify the Yunxiu mixed-media desktop workflow`。

| 场景 | 检查点 |
| --- | --- |
| 固定效果图 | 从总计划指定的三张效果图核对两个素材图、一段 0:05 视频、右侧网页、三文件变更、终端、深色模式和模型选择。样例计数、差异行数、耗时及通过数只属于固定夹具。 |
| 真实流程 | 输入「帮我为云岫茶社做一个春茶上新官网。生成主视觉、产品图和一段 5 秒的宣传视频，接入首页后用浏览器检查一下效果。」逐一检查确认费用、两张图可打开、视频可播放、工作区引用存在、实际测试报告、桌面和手机预览、未公开发布。 |
| 账号和三家模型 | 在已获授权且预算明确的测试环境中，GPT、Claude、Gemini 各跑一次工具链。三家可先复用固定媒体数据验证工具调用，另独立跑至少一次真实计费的完整媒体链。记录哪些环节为模拟、哪些为真实。 |
| 中断和费用 | 分别在未批准、已发未返回、已返回远端号、下载中、本地保存后中断。核对无重复扣费证据、未批准请求为零，未知状态提示用户核对，预算超限不能自动加单。 |
| 用户拒绝 | 拒绝视频费用仍可导出图片；拒绝目录写入仍可查看素材；拒绝终端不显示测试通过；拒绝外发后无人自动重试。失败步骤允许从已有结果继续。 |
| 向后兼容 | 旧版图库、简易 Agent、视频各提交一次离线任务。新旧视图切换时保持各自草稿，停用工作台后可访问原收藏和历史。Windows 和两种 Mac 安装包分别核对恢复、权限和升级忙状态。 |

**退出条件**　测试报告随验收记录列明系统、应用版本、提交号、模型与线路、批准预算、真实费用或未结算状态、请求计数及失败重试结果。未验证的计费行为不得标记通过。出现重复提交、跨项目读写、凭据泄露或旧素材丢失时关闭新任务入口，保留恢复账本与旧数据库，先核账和恢复数据，再决定是否恢复入口。
