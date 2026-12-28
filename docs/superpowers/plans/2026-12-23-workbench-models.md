# 艾特智绘工作台单 Key 与原生模型接入 Implementation Plan

### 2026-12-28 · 当前决定

- [x] 冻结 P07.5，[遗留问题转维护](../../workbench-p075.md)。暂停真实模型验收和 Token 专项，恢复 P08。下方旧记录仅供追溯。

### 2026-12-28 · P07.5 第十四次工程验收

- [x] GPT-6.3 Astra 两次独立订单复测和三项全面验收共 153 次 HTTP 200，用量 1048616 Token。三项对照部分 99 次、724991 Token。未见额度预扣失败，实账未核。见[第十四次验收](../../workbench-p075.md)。末轮修正仅离线验证，P08 暂停。

### 2026-12-27 · P07.5 第十三次工程验收

- [x] 153 次 Responses POST 全部 HTTP 200。精简重复搜索上下文，临时收尾选择仅接受当步实际提供的工具。未更换模型或原生核心。见[第十三次验收](../../workbench-p075.md)。优化后线上效果待验。P08 暂停。

### 2026-12-27 · P07.5 原生内核调用链

- [x] 核查 Codex App Server 回执与 Responses 组包，未重复转发原生历史。仅无已完成轮次时省略历史查询工具。真实网关未重开，未切换协议或内核。见[调用链与对照](../../workbench-p075.md)。P08 暂停。

### 2026-12-27 · P07.5 模型与编程权限

- [x] 真实网关验证 GPT-6 Astra 和 GPT-6.1 Sol 读取、编辑、运行测试及答复。仅体验版开放工具，保留账户与本机核心校验。见[模型与权限验收](../../workbench-p075.md)。P08 暂停。

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 用户只保存一次本站 Key，模型菜单按当前配置的实际权限展示可用项，调用走已核验的原生线路，费用可追溯。

**Architecture:** 主进程取授权列表，与受信任的线路能力清单取交集，再把显示数据交给工作台。每次执行由主进程按当前凭据重新核验，最终权限和扣费由网关裁决。图片、视频和简易 Agent 继续沿用各自的模型与历史格式。

**Tech Stack:** Electron 主进程 CommonJS、TypeScript、Vitest、New API 测试环境、固定版本的 Codex App Server。

---

[返回主计划](2026-12-23-workbench.md) · 计划基线 `5e4c1d8` · 预计 7–11 人日。预估包含测试与预研，不含外部网关改造、厂商授权等待、正式引擎和凭据库。M1 检查脚本、M2/M3 目录和 M4 选择逻辑已完成离线测试。三协议纯文本发送已完成 Windows 模拟联测。本站三协议工具回传与账单已核对，正式线路尚未放行。

## 本轮验证

- [x] 2026-12-26 [第一阶段](../../workbench-phase-one.md)在主进程为同一账户接入三种工具协议。体验版对照固定线路与本站授权，逐次 POST 前重新核权，界面显示协议、执行能力和预览状态。仅有聊天能力时不提供工具。Codex 核心不可用时保留该线路已支持的对话能力。
- [x] `b8dd5ce`、`7fd8408`、`b0abcc5`、`0e11964`、`eace713` 覆盖原生流、工具参数与回传、缓存计量、无参函数和多段回复。按请求展示 HTTP 状态、已报告用量和脱敏关联号。模型回复不完整时停止调度。
- [ ] 正式清单 `providers/verified.cjs` 仍为空。三份报告各缺 `denied`、`revoked`、`native`、`usageRights`。本轮未用新客户端发起实际计费，以下真实证据来自 S0 临时宿主。

- [x] 2026-12-25 [首轮真实联测](../../workbench-s0.md#首轮真实联测)完成三协议短文本和 Gemini 完整工具链，Codex 已观察到拒绝写入。
- [x] `6dca11c` 修复 Messages 思考块兼容，`4c5c52c` 区分超时与 503。三协议工具链均通过，详见[修复轮](../../workbench-s0.md#s0-验收问题修复轮)。
- [x] Windows 临时宿主同一任务完成读取、批准写入和命令断言。另验拒绝命令、转发前中断与重启恢复。
- [x] 2026-12-25 [后台对账](../../workbench-s0.md#消费核对)完成 48 笔计费复核，含 Codex 完整任务和本机中断恢复。33 笔有编号摘要，15 笔按模型、顺序与差额核对。
- [ ] 补受限和撤销账户对照、上游原生路由及商业使用权。上游执行期间中断仍待验证。以下为早期离线记录。

2026-12-24 第 66–70 批离线范围见 [S0 验收记录](../../workbench-s0.md)。用户指定真实联测待补，不使用付费线路。

- [x] `3b0eea5` 支持三种空白报告模板，删除账单及 Codex 项的临时副本均未通过，拒绝额外字段。仅检查字段，不代替真实报告。
- [x] `95b29a6`、`d2792b3` 三个适配器分别用固定数据逐轮切换 lookup、quote 和空工具列表，验证回传及结果。首增量后停止和 HTTP 401、402、403、429、503 未重发。503 保留结果未知状态，不推断未扣费。
- [x] `a956fc3` 本机候选 Codex CLI `0.180.0-alpha.5.1`，Windows x64，检查 11 个协议方法与事件，stdio 初始化通过。未发起模型任务。
- 第 70 批当时未做真实联测，后续结果见本节顶部。正式新增线路清单仍为空。

2026-12-23，桌面「工作台连接」只使用主进程内的固定本站地址查询权限。使用模拟网关与 Windows 系统加密存储验证保存、掩码、刷新与断开。未加载已核验线路时仅显示返回的唯一模型数，禁止依据 ID 猜测协议。旧 Agent、图片与视频保持原逻辑。

`node --test scripts/workbench/check-probes.test.mjs` 仅使用临时合成记录。实际运行 `node scripts/workbench/check-probes.mjs` 报三份记录缺失，M0/M1 未获放行。未向真实网关发送任何用户密钥。

## 边界与文件

- 现状见 `src/lib/bananaModels.ts:37`、`src/lib/apiProfiles.ts:527`、`src/lib/agentApi.ts:717`。简易 Agent 只识别两个文本 ID，会把未知 ID 归入默认模型，且按 Responses 构造请求。工作台不能复用这条选模逻辑。
- 桌面默认站点取自 `src/lib/apiProfiles.ts:21`。本仓库的 `server/modelCatalogAdmin.mjs` 提供公开图片目录，不负责 Key 授权。本站 New API 的具体版本、路由、计价和上游协议要在 M0 核实。禁止将工作台密钥发到公开目录、图片代理或由网页指定的地址。
- M0–M1 由网关负责人和桌面负责人联测。新增 `scripts/workbench/check-probes.mjs` 检查脱敏报告完整性。报告留在已忽略的 `output/workbench/`，不提交原始网络包、用户内容或 Key。
- M2–M3 在 `electron/workbench/providers/catalog.cjs`、`directory.cjs` 建立白名单和按凭据代次隔离的内存目录。M4 在 `src/workbench/models/selection.ts` 定义展示类型和选择规则。测试放 `src/workbench/models/`，符合 `vite.config.ts:307` 的扫描范围。
- 在 `src/workbench/runtime/contracts.ts` 对接 `window.workbench.listModels({profileId, refresh?}): Promise<ModelDescriptor[]>`。主进程专用 `resolveModel({profileId, modelId}): Promise<ModelDescriptor>`，不可直接暴露到窗口。凭据模块在受信主进程内把当前配置解析为 `{ profileId, revision }`，换 Key、切换源或登出时换代并清缓存。渲染端不能指定 revision、协议、执行引擎、网关地址或上游凭据。

## M0 · 先证明同一个 Key 能完成三家原生调用（2–3 人日）

- [ ] 为隔离的测试分组创建 A（有三家模型权限）、B（仅一条）、C（已撤销）三种测试凭据，记录每次联测的总预算、停止阈值和渠道单价。只通过受控测试客户端输入，禁用请求正文和认证头日志。首次先跑离线测试，未获测试额度时不得记为实测通过。
- [ ] 在测试网关核对 `GET /v1/models`，记录 A、B 的列表差异，再以 B 直接请求无权限模型。即使列表由客户端过滤，服务端也须拒绝越权请求，且账单没有对应成功消费。C 应拒绝访问，额度不足与认证失败需可区分。
- [x] 使用用户授权的普通账户代替 A 完成成功路径，隔离分组另验。选择三条实际授权线路，各运行一次纯文本流，再完成下面的两轮工具链。只用内存测试工具 `lookup({id:"tea"})` 返回 `{"code":"T7"}`，`quote({code:"T7"})` 返回 `{"credits":7}`。首轮仅暴露 lookup，次轮仅暴露 quote，第三轮关闭工具，必须得到来自工具的 T7 和 7。此处 7 是测试数据，不是计费标准。

| 协议 | 测试入口和请求要点 | 必须从返回流保留并回传的材料 |
| --- | --- | --- |
| responses | `POST /v1/responses`，`stream:true`，使用函数工具 | 拼合参数增量，保留模型输出项，使用匹配的 `call_id` 和 `function_call_output`，检查最终完成事件 |
| messages | `POST /v1/messages`，核验所需版本头、工具定义和流模式 | 按内容块索引组合 `tool_use`，保留上一条助手内容，以 `tool_result.tool_use_id` 关联请求，核验结束原因 |
| gemini | `POST /v1beta/models/{model}:streamGenerateContent?alt=sse`，模型 ID 按网关契约编码 | 保留完整模型 turn、原始 parts 和已有签名，按请求关联 `functionResponse`，检查结束原因和用量 |

- [x] 每家完成首个可见增量后取消及本地断流，未自动重放付费请求。
- [x] 复核中断后工具不再执行。对 429、5xx、截断事件、重复工具 ID、损坏的参数 JSON 使用离线夹具模拟，错误区分限流、服务不可用、未完成和协议错误。见 `general.test.ts`、`taskAgent.test.ts`、`codexStream.test.ts` 与 `codex-host.integration.mjs`。真实上游中断另验。
- [x] 核对本站三条渠道的计费明细、缓存、取消与断流消费、额度和账单累计。
- [ ] 用请求 ID 核对网关日志中的实际供应商、路由、上游模型、输入输出用量、缓存费用及余额变化，逐笔核对取消前已发生的消费。测试记录只保留脱敏关联号和核对结果。只证明接口兼容、无法证明上游原生协议的线路不得标为原生。渠道有自动故障转移时，需核验全部候选或限定实测渠道。
- [ ] 逐项核对各渠道提供给终端用户的商业使用权限。Claude 按获准的 Messages 服务测试，不依赖嵌入官方客户端、订阅登录或代付 Claude Code。若原生路由、服务端权限校验或计费不满足要求，将缺口交网关负责人修复，保留另两家及本地模拟开发路径。

## M1 · 验证 Codex 实际可用性与报告（1–2 人日）

- [ ] 记录候选 Codex 二进制版本、来源、平台及对应的协议清单。使用独立临时配置目录、临时 Git 项目、测试网关和受限短效凭据。清除个人登录和全局 MCP 配置的影响。先验证关闭网关时不能走其他账号、渠道或自动降级。
- [x] 在测试宿主中通过 stdio 启动 `codex app-server`，执行 `initialize → initialized → thread/start → turn/start`，要求读取一个包含 `alpha` 的测试文件，将其改成 `beta` 并运行预设断言。核对命令审批、增量、变更、完成事件和请求账单。另一次拒绝写入后文件保持不变。
- [x] 在宿主转发前执行 `turn/interrupt`，重启后 `thread/resume` 继续问文件内容。核对无重复命令、无重复消费。本机能力已通过，正式线路仍受 M0 限制。若客户端协议事件或网关不兼容，禁用该线路的 `codex` 选项，用户明确选择通过测试的通用引擎后才能新开任务。
- [x] 在 `output/workbench/` 分别保存 `responses.json`、`messages.json`、`gemini.json`。每份报告含 `protocol`、实际 `modelId`、`evidenceId`（脱敏联测批次号）、`checks`（下列逐项布尔值），Responses 另记录 `codexVersion`。每项由对应证据判定，缺失即失败。
- [x] 先运行 `node scripts/workbench/check-probes.mjs`，预期因入口缺失而失败。新增以下离线检查，缺报告或未过项须非零退出。

```js
// scripts/workbench/check-probes.mjs
import { readFileSync } from 'node:fs'
const base = ['authorized', 'denied', 'revoked', 'native', 'usageRights', 'stream',
  'twoTools', 'cancel', 'disconnect', 'billing']
for (const protocol of ['responses', 'messages', 'gemini']) {
  const report = JSON.parse(readFileSync('output/workbench/' + protocol + '.json', 'utf8'))
  const checks = protocol === 'responses'
    ? [...base, 'codexApproval', 'codexDenial', 'codexInterrupt', 'codexResume'] : base
  const fields = ['modelId', 'evidenceId']
  if (protocol === 'responses') fields.push('codexVersion')
  const nonempty = fields.every(k => typeof report[k] === 'string' && report[k].trim())
  const failed = checks.filter(k => report.checks?.[k] !== true)
  if (!nonempty || report.protocol !== protocol || failed.length) {
    process.exitCode = 1
    console.error(protocol, '检查未通过', failed)
  } else console.log(protocol, '记录齐全')
}
```

- [ ] 对副本删去 `checks.billing` 后运行检查，预期非零且列出 billing。恢复原记录后运行 `node scripts/workbench/check-probes.mjs`，仅当三份记录齐全且经人工核对原始测试证据才能放行。此脚本不向线上发请求，不能单独证明网关可用。
- [x] 在开发分支提交 `git add scripts/workbench/check-probes.mjs`、`git commit -m "test: check workbench gateway evidence"`。

## M2 · 生成经过过滤的模型目录（1–2 人日）

每条模型在同一配置内必须有唯一 ID 和一个已验证的原生协议。网关若只提供 ID，先由网关运维依据 M0 结果建立受信任的能力映射，随主进程分发或从已核验的本站配置服务读取。缺少可信元数据的项目不启用。暂不改现有图片目录格式。若需要远程新增协议，必须先实现对应适配器。

- [x] 新建以下测试。用假 ID 验证去重、越权、未知协议、非 GPT 路线被错误标注为 Codex 以及密钥字段剔除。

```ts
// src/workbench/models/catalog.test.ts
import { it, expect } from 'vitest'
import { createRequire } from 'node:module'
const { buildCatalog } = createRequire(import.meta.url)('../../../electron/workbench/providers/catalog.cjs')
it('仅交付已授权且验证过的显示字段', () => {
  const row = { modelId: 'a', displayName: '演示', protocol: 'messages',
    capabilities: ['text', 'stream', 'tools'], engines: ['general'] }
  expect(buildCatalog([{ id: 'a' }, { id: 'a' }, { id: 'b' }], [
    { ...row, apiKey: 'fixture', engines: ['codex', 'general'] },
    { ...row, modelId: 'b', protocol: 'other' }, { ...row, modelId: 'c' }
  ])).toEqual([row])
  expect(buildCatalog([{ id: 'a' }], [row, row])).toEqual([])
})
```

- [x] 运行 `npm test -- src/workbench/models/catalog.test.ts`，预期缺少 catalog.cjs。新增下列模块。这里只接收通过主进程校验来源的配置；能力声明和 Codex 名单须以网关实测为准。

```js
// electron/workbench/providers/catalog.cjs
const unique = list => Array.isArray(list) ? [...new Set(list)] : []
function buildCatalog(allowed, verified) {
  if (!Array.isArray(allowed) || !Array.isArray(verified)) throw Error('BAD_CATALOG')
  const ids = new Set(allowed.map(r => r?.id))
  const result = []
  for (const row of verified) {
    const { modelId, displayName, protocol } = row ?? {}
    if (typeof modelId !== 'string' || !modelId.trim() || !ids.has(modelId)) continue
    if (verified.filter(r => r?.modelId === modelId).length !== 1) continue
    if (typeof displayName !== 'string' || !displayName.trim()) continue
    if (!['responses', 'messages', 'gemini'].includes(protocol)) continue
    const capabilities = unique(row.capabilities).filter(c =>
      ['text', 'stream', 'tools', 'vision', 'thinking', 'computerUse'].includes(c))
    if (!capabilities.includes('text') || !capabilities.includes('stream')) continue
    const engines = unique(row.engines).filter(e =>
      e === 'general' || (e === 'codex' && protocol === 'responses' && capabilities.includes('tools')))
    if (engines.length) result.push({ modelId, displayName, protocol, capabilities, engines })
  }
  return result
}
module.exports = { buildCatalog }
```

- [x] 重跑 `npm test -- src/workbench/models/catalog.test.ts`，预期通过。用 `git add src/workbench/models/catalog.test.ts electron/workbench/providers/catalog.cjs`、`git commit -m "feat: filter authorized workbench models"` 提交。

## M3 · 缓存隔离与发送前核验（2 人日）

目录仅保存在主进程内存。列表缓存建议 5 分钟，强制刷新可绕过，执行入口始终重新鉴权。受信任的主进程注入两个函数。同步 `currentRevision(profileId)` 返回凭据代次字符串（由主进程内的 credentialRef 表示），无权限时返回空值。异步 `load(profileId, revision)` 使用 `{profileId, credentialRef: revision, endpointId: 'models', params: {}}` 在主进程代发禁止重定向的本站模型 GET，并返回 `{allowed: 响应.data, verified: 同一配置可信能力行数组}`。超时、认证错误、无效 JSON 和能力源失败均转成不含原文的错误码；不允许把未知上游报文转交渲染端。

- [x] 新建目录隔离测试，运行 `npm test -- src/workbench/models/directory.test.ts`，预期缺少 directory.cjs。

```ts
// src/workbench/models/directory.test.ts
import { it, expect } from 'vitest'
import { createRequire } from 'node:module'
const { createDirectory } = createRequire(import.meta.url)('../../../electron/workbench/providers/directory.cjs')
it('切换凭据及服务端撤权立即生效', async () => {
  let revision = '1', calls = 0, grant = true
  const row = { modelId: 'a', displayName: 'A', protocol: 'responses',
    capabilities: ['text', 'stream'], engines: ['general'] }
  const dir = createDirectory(() => revision, async () => {
    calls++
    return { allowed: grant ? [{ id: 'a' }] : [], verified: [row] }
  })
  const req = { profileId: 'p', modelId: 'a' }
  expect(await dir.listModels(req)).toEqual([row])
  await dir.listModels(req)
  expect(calls).toBe(1)
  revision = '2'
  await dir.listModels(req)
  expect(calls).toBe(2)
  grant = false
  await expect(dir.resolveModel(req)).rejects.toThrow('MODEL_UNAVAILABLE')
  expect(await dir.listModels(req)).toEqual([])
  const inFlight = dir.listModels({ ...req, refresh: true })
  revision = '3'
  await expect(inFlight).rejects.toThrow('STALE_PROFILE')
})
```

- [x] 新建目录模块，使用每配置独立请求编号拒绝迟到结果。每个主进程实例共享同一个目录。并发任务的刷新应在宿主中按配置串行或合并；收到 STALE_PROFILE 只允许重新取列表，不能重放推理请求。

```js
// electron/workbench/providers/directory.cjs
const { buildCatalog } = require('./catalog.cjs')
function createDirectory(currentRevision, load) {
  const cache = new Map()
  const clear = profileId => cache.delete(profileId)
  async function listModels({ profileId, refresh = false }) {
    const revision = currentRevision(profileId)
    if (!revision) { clear(profileId); throw Error('NO_CREDENTIAL') }
    const old = cache.get(profileId)
    if (!refresh && old?.revision === revision && old.until > Date.now()) return structuredClone(old.rows)
    const entry = { revision }
    cache.set(profileId, entry)
    try {
      const { allowed, verified } = await load(profileId, revision)
      if (cache.get(profileId) !== entry || currentRevision(profileId) !== revision)
        throw Error('STALE_PROFILE')
      entry.rows = buildCatalog(allowed, verified)
      entry.until = Date.now() + 300000
      return structuredClone(entry.rows)
    } catch (error) {
      if (cache.get(profileId) === entry) clear(profileId)
      throw error
    }
  }
  async function resolveModel({ profileId, modelId }) {
    const rows = await listModels({ profileId, refresh: true })
    const selected = rows.find(row => row.modelId === modelId)
    if (!selected) throw Error('MODEL_UNAVAILABLE')
    return selected
  }
  return { clear, listModels, resolveModel }
}
module.exports = { createDirectory }
```

- [x] 重跑 `npm test -- src/workbench/models/directory.test.ts`，预期通过。用 `git add electron/workbench/providers/directory.cjs src/workbench/models/directory.test.ts`、`git commit -m "feat: isolate workbench catalog by credential revision"` 提交。
- [ ] 与宿主联调时，配置切换、登出、401、403 均调用 `clear(profileId)` 并清除旧菜单；在开流前再次核实本次绑定的配置和凭据代次。通过延迟 A 的响应再切 B、同配置换 Key、断网后重启、过期 5 分钟、执行时服务端即时撤权五个场景，检查旧列表不回填、旧会话只读、重新选模前不发送请求。

## M4 · 将展示交给工作台，保留旧功能（1–2 人日）

- [x] 第四十一批 `7c9d90a` 及第四十五批 `422338f`。`providers/textRoutes.cjs` 过滤唯一、支持通用引擎的文本流线路。`textOptions` 与发送分别获取本站授权，按工作区隔离选择。经典 Agent 仍只允许原有两个 Responses ID。三栏菜单支持跨协议续聊、停止和撤权拦截。测试入口 `e2e/workbench/providers.fixture.cjs` 仅在隔离 Electron 中注入模拟模型。
- [ ] `node scripts/workbench/check-probes.mjs` 三份报告均缺失。`providers/verified.cjs` 正式新增线路清单保持空数组，原有两条 GPT 兼容路径照旧。获准联测后复核每个 ID、上游和计费证据，再按 M2 格式随主进程分发。不得从模型名猜测协议。

- [x] 在 `src/workbench/models/selection.test.ts` 写入以下测试，运行 `npm test -- src/workbench/models/selection.test.ts`，预期缺少 selection.ts。

```ts
import { expect, it } from 'vitest'
import { selectModel, type ModelDescriptor } from './selection'
it('不把下架模型回退到默认 GPT，也不让文本模型执行工具', () => {
  const model: ModelDescriptor = { modelId: 'a', displayName: 'A', protocol: 'gemini',
    capabilities: ['text', 'stream'], engines: ['general'] }
  expect(selectModel([model], 'old', false)).toBeNull()
  expect(selectModel([model], 'a', true)).toBeNull()
  expect(selectModel([model], 'a', false)).toEqual(model)
})
```

- [x] 新建 `src/workbench/models/selection.ts`。

```ts
export interface ModelDescriptor {
  modelId: string
  displayName: string
  protocol: 'responses' | 'messages' | 'gemini'
  capabilities: string[]
  engines: ('codex' | 'general')[]
}
export function selectModel(models: ModelDescriptor[], modelId: string, needsTools: boolean) {
  return models.find(m => m.modelId === modelId &&
    m.engines.length > 0 && (!needsTools || m.capabilities.includes('tools'))) ?? null
}
```

- [ ] 工作台按实际权限展示模型。无 Key 引导填写，空列表显示无可用模型，鉴权失败提示重新连接，网络失败提示重试。对话允许纯文本，需调用工具的任务禁用无 tools 的选项并显示原因。切换厂商时新建引擎会话，仅携带用户允许的可见上下文，原始协议内容留在原会话。运行中切换仅作用于后续任务。
- [x] 运行 `npm test -- src/workbench/models src/lib/apiProfiles.test.ts src/lib/agentApi.test.ts src/lib/api.test.ts src/lib/imageModelCatalog.test.ts src/lib/videoApi.test.ts src/videoStore.test.ts src/lib/midjourneyProxy.test.ts`，确认新目录、原生生图、Midjourney、原视频任务和旧 Agent 均通过。再运行 `npm run build`，确认类型检查与打包成功。
- [x] 用 `git add src/workbench/models/selection.ts src/workbench/models/selection.test.ts`、`git commit -m "feat: select authorized workbench models without implicit fallback"` 提交。新目录组件可独立验收；整体验收仍须执行真实 Key、宿主和 UI 贯通用例。

## 交接与回退

通过条件为三家各至少一条获准原生线路、至少一条 Responses 线路通过真实 Codex 任务、真实目录与权限一致、费用可复核、旧版回归通过。每一项由实测记录关联版本与路由。未通过的能力不发布，工作台保持试验状态。出现误扣费、跨配置暴露或协议降级时立即停用对应入口，保留只读历史与任务号，核账后再恢复，禁止重发原请求。仅新增这些模块不要求切换现有 Web 或图片目录服务。
