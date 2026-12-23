# 艾特智绘工作台开发交接

新对话从这里开始。先核对 [开发分支与阶段备份规则](../agent.md) 和仓库实际状态，再看[总计划第 3 节的开发顺序和第 6 节的交付台账](superpowers/plans/2026-12-23-workbench.md)，只展开当前任务对应的子计划。

## 当前进度

| 项目 | 最近一次核对结果 |
| --- | --- |
| 核对日期 | 2026-12-23 |
| 开发位置 | `D:\gpt-iamge-2`，开发分支 `codex/workbench-v1`，跟踪 `origin/codex/workbench-v1`。从 `main@5e4c1d88e7f4` 建立，包版本 `0.4.6-banana.28`。1.0 是产品代称 |
| 已完成 | S0 第三批。R0 强退和双开验证 `c434232`，旧提示去除 Key `62f5f0b`，R1 工作台凭据库 `8625fdc`，M1 检查器 `2635286`，M2–M4 目录、缓存与选模 `23a5ef7`、`efc7ebe`、`e45373e`，主进程连接与版本隔离 `c26f4ad`，U2 连接窗口 `3d4ecac` |
| 停在这里 | **S0 进行中**。原生桌面「工作台连接」可以向本站固定地址验证 Key、刷新模型数量、断开并删除工作台密钥。当前只接入模型查询，未核验协议的模型不开放。凭据仅供新工作台使用，原图库、视频和经典 Agent 配置与请求未迁移。旧提示记录可能重新出现一次。输入仍转交经典 Agent，未接入文件、命令或电脑操作 |
| 已有测试 | Windows x64，`npm test` 129 文件、1,972 项通过、3 项 Linux 跳过。生产构建成功，Playwright 13/13 通过，含独立测试进程异常退出、两次恢复、双开、系统加密读回、切换权限与断开。连接用模拟站点响应和测试密钥，无真实额度消耗。`node --test scripts/workbench/check-probes.test.mjs` 通过，真实证据检查如期返回非零，三家报告均缺。构建提示旧浏览器数据、包体积、实验性 SQLite 和打包工具弃用警告 |
| 界面记录 | `3d4ecac`，Windows、Chromium 161、CSS 100% / 2 倍采样、Segoe UI / Noto Sans SC / Microsoft YaHei。浅色 0.628%、深色 0.635%、变更与模型菜单 0.767%，基准框误差均在 2 CSS px 内。Codex 复核连接弹窗和指标，截图及差异见本地 `output/workbench/r1-suite/`。离线场景通过不代表 U6 或真实任务通过 |
| 打包复验 | Windows x64 调试目录 `output/workbench/r1-verified/win-unpacked/`，app.asar 内 electron 与 dist 共 110 个文件逐一比对一致。直接运行打包 EXE，connection、recovery 和 runtime 场景 4/4 通过。上轮 checkpoint 中间包已标记无效，不可使用 |
| 备份 | 按每轮规则推送开发分支。交接文件自身的提交与远端同步状态以 Git 核对为准 |
| 续接规则 | 每个独立任务单独提交。阶段结束或每轮开发收尾时更新进度并推送到同一开发分支，核实远端。原目录有 4 份更早的未跟踪计划，与工作台无关，不纳入本次备份 |
| 上线状态 | 仅备份开发代码和资料，未合入 `main`、未部署服务器、已构建 Windows 免安装调试目录，未构建或发布正式安装包、未切换下载站清单 |

## 下一次开始

1. 在当前项目检查 `git status --short --branch --untracked-files=all`、`git log -3 --oneline`、`git diff --stat` 和 `git diff --cached --stat`。若上轮中途退出，先检查已改文件和对应测试，再决定接续位置。原始代码基线仅用于对照，不要将工作目录重置到该提交。
2. 继续[运行时 R1](superpowers/plans/2026-12-23-workbench-runtime.md)。优先建立旧配置与历史视频任务的迁移预检、幂等恢复和脱敏测试。先让各请求适配器支持凭据引用，再实际替换旧 Key，避免在途任务丢失。补测 Mac 系统授权、媒体账本和跨账号记录隔离。先 `npm test -- src/workbench`、`npm run build`，再 `npx playwright test -c e2e/workbench/playwright.config.ts`。PowerShell 本地运行 `$env:AITTCO_WORKBENCH='1'; npx electron .`。Vite 的 desktop:dev 不提供运行和凭据桥。
3. [模型 M0/M1](superpowers/plans/2026-12-23-workbench-models.md)还需隔离测试网关、已授权 Key、额度与线路证据。主进程 `connection.cjs` 的 verified 默认为空，不能根据模型名推定协议。未有条件时继续离线项目授权和[创作 C1](superpowers/plans/2026-12-23-workbench-media.md)四工作区重启与补播测试。保留之前的 Web、视频、图库和 Agent 行为。
4. 后续按[联调和发布计划](superpowers/plans/2026-12-23-workbench-delivery.md)分别验证界面、真实任务及三平台安装升级。用户已授权日常开发分支提交和推送。合并或推送到主分支、生产部署、创建或推送正式标签、正式发布与清单切换均需另行明确同意。

## 已确认的方向

- [浅色工作台](superpowers/specs/2026-12-23-workbench/aittco-light.png)、[深色工作台](superpowers/specs/2026-12-23-workbench/aittco-dark.png)、[模型菜单与代码变更](superpowers/specs/2026-12-23-workbench/aittco-models.png)同为最终界面基准。使用真实控件，保留图库、视频、经典 Agent、Web 和旧历史。
- 用户只填本站 Key，按权限获取 GPT、Claude、Gemini 等模型。目标覆盖对话、办公、编程、图视频和受控电脑操作。计划优先验证 Codex App Server 和通用多模型引擎，原生线路、计费、授权及 Windows 和 Mac 本机能力均要实测。

## 每次暂停或交付时

更新上面的日期、所在分支与提交、正在做的任务编号、改过的关键文件、已执行的命令及结果、未验证事项、阻碍、上线状态。把“下一次开始”改为当前第一项未完成动作及其验证命令。只有通过对应验收的事项才能在子计划和总计划中勾选。中途停下时写到具体文件或失败用例，便于从断点继续。不要抄入聊天全文或任何真实 Key。
