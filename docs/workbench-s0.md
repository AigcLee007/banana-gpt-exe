# 艾特智绘工作台 S0 验收记录

依据[总计划第 3 节](superpowers/plans/2026-12-23-workbench.md)、[模型 M0/M1](superpowers/plans/2026-12-23-workbench-models.md)与[运行时 R2/R7](superpowers/plans/2026-12-23-workbench-runtime.md)。第 66 批基线为 `7e2c96b`，2026-12-24。每项分别记录现场结果和仍需核验的内容。批次数不用于计算验收比例。

| 退出条件 | 已有证据 | 待补证据及未通过时的处理 |
| --- | --- | --- |
| 桌面主框架能打开 | 第 65 批 Windows Electron 12 项和视觉对照 3 项通过 | 第 85 批已在 Windows x64 调试包复测，保留经典入口。安装版和 Mac 仍待测 |
| 三家原生协议 | 三种短文本、连续两次工具及最终回答、取消和本地断流已通过 | 核验实际路由、账户授权对照、使用权和账单。未验证的线路不进入正式目录 |
| Codex 能力 | 本机 CLI 写入批准与拒绝、转发前中断、重启恢复已有证据 | 补完整任务及上游中断对账。未过前不开放 Codex 路线 |
| 安装环境隔离 | 以往 Windows 独立临时目录实验验证了部分文件边界 | 在安装环境验证文件、进程树、网络和窗口授权，分别记录 Windows x64、Mac arm64 和 x64。证据不足的平台保持本机工具关闭 |
| 缺口处置 | 现有终端明确标记离线示例 | 分开记录调试目录、安装包和真实线路结果。未完成项继续跟踪，不以模拟结果替代 |

## S0 验收问题修复轮

2026-12-25，基线 `3bb395c`。继续使用已授权的本站普通账户和原累计 10 元上限。实际请求经过项目协议适配器和临时测试宿主，未通过桌面 UI，未调用图片或视频。

| 复核项 | 结果 |
| --- | --- |
| Messages `6dca11c` | 两条回归测试先在旧解析器失败。修复后思考和签名仅在工具续接中保留，支持脱敏块，拒绝缺签名、超限、乱序及仅有隐藏内容的回答。真实工具两轮、最终答案和首个可见增量后取消通过。首次断流用例在可见文本前结束，未算通过。将测试输出上限从 128 调到 512 后在可见增量处断流成功 |
| Responses `4c5c52c` | 上轮 60 秒为探针时限。应用已有 120 秒总时限，保留原值。新增超时、503 区分提示并提醒查账。三协议 503 用例验证单次提交且工具未执行。本站这次完成全部三轮，无法确定此前上游失败原因 |
| Gemini | 独立复测两轮工具和最终回答通过 |

三家分别完成 `lookup(tea) → quote(T7) → T7 7`。结合首轮证据，三份本机报告的授权成功、短文本流、双工具、取消和本地断流均已通过。取消和断流只证明客户端行为。协议复测新增 12 笔，累计已用 0.086106 元（含首轮）。三家仍缺受限与撤销账户对照、请求级上游路由、商业使用权、计费明细。继续关闭正式线路。

**Codex 实机复测**。Windows x64 使用已安装 Codex 桌面应用随附的 `codex.exe`（`0.180.0-alpha.5.1`），每次新建临时配置与 Git 项目。宿主通过回环地址仅转发到本站，子进程不接触本站 Key。关闭转发后没有外发请求，任务失败且文件不变。

1. 收到 `item/fileChange/requestApproval`，核验单一目标和单行补丁后批准，文件从 `alpha` 改为 `beta`。命令审批因包装格式不符被拒，命令未成功执行。任务完成后发起新一轮，在本机转发之前执行 `turn/interrupt`，收到 `interrupted`。重启进程后 `thread/resume` 返回同一线程，新增一次请求答对 `beta`，未重放命令。报告中断项限于此项本机行为，未证明上游终止计费。
2. 离线用例确认 CLI 命令字符串的路径转义和引号格式。第二次真实写入成功，下一笔在转发前停止，随后额度查询返回 429。账单累计与此前额度读数一致。单独在另一份 `beta` 夹具中，精确批准 `Get-Content sample.txt`，退出码 0，输出符合预期。

3. 全新项目中同一任务完成三次审批。先执行只读命令确认 `alpha`，批准单行补丁，再执行相同命令确认 `beta`。两次退出码均为 0，文件逐字核对、增量、最终答案及完成事件通过。此次完整任务四笔合计 0.058088 元。

**费用与结论**。新增 23 笔共 0.211364 元，含首轮共 48 笔。00:39 本站账单累计 0.266038 元，授权剩余 9.733962 元。逐次累计读数衔接，额度查询仍返回 429，后台要求登录，未做最终双源确认。`check-probes.mjs` 退出码 1，三份均缺 `denied`、`revoked`、`native`、`usageRights`、`billing`。Codex 功能项已有实测，正式签收仍待对账。安装环境未新增验证，S0 保持未签收。

全量测试 160 文件，2426 通过、3 跳过。构建成功，保留分块体积提示。报告检查与离线工具链脚本测试 4 项通过。旧 `r116-pack` 未重打。未部署、发布或切换下载站。

## 首轮真实联测

2026-12-24 至 25 日，基线 `e542f43`。经授权在本站非隔离分组测试，累计上限 10 元。使用本机临时脚本调用项目的三个协议适配器，限定短文本或内存工具，未通过桌面 UI 发起。12 个声明的模型 ID 均在账户目录内，仅选三款文本模型，未调用图片和视频。实际授权范围仅覆盖这把测试 Key 的成功请求。

| 线路 | 现场证据 | 仍需复核 |
| --- | --- | --- |
| Responses | 短文本收到增量和完成事件。第一笔因测试脚本关流异常仅计费用，修正后另测通过。首次工具链收到 lookup 和 quote 的正确参数，账单延迟使流程在最终答案前停止 | 新一轮 quote 等待 60 秒超时，未自动重发，后台对应记录为零元。独立复测首步 HTTP 503，后台 0 元，停止测试，未证明完整三轮 |
| Messages | 短文本通过。工具测试收到 HTTP 200，诊断复测首个内容块为 `thinking`，`messages.cjs` 在第 36 行拒绝 | 先覆盖思考块及签名的安全回传，禁止将思考内容显示为回答或写入诊断，再复测 |
| Gemini | 短文本通过。首次工具流解析中止，复测两轮函数调用及参数通过，返回含签名 | 账单快照变化曾触发停止。等待结算后独立复测，lookup、quote 和最终 `T7 7` 全部通过。首轮解析失败原因未定 |

取消与断流分别通过 AbortController 和销毁本地响应流测试。GPT、Gemini 在首个文本增量后中止，后台各有一笔消费。前者分别为 0.001384、0.001664 元，后者为 0.003300、0.003026 元。仅确认测试客户端中止、未重发，无法确认上游停止生成。Claude 两次均在首个文本增量前遇到 `thinking` 被拒。未以本地断流代替物理断网或服务端终止证据。

Codex CLI `0.180.0-alpha.5.1` 使用独立临时配置、Git 目录及只读沙箱。通过本机一次性授权转发，每个测试仅向本站转发一笔 Responses 请求，真实 Key 未交给子进程。关闭转发时收到一次本机请求，任务失败，文件不变。真实拒绝测试收到文件审批事件并拒绝，文件保持 `alpha`，后续请求被单次限制拦下，整轮失败。批准测试收到 HTTP 200，但任务失败，未收到审批请求，文件未变。两笔后台分别为 0.016778 元和 0 元。命令审批、成功写入与断言、中断恢复未通过，未开放该路线。

25 笔真实请求，测试 Key 初始已用为零。12 月 25 日 00:18 本地时间核对两处累计用量一致，本轮 0.054674 元，授权预算剩余 9.945326 元。三份部分报告已在本机生成，`check-probes.mjs` 返回 1。尚未逐笔验证渠道单价、缓存和上游明细，billing 保持未通过。

账单会出现临时变动。以单 Key 总用量和账单接口交叉核对，遇到异常另查后台记录。单笔即时差额不能作为结算依据。缺少受限和撤销账户对照、上游请求级路由及商业使用权证明。保留正式目录为空。原始请求、凭据和用户配置不入库。

## 第 116 批集中验收

2026-12-24，Windows x64，代码基线 `39c433f`，体验入口 `3559456`，验收对象为 `r116-pack` 的 `0.4.6-banana.28`。本轮按上表五项退出条件签收。后续素材、审批等功能迭代独立跟踪。

**结论：Windows 免安装与离线体验有条件通过，S0 整体暂不签收。** 本轮未发现可稳定复现的体验阻塞问题。保留一次截图超时待观察。仅供内部体验，真实本机工具保持关闭，未验证线路不进入正式目录。未进行付费联测、部署、正式发布或下载站切换。

### 桌面与浏览器验收

使用独立测试配置和拦截请求的固定数据。实际启动 Windows EXE，检查工作台与经典入口、项目和草稿重开、账户切换、素材预览、停止与暂停、强制退出后重启两次不重发、视频恢复。浏览器检查 1024×700、1280×860、1920×1080 的输入区和面板，切换四栏保留输入。抽看桌面、聚焦、会话、素材、示例构图与恢复截图，未见整屏空白或主要控件被遮挡。浅色、深色、模型菜单像素差异分别为 0.628%、0.635%、0.767%，均低于 1%。生成与视频任务使用模拟响应，未验证真实出图、出片或扣费。

全套首轮 48 项通过、1 项失败。`image-account.spec.ts:106` 在 `nano-banana-2.1-L` 重选账户后等待输入区稳定以截图，约 30 秒超时，未执行后续生成及编辑。未修改代码或放宽断言，单进程独立复测三次均通过，包括生成、编辑、请求次数和本地记录检查。首次超时原因未定。证据保留在本机 `output/workbench/s0-review/` 的 `e2e.log`、`screens/`、`retest.log`、`retest/`、`overview.png`。

```powershell
$env:WORKBENCH_PACKED_EXE=(Resolve-Path 'output/workbench/r116-pack/win-unpacked/艾特智绘.exe').Path
npx playwright test -c e2e/workbench/playwright.config.ts --workers=2 --output output/workbench/s0-repeat/full
npx playwright test -c e2e/workbench/playwright.config.ts image-account.spec.ts -g 'nano-banana-2.1-L' --workers=1 --repeat-each=3 --output output/workbench/s0-repeat/retest
```

### 本机证据

- `npm test -- --maxWorkers=3` 共 160 个文件，2422 通过、3 跳过。`npm run build` 成功，仍有浏览器数据和包体积提示。`node --test scripts/workbench/*.test.mjs scripts/workbench/checkpoint.integration.mjs` 19 通过，包含 Windows 证据判定测试。三种原生协议使用固定响应，审批与额度只验证本地逻辑。
- 启动器 `--check` 通过。初次用新构建直接核对旧包，因 `DesktopWorkbench` 资源名不同失败。`vite.config.ts` 会注入构建时间及提交号。包内 `dist/version.json` 记录 `0b748ff`、`2026-12-24T14:33:37.987Z`。在临时配置中固定这两个值，重新构建当前前端，配合当前 `electron/` 和 `package.json` 运行 `check-packed.mjs`，134 文件逐字节一致，包括 `f6a2019` 的主进程锁额改动。包内前端提交号不能单独用来识别整包。ASAR 指纹见下方第 116 批记录。
- 从体验包副本用 `electron-builder --prepackaged`、`--publish never` 构建本地未签名 NSIS。`check-nsis.mjs` 核对清单、大小、SHA-512 和内嵌主程序、ASAR 通过。安装包 130359308 字节，SHA-256 `a1e1785c2a0d0984c772162a96b34cc180a345712e608a68b272090fe6880f03`。本机未找到 Windows Sandbox，未执行系统安装或覆盖升级。
- `node --test scripts/workbench/windows-*.integration.mjs` 三份独立实验共 84 通过、2 跳过。系统拒绝创建文件及目录符号链接。AppContainer 相邻目录边界、进程树清理已观察到，IPv4 回环超时，网络隔离仍未证实。
- `codex-offline.mjs` 使用 `0.180.0-alpha.5.1`，11 个协议方法和事件及初始化通过，模型轮次为零。`check-probes.mjs` 退出码 1，三份真实报告缺失或无效。

### 签收条件

以下七项按验收对象分列。完成后复核对应证据，保留原始失败和复测记录。

- [ ] Responses 真实路由、账户权限、连续两次工具、取消、断流及对账。
- [ ] Messages 同项实测及对账。
- [ ] Gemini 同项实测及对账。
- [ ] Codex 实际文件修改、命令批准与拒绝、中断恢复及对账。
- [ ] Windows x64 隔离测试机安装后验证文件、进程树、网络和窗口授权，补测两类符号链接。
- [ ] Mac Apple 芯片按[实机清单](workbench-mac-acceptance.md)验收安装与权限。
- [ ] Mac Intel 按同一清单独立验收。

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

## 第 77–85 批 Windows 本机验证

2026-12-24，S0 仍在进行。第 85 批最终应用代码为 `b95eb05`，使用 `r85b-pack`。`r85-pack` 是复现自动更新弹窗问题的旧构建，不用于体验。

| 验证 | 实测与限制 |
| --- | --- |
| 长回复 | 已有 1 MiB 回复追加 67 段，逐段等待加密保存。65 个普通段 IPC 往返中位数由第 76 批包的 13.2 ms 降为 7.4 ms，P95 从 19.9 ms 降为 14.0 ms。第 33、66 段合并耗时 41.9、49.4 ms。另一次定向复测中位数 10.6 ms，P95 为 19.3 ms，合并为 47.3、76.3 ms。各次系统负载不同，仅为本机样本。草稿、所有增量及最后一段回读一致 |
| 强制退出 | 新 Windows 配置首次保存后立即退出曾导致重新打开时登录不可用。首次持久化改为等待系统加密配置可读，最多轮询约 12 秒，超时拒绝保存。未修复已有损坏配置。分别在第 32、33、34 段提交后结束测试主进程，连续重启两次，已提交前缀与草稿一致，各一次中断，未重复 POST |
| 事务中断 | `node --test scripts/workbench/checkpoint.integration.mjs` 在第 33 段合并事务删除首条旧记录后结束独立进程。SQLite 完整性通过，重开时为基线加 32 段，重新合并后只剩一行历史。仅用合成编码验证数据库事务，未测物理断电 |
| 旧版读取 | 在内存数据库使用 `1b1baae` 的原始 v2 存储模块创建任务，新代码写入 35 段，每次均可读。旧模块能读取第 33 段合并结果及第 35 段完成结果，其他 33 次均拒绝未合并的 v3。旧模块回写草稿后新模块可读。未验证整套客户端降级，有未合并记录时不要降级 |
| 项目预览 | 25 项专项通过，覆盖千项目录、仅检查前 200 项、显示上限 50 项、扫描后文件编辑、替换与新增硬链接。Electron 另测临时增加 250 项后恢复，不显示虚假增删。仅校验元数据，路径复查与后续操作之间仍可能发生变化 |
| Windows 隔离 | 专项 90 项，88 通过，文件与目录符号链接创建被系统拒绝而跳过 2 项。相邻目录边界和进程清理生效，IPv4 回环超时，网络隔离未证实。当前无 Windows Sandbox 可执行程序或已授权隔离安装环境，真实本机工具保持关闭 |
| 网关及 Codex | 6 项离线检查通过。CLI `0.180.0-alpha.5.1` 初始化成功，检查 11 个方法与事件，模型任务 0 次。`check-probes.mjs` 仍缺 Responses、Messages、Gemini 三份有效报告。真实路由、工具调用、扣费与恢复待联测，Mac 双架构未验收 |

### 第 85 批构建与复测

首轮 `r85-final` 20 项通过、25 项失败。离线自动检查更新约在启动 10 秒后弹窗，遮挡经典 Agent、账户及其他交互。`b95eb05` 保留工作台检查失败状态，后台检查失败不主动打开对话框。手动检查仍显示结果，下载和安装失败仍提示。保留 `output/workbench/r85-e2e.log` 与 `r85b-e2e.log` 供核对。

最终 `npm test -- --maxWorkers=3` 149 文件，2385 通过、3 跳过。`npm run build` 成功，仍有浏览器数据与包体积提示。`check-packed.mjs` 比对 130 个文件一致。修复版用本地端口 5199 和两个工作进程复测，Playwright 45 项全部通过，其中打包版 37 项、独立 Electron 模拟协议 1 项、浏览器 7 项。结果在 `output/workbench/r85b-final/`。浅色、深色、模型菜单像素差异分别为 0.628%、0.635%、0.767%。下方复跑命令使用默认端口及单工作进程。

本地未签名 NSIS 测试安装包 `output/workbench/r85b-nsis/artifacts/aittco-0.4.6-banana.28-win-x64.exe`，130349104 字节，SHA-256 为 `91ba9283434b74e0beebbe01c95680b21173730e4832514f2306c5f07ec3ce8f`。从独立调试目录副本构建，使用 `--publish never`。校验脚本 8 项测试通过。清单版本、文件名、大小、两处 SHA-512 及内嵌主程序、`app.asar` 与本机调试目录匹配，混入旧构建时正确拒绝。已清理两份重复打包副本。未安装、覆盖升级、发布或切换清单。

```powershell
node --test scripts/workbench/check-nsis.test.mjs scripts/workbench/checkpoint.integration.mjs
node scripts/workbench/check-nsis.mjs output/workbench/r85b-nsis/artifacts output/workbench/r85b-pack/win-unpacked
```

## 第 86–88 批 Windows 本机验证

2026-12-24，应用提交 `0ce5bdf`。只使用合成任务和模拟网关。`check-probes.mjs` 仍缺 Responses、Messages 和 Gemini 三份有效联测报告。S0 未通过，真实本机工具保持关闭。

| 验证项 | 实测结果 | 限制 |
| --- | --- | --- |
| 第 86 批双任务恢复 | A 的第 33 段合并失败时，两个任务原有的 36 条历史与增量记录均保留。重试后剩 4 条，B 结束时 A 又有增量，索引仍为 v3。两项都完成后剩 2 条 v2 历史。另在 Windows 上让 A 刚合并、B 仍有增量时结束测试主进程，连续重启两次验证选中任务、两份草稿与回复，未观察到 POST | 未测物理断电和整套旧客户端降级 |
| 第 87 批旧版提示 | 有任务生成时即提示，切到新任务仍保留。最后一次写入失败继续提示，后续完整保存成功后撤下。Windows 界面验证停止并保存后提示消失 | 保守提示，不检测特定旧客户端兼容性 |
| 第 88 批登录取消 | 模拟模型请求等待时按 Esc，模拟 Windows 配置暂未就绪时点击取消。确认未保存、输入清空、草稿保留，恢复正常读取后手动重试成功。另验证取消导入不撤销原账户，迟到的结果无法覆盖重试 | 仅在凭据写入前可取消，不能撤回已发出的模型列表查询 |

`npm test -- --maxWorkers=3` 149 文件，2388 通过、3 跳过。`npm run build` 成功，浏览器数据和包体积仍有提示。离线脚本 15 项通过。Windows x64 调试目录比对 130 个文件一致，`app.asar` SHA-256 为 `7F9E9924CEEBDFEB09CAFD6C47E321E455C3B13B8011F38805CC8BBCC0C89957`。未重建 NSIS，第 85 批安装包不含本轮改动。

Playwright 两个工作进程首轮 44 通过、1 超时。`agent-account.spec.ts:56` 等待点击「打开经典 Agent」超时，原始日志在 `output/workbench/r88-e2e.log`。同一调试包换独立测试配置，单独连续三次通过，和 `agent-recovery.spec.ts` 并行再通过一次，见 `r88-account.log`、`r88-pair.log`。尚未定位首次超时原因。1 MiB 回复普通段保存中位数 6 ms，P95 为 11 ms，两个合并点为 38.6 和 38.5 ms。浅色、深色和模型菜单像素差异为 0.628%、0.635%、0.767%。

## 第 89–92 批 Windows 离线验收

2026-12-24，应用提交 `04db98f`。`node scripts/workbench/check-probes.mjs` 退出 1，Responses、Messages、Gemini 三份真实报告仍缺。未调用付费服务，未开放真实本机工具。S0 未通过。

| 批次 | 验证范围 | 限制 |
| --- | --- | --- |
| 89 | 对话与终端显示同一任务的工具状态、进度和结果。切换登录或任务后忽略原订阅的迟到回调 | 固定示例 |
| 90 | 仅完整成功的回放显示 480 × 270 构图。同一登录刷新可恢复，重新选情景清除 | 本地 SVG，未写入图库 |
| 91 | 相邻完整预览中，同名文件换成文件夹记为一次类型变化。截断时暂停比较 | 顶层名称和类型，不读取文件正文 |
| 92 | 对比同一任务最近两次已完成回复的首段同语言代码，跳过中断。展示增删计数和新旧行号 | 每段最多 400 行、65,536 个字符。只展示文本，不执行、不写文件 |

第 90 批首次定向实测 3 通过、1 失败。换号后重新输入原密钥会创建新的登录记录，原用例误期望恢复旧回放。保留登录隔离，分别验证文字与草稿恢复、旧构图隔离及同登录刷新恢复，复测两项通过。

`npm test -- --maxWorkers=3` 共 152 文件，2394 通过、3 跳过。`npm run build` 成功，仍提示浏览器数据和包体积。`node --test` 运行 `scripts/workbench/` 下的 `check-nsis.test.mjs`、`checkpoint.integration.mjs`、`check-probes.test.mjs`、`native-chain.test.mjs`、`gate.test.mjs` 共 15 项通过。调试包比对 130 个文件一致，`app.asar` SHA-256 为 `FB4B157692AA38C809FAE41308CA701CBB6158B23CC4DBFE2AAF3526A2FFA7F2`。启动器 `--check` 通过。未重建 NSIS，未发布。

Windows 免安装包 Playwright 两个工作进程首轮 45 项全通过，耗时 5.3 分钟。第 88 批曾超时的经典 Agent 入口本次通过，原超时原因未定位。浅色、深色和模型菜单像素差异为 0.628%、0.635%、0.767%。日志在 `output/workbench/r92-e2e.log`，截图在 `output/workbench/r92-final`。另用固定种子 92 对 5000 组文本逐行还原两侧原文和行号，检查 400 行与 65,536 字符边界，均通过。

## 第 93–95 批 Windows 离线验收

2026-12-24，应用 `85ecd5b`。对话展开画布尺寸后从收起的右栏定位终端结果，保持暂停。两次完成回复间夹一轮中断，分别验证 TSX 和 CSS 对比、切换上次的同语言片段、预览第二段和切换面板后保留选择。刷新恢复当前任务的 5 个片段，按语言筛出 3 段 CSS，查看第 1 轮第 3 段，新建任务不显示旧片段。

每条已完成回复只索引前 64 个闭合的三反引号代码块，其余以原文展示。索引来自本任务对话，未接入真实图片与视频项目索引，未读取本机文件正文。`node scripts/workbench/check-probes.mjs` 仍缺三份真实报告，Codex 实际任务、安装环境隔离及 Mac 验收待补，真实工具关闭，S0 未通过。

`npm test -- --maxWorkers=3` 共 154 文件，2399 通过、3 跳过。`npm run build` 成功，仍提示浏览器数据和包体积。沿用第 92 批离线脚本，15 项通过。开发环境 Playwright 定向 5 项通过。Windows x64 调试包 130 个文件核对一致，`app.asar` SHA-256 为 `EC1EB9104D776D616CD22E90FF2770B93818D9B7FE293C7C5357E9DCAFA722D1`。未重建安装包或发布。

本批 Windows 免安装环境定向回归 12 项均通过，含 Electron、面板布局与视觉场景，未重跑全部 45 项。三态差异维持 0.628%、0.635%、0.767%。日志在 `output/workbench/r95-e2e.log`，截图在 `output/workbench/r95-final`。

## 第 96–99 批 Windows 离线验收

2026-12-24，应用 `cbcb6fd`。先核对目录和链接，清理 `output/workbench/` 下 `r75-pack`、`r76-pack`、`r85-pack`、`r85b-pack`、`r88-pack`、`r92-pack` 和项目 `node_modules/.vite`，释放 2.85 GiB。第 95 批启动器自检通过。保留测试配置、截图、历史 NSIS 和第 95 批解包目录。

| 批次 | 已验证范围 |
| --- | --- |
| 96 | 从展开的素材页定位第 1 轮第 3 段，恢复分栏，聚焦并展开原文，未发送新请求 |
| 97 | 120 轮共 240 段按语言、轮次或正文筛选。101 段翻到最后一页，仍可定位原编号。无结果时隐藏旧预览，清除后恢复 |
| 98 | 两个任务使用相同的片段编号，来回切换后筛选、当前片段和展开状态互不影响 |
| 99 | C2 引用校验函数区分项目、已移除记录、图片与视频归属和账户切换。关联回归 5 文件 16 项通过。未接主进程项目绑定和持久化，未改变旧库清理或删除行为 |

`npm test -- --maxWorkers=3` 共 156 文件，2403 通过、3 跳过。`npm run build` 成功，仍有浏览器数据和包体积提示。第 92 批列出的离线脚本 15 项通过。开发环境 Playwright 定向 5 项通过。`check-probes.mjs` 仍缺三份真实报告，Codex 实际任务、安装环境隔离及 Mac 验收待补。真实工具关闭，S0 未通过。

Windows x64 免安装环境定向 12 项通过，未重跑全套 45 项。浅色、深色、模型菜单像素差异维持 0.628%、0.635%、0.767%。日志见 `output/workbench/r99-e2e.log`，截图见 `output/workbench/r99-final`。启动器 `--check` 通过，包内 130 个文件一致，`app.asar` SHA-256 为 `5E83429F5CC656987037EA81843F733DEF439AA73B8786338BCAA451DF5DE92D`。未重建 NSIS 或发布。

## 第 100–103 批 Windows 离线验收

2026-12-24，清理第 95 批解包目录和 Vite 缓存释放约 494 MiB，保留第 99 批和历史 NSIS。新包回归后 D 盘余约 3.80 GiB。

- 第 100 批在临时 SQLite 日志验证旧库增表、双项目共享引用、跨登录隔离、移除后重启不回填。未接图库原图、视频封面、删除保护或渲染进程接口。
- 第 101–103 批验证千分积分预算显示计算、待核对和已受理任务的恢复判断、重复动作与工具序号约束。临时库写入测试记录后重开，父任务中断仍可按原账号与任务读取未结算记录，预留金额未变。尚未接审批、锁额、真实发送与查单。
- `npm test -- --maxWorkers=3` 共 158 文件，2409 通过、3 跳过。`npm run build` 成功，浏览器数据和包体积提示仍在。`node --test scripts/workbench/*.test.mjs` 18 项通过。三份真实联测报告、Codex 实际任务、安装环境隔离和 Mac 验收仍缺，S0 未通过。
- `b939211` Windows x64 未签名免安装体验包 133 个文件一致。`app.asar` SHA-256 为 `8533AD31B35C8C7564E9BF35E4E28F2339F2754EA77DCD2A7C269040BA461BEE`。下方 Playwright 定向 12 项全过，未跑全套。浅色、深色、模型菜单差异为 0.628%、0.635%、0.767%。日志在 `output/workbench/r103-e2e.log`。启动器自检通过。未重建 NSIS 或发布。

## 第 104–107 批 Windows 离线验收

2026-12-24，核对路径和链接后移除第 99 批解包目录和 Vite 缓存，释放约 494 MiB。保留第 103 批体验包、测试配置及历史 NSIS。重建和回归后 D 盘约余 3.76 GiB。

- 第 104 批在旧引用表迁移后验证输出序号唯一、跨账号与任务拒绝、解除绑定后不可重复登记。第 105 批在桌面图片、视频、封面和清空入口检查索引，任一媒体任务处于 saving 时暂缓删除。检查和 IndexedDB 删除并非同一事务，仍需验证并发绑定与旧库其他引用。
- 第 106 批使用浏览器 IndexedDB 验证历史图与视频元数据、缺失封面、已移除记录及源记录数量。视频和封面为合成 Blob，未验证真实解码。读取函数尚未接项目界面。
- 第 107 批首次开发环境测试在准备数据时出现 Promise 被回收。等待页面和指定数据库、分开检查桌面桥和数据库操作后，开发环境连续两次通过，未能确定首次失败的唯一原因。Windows 包内经典入口重启后保留第二个项目仍引用的图片，清理无引用图片。
- 全量 `npm test -- --maxWorkers=3` 159 文件 2413 通过、3 跳过。`npm run build` 成功，仍有浏览器数据及包体积提示。`node --test scripts/workbench/*.test.mjs` 18 项通过。下方 Windows 与浏览器定向 14 项通过，未跑全套。三份真实报告、Codex 实际任务、安装隔离与 Mac 实机仍待补，S0 未通过。
- 应用 `9655f87`，Windows x64 未签名免安装包 134 文件一致。`app.asar` SHA-256 为 `2123C3BE7D5D313261824AF8B244C3B2C9D9A33C91585986C90B06D97C8BC48E`。启动器自检通过，日志在 `output/workbench/r107-e2e.log`。未重建 NSIS 或发布。

## 第 108–111 批 Windows 离线验收

2026-12-24，清理第 103 批旧解包目录和 Vite 缓存，释放约 494 MiB。保留第 107 批体验包、历史 NSIS 和已有配置。重建回归后 D 盘约余 3.72 GiB。

- 第 108–110 批主进程按工作区、任务和账号校验绑定，每组 12 项。界面读取本机图片、视频信息和封面，支持翻页、刷新、部分缺失提示。旧图尺寸缺失时按需在内存生成缩略图。尚未开放新建绑定或批量写回。
- 第 111 批首次开发环境回归发现隐藏标签提前读到空列表。改为选中素材标签时挂载，开发环境与 Windows 包均通过。独立测试数据覆盖未绑定、已移除、缺失、刷新与新建项目隔离。视频为合成 Blob，仅验证时长和封面，真实解码和跨库并发待测。
- `npm test -- --maxWorkers=3` 160 文件 2418 通过、3 跳过。`npm run build` 成功，仍有浏览器数据和包体积提示。`node --test scripts/workbench/*.test.mjs` 18 项通过。下方定向 15 项通过，未跑全部端到端用例。`check-probes.mjs` 缺 Responses、Messages、Gemini 三份真实报告。Codex 实际任务、安装环境隔离及 Mac 权限待验，S0 未通过。
- 应用 `0701db9` 的 Windows x64 免安装包核对 134 个文件一致，`app.asar` SHA-256 为 `6475213047CEB33924C4F4C2EC758F0FD114F5234F482222D4CAF899766394AB`。启动器自检通过，日志在 `output/workbench/r111-e2e.log`。未签名、重建 NSIS、部署或发布。

## 第 112–116 批 Windows 离线验收

2026-12-24，自动审批拦截递归删除后，核对固定目录、链接和文件类型，逐文件清理第 107 批旧解包文件和 Vite 缓存，共约 493 MiB。复查两处文件数均为零，留下空目录。保留第 111 批体验包、历史 NSIS 和已有配置。

- 第 112–113 批同一主进程按源、封面和整库清空登记删除操作，IndexedDB 写入结束后释放。重叠操作互不解除，窗口丢失通知时保守拦截至重启。跨进程及删除完成后绑定前复查仍待补。
- 第 114–115 批 Electron 首次录制只有 110 字节，无法解码。改由 Playwright 录制 320 × 180 无声 WebM，桌面端先确认可读，再从无尺寸、时长、封面的源记录中恢复预览。早期出现过主进程测试 Promise 被回收，后续先等待页面就绪。实测缺失索引、JPEG 封面按需回填，保留已有字段和原件，取消、替换和已移除时不写。其他编码、批量迁移仍待验证。
- 第 116 批通过两个日志连接验证单次审批不重复锁额、未知状态保留额度、已结算占用、额度刚好足够、撤销、变更请求和跨账号拒绝。使用人工构造的离线审批记录，未连接模型、真实账单或扣费接口。
- 全量 `npm test -- --maxWorkers=3` 160 文件 2422 通过、3 跳过。`npm run build` 成功，仍有浏览器数据和包体积提示。`node --test scripts/workbench/*.test.mjs` 18 项通过。`check-probes.mjs` 缺 Responses、Messages、Gemini 真实报告。Codex 实际任务、安装隔离与 Mac 权限仍待验，S0 未通过。
- 下方 Windows 与浏览器定向 16 项通过，未跑全套端到端。日志 `output/workbench/r116-e2e.log`，启动器自检通过，D 盘余约 3.67 GiB。应用 `f6a2019`，Windows x64 未签名免安装包 134 文件一致。`app.asar` SHA-256 为 `AE993961A023FA5416953DBD097501706696EB2685B0819D6FA6D88A72D789CD`。未重建 NSIS、部署或发布。

## Windows 内部体验

在当前开发机运行 `scripts\workbench\preview-win.cmd`。启动器使用 `output\workbench\r116-pack\preview-profile` 保存独立测试数据。直接打开 EXE 默认使用原入口。体验时使用合成草稿，选择「终端 → 开始回放」，展开画布尺寸，然后继续或停止模拟。对话中可展开工具记录并点击「在终端查看」，回放成功后可切到素材页看示例构图。离线标记仅适用于固定示例，经典功能仍可能访问真实服务。

调试目录不随 Git 分发。需要重建时使用下列命令，勿在运行期间覆盖目录。版本 `0.4.6-banana.28`，本轮未签名 EXE 的 SHA-256 为 `D19B6E767B55DAAF37ACF4DE1F61914F9B0238DA5BF2BCFA03A06CA81B6CD14F`。构建取自 `f6a2019` 的应用代码，后续仅有测试、脚本和文档变更。重建后应重新记录哈希。

```powershell
npm run build
$env:CSC_IDENTITY_AUTO_DISCOVERY='false'
npx electron-builder --config build/desktop-updates.cjs --win --x64 --dir --publish never --config.directories.output=output/workbench/r116-pack
node scripts/workbench/check-packed.mjs output/workbench/r116-pack/win-unpacked/resources/app.asar
.\scripts\workbench\preview-win.cmd --check
$env:WORKBENCH_PACKED_EXE=(Resolve-Path 'output/workbench/r116-pack/win-unpacked/艾特智绘.exe').Path
npx playwright test -c e2e/workbench/playwright.config.ts projects.spec.ts runtime.spec.ts text-chat.spec.ts panels.spec.ts visual.spec.ts retention.spec.ts history.spec.ts project-assets.spec.ts --workers=2 --output output/workbench/r116-final
```

### 三态实测与设计差异

| 布局 | 实机操作 | 与视觉夹具的差异 |
| --- | --- | --- |
| 双栏工作区及左侧导航 | 预览、变更、素材、终端切换，保留输入 | 未连接时预览为空，变更提示连接，素材依赖本机历史，无预填演示项目 |
| 对话 | 使用「切换预览区」收起右侧，草稿可编辑 | 展示当前任务和未登录提示，无模拟模型答复 |
| 工作区聚焦 | 展开工作区后隐藏对话，终端可打开调用结果并停止 | 仅固定离线示例与本地自检，未开放命令行 |

截图位于 `output/workbench/r75-final/desktop-Electron-desktop-flag-true/` 的 `desktop.png`、`chat.png` 和 `focus.png`。固定视觉夹具的三组对照另行记录。

### 故障与最终复测

以下为第 75 批历史记录，原 `r75-pack` 解包目录已在第 96 批前清理。

首次完整回归 35 项通过、6 项失败，原始记录在 `output/workbench/r75/`。

- 强制退出后 SQLite 已记录中断，界面保存的运行编号尚未落盘。`5f36bde` 在启动与暂停时刷新 DOM 存储。定向重复两次，分别强制结束独立测试进程后连续重启两次，均只记录一次中断，未重复执行。不能据此推断物理断电也可恢复。
- 视频恢复的五个场景在模拟请求接管前初始化了连接，出现认证失败等错误。初次测试的虚拟凭据查询可能到达站点，没有使用用户密钥，也没有真实付费联测证据。`15e82ee` 调整测试接管顺序，连接已创建时提前终止。五项单跑与完整复测均通过。

最终 `npm test -- --maxWorkers=3` 149 文件 2368 通过、3 跳过。生产构建成功，浏览器数据、混合导入和包体积警告仍在。完整 Playwright 41 项通过，包括打包 EXE 33 项、本地 Electron 三协议夹具 1 项、浏览器布局 4 项和固定视觉 3 项。浅色、深色、模型菜单的像素差异分别约为 0.628%、0.635%、0.767%。

从同一调试目录副本构建了本地未签名 NSIS 测试安装包 `output/workbench/r75-nsis/artifacts/aittco-0.4.6-banana.28-win-x64.exe`。SHA-256 为 `79f5ebae80d4ddb631bba2ddf785d97a5021796f64901319f690f1c74f9cbe5c`，已核验本地元数据中的大小、文件名、SHA-512 及安装包内 `app.asar` 与调试包一致。未在系统中安装、上线、签发正式版本或切换下载站清单。内部体验使用上方免安装入口，测试安装包不用于覆盖现有客户端。
