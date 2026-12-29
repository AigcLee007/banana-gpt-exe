# 工作台联调、发布与扩展 Implementation Plan

### 2026-12-26 · P07 Windows 电脑操作与 P06 计费保障

- [x] Windows x64 体验目录 159 份文件与核心核验通过。离线 P06、P07 两项通过，原生记事本输入回读与切窗探针通过，见[验证范围](../../workbench-p07.md)。
- [ ] nativeDesktop 完整验收仍需真实人工审批保存、遮挡与缩放、Mac 双架构、安装及升级证据。

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让每项能力有可复查证据，在不影响旧数据、未结算任务和已发布版本的前提下完成交付。

**Architecture:** 先在隔离环境执行离线回归，再用受限额度和安装包做真实验收。附加的多 Agent 和定时任务只复用通过验收的工具链，不影响基本工作台的发布判定。

**Tech Stack:** Vitest、Playwright、Node 测试、Electron、GitHub Actions、Windows NSIS、Mac DMG。

---

[总计划](2026-12-23-workbench.md) · [原图](../specs/2026-12-23-workbench/README.md) · [版本更新说明](../../../版本更新说明.md) · [桌面更新说明](../../desktop-auto-update.md)

Q1–Q3 是正式发布前的集成与验收，合计 12–20 人日。A1–A2 为建议的后续增强，另计 10–18 人日。开发分支备份和本地测试构建按实际记录核对。正式发布和站点切换均未执行。

## 2026-12-26 · 第二阶段，编程执行

- [x] Q1 `agent-fixture.mjs` 与 `phase-two.integration.mjs` 在源码和 Windows 独立体验包中各通过 4 个编程场景。第一阶段 2 个场景各自通过。真实目录、索引、文件写入、进程和加密记录配合离线三协议响应。`3147f26` 补验无 Git、审批中外部保存及撤销前后 BOM 和 CRLF。详见[第二阶段交付记录](../../workbench-phase-two.md)。
- [x] Q1 `6d56610` 解决并行 Vite 监听临时 Git 项目的改名冲突。190 个文件、2,699 项通过，3 项 Linux 专用测试跳过。Windows 专项通过 84 项，2 项因符号链接权限跳过。真实 Codex 进程 15 项、脚本 26 项通过。分开构建和回归后刷新专项连续 3 次通过，Playwright 全量 67 项通过。
- [x] Q3 Windows `--dir` 体验包核对 153 份应用文件、核心、许可与预览标志，按独立资料目录启动。验收页 25 张图均来自该包，手动步骤可在本机独立示例中复现。
- [ ] Q2/Q3 真实网关、账单、商业权限、三平台安装及升级回滚待验。未开放正式线路、构建第二阶段 NSIS 或 DMG、递增版本、发布或切换下载清单。

## 2026-12-26 · 第一阶段，接通智能体

- [x] Q1 工作台 Playwright 67 项连续通过。固定 Windows 核心进程 15 项通过。`scripts/workbench/phase-one.integration.mjs` 在源码和体验包中各通过 2 个场景，验证单账户三引擎、工具结果、压缩、停止、冷启和强制退出。详情见[第一阶段记录](../../workbench-phase-one.md)。
- [x] Q3 `45b37a0`、`4293b5f` 分开构建体验版和正式配置，锁定三平台核心、声明和指纹，增加 Windows 与 Mac 构建时核对。本机 Windows 体验目录、正式配置未签名 NSIS 测试包各核对 145 个应用文件，核心与许可一致，预览标记符合各自配置。NSIS 嵌入内容和更新清单通过，未安装。
- [ ] Q2/Q3 还需新包的真实计费、上游线路与商业资格、三平台安装升级及回滚验证。当前仍为 `0.4.6-banana.28`，未运行正式流水线。发布前重新核对线上版本、递增并单独提交版本文件。

## 文件和责任

| 任务 | 文件 | 责任人 |
| --- | --- | --- |
| Q1 | 新增 `scripts/workbench/desktop-fixture.mjs`、`scripts/workbench/gate.mjs`、`scripts/workbench/gate.test.mjs`；衔接 `scripts/workbench/yunxiu-e2e.mjs` | 集成工程师 |
| Q2 | 新增 `docs/releases/workbench-acceptance.md`；产物保存到 `output/workbench/`，脱敏后附到内部验收记录 | 测试负责人、桌面工程师和网关负责人 |
| Q3 | 按需更新 `package.json`、`package-lock.json`、`build/desktop-updates.cjs`、`.github/workflows/desktop-build.yml`、`版本更新说明.md` 和 `docs/desktop-auto-update.md` | 发版负责人 |
| A1–A2 | 新增 `electron/workbench/delegation.cjs`、`electron/workbench/schedule.cjs`、`src/workbench/Automation.tsx` 及对应测试；扩展 `electron/workbench/journal.cjs` | 运行时与前端工程师 |

## Q1 · 离线集成和失败演练（4–6 人日）

- [x] 2026-12-29 · P09 Windows 本地验证。经典 Agent 恢复、旧账户、创作流程、图片、素材库和视频迁移共 8 项，浏览器历史数据 2 项，视频恢复 5 项。历史测试须使用仓库 Playwright 配置启动本地页面。视频恢复把账号验证与工作台挂载的模型目录请求单独计数，保留视频提交、查询和下载的逐条断言。
- [x] 用冻结提交 `c7e3a50` 构建旧应用，在临时用户目录写入未发送草稿、文档、收藏和分类，关闭后用新版打开。验证账号可用、草稿和资料保留、技能未默认启用。运行 `e2e/workbench/upgrade-profile.spec.ts` 时将 `WORKBENCH_PREVIOUS_APP` 指向旧版已构建的应用根目录。
- [x] 已在独立资料目录补做 Windows NSIS 升级和手动回退，见 Q3。

- [x] `0ce67c4`、`5f6fd61` 为 P04 增加从普通对话读取、同项目新任务、纯文字提问、暂停后重启和目录复用的桌面场景。验证自定义名称、草稿、跨账户切换和归档恢复。另用实际开发目录核对工具返回内容与磁盘原文相同，纯文字请求中包含指定相对路径的摘录。模拟网关不会提供线上模型或计费证据。
- [x] P04 的失败复现、逐次审批、修改、原命令复测、冲突保护、停止、重启及撤销按原文件和 Git 索引字节核对。使用 `WORKBENCH_PACKED_EXE` 切换源码或独立包。运行 Electron 回归期间不重建其 `dist` 目录。

- [x] 第 74 批 `552fe78` 先在 `scripts/workbench/gate.test.mjs` 创建发布前判定测试，执行 `node --test scripts/workbench/gate.test.mjs`，已观察到缺少 gate 模块。

```js
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { missing, keys } from './gate.mjs'
test('真实账单和 Mac Intel 证据都不可省略', () => {
  const rows=Object.fromEntries(keys.map(k=>[k,{pass:true,ref:k,build:'a1'}]))
  assert.deepEqual(missing(rows,'a1'),[])
  rows.billing.pass=false
  rows.macIntel.build='old'
  assert.deepEqual(missing(rows,'a1').sort(),['billing','macIntel'])
  assert.equal(missing({},'a1').length,keys.length)
})
```

- [x] 加入 `scripts/workbench/gate.mjs`，复跑 2 项通过。覆盖 20 个键、旧构建、空引用和非布尔结果。判定仅检查记录完整性，负责人还须打开证据确认来源和实际结果。

```js
export const keys=['V1','V2','V3','legacy','singleKey','nativeRoutes','codex',
  'creative','billing','credentials','permissions','recovery','documents',
  'browser','nativeDesktop','extensions','winX64','macArm','macIntel','update']
export function missing(rows, build) {
  return keys.filter(k => {
    const row=rows?.[k]
    return !build || row?.pass!==true || row.build!==build ||
      typeof row.ref!=='string' || !row.ref.trim()
  })
}
```

- [ ] 在 `desktop-fixture.mjs` 建立桌面端到端启动器。仅在测试包启动前指定独立 userData、临时 Git 副本、测试凭据代理和本地三协议回放服务。测试使用打包资源路径和真实 preload。隔离生产账户、更新站、系统凭据和默认浏览器，测试进程退出后清理自己创建的临时资源。测试驱动不得成为正式包隐藏开关。
- [ ] 先调用 `node scripts/workbench/yunxiu-e2e.mjs --offline`，断言两个图片结果、一段可解码短片、实际 HTML/项目文件、一次批准后的命令、两种预览尺寸、零外部联网和零公开发布。分别模拟服务已接单后断线、工具事件重复、退出重进、同一项目双任务抢写、审批时关闭窗口、切换用户及急停。核对请求计数、文件差异、未决账单、进程树和重放顺序。
- [ ] 在同一提交上分别执行 `npm test`、`node --test electron/workbench/media/ledger.test.cjs scripts/workbench/gate.test.mjs`、`npm run build`、`npx playwright test -c e2e/workbench/playwright.config.ts`、`npm run desktop:pack`。任何失败均保留原始日志和最短复现场景，不用跳过测试消除失败。建议提交 `test: gate workbench integration and fault recovery`。

## Q2 · 真机、真实计费与视觉签收（5–9 人日）

第 73 批 `e3c107b` 已准备 [Mac 双架构验收单](../../workbench-mac-acceptance.md)。Windows 免安装调试包证据见 [S0 验收记录](../../workbench-s0.md)。Windows 安装版及两个 Mac 安装环境均未签收。

- [x] 第 85 批 `061b46d` 核对本地 Windows x64 NSIS 清单的版本、文件名、大小和两处 SHA-512，对照调试目录校验内嵌 EXE 与 `app.asar`。新旧包混用时校验失败。`2b18559` 将内部体验入口切换到 `r85b-pack`。仅校验本机构建，未运行安装程序。
- [x] 第 88 批 `94361e4` 将内部体验入口切到 `r88-pack`，独立测试配置，`--check` 通过。应用来自 `0ce5bdf`，调试目录比对 130 文件一致。未构建本批安装包，未发布。
- [x] 第 92 批 `6ac64f4` 切到独立的 `r92-pack`，保留上一批目录。应用来自 `04db98f`，`--check` 通过，包内 130 个文件一致。仅 Windows x64 未签名免安装体验，未发布。
- [x] 第 95 批 `89b663b` 启动独立的 `r95-pack`，应用来自 `85ecd5b`，`--check` 通过，包内 130 个文件一致。保留 `r92-pack`，未签名或发布。
- [x] 第 116 批 `3559456` 切至 `r116-pack`，应用 `f6a2019`，134 文件一致，16 项定向回归和启动器自检通过。清理第 107 批旧文件，保留第 111 批。仅未签名免安装包，未发布。
- [x] [S0 集中验收](../../workbench-s0.md#第-116-批集中验收)复核第 116 批体验包。前端版本记录为 `0b748ff`，已比对包含 `f6a2019` 的主进程。独立构建未签名 Windows NSIS 并核验内嵌程序与清单，未安装、部署或发布。
- [x] 第 111 批 `3a3944d` 切至 `r111-pack`，应用 `0701db9`，134 文件一致，15 项定向回归和启动器自检通过。保留第 107 批，清理第 103 批。仅未签名免安装包，未发布。
- [x] 第 107 批 `80d78f7` 切至 `r107-pack`，应用 `9655f87`，134 文件一致，Windows 与浏览器定向 14 项、启动器自检通过。保留第 103 批，清理第 99 批。未签名、安装或发布。
- [x] 第 103 批 `39cf11c` 切换至 `r103-pack`，应用来自 `b939211`，133 文件一致，定向 12 项及启动器自检通过。保留第 99 批，清理第 95 批。未签名、安装或发布。
- [x] 第 99 批 `828bfb5` 启动独立的 `r99-pack`，应用来自 `cbcb6fd`，`--check` 通过，包内 130 个文件一致。保留第 95 批，清理第 92 批及更早的六份解包目录。未签名或发布。

- [ ] 先执行 Q3 的测试包构建段。每个版本使用独立验收表，列为编号、提交哈希、安装包哈希、环境、动作、预期、实测、证据位置、复核人、结论。无实机、无授权线路或无费用证据标记未验证。修复后换提交，记录受影响测试，最终同一候选重新核验。
- [ ] 以下 20 个键与 Q1 一致，每个编号均要求独立证据。报告不保存用户原始项目、真实密钥、环境变量、完整请求头、屏幕私人内容或签名下载地址。

| 编号 | 场景与通过条件 |
| --- | --- |
| V1、V2、V3 | 逐个比对原图、实测、差异图和位置清单。视觉夹具仅用合成账号与模拟连接状态，不含任何真实凭据。正式画面显示真实记录 |
| legacy | 从旧版数据副本启动，比较历史任务、收藏、设置、草稿、模型线路、素材数量；经典 Agent、图片编辑/多图、视频续查、门户与 Web 各跑一次 |
| singleKey | 新安装只填本站 Key，换 Key、撤销、过期、余额不足、模型下架、离线、恢复均有准确反馈，隔离旧会话 |
| nativeRoutes | 三家各一条实测线路，核对上游，完成连续两次工具调用、取消和断流，检查协议字段和工具结果关联 |
| codex | 没有预装 CLI 和个人账号的干净机器，用随包核心经本站网关真实改文件、运行测试、拒绝操作、中断并续接 |
| creative | 完整云岫任务产出两张可打开图片、5 秒可播放视频、实际引用文件、可运行页面和两套视口报告。再用其余两家分别完成带工具的独立创作与小型编程任务 |
| billing | 对照网关逐项核账，单价、参考素材等适用附加费、预算、拒绝、取消、重试、后台续查均解释清楚。未知扣款须查清，无自动重复扣款 |
| credentials | 迁移前后对比旧设置、任务副本、日志、导出和子进程环境，无明文凭据。系统拒绝密钥库访问时不写明文 |
| permissions | 跨项目文件、链接越界、敏感目录、外发、审批重放、无权限 MCP、伪造窗口均被拦截。用户拒绝后无副作用 |
| recovery | 进程崩溃、断网、磁盘满、更新中断均可恢复记录。未定请求不重发，已知远端号只查状态。工作区原改动未被误撤销 |
| documents | DOCX、XLSX、PPTX、文本 PDF 分别读写、回读并用独立软件打开。损坏、宏、受保护文件不触发执行 |
| browser | 实际浏览器导航、表单、截图、手机/桌面切换。恶意页面无法调用本地 API、读取本站 Key 或绕过外发确认 |
| nativeDesktop | Windows 记事本与 Mac 文本编辑各完成受控输入、保存、回读，另验拒绝、切窗、遮挡、暂停和急停。浏览器演示不能抵扣 |
| extensions | 安装可信测试技能与本地 MCP，验证权限、停用、退出和工具越权拒绝。工作区内的不可信指令不会自动激活 |
| winX64、macArm、macIntel | 各自安装并冷启动，检查三种架构的二进制、沙箱、中文路径、字体、媒体解码、目录授权、无全局开发工具时的基本任务 |
| update | 测试更新源从旧版升级，忙时拒绝安装、完成后显式安装，退出不自装，离线重试。两种 Mac 手动覆盖安装后继续旧会话。正式发布后另核公网源 |

- [ ] 用同一份可回滚小项目，人工对照常用办公、代码修改、变更审阅、终端报错修复、网页检查和应用操作，记录成功率、人工干预次数、首字延迟、总耗时、费用、峰值内存和包体。分别记录客户端、网关、模型导致的差异。官方账号权益不在通过条件中。
- [ ] 组织第一次使用者完成「输入 Key → 新建项目 → 输入需求 → 明白费用和写入范围 → 看产物 → 再修改 → 撤销本轮 → 重新启动续看」。如果需打开配置文件、手输厂商密钥、看源码或手装 Codex 才能走完，判失败。建议提交 `docs: record workbench candidate acceptance results`，仅保留脱敏结果。

## Q3 · 构建、发布和回退（3–5 人日）

### 2026-12-29 · P09 隔离升级验证

- [x] Windows x64 独立应用标识、用户级 NSIS 和回环地址测试源。测试版本 0.0.1、0.0.2 用于演练。旧版来自冻结源码，新版包含 `482f8fa`。测试入口调用原生更新器并使用静默安装参数，不访问生产源。
- [x] 旧版写入临时账户、草稿、资料、分类和收藏。模拟 503 和 SHA-512 不符，旧版文件哈希不变。忙时拒装、退出不自装。重启显式触发升级，核对安装目录 app.asar 与构建哈希。新版用模拟高版本清单，下载后修改测试缓存，安装被拒，提示重新下载。
- [x] 手动重装已核对的旧包，再装新版。升级、回退、恢复三次启动均核对资料和技能入口。已卸载隔离客户端、停止测试源并移除临时安装包。
- [x] 预检关闭发布，三平台核心配置 7 项、WSL Ubuntu 临时目录发布和回退测试 6 项通过。Windows 体验版核对 184 文件、原生核心和两项桌面场景。

### P09 第三轮 · 2026-12-29

- [x] Windows 更新器在下载前按卷计算空间，安装前复检。空间按包大小估算，不能预留磁盘。隔离进程在校验测试安装包并写入版本记录后以 37 退出。模拟旧版重启会提示重新检查，不重放安装。目标版本启动清除记录。
- [x] 独立应用标识、用户级 NSIS 小型测试包，用夸大的解压尺寸模拟空间不足。退出码 112，旧文件哈希不变。另在卸载后、复制前插入退出码 73。初次手动重装曾发生一次 System.dll 访问冲突。改用 FileFunc 标准宏后再次验证 112 拦截，连续三轮 73 中断后用正常包重装返回 0，程序哈希及独立资料标记不变，无新增崩溃。已卸载测试应用。未在用户盘制造实际耗尽。
- [x] 旧版仍能启动时从更新提示重新检查并确认。若程序已被移除，须手动运行核验过的完整安装包，沿用原目录，保留用户资料。此次故障注入只验证安装边界。完整资料迁移另在免安装体验包中验证。
- [x] 两份真实 macOS Codex 固定归档 SHA-512、文件 SHA-256、Mach-O 类型和 CPU 通过，交叉指定架构均被拒。DMG 检查新增构建矩阵、原生系统、Node 架构一致性检查。脚本固定 LF，WSL bash 语法通过。
- [x] 全量 2861 通过、3 跳过。构建成功，最终更新和发布专项 54 通过、3 跳过。核心 8 项、WSL 6 项通过，预检禁止发布。p09-recovery 免安装体验包 185 文件及内核核对通过，技能和旧资料迁移通过，已切换并保留 p09-upgrade。体验包不运行 NSIS。
- [ ] Windows 复制途中断电、自动恢复和磁盘动态耗尽仍需虚拟机验证。Mac 双架构实机覆盖、签名、公网更新和正式发布未执行。

### P09 收尾评审 · 2026-12-29

**评审决定**　继续内部体验，暂不正式发布。P07.5 保持冻结，本轮未发起真实模型请求。没有部署、改下载清单或打正式标签。

| 验收范围 | 证据和边界 |
| --- | --- |
| Windows 安装中断 | [托管 Windows 2025 记录](https://github.com/AigcLee007/banana-gpt-exe/actions/runs/52449528461)及本机各三轮通过。独立标识的 NSIS 小型包先安装 0.0.1，卸载后写入 0.0.2 的首个文件即退出 73，检查主程序缺失。测试脚本复核修复包哈希，重新安装 0.0.3，比较版本、可执行文件及外部资料标记，最后卸载。未对宿主机执行关机或断电。 |
| 安装器修正 | 托管环境和本机复现过 0xc0000005。本机事件对应 System.dll 偏移 0x1581。参考 [electron-builder #7921](https://github.com/electron-userland/electron-builder/issues/7921)，仅换寄存器栈仍复现。`3a852f9` 对固定哈希的构建模板副本移除目录指针读取。保留已注册目录及 /D，首次安装默认使用 `%LOCALAPPDATA%\Programs`。自定义重定向的用户程序目录不再自动探测，可在安装器中选择。依赖模板升级需重审。 |
| 中断恢复 | `eeb6df8` 在旧版仍能启动时自动重新检查来源，支持临时记录已写完、尚未改名的情况。手动提前检查会取消启动定时器。重新安装必须再次确认。程序文件已缺失时由测试脚本模拟外部修复，客户端本身无法启动自修。 |
| 本地客户端 | 采用 `e3ff5a2` 对应的同一批 dist。Windows x64 体验包和独立 NSIS 检查包分别核验 185 个文件及核心。完整 NSIS 安装包未签名，只做离线检查。清单、安装器 SHA-512、应用及核心载荷一致，安装包 SHA-256 为 `65a7039e4dc8233ead3d5b588ae664394b4615e6994494cfb846656c07efbdde`。未覆盖正式安装。 |
| Mac 迁移 | 新旧 DMG 来自 `c7e3a50` 和当前工作台源码。验收在临时目录挂载、复制、检查签名和原生架构，关闭旧版后替换应用再打开同一份测试资料。通过草稿、文档正文、分类、收藏、模拟账户持久化和技能中心检查。[Intel 原生任务](https://github.com/AigcLee007/banana-gpt-exe/actions/runs/52450144104/job/162253991582)使用隔离测试钥匙串通过。未使用隔离参数的迁移测试曾超时，尚未锁定原因。ARM64 首次验收超时，后续 macOS 26、15 复测均未获得托管机，已[单独重试 ARM64](https://github.com/AigcLee007/banana-gpt-exe/actions/runs/52527284643)，仍待分配。 |
| 发布前缺口 | 专用 Windows 可还原虚拟机硬断电、真实磁盘耗尽、程序不可启动时的恢复，Mac 签名身份与真实登录钥匙串、两种实体机覆盖，正式签名及公网更新源仍待独立验收。 |

- [x] 进入收尾评审。全量测试 201 文件、2862 通过、3 跳过，平台测试 9 通过，WSL 隔离发布回退 6 项通过。本机打包版技能中心及跨版本资料迁移通过，发布预检关闭。
- [ ] 以上缺口不得用受控退出或测试数据代替签收。未完成前不切换发布清单。

### 测试包段

- [ ] 发布前在 `https://m.aittco.com/downloads/version.json` 核对当前版，依据仓库更新规则选择递增版本。产品名中的 1.0 不自动成为安装包版本。版本提交只含已测试功能及版本、锁文件和发布说明，核对包内二进制原产地、架构、哈希、许可证、离线依赖。验证锁文件和 `package.json` 一致、`npm test` 与 `npm run build` 通过。
- [ ] 日常推送仅备份到 `origin/codex/workbench-v1`。合并和推送到 `main` 需用户另行明确同意。普通 main 推送只触发 Windows 测试，手动打开 [Desktop Build](https://github.com/AigcLee007/banana-gpt-exe/actions/workflows/desktop-build.yml) → Run workflow → main → 保持 publish 未勾选 → Run workflow。核对三个测试产物 `desktop-windows`、`desktop-macos-arm64`、`desktop-macos-x64`，完成 Q2。该阶段不要推送版本标签。
- [ ] 桌面独有变更默认只发客户端。网关有缺口则由网关维护方先在测试环境通过 M0–M1，再按向后兼容方式开通少量测试分组。仅在 Web 代理或共享页面发生变化时构建 `gpt-image-playground`；仅在目录代码或格式变化时处理 `aittco-model-admin`。先实查服务器网络、挂载、代理、卷、提交和健康端点，再按版本更新说明第 2 节生成可直接执行的上线与回滚命令。每次只切换受影响的服务，保留旧容器及数据副本。

### 正式段

- [ ] Q2 全部签收且取得正式发布授权后，核对 main 仍指向候选提交。工作流再次构建时核实使用同一源码、锁定依赖和受信二进制。若要求逐字节复用已验收测试包，先在工作流中加可验证的候选产物晋升步骤；现有重新构建不能被记录为相同包哈希。
- [ ] 在 Desktop Build 选择 Run workflow → main → 勾选 publish → 填写更新说明 → Run workflow，等待 Publish desktop installers 成功。手动发布和 `v` 加精确版本标签二选一，避免重复触发。Windows 只发 NSIS x64，Mac 分别发 arm64/x64 DMG。
- [ ] 检查私有暂存校验、不可变文件、清单与 current 原子切换。核对下载页、`/downloads/version.json`、`/downloads/updates/win-x64/latest.yml`、三个链接、SHA512、大小、Range 206、缓存与跨域头。真实 Windows 旧客户端点「检查更新」，完成后手动重启安装。Mac 访问下载页，选对应芯片手动安装并检查系统授权。
- [ ] 故障优先关闭新任务入口，保留历史只读和远端任务追查。撤销异常线路或凭据，禁止自动重放。Web 回退旧容器和原卷；发布前失败保持旧 current，发布后由已核验的运维流程恢复上一有效清单。已装新版不会因清单回退自动降级，需发更高版本修复，迁移后旧程序无法读的数据先用副本验证恢复。禁止恢复明文密钥或清空用户工程。
- [ ] 交付记录逐项注明代码推送、网关变更、网页上线、目录服务、三平台构建、安装包正式发布、下载站清单切换、实机升级，分别附真实提交或运行记录。建议提交 `build: package verified workbench runtimes and release checks`。

## 建议增强项，单独估算

### A1 · 子任务和并行工作区（5–9 人日）

- [ ] 新增 `src/workbench/runtime/delegation.test.ts`。先用 `npm test -- src/workbench/runtime/delegation.test.ts` 看到缺少模块。原生层并行工具权限只能缩小，所有费用共享同一预算账本。

```ts
import { expect, it } from 'vitest'
import { createRequire } from 'node:module'
const { childTools }=createRequire(import.meta.url)('../../../electron/workbench/delegation.cjs')
it('子任务不能自行扩权',()=>{
  expect(childTools(['read','image'],['read','shell'])).toEqual(['read'])
})
```

```js
// electron/workbench/delegation.cjs
function childTools(parent, requested) {
  return [...new Set(requested)].filter(x=>parent.includes(x))
}
module.exports={childTools}
```

- [ ] 日志追加 parentRunId、隔离工作区引用和合并状态。父任务可拆成文案、素材、测试等分支。先以只读结果汇总，写入用独立 Git worktree 或队列，冲突由用户审阅，绝不强制覆盖。父任务中止撤销子授权并保留未结算账目。重跑测试及并发双写、预算同时耗尽、父任务中止，提交 `feat: delegate bounded project tasks`。

### A2 · 本地定时任务（5–9 人日）

- [ ] 新增 `src/workbench/runtime/schedule.test.ts`，运行 `npm test -- src/workbench/runtime/schedule.test.ts`，首次应缺少模块。

```ts
import { expect, it } from 'vitest'
import { createRequire } from 'node:module'
const { occurrence }=createRequire(import.meta.url)('../../../electron/workbench/schedule.cjs')
it('同一计划时刻不受本地时区表示影响',()=>{
  expect(occurrence('tea','2027-01-01T08:00:00+08:00'))
    .toBe(occurrence('tea','2027-01-01T00:00:00Z'))
})
```

```js
// electron/workbench/schedule.cjs
function occurrence(id, when) {
  return JSON.stringify([id,new Date(when).toISOString()])
}
module.exports={occurrence}
```

- [ ] 从技能中心内页管理任务，明确本地应用运行前提，记录 IANA 时区、下次执行时间、预算、暂停、删除和历史。以 occurrence 作为 SQLite 唯一键，重启和换时区不重复执行，错过时刻只提示。需要授权的动作等待用户，禁止无人值守接管桌面。复测重复唤醒、夏令时、凭据失效和手动停止。重跑测试并提交 `feat: schedule local tasks without duplicate runs`。
