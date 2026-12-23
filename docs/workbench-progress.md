# 艾特智绘工作台开发交接

新对话从这里开始。先核对 [开发分支与阶段备份规则](../agent.md) 和仓库实际状态，再看[总计划第 3 节的开发顺序和第 6 节的交付台账](superpowers/plans/2026-12-23-workbench.md)，只展开当前任务对应的子计划。

## 当前进度

| 项目 | 最近一次核对结果 |
| --- | --- |
| 核对日期 | 2026-12-23 |
| 开发位置 | `D:\gpt-iamge-2`，开发分支 `codex/workbench-v1`，跟踪 `origin/codex/workbench-v1`。从 `main@5e4c1d88e7f4` 建立，包版本 `0.4.6-banana.28`。1.0 是产品代称 |
| 已完成 | S0 第二批。U1/U2 单窗口刷新恢复 `808f1fd`，R0 事务日志 `e89a3f6`，主进程来源校验、关闭和升级保护 `c41747e`，U3/R0 终端自检和回放 `29b458d`。上一批桌面外壳见 `6c7a69b` |
| 停在这里 | **S0 仍在进行**。工作台默认关闭，启用后可在「终端」运行本地自检，写入 SQLite 并读回事件，能停止、重开、重放。自检无外部模型和本地命令权限。输入仍转交经典 Agent，刷新可恢复普通草稿，关闭应用不恢复草稿。Windows 继续使用系统标题栏。真实文件工具、模型授权、项目会话及电脑操作未接入 |
| 已有测试 | Windows x64，`npm test` 123 文件、1,938 项通过，3 项 Linux 测试跳过。生产构建通过。Playwright 10/10 通过，含 1024×700、1280×860、1920×1080 布局、工作台开关、草稿刷新、旧版往返、运行和重启。关闭选择通过模拟系统对话框返回值验证。Node 提示 SQLite 实验状态，构建提示旧浏览器数据和包体积 |
| 界面记录 | `29b458d`，Windows、Chromium 161、CSS 100% / 2 倍采样、Segoe UI / Noto Sans SC / Microsoft YaHei。浅色 0.628%、深色 0.635%、变更与模型菜单 0.767%，基准框误差均在 2 CSS px 内。Codex 比对三态指标，截图及差异见本地 `output/workbench/verified/`。离线场景通过不代表 U6 或真实任务通过 |
| 打包复验 | Windows x64 调试目录 `output/workbench/verified-r0/win-unpacked/`，app.asar 内 electron 与 dist 共 105 个文件逐一比对一致。直接运行打包 EXE，`runtime.spec.ts` 1/1 通过。本机中间目录 checkpoint 已标记无效，不可使用 |
| 备份 | 按每轮规则推送开发分支。交接文件自身的提交与远端同步状态以 Git 核对为准 |
| 续接规则 | 每个独立任务单独提交。阶段结束或每轮开发收尾时更新进度并推送到同一开发分支，核实远端。原目录有 4 份更早的未跟踪计划，与工作台无关，不纳入本次备份 |
| 上线状态 | 仅备份开发代码和资料，未合入 `main`、未部署服务器、已构建 Windows 免安装调试目录，未构建或发布正式安装包、未切换下载站清单 |

## 下一次开始

1. 在当前项目检查 `git status --short --branch --untracked-files=all`、`git log -3 --oneline`、`git diff --stat` 和 `git diff --cached --stat`。若上轮中途退出，先检查已改文件和对应测试，再决定接续位置。原始代码基线仅用于对照，不要将工作目录重置到该提交。
2. 继续[运行时 R0](superpowers/plans/2026-12-23-workbench-runtime.md)。重点补齐异常强退、双进程、跨账户撤销、Mac 双架构 SQLite 和真实窗口验证。先 `npm test -- src/workbench`、`npm run build`，再 `npx playwright test -c e2e/workbench/playwright.config.ts`。PowerShell 本地运行 `$env:AITTCO_WORKBENCH='1'; npx electron .`，打开「终端」自检。Vite 的 desktop:dev 只显示工作台，不提供执行桥。不要使用本地 output/workbench/checkpoint 中的无效中间包。
3. 推进[界面 U1/U2](superpowers/plans/2026-12-23-workbench-ui.md)的门户、缩放与真实项目授权，[创作 C1](superpowers/plans/2026-12-23-workbench-media.md)的四工作区重启和事件补播。并行核实[模型 M0/M1](superpowers/plans/2026-12-23-workbench-models.md)的授权测试线路、额度与 Codex 兼容性。本轮没用真实 Key。真实工具前按 R1 完成凭据隔离。
4. 后续按[联调和发布计划](superpowers/plans/2026-12-23-workbench-delivery.md)分别验证界面、真实任务及三平台安装升级。用户已授权日常开发分支提交和推送。合并或推送到主分支、生产部署、创建或推送正式标签、正式发布与清单切换均需另行明确同意。

## 已确认的方向

- [浅色工作台](superpowers/specs/2026-12-23-workbench/aittco-light.png)、[深色工作台](superpowers/specs/2026-12-23-workbench/aittco-dark.png)、[模型菜单与代码变更](superpowers/specs/2026-12-23-workbench/aittco-models.png)同为最终界面基准。使用真实控件，保留图库、视频、经典 Agent、Web 和旧历史。
- 用户只填本站 Key，按权限获取 GPT、Claude、Gemini 等模型。目标覆盖对话、办公、编程、图视频和受控电脑操作。计划优先验证 Codex App Server 和通用多模型引擎，原生线路、计费、授权及 Windows 和 Mac 本机能力均要实测。

## 每次暂停或交付时

更新上面的日期、所在分支与提交、正在做的任务编号、改过的关键文件、已执行的命令及结果、未验证事项、阻碍、上线状态。把“下一次开始”改为当前第一项未完成动作及其验证命令。只有通过对应验收的事项才能在子计划和总计划中勾选。中途停下时写到具体文件或失败用例，便于从断点继续。不要抄入聊天全文或任何真实 Key。
