# 艾特智绘工作台开发交接

新对话从这里开始。先核对 [开发分支与阶段备份规则](../agent.md) 和仓库实际状态，再看[总计划第 3 节的开发顺序和第 6 节的交付台账](superpowers/plans/2026-12-23-workbench.md)，只展开当前任务对应的子计划。

## 当前进度

| 项目 | 最近一次核对结果 |
| --- | --- |
| 核对日期 | 2026-12-23 |
| 开发位置 | `D:\gpt-iamge-2`，开发分支 `codex/workbench-v1`，跟踪 `origin/codex/workbench-v1`。从 `main@5e4c1d88e7f4` 建立，包版本 `0.4.6-banana.28`。1.0 是产品代称 |
| 已完成 | S0 首批代码。C1 旧版兼容回归和媒体契约 `929044a`，U0/U1 共享三栏外壳及三态截图 `b5619bb`，U1 入口、旧模式往返和独立草稿转交 `6c7a69b`。入口在 `src/App.tsx`、`src/workbench/DesktopWorkbench.tsx` 和 Electron 主进程，默认关闭 |
| 停在这里 | **S0 仍在进行**。Windows 保留原生标题栏。工作台输入交给经典 Agent 的新会话，须再次确认发送。切换旧模式保留本次草稿，刷新恢复未做。演示项目、模型、预览和日志只在 `e2e/workbench/`。未接通工作台多模型、文件、命令、电脑操作和真实创作调用 |
| 已有测试 | Windows x64，`npm test` 119 文件、1,914 项通过，3 项 Linux 测试跳过。`npm run build` 成功，存在旧浏览器数据和分块体积提示。扫描 dist 未见测试账号、云岫任务、样例模型和测试路径。7 项资源指纹通过 |
| 界面记录 | `6c7a69b`，Windows、Chromium 161、CSS 100% / 2 倍采样、Segoe UI / Noto Sans SC / Microsoft YaHei。Playwright 6/6 通过。浅色 0.628%、深色 0.635%、变更与模型菜单 0.767%，基准框误差均在 2 CSS px 内。Codex 复核截图，有字体和插图细节差异。差异图、metrics.json 与独立 Electron 空白工作区截图在本地 `output/workbench/visual/`，重跑会重新生成。仅离线对照，不代表 U6 或真实任务通过 |
| 备份 | 按每轮规则推送开发分支。交接文件自身的提交与远端同步状态以 Git 核对为准 |
| 续接规则 | 每个独立任务单独提交。阶段结束或每轮开发收尾时更新进度并推送到同一开发分支，核实远端。原目录有 4 份更早的未跟踪计划，与工作台无关，不纳入本次备份 |
| 上线状态 | 仅备份开发代码和资料，未合入 `main`、未部署服务器、未构建或正式发布安装包、未切换下载站清单 |

## 下一次开始

1. 在当前项目检查 `git status --short --branch --untracked-files=all`、`git log -3 --oneline`、`git diff --stat` 和 `git diff --cached --stat`。若上轮中途退出，先检查已改文件和对应测试，再决定接续位置。原始代码基线仅用于对照，不要将工作目录重置到该提交。
2. 继续[界面 U1](superpowers/plans/2026-12-23-workbench-ui.md)，核对原生窗口按钮、拖拽、关闭策略、门户事件及刷新恢复。先 `npm run build`，再 `npx playwright test -c e2e/workbench/playwright.config.ts`。本地手动打开用 PowerShell `$env:AITTCO_WORKBENCH='1'; npm run desktop:dev`。关掉环境开关后回到旧版。补测最小尺寸、多种缩放、Mac 和 CI。
3. 接[运行时 R0](superpowers/plans/2026-12-23-workbench-runtime.md)的受限通信与无副作用任务，为 U2 项目和会话恢复提供基础。[创作 C1](superpowers/plans/2026-12-23-workbench-media.md)剩四工作区重启与事件补播。按[模型 M0/M1](superpowers/plans/2026-12-23-workbench-models.md)核实测试线路、额度与 Codex 兼容性。本轮没用真实 Key，未测外部服务。
4. 后续按[联调和发布计划](superpowers/plans/2026-12-23-workbench-delivery.md)分别验证界面、真实任务及三平台安装升级。用户已授权日常开发分支提交和推送。合并或推送到主分支、生产部署、创建或推送正式标签、正式发布与清单切换均需另行明确同意。

## 已确认的方向

- [浅色工作台](superpowers/specs/2026-12-23-workbench/aittco-light.png)、[深色工作台](superpowers/specs/2026-12-23-workbench/aittco-dark.png)、[模型菜单与代码变更](superpowers/specs/2026-12-23-workbench/aittco-models.png)同为最终界面基准。使用真实控件，保留图库、视频、经典 Agent、Web 和旧历史。
- 用户只填本站 Key，按权限获取 GPT、Claude、Gemini 等模型。目标覆盖对话、办公、编程、图视频和受控电脑操作。计划优先验证 Codex App Server 和通用多模型引擎，原生线路、计费、授权及 Windows 和 Mac 本机能力均要实测。

## 每次暂停或交付时

更新上面的日期、所在分支与提交、正在做的任务编号、改过的关键文件、已执行的命令及结果、未验证事项、阻碍、上线状态。把“下一次开始”改为当前第一项未完成动作及其验证命令。只有通过对应验收的事项才能在子计划和总计划中勾选。中途停下时写到具体文件或失败用例，便于从断点继续。不要抄入聊天全文或任何真实 Key。
