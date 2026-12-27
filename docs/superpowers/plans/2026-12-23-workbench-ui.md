# 桌面工作台界面与会话 Implementation Plan

### 2026-12-27 · P07.5 模型与编程权限

- [x] 首次选择优先可用工具模型，保留已有偏好。权限菜单解释禁用原因，可切换同账户模型。两种窗口高度通过桌面回归。见[模型与权限验收](../../workbench-p075.md)。P08 暂停。

### 2026-12-27 · P07.5 断线恢复和长上下文

- [x] 展示中断、已核对文件、重复跳过次数及估算传输节省量。打包版冷启动验证通过。见[第三次联测记录](../../workbench-p075.md)。
- [x] 标记重复命令和未确认用量，显示真实项目命令风险，打包验证取消费用确认不会发请求。见[终端续接与计费确认](../../workbench-p075.md)。
- [x] GPT-6.3 Astra 8 包工程真实联测 80/80，分段交付、独立构建与报表复测通过。见[第四次验收](../../workbench-p075.md)。
- [x] 长任务规划、写入与检查记忆、循环引导、任务卡和原生核心离线收尾。真实单指令工程独立复验 5 项测试及 13 组外部输入通过，见[第五次验收](../../workbench-p075.md)。
- [x] 额度恢复后单指令完整交付通过。新增 26 次，累计 47/120，模型独立修复测试、交付 README 并总结。独立复验通过，已切换新版体验窗口。见[第六次验收](../../workbench-p075.md)。
- [x] 工作台源码副本两轮单指令联测，首轮完成并独立复验，次轮探索停滞，累计 120/120。文档检查证据、上下文压缩、交替重读提示与隔离服务 Responses 预占对账通过离线测试。见[第七次验收](../../workbench-p075.md)。
- [x] 版本化搜索片段与重复阅读引导。独立源码副本三轮均写入并修复，交叉测试各通过 11 项。新授权 120/120 已用完。见[第八次验收](../../workbench-p075.md)。
- [x] 离线复现压缩后按匹配原文修改文件、测试及构建后计划倒退，保留尚未交付的事项。
- [x] `151e8b1` 自主收尾离线回放通过。保留已验证计划、核对 README、区分文档修改前的验证，预扣失败时显示本地阶段记录。见[离线验收](../../workbench-p075.md)。
- [x] `aced81f` 断网时及时显示阶段记录，打包版验证重启后仍可见、续接不重复写入。
- [x] [第九次真实验收](../../workbench-p075.md)三轮独立单指令自主收尾 3/3。实发 122/180 次，验证后共 19 次、128344 Token。未合入副本。
- [x] [第十次真实验收](../../workbench-p075.md)三类任务共 100/180 次，搜索接口自行补齐位置和长度，独立功能复验 3/3，验证后均未重跑命令。
- [x] [多文档离线验收](../../workbench-p075.md)按路径核对交付物，区分不可读与缺失，覆盖跨层解构别名。原生回放拦下提前收尾。五轮可变 JSON 减少 48.8%，实际 Token 待复测。
- [x] [第十一次真实验收](../../workbench-p075.md)三类任务实发 79 次，搜索预扣失败时停用入口。完成独立副本复验和计划被拒后重复读取的离线回放，`3b6eadb` 保留计划纠正提示。
- [x] [第十二次真实验收](../../workbench-p075.md)补充测试密钥额度后，GPT-6.3 Astra 三项各一条指令，独立复验和完整交付 3/3。90 次请求均成功。已核实预扣失败时的错误类别，未取得历史逐笔账本。
- [x] `245d5db` 同版本写入的短摘录及等效回退计划检测。`e990f28` 保留文档写入前后的验证范围和收尾提示，后者仅离线回归。
- [ ] 平均收尾 10.3 次，合计 115442 Token，比第十次少 28.0%。继续减少搜索、订单写文档前后的重复读取，目标平均不超过 5 次、用量减半。单文件禁读范围、上游幂等及实账仍待核对，P08 暂停。

### 2026-12-27 · P07.5 通用终端与多包项目

- [x] 可信项目的终端页提供独立 CMD 输入、回读与停止。智能体命令显示启动目录，授权框说明通用命令范围。见[终端说明与联测](../../workbench-p075.md)。
- [ ] 后续可验证 Yarn Berry、长任务断点恢复及跨平台终端。P08 保持暂停。

### 2026-12-27 · P07.5 本机终端

- [x] 权限菜单新增「完全访问 · 本机终端」及独立系统确认。终端区分隔离与本机执行，可查看项目服务端口、日志并主动停止。见[操作范围](../../workbench-p075.md)。
- [ ] 服务异常恢复、真实模型故障修复及 macOS 仍待验证。通用终端和多包进度见上。

### 2026-12-26 · P07.5 项目审批

- [x] 权限菜单支持「请求批准」「帮我批准」「完全访问权限」，保留只读选项。自动审批由系统弹窗确认，运行时显示当前模式。见[操作范围](../../workbench-p075.md)。
- [ ] 待实际网关与跨平台验收。P08 继续暂停。

### 2026-12-26 · P07.5 输入区调整

- [x] 收起常驻设置，改用项目、权限和更多选项菜单。模型与思考强度按账户恢复。新项目优先显示对话，沿用已有布局偏好。
- [ ] 真网关推理档位、实际费用与 macOS 体验仍待验证。P08 暂停。详见[工作台进度](../../workbench-progress.md)。

### 2026-12-26 · 第二阶段，编程执行

- [x] U3/U4 `0ce67c4`、`5f6fd61` 按试用反馈更新目录交互。左侧「打开项目文件夹」打开或复用项目，点击另一文件夹切换至最近的对话。旧对话直接点输入区下方「选择项目文件夹」，不丢弃草稿或自定义名称。已绑定的默认工作区跟随目录显示名称。普通问答自动只读，名称旁可看状态和管理目录。
- [x] U3/U4 `ce7c58d` 展示实际读取的文件和节选状态。素材库仅统计手动添加的文字资料。窄窗核对标题和项目按钮，同项目新任务保留已选模型和目录，切账户后清除选择。此前按轮授予读取权限或切任务解绑的描述仅保留作历史记录。
- [x] U3/U4 `97f43b2`、`9d10db9`、`b1040bd` 从新任务打开编程项目。测试修复模板只填入空草稿，首次发送和续做都核对本轮编程执行授权。
- [x] U5 `0c594a1`、`e276c62` 连接目录、正文、行定位、本机编辑、测试、Git 审阅和撤销。Windows 体验版的手动流程不选择模型，测试核对没有新增网关查询或模型请求。见[交付记录](../../workbench-phase-two.md)。

### 2026-12-26 · 第一阶段，接通智能体

- [x] U2/U4 `a350c75`、`8eac8d3`、`d849bd3` 增加首次使用引导、连接反馈、模型能力提示、智能体切换和本轮资料授权。核算示例只填入草稿，用户自行发送。
- [x] U3 `41ef4e4`、`b0abcc5`、`0e11964` 在对话里显示步骤、工具结果、请求与已报告用量、暂停原因和「继续本轮」。支持查看历史执行记录，已核对窄窗口和切换任务时的反馈。
- [x] Windows 桌面验证同一账户从 Claude 切到 Gemini 和 Codex、停止后重启、切换引擎续接、历史回查和截断提示。详见[第一阶段](../../workbench-phase-one.md)。
- [ ] U6 三态逐图验收和 P01/P03 真实账户签收仍按原计划执行。

### 2026-12-25 · 全面迁移，本机阶段

- [x] U2–U4 支持项目素材与文件选择、计划内文字模型切换、分步提示词优化、默认费用估算，任务中心支持跨项目定位。深色窄窗口和重启已实操。见[功能对照表](../../workbench-v1-parity.md)。
- [ ] 多屏、缩放、输入法、全弹窗走查和正式安装环境待验。详见[业务验收记录](../../workbench-native-acceptance.md)。

### 2026-12-25 · V1.0 核心创作体验进展

- [x] 新版顶栏可打开创作计划和任务中心。分栏支持鼠标和方向键，宽度与素材页分项目记录，窄窗口支持打开导航。重启用 `v1-layout` 验证键盘调整、恢复与继续创作。
- [x] 图片拖放、排序、遮罩、压缩、收藏、批量下载，视频多参考排序、截帧与复用，项目内全文检索、标签、收藏与共用下载。证据见[对照表](../../workbench-v1-parity.md)。
- [ ] 多屏、输入法、长模型名、高 DPI、实机安装视觉走查和全线路参数仍未签收。

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 Electron 中实现三张确认稿的布局和操作，用同一套 React 组件完成离线验收和在线任务。

**Architecture:** 在旧应用外加桌面视图层，旧模式和门户路由保持原有数据格式。组件通过窄接口订阅任务事件，预览、项目文件、审批、计费由主进程控制。

**Tech Stack:** React 19、TypeScript、Zustand、Electron、Vitest、Playwright、pixelmatch。

---

[总计划](2026-12-23-workbench.md) · [三图和测量值](../specs/2026-12-23-workbench/README.md) · [模型](2026-12-23-workbench-models.md) · [执行](2026-12-23-workbench-runtime.md) · [创作](2026-12-23-workbench-media.md)

预计 24–34 人日，含界面、状态、组件测试与视觉联调，不重复计算模型、主进程和跨平台总验收。U0–U2 可直接使用固定数据并行推进，禁止生产代码自动加载演示内容。

## 文件归属

| 区域 | 新建文件 | 对接现有位置 |
| --- | --- | --- |
| 覆盖原图的测试 | `e2e/workbench/visual.spec.ts`、`e2e/workbench/scene.tsx`、`e2e/workbench/preview.html`、`e2e/workbench/playwright.config.ts` | `package.json`、`package-lock.json`，基准只读 |
| 桌面外壳 | `src/workbench/Workbench.tsx`、`src/workbench/workbench.css`、`src/workbench/navigation.ts`、`src/workbench/Sidebar.tsx`、`src/workbench/TitleBar.tsx`、`src/workbench/brand.svg` | `src/App.tsx:46–80,208–239`、`src/components/Header.tsx`、`electron/main.cjs:27–44`、`electron/preload.cjs` |
| 任务和项目 | `src/workbench/ProjectTree.tsx`、`src/workbench/workspaceStore.ts`、`electron/workbench/projects.cjs` | 复用运行时 R0 和 R9 的项目授权、事件库和重启恢复，禁止并存第二套日志 |
| 中栏 | `src/workbench/Timeline.tsx`、`src/workbench/timeline.ts`、`src/workbench/Composer.tsx`、`src/workbench/ApprovalPanel.tsx` | `src/workbench/models/selection.ts`、`src/workbench/runtime/contracts.ts`，保留 `src/components/InputBar.tsx` 给已有页面 |
| 右栏 | `src/workbench/Inspector.tsx`、`PreviewPane.tsx`、`ChangesPane.tsx`、`TerminalPane.tsx`、`AssetsPane.tsx` 均在 `src/workbench/` | R5 文件/终端、R6 预览、创作工具资产索引。使用当前稳定 ID 读取详情 |
| 连接与设置 | `src/workbench/Connection.tsx`、`src/workbench/Skills.tsx` | `src/components/SettingsModal.tsx`、`src/lib/apiProfiles.ts`、`src/lib/settingsConnection.ts`；托管登录和桌面个人凭据分别处理 |

## U0 · 建立对照环境（3–4 人日）

2026-12-23 已在 Windows 本地建立对照环境。先运行 `npm run build`，再运行 `npx playwright test -c e2e/workbench/playwright.config.ts`。其中 desktop.spec.ts 使用隔离用户目录打开本地构建，场景测试单独使用 Vite。CI 工作目录、后续阶段重测和完整 U6 验收仍待核对。

- [x] 先按[基准第 5 节](../specs/2026-12-23-workbench/README.md)校验七个文件。安装测试依赖，执行 `npm install -D --save-exact @playwright/test pixelmatch pngjs @types/pngjs` 和 `npx playwright install chromium`。锁文件记录真实版本。不要把 Playwright 测试放到 `src` 中，以免混入 Vitest。
- [x] 在 `e2e/workbench/playwright.config.ts` 使用下列配置。通过独立测试服务提供 `/e2e/workbench/` 的页面，仅在测试环境挂载与产品共用的 Workbench。禁止生产 URL 参数开启测试模式。

```ts
import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: '.', workers: 1, retries: 0,
  outputDir: '../../output/workbench/visual',
  use: { baseURL: 'http://127.0.0.1:5198', deviceScaleFactor: 2, locale: 'zh-CN' },
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 5198 --strictPort',
    cwd: process.cwd(), url: 'http://127.0.0.1:5198', reuseExistingServer: false
  }
})
```

- [x] 在 `e2e/workbench/visual.spec.ts` 放入对照测试。给[实测清单](../specs/2026-12-23-workbench/baseline.json)中各块添加 `data-wb` 属性，名称与 boxes 的键一致。测试直接读取用户确认稿，禁止首次运行生成期望图。

```ts
import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import pixelmatch from 'pixelmatch'
import { PNG } from 'pngjs'

const dir = 'docs/superpowers/specs/2026-12-23-workbench/'
type Scene = {
  file: string, theme: string, panel: string, openModels: boolean,
  viewport: [number, number], boxes: Record<string, number[]>
}
const scenes: Scene[] = JSON.parse(readFileSync(dir+'baseline.json', 'utf8')).scenes
for (const s of scenes) test(s.file, async ({ page }, info) => {
  const [width, height] = s.viewport
  await page.setViewportSize({ width, height })
  await page.goto('/e2e/workbench/?theme='+s.theme)
  await expect(page.locator('[data-wb="frame"]')).toBeVisible()
  if (s.panel === 'changes') await page.getByRole('tab', {name:/变更/}).click()
  if (s.openModels) await page.locator('[data-wb="model"]').click()
  await expect(page.locator('[data-wb="frame"]')).toHaveAttribute('data-ready','true')
  await page.evaluate(async () => { await document.fonts.ready })
  await page.mouse.move(1, 1)
  const received = await page.screenshot({animations:'disabled', caret:'hide'})
  const reference = readFileSync(dir+s.file)
  const a = PNG.sync.read(reference), b = PNG.sync.read(received)
  await info.attach('reference', {body:reference, contentType:'image/png'})
  await info.attach('actual', {body:received, contentType:'image/png'})
  expect([b.width,b.height]).toEqual([a.width,a.height])
  const d = new PNG({width:a.width,height:a.height})
  const changed = pixelmatch(a.data,b.data,d.data,a.width,a.height,
    {threshold:0.15,includeAA:false})
  await info.attach('diff',{body:PNG.sync.write(d),contentType:'image/png'})
  expect.soft(changed/(a.width*a.height)).toBeLessThanOrEqual(0.01)
  for (const [key, ref] of Object.entries(s.boxes)) {
    const scope = ['site','campaign','spring'].includes(key)
      ? page.frameLocator('iframe[data-wb-preview]') : page
    const rect = await scope.locator('[data-wb="'+key+'"]').boundingBox()
    if (!rect) throw Error('Missing region '+key)
    const actual = [rect.x,rect.y,rect.width,rect.height]
    actual.forEach((v,i) => expect.soft(Math.abs(v-ref[i]),key+' / '+i).toBeLessThanOrEqual(2))
  }
})
```

- [x] 用 `npx playwright test -c e2e/workbench/playwright.config.ts visual.spec.ts` 观察缺少 frame 的失败。配置文件内 cwd 要解析为仓库根目录，在 Windows 和 CI 上核对实际工作目录。若有无关进程占用 5198，改测试端口并保持两处一致，不停止用户的进程。
- [x] 新建 `e2e/workbench/index.html` 和 `e2e/workbench/scene.tsx`。按基准第 3 节向测试专用数据源注入项目、模型、时间和事件。离线场景通过 `iframe[data-wb-preview]` 嵌入 `preview.html`，用两幅 SVG 和真实 DOM 排出云岫首页，第三幅 SVG 作视频封面。测试服务监听 5198，样例地址文本为 localhost:5173。真实客户端使用 R6 独立预览，另采集整窗截图。等必要素材加载、字体就绪、面板渲染、布局稳定再置 `data-ready`。正式构建扫描 `dist`，不得包含测试账号、测试任务、模拟服务。
- [x] 第 75 批 `9a25d4d` Windows x64 免安装体验包实测双栏、对话和工作区聚焦，切换四个面板保留草稿，展开固定离线示例详情。三态截图与差异见 [S0 验收记录](../../workbench-s0.md)。U6 真实任务及正式安装环境待验。
- [ ] U1–U5 每次重跑，逐块修正差异，U6 必须三态全部通过并逐图复核。差异报告留在 `output/workbench/visual`。建议提交 `test: compare workbench against approved desktop scenes`，只提交依赖和 `e2e/workbench/` 下的源文件。

## U1 · 外壳、路由和窗口框架（4–5 人日）

- [x] 新建 `src/workbench/navigation.test.ts`，执行 `npm test -- src/workbench/navigation.test.ts`，预期找不到导航模块。

```ts
import { expect, it } from 'vitest'
import { resolveScreen } from './navigation'
it('门户和 Web 不能通过桌面选择取得执行入口', () => {
  expect(resolveScreen(true, false, true, 'workbench', 'video')).toBe('workbench')
  expect(resolveScreen(true, true, true, 'workbench', 'video')).toBe('video')
  expect(resolveScreen(false, false, true, 'workbench', 'agent')).toBe('agent')
  expect(resolveScreen(true, false, false, 'workbench', 'gallery')).toBe('gallery')
  expect(resolveScreen(true, false, true, 'legacy', 'agent')).toBe('agent')
})
```

- [x] 新建 `src/workbench/navigation.ts`。视图只负责展示，主进程另行鉴权。

```ts
import type { AppMode } from '../types'
export function resolveScreen(desktop: boolean, managed: boolean, enabled: boolean,
  view: 'workbench'|'legacy', old: AppMode): AppMode|'workbench' {
  return desktop && !managed && enabled && view === 'workbench' ? 'workbench' : old
}
```

- [x] 保持 `src/types.ts:6` 的三种 AppMode 和 `src/store.ts:680` 的旧持久化逻辑。`src/App.tsx` 在旧 Header、Workspace 和 InputBar 的共同父级分支选择整个工作台。设置、更新、图片查看、确认框和通知始终只有一个实例。桌面显示开关由本地构建配置和可信主进程决定，初始关闭，可一键回旧版。`?mode=agent|gallery|video` 仍先进入对应旧页面。工作台 Agent 模式菜单保留「打开经典 Agent」入口。
- [x] 在 `Workbench.tsx` 将顶层分成 aside 和 main，main 再分顶栏及左右工作区。使用独立 CSS 作用域，外层高度占满可用客户端、滚动留在内区。对照 `baseline.json` 逐块加注 `data-wb`。外壳布局起点如下。

```css
[data-wb="frame"] { display:grid; grid-template-columns:clamp(170px,16.2vw,254px) minmax(0,1fr);
  grid-template-rows:auto minmax(0,1fr);
  height:100dvh; box-sizing:border-box; border:1px solid var(--wb-line); overflow:hidden }
[data-wb="nav"] { grid-row:1/3; min-height:0; display:flex; flex-direction:column }
[data-wb="top"] { height:clamp(50px,4.3vw,66px); grid-column:2 }
[data-wb="work"] { display:grid; grid-template-columns:minmax(0,49.2fr) minmax(0,50.8fr);
  grid-column:2; min-height:0; overflow:hidden }
[data-wb="chat"] { min-height:0; display:flex; flex-direction:column; padding-inline:clamp(15px,2.2vw,38px) }
[data-wb="timeline"] { flex:1; min-height:0; overflow:auto }
[data-wb="compose"] { flex:none; border-radius:18px }
```

- [ ] 复制本次标志到 `src/workbench/brand.svg`。按基准表实现主题变量，复用已有系统／浅色／深色偏好。Windows 标题栏按钮接受信窗口的最小化、最大化/还原、关闭，保留双击和拖拽。macOS 适配系统交通灯。仅在桌面工作台开启时切换对应窗口样式，检查旧版没有双标题栏。关闭有任务的窗口时给出继续后台运行或停止的真实选择，不能静默重复提交。
- [ ] 重跑导航测试和 `npm test -- src/components/Header.test.tsx src/components/AgentWorkspace.test.tsx src/store.workspaceHydration.test.ts`，预期全绿。检查旧入口互相切换、返回工作台、门户事件和刷新恢复。提交 `feat: gate desktop workbench without changing legacy modes`。

## U2 · 单 Key 引导、项目与会话（3–5 人日）

- [x] 第三十三批 `97ff111` 新版三栏桌面在本地工作区列出纯文本任务，直接选模型、多轮发送、停止和重载后重开。模型菜单支持勾选、键盘和焦点恢复。右栏预览最近成功回复的首个代码块，不写入文件。Windows Electron 模拟测试见 `e2e/workbench/text-chat.spec.ts`。
- [x] 第三十四批 `0e19530` 接入本地项目分组和任务切换。新增工作台对话、当前任务和独立草稿按原密钥加密恢复，后台回复只更新所属任务，重开不重发。历史归属不明确的旧会话留在经典 Agent。`e2e/workbench/projects.spec.ts` 验证 Windows 同尾号换号和重启。
- [x] 第三十五批 `81d7775` 新版侧栏支持项目和任务改名、最近打开的五项非空任务、按任务归档和恢复。回复中不能归档。跨项目同名任务用 ID 区分，恢复时保留草稿且不发请求。
- [x] 第三十六批 `052c9d9` 项目菜单支持固定、取消固定、归档和恢复。保留至少一个可见项目，生成中禁归档。项目归档后从最近任务中隐藏，恢复时打开上次任务，独立归档的任务保持原状。Windows 模拟验证重启和重载后顺序、草稿、恢复及不重发。
- [x] 第三十七批 `d979f83` 在输入框下和右侧「变更」接入当前任务目录。仅展示文件夹名称，取消更换保留原绑定，支持解除，切换任务、归档、停止生成和离开工作台会清除绑定。Windows Electron 用模拟系统选框和真实临时目录验证，截图见交接记录。
- [x] 第三十八批 `407f917` 新版「变更」面板支持预览目录、刷新、只看变化和显示全部。仅比较相邻两次未截断清单的名称与类型。取消更换保留预览，重新选择、解除、任务切换或预览失败清空。`bed7ee8` 延长固定视觉测试的就绪等待，三场景复跑通过。
- [x] 第四十五批 `422338f` 三栏输入区显示授权文本模型、协议和扣费账户，回复期间禁切换，保留停止。Windows Electron 模拟同任务三轮切换，撤权后拒绝发送，重新打开菜单移除旧选择。
- [x] 第 82 批 `73679e6` 区分仅检查前 200 项和已达到 50 项显示上限。临时增加 250 个文件再移除，两个方向刷新均不以截断清单推断增删。
- [x] 第 84 批 `b95eb05` 工作台后台检查更新失败时保留错误状态，避免弹窗阻断输入。手动检查、下载和安装失败仍有提示。
- [x] 第 87 批 `eb3578c` 当前与后台任务生成时提示旧版读取风险，最后保存未确认或失败时保留，成功后撤下。此提示不判断具体旧版本的兼容性。
- [x] 第 88 批 `0ce5bdf` 连接验证期间可按 Esc 或点击取消，密钥清空，草稿保留，重新输入后可再次验证。
- [x] 第 89 批 `ecb3162` 对话和终端共用本任务回放记录，工具进度和结果可展开，切换时忽略旧订阅的迟到事件。
- [x] 第 90 批 `b9e0b75` 仅在回放和预览步骤都成功后展示离线示例构图。同一登录刷新恢复，换号后隔离。
- [x] 第 91 批 `41f288c` 完整目录预览区分新增、移除和同名类型变化。任一次预览截断都不推断差异。
- [x] 第 92 批 `04db98f` 变更页按前后行号显示同一任务最近两次完成回复的首段同语言代码，保留缩进、空行和重复行。
- [x] 第 93 批 `08324ca` 对话工具结果可打开终端、展开并聚焦对应调用。验证从隐藏右栏进入，原回放仍暂停。
- [x] 第 94 批 `2421be1` 每轮识别前 64 个完整代码块。预览选择片段，变更按语言和同语言顺序配对，可切换本次和上次片段。
- [x] 第 95 批 `85ecd5b` 素材页索引当前任务已完成回复的代码，按轮次倒序显示，按语言筛选并查看原文，刷新重建。
- [x] 第 96 批 `2c3a5ef` 从素材页按轮次和片段编号定位原回复，恢复分栏、展开并聚焦对应代码，无额外请求。
- [x] 第 97 批 `3740ed2` 组合筛选语言、轮次标签和代码内容，每页最多 50 个片段。120 轮过滤和 101 段翻页单测通过。
- [x] 第 98 批 `17a59e7` 两个任务都有第 1 轮第 1 段，来回切换后搜索词、语言、选中项与展开状态隔离，定位到各自的回复。
- [ ] 对照图一继续补齐真实工具与素材事件、项目图片和视频索引、文件正文差异。固定场景浅色、深色、模型菜单像素差异分别为 0.628%、0.635%、0.767%，仅作布局回归，完整产品仍需实测。

2026-12-23 已实现同窗口刷新恢复。本地新任务使用配置、项目和线程组合键，切换配置或凭据时清除。识别到的密钥不写入会话存储。完整的跨重启项目、授权和恢复仍需联调。

- [x] 在 `src/workbench/workspaceStore.test.ts` 写跨项目隔离测试，运行 `npm test -- src/workbench/workspaceStore.test.ts`，预期缺少实现。

```ts
import { expect, it } from 'vitest'
import { draftKey } from './workspaceStore'
it('同名任务不会串草稿', () => {
  expect(draftKey('a/b','c')).not.toEqual(draftKey('a','b/c'))
  expect(draftKey('p','t1')).not.toEqual(draftKey('p','t2'))
})
```

- [ ] 在 `workspaceStore.ts` 导出 `export const draftKey = (projectId:string, threadId:string) => JSON.stringify([projectId,threadId])`，按此键存储草稿和视图。正文、执行日志归主进程，已存在的图库和简易 Agent 数据按原 ID 引用，不批量改写历史。切换账户即隔离列表、输入、引用和审批。
- [ ] 首次启动只显示本站 Key 输入和连接，粘贴后脱敏，内存清空明文，区分验证中、无授权、已撤销、余额不足、网络异常和无可用模型。只接主进程凭据接口及 `window.workbench.listModels({profileId})`。换 Key 强制刷新，旧任务中模型失效时明确提示重选。
- [ ] 继续验证目录授权与文件操作隔离。移除项目只撤销工作台引用，不删除本地目录。无目录时可普通对话、调用已授权的创作工具，文件写入前再请求选择目录。支持 Ctrl/Cmd+N、界面收展和键盘导航。新任务不能清空正在运行的其他项目。
- [ ] 加入两项目同名文件、原目录被移动、快照跨账号、应用重启和无 Key 时能查看历史的回归场景。重跑本节测试，实际重启一次，确认原始草稿隔离。提交 `feat: connect credentials and restore project sessions`。

## U3 · 中栏任务流与操作记录（4–6 人日）

- [x] 在 `src/workbench/timeline.test.ts` 先验证重播与断档。`npm test -- src/workbench/timeline.test.ts` 初次应报模块缺失。

```ts
import { expect, it } from 'vitest'
import { acceptEvent } from './timeline'
it('迟到、重复和错任务的事件不改变当前对话', () => {
  expect(acceptEvent('r',4,{runId:'r',seq:4})).toBe('ignore')
  expect(acceptEvent('r',4,{runId:'other',seq:5})).toBe('ignore')
  expect(acceptEvent('r',4,{runId:'r',seq:7})).toBe('replay')
  expect(acceptEvent('r',4,{runId:'r',seq:5})).toBe('append')
})
```

- [x] 在 `src/workbench/timeline.ts` 写第一层判定。各任务维护独立游标，从 0 开始，首个事件序号为 1。

```ts
export function acceptEvent(runId:string, last:number, event:{runId:string,seq:number}) {
  if (event.runId !== runId || event.seq <= last) return 'ignore'
  return event.seq === last + 1 ? 'append' : 'replay'
}
```

- [ ] 使用 `onEvent` 订阅，卸载时退订。先订阅后读 `replay(runId,last)`，在补齐前缓存新事件并按序去重。流式文本增量按帧合并，仅跟随位于底部的滚动位置。用户查看旧消息时显示回到底部按钮。渲染 Markdown 和代码时禁用原始 HTML、自动外链和本地路径直接导航。
- [x] 第 55 批 `0f3a315` 在终端保留本地自检并新增离线示例。Windows Electron 验证停止、重播、展开结果、正常完成、用量未知和预算耗尽。示例仅用界面定时器，未连接主进程执行器。
- [x] 第 56–60 批 `3c118ba`、`1b0f773`、`0e8b958`、`ae75f66`、`c9dfbf3` 将终端示例切换为事件驱动。每次调用单独展示进度和结果，按任务手动继续暂停示例。单测覆盖乱序重播和旧订阅，Windows 覆盖切换任务再继续、暂停时停止及失败详情。仅当前会话内有效。
- [x] 第 76 批 `2cb0543` Windows 调试包验证新任务无法读取、继续或停止旧任务暂停示例，切回原任务可手动继续。
- [x] 第 61–65 批桌面终端订阅固定示例事件并按序号重读日志。Windows Electron 验证刷新保留暂停，正常退出重开后显示中断，未重复执行。无桌面接口时仍为会话内模拟。
- [ ] `tool.started / progress / completed / failed` 按 toolCallId 折叠。`media.updated` 通过 assetId 更新同一缩略图。`files.changed`、`terminal.output`、`preview.ready` 打开相应右栏。`usage.updated` 呈现已确认费用和未知项。仅从终态显示完成、失败或停止，用时由实际时间计算。断网、暂停、待批准和恢复中单独显示。
- [ ] 复制只复制可见回答，点赞状态本地保存，重新生成创建子分支，涉及付费或写入重新走审批。点击工具条目能定位具体记录。测试重复订阅、掉线恢复、晚到的媒体结果、停止后仍有远端任务和跨窗口事件。重跑本节测试并提交 `feat: project ordered run events into workbench timeline`。

## U4 · 输入、模型、权限和批准（4–6 人日）

- [x] `CodeApproval.tsx` 显示项目、操作、计划步骤、补丁或命令、发送给模型的内容范围、费用未知及有效期。允许一次、拒绝、停止和重复点击保护已验证。手动操作明确标为本机，切任务后不可复用旧审批。

- [ ] 在 `src/workbench/Composer.test.tsx` 加模式断言。运行 `npm test -- src/workbench/Composer.test.tsx`，预期找不到映射。

```ts
import { it, expect } from 'vitest'
import { needsTools } from './composerPolicy'
it('对话仅使用文本，其他模式先验证工具能力', () => {
  expect(['chat','plan','code','agent'].map(needsTools)).toEqual([false,true,true,true])
})
```

- [ ] 新建 `src/workbench/composerPolicy.ts`，导出 `export const needsTools = (mode:string) => mode !== 'chat'`。调用 M4 的 `selectModel(rows,modelId,needsTools(mode))`。不可用时说明原因并禁用提交，不静默换模型或计费线路。当前任务运行中切换只影响新回合，跨供应商通过已公开的消息摘要和授权附件交接。
- [ ] 实现「+」、`@` 引用、粘贴、拖入及移除。只传受控引用 ID，拒绝过大或越权引用。Enter 提交、Shift+Enter 换行，输入法组词时跳过提交；生成中显示停止。模式为对话、计划、编程、Agent。计划只读，展示执行清单后由用户启动实际操作。权限为默认、只读、每次询问，由主进程取更严格规则。
- [ ] V3 模型菜单核对当前勾选、上下键、Esc 关闭和焦点返回。切换任务的待处理计数和界面重建仍需验收。不可从日志恢复已失效的操作许可。
- [ ] 验证无权限、网关撤权、拒绝、终止、中途变更项目、重复计费提示和未确认写入，测试信息需用固定合成数据。重跑 `npm test -- src/workbench/Composer.test.tsx src/workbench/models`，提交 `feat: wire composer modes attachments and approvals`。

## U5 · 预览、变更、终端、素材和技能（4–5 人日）

- [x] 第 109–111 批在「素材」页展示当前项目已绑定的本机图片和视频封面、尺寸与时长，支持分页、缺失提示和刷新。切换项目时取消旧读取，离开素材标签时释放封面地址。`project-assets.spec.ts` 使用独立测试目录，视频为合成记录。

- [ ] 新建 `e2e/workbench/panels.spec.ts`，在同一个测试配置下跑 `npx playwright test -c e2e/workbench/playwright.config.ts panels.spec.ts`。先确认缺少真实标签和语义控件时失败。

```ts
import { expect, test } from '@playwright/test'
test('切换四栏不销毁输入和选择', async ({page}) => {
  await page.goto('/e2e/workbench/?theme=light')
  const box = page.getByRole('textbox',{name:'任务输入'})
  await box.fill('下一步只修改标题')
  for (const name of [/变更/,/终端/,/素材/,/预览/]) {
    const tab=page.getByRole('tab',{name})
    await tab.click()
    await expect(tab).toHaveAttribute('aria-selected','true')
    await expect(box).toHaveValue('下一步只修改标题')
  }
})
```

- [ ] 预览使用 R6 的隔离浏览器。同步窗口位置、缩放和右栏实际矩形，弹出菜单、设置和全局审批时隐藏原生预览层，避免遮挡。切换桌面和手机视口、前进、后退、重载、展开均调用真实导航功能。禁止继承本站凭据、桌面 IPC 和用户日常浏览器登录态。
- [x] 第 118 批 `130d9c5` 已绑定项目可检查全部素材，显示进度、停止、本组及全项目不可用数量。Windows Electron 跨页检查及切换项目清空结果通过。
- [x] 第 119 批 `5d4b3fb` 经典编辑器左上角高亮返回工作台，图片和视频入口提供悬停说明。Windows 1024×700 验证三种入口往返、草稿保留和 Agent 标题不遮挡导航。
- [x] Windows 离线 · `4f84696`、`6b6d4ed` 保存账户后从侧栏进入新版图片或视频，返回不离开工作台。对话附件、草稿、回复、项目原图和文本副本可转创作，确认后才提交。未连接可用本机编辑。
- [x] 第 146–150 批 `d8aadfd`、`7f2e9ec`、`d98e0a9`、`c5dd8f4` 侧栏和空任务创作进入原生画布，在工作台返回和切换模式。未发送提问追加、项目原图复用、明文下载、项目搜索和 1024 × 700 短片编辑经离线实测。
- [x] 第 126–135 `e58709f` 至 `c1f0813` 对话复制、复用回调、Markdown、搜索和首尾定位。`da0b91e` 至 `e1a5fc0` 项目与任务标题搜索、状态、展开、统计及归档搜索。复用回调已于第 148 批接入。
- [x] 第 120 批 `810622b`、`4a5b65d` 素材面板可切换本机图片和视频，预览后添加，定位到所在组，展开后确认移出。确认可取消，重启保留选择。
- [x] 第 117 批 `e3df03e` 项目素材面板可展开本地原图和视频，单次只展示一项，收起停止播放并释放资源。Windows Electron 离线回归通过。
- [x] `CodeBrowser.tsx`、`CodeWorkspace.tsx`、`LocalCode.tsx` 支持检索定位、分页及版本提示，编辑和新建先看差异。变更面板区分 Git 与当前任务修改，逐文件显示冲突和撤销入口。终端显示目录、命令、复制范围、输出、退出码、耗时、测试统计和截断警示，可停止和复制经处理的日志。
- [ ] 素材面板补导出和继续引用。技能中心实现列表、来源、权限、启停、失败说明及 MCP 状态。
- [ ] 在真实安装包重跑切栏、原生预览遮挡、撤销、停止和播放。自动化测试全绿后提交 `feat: connect preview changes terminal assets and skills`。

## U6 · 最终界面收口（2–3 人日）

- [ ] 执行 `npm test -- src/workbench`、`npm run build`、`npx playwright test -c e2e/workbench/playwright.config.ts`。按三张原稿分别标注偏差。禁止更新期待截图来消除失败。
- [ ] 具体走查 1024 × 700 小窗、1280 × 860 默认窗、两套基准窗、1920 × 1080、Windows 高 DPI、双 Mac、中文输入法、键盘、长模型名、长日志和双显示器。缩窄优先收起侧栏；输入框、停止和审批不得移出可用区域。
- [ ] 在打包客户端断开全部测试夹具，核对真实会话、真实预览和三态布局。确认经典 Agent、图库、视频任务在切换后仍继续，屏幕图、活动日志和安装包不含测试 Key。报告纳入总计划验收表。按实际修改文件提交 `fix: align packaged workbench with approved scenes`。
