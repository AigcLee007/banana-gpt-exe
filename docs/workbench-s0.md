# 艾特智绘工作台 S0 验收记录

依据[总计划第 3 节](superpowers/plans/2026-12-23-workbench.md)、[模型 M0/M1](superpowers/plans/2026-12-23-workbench-models.md)与[运行时 R2/R7](superpowers/plans/2026-12-23-workbench-runtime.md)。第 66 批基线为 `7e2c96b`，2026-12-24。每项分别记录现场结果和仍需核验的内容。批次数不用于计算验收比例。

| 退出条件 | 已有证据 | 待补证据及未通过时的处理 |
| --- | --- | --- |
| 桌面主框架能打开 | 第 65 批 Windows Electron 12 项和视觉对照 3 项通过 | 用当前代码的独立调试包复测，保留经典入口 |
| 三家原生协议 | 三个适配器有离线测试，`check-probes.mjs` 未找到三份有效报告 | 核验实际路由、账户授权、使用权、连续两次工具调用、取消、断流和账单。未验证的线路不进入正式目录 |
| Codex 能力 | 本机 CLI 可启动 | 记录候选版本和协议，实测写入批准与拒绝、中断、恢复及账单。未过前不开放 Codex 路线 |
| 安装环境隔离 | 以往 Windows 独立临时目录实验验证了部分文件边界 | 在安装环境验证文件、进程树、网络和窗口授权，分别记录 Windows x64、Mac arm64 和 x64。证据不足的平台保持本机工具关闭 |
| 缺口处置 | 现有终端明确标记离线示例 | 分开记录调试目录、安装包和真实线路结果。未完成项继续跟踪，不以模拟结果替代 |

## 联测前置条件

1. 网关负责人提供隔离组、获准模型、单价、测试额度和停止阈值。测试人员在受控客户端选择全权限、受限、已撤销三类测试账户。禁止在报告中写入凭据、请求正文或原始网络包。
2. 记录开始余额与脱敏关联号。每次请求前检查剩余额度，达到阈值、费用不明或路由不符即停止。取消后核对已发生的费用，遇到未知结果禁止自动重发。
3. 报告保留在忽略目录 `output/workbench/`。运行 `node scripts/workbench/check-probes.mjs` 核对字段，再由联测人员逐条比对上游与计费证据。字段完整不能单独证明通过。

## 第 66–75 批实测与缺口

截至 2026-12-24，S0 仍在进行中。当前范围是离线测试和 Windows x64 本机验证。没有批准付费联测，也没有可用 Mac。

| 项目 | 本轮结果 | 放行判断 |
| --- | --- | --- |
| 网关 | 三种适配器使用固定流数据，逐轮仅提供 lookup、quote、空工具列表，验证回传编号、内容和最终 `T7 7`。各协议首增量停止与 401、402、403、429、503 均未重复 POST | 正式新增线路清单为空。三份真实报告均未通过检查，不能确认真实原生路由和扣费 |
| Codex | Windows x64，来源为本机 OpenAI Codex 桌面应用资源目录，CLI `0.180.0-alpha.5.1`。独立临时配置，检查 11 个协议方法与事件，stdio 初始化成功，未发送模型任务 | 仍需隔离网关实测文件修改、命令批准与拒绝、中断、恢复和账单 |
| Windows 进程隔离 | 独立专项 90 项中 88 通过，文件及目录符号链接创建权限不足跳过 2 项。AppContainer 相邻目录读写被拒，任务结束后进程树退出。回环连接超时 | 网络隔离未证实，独立实验不能替代安装环境。真实命令、文件写入及原生窗口控制继续关闭 |
| 桌面进程 | 工作台开关两态验证上下文隔离、沙箱、Web 安全设置、Node 与原始 IPC 不暴露。免安装调试包内 130 个源码和前端产物逐字节匹配，Ajv 6.15.0 在包内 | 只证明该调试包与本机构建一致。未验证 Windows 正式安装、升级和原生操作权限 |
| macOS | 已准备[双架构验收单](workbench-mac-acceptance.md)，核对命令语法与本项目脚本 | Apple 芯片和 Intel 真机均待验收 |

### 复核命令

```powershell
node --test scripts/workbench/check-probes.test.mjs scripts/workbench/native-chain.test.mjs scripts/workbench/gate.test.mjs
node scripts/workbench/codex-offline.mjs
node scripts/workbench/check-probes.mjs --template responses
node scripts/workbench/check-probes.mjs
node --test scripts/workbench/windows-evidence.test.mjs scripts/workbench/windows-isolation.integration.mjs scripts/workbench/windows-snapshot.integration.mjs scripts/workbench/windows-review.integration.mjs
```

模板参数可选 `responses`、`messages` 或 `gemini`，输出空白模板，不写入报告。三份报告放在 `output/workbench/`，文件名为协议名加 `.json`。未完成时检查程序应非零退出。Q1 的候选交付表另用 `node scripts/workbench/gate.mjs <验收表文件> <构建编号>` 核对 20 个条目。每项需包含 `pass`、`ref` 和 `build`，与 S0 阶段判断分开。

## 第 76 批离线复测

2026-12-24，Windows x64 调试包 130 文件一致。Playwright 41 项通过，包含打包程序 33 项、本地 Electron 夹具 1 项和浏览器 7 项。跨任务控制被拒，切回后可继续。强制退出后两次重启只产生一次中断。截图在 `output/workbench/r76-final/`。未生成新版安装包。

`e2e/workbench/offline.ts` 为测试进程设置 Chromium 域名解析限制，启动后拦截默认会话网络请求、Node TCP 连接及未配置的 fetch。工作台开关两态验证三条拦截路径。未验证启动拦截前的全部流量、其他进程或系统级隔离。三份真实网关报告、物理断电、安装版和 Mac 权限仍待验收。

## Windows 内部体验

在当前开发机运行 `scripts\workbench\preview-win.cmd`。启动器使用 `output\workbench\r76-pack\preview-profile` 保存独立测试数据。直接打开 EXE 默认使用原入口。体验时使用合成草稿，选择「终端 → 开始回放」，展开画布尺寸，然后继续或停止模拟。离线标记仅适用于固定示例，经典功能仍可能访问真实服务。

调试目录不随 Git 分发。需要重建时使用下列命令，勿在运行期间覆盖目录。版本 `0.4.6-banana.28`，本轮未签名 EXE 的 SHA-256 为 `F7F7384BC8E9EFA6535336688EA9D3D337F4A6AA385C1FEFB528EE032A9686D4`。构建取自 `1d66c19` 的应用代码，后续仅有测试、脚本和文档变更。重建后应重新记录哈希。

```powershell
npm run build
npx electron-builder --config build/desktop-updates.cjs --win --x64 --dir --publish never --config.directories.output=output/workbench/r76-pack
node scripts/workbench/check-packed.mjs output/workbench/r76-pack/win-unpacked/resources/app.asar
.\scripts\workbench\preview-win.cmd --check
$env:WORKBENCH_PACKED_EXE=(Resolve-Path 'output/workbench/r76-pack/win-unpacked/艾特智绘.exe').Path
npx playwright test -c e2e/workbench/playwright.config.ts --output output/workbench/r76-final
```

### 三态实测与设计差异

| 布局 | 实机操作 | 与视觉夹具的差异 |
| --- | --- | --- |
| 双栏工作区及左侧导航 | 预览、变更、素材、终端切换，保留输入 | 未连接时预览为空，变更提示连接，素材依赖本机历史，无预填演示项目 |
| 对话 | 使用「切换预览区」收起右侧，草稿可编辑 | 展示当前任务和未登录提示，无模拟模型答复 |
| 工作区聚焦 | 展开工作区后隐藏对话，终端可打开调用结果并停止 | 仅固定离线示例与本地自检，未开放命令行 |

截图位于 `output/workbench/r75-final/desktop-Electron-desktop-flag-true/` 的 `desktop.png`、`chat.png` 和 `focus.png`。固定视觉夹具的三组对照另行记录。

### 故障与最终复测

以下为第 75 批历史记录，对应保留的 `r75-pack`。

首次完整回归 35 项通过、6 项失败，原始记录在 `output/workbench/r75/`。

- 强制退出后 SQLite 已记录中断，界面保存的运行编号尚未落盘。`5f36bde` 在启动与暂停时刷新 DOM 存储。定向重复两次，分别强制结束独立测试进程后连续重启两次，均只记录一次中断，未重复执行。不能据此推断物理断电也可恢复。
- 视频恢复的五个场景在模拟请求接管前初始化了连接，出现认证失败等错误。初次测试的虚拟凭据查询可能到达站点，没有使用用户密钥，也没有真实付费联测证据。`15e82ee` 调整测试接管顺序，连接已创建时提前终止。五项单跑与完整复测均通过。

最终 `npm test -- --maxWorkers=3` 149 文件 2368 通过、3 跳过。生产构建成功，浏览器数据、混合导入和包体积警告仍在。完整 Playwright 41 项通过，包括打包 EXE 33 项、本地 Electron 三协议夹具 1 项、浏览器布局 4 项和固定视觉 3 项。浅色、深色、模型菜单的像素差异分别约为 0.628%、0.635%、0.767%。

从同一调试目录副本构建了本地未签名 NSIS 测试安装包 `output/workbench/r75-nsis/artifacts/aittco-0.4.6-banana.28-win-x64.exe`。SHA-256 为 `79f5ebae80d4ddb631bba2ddf785d97a5021796f64901319f690f1c74f9cbe5c`，已核验本地元数据中的大小、文件名、SHA-512 及安装包内 `app.asar` 与调试包一致。未在系统中安装、上线、签发正式版本或切换下载站清单。内部体验使用上方免安装入口，测试安装包不用于覆盖现有客户端。
