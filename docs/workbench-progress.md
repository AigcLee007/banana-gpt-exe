# 艾特智绘工作台开发交接

新对话从这里开始。先核对 [开发分支与阶段备份规则](../agent.md) 和仓库实际状态，再看[总计划第 3 节的开发顺序和第 6 节的交付台账](superpowers/plans/2026-12-23-workbench.md)，只展开当前任务对应的子计划。

## 当前进度

| 项目 | 最近一次核对结果 |
| --- | --- |
| 核对日期 | 2026-12-25 |
| 第 117 批 | `3f4bb6a` 调整阶段，`e3df03e` 支持项目素材原图查看和本地视频播放。读取前后核对当前页绑定与归属，换项目、换任务、刷新和收起清理预览。只处理已有绑定，未增加绑定入口或导出。 |
| 第 117 批验证 | 161 文件 2429 通过、3 跳过，构建成功，仍提示浏览器数据过旧与大分块。Windows Electron 离线定向 9 项通过，补充视频停止与释放后素材用例再过。实测使用临时项目、预置绑定和本地 WebM，截图在 `output/workbench/r117-final/`。三份报告仍各缺四项，正式线路清单为空。无新增付费调用、安装包、部署或发布。 |
| 阶段决定 | S0 技术预研有条件通过。S1、S2 并行开发，正式模型目录和真实本机工具继续关闭。安装环境验收转 S4 |
| [S0 后台对账与 Windows 包核验](workbench-s0.md#后台对账与-windows-包核验) | 基线 `e7ebd95`。48 笔共 0.266038 元，预算余 9.733962 元，本轮无新增费用。Codex 本机能力通过，七项剩六项。三份报告各缺四项。Windows 本地未签名 NSIS 和 134 文件通过核验，脚本 18 通过，Windows 专项 84 通过、2 跳过。端到端首轮 48 通过、1 遮罩超时，定向 6 次及全套重跑 49 项均通过。未系统安装、部署或发布 |
| [S0 验收问题修复轮](workbench-s0.md#s0-验收问题修复轮) | `6dca11c`、`4c5c52c`。2426 通过、3 跳过，构建成功，脚本测试 4 通过。三协议工具链通过，Codex 已完成读取、写入及命令断言，另验本机中断恢复。累计 48 笔 0.266038 元，预算剩 9.733962 元。三份报告仍缺五类外部证据，三平台安装隔离待测。未重打体验包、部署或发布 |
| [S0 首轮真实联测](workbench-s0.md#首轮真实联测) | 基线 `e542f43`。25 笔累计 0.054674 元，三协议短文本通过，Gemini 完成两轮工具及最终回答。GPT 超时及 503，Claude 思考块解析失败，Codex 拒绝写入成功但批准任务失败。三份本地报告均未全过。未部署或发布 |
| [S0 集中验收](workbench-s0.md#第-116-批集中验收) | `39c433f` 基线，Windows 免安装及离线体验有条件通过。2422 通过、3 跳过，构建成功，脚本 19 通过，Windows 集成 84 通过、2 跳过。端到端 48 通过、1 截图超时，单独复测 3 次均通过。134 文件一致，本地 NSIS 内容核验通过。S0 仍待三协议、Codex 和三种安装环境共七项实测，未安装、部署或发布 |
| 开发位置 | `D:\gpt-iamge-2`，开发分支 `codex/workbench-v1`，跟踪 `origin/codex/workbench-v1`。从 `main@5e4c1d88e7f4` 建立，包版本 `0.4.6-banana.28`。1.0 是产品代称 |
| 第 112–116 批 | `6a8178b`、`e8816a0` 删除期间阻止同一主进程绑定，`f6a52f5`、`0b748ff` 本机 WebM 解码与视频索引按需回填，`f6a2019` 日志事务锁额和离线审批去重。多进程保护、完整审批与网络提交待补 |
| 第 116 批验证 | 清理第 107 批旧文件和 Vite 缓存约 493 MiB。2422 通过、3 跳过，构建成功。离线脚本 18 项、Windows 与浏览器定向 16 项通过。`3559456` 启动 `r116-pack`，134 文件一致，D 盘余约 3.67 GiB。S0 未通过，未部署或发布。详见 [S0 记录](workbench-s0.md) |
| 第 108–111 批 | `46b4ad6` 当前项目授权分页、`435cd04` 素材面板、`a791396` 本地缩略图和视频封面、`0701db9` 打开标签时加载和项目切换回归。仅查看已绑定项，未开放新增绑定或真实生成 |
| 第 111 批验证 | 清理第 103 批旧包及 Vite 缓存释放约 494 MiB。2418 通过、3 跳过，构建成功，离线脚本 18 项、Windows 与浏览器定向 15 项通过。`3a3944d` 切至 `r111-pack`，134 文件一致，余约 3.72 GiB。S0 未通过，未部署或发布。详见 [S0 记录](workbench-s0.md) |
| 第 104–107 批 | `b91ddc6` 生成任务输出去重、`5c18eaa` 桌面素材删除保护、`9655f87` 已授权历史素材元数据读取、`2a788ea` 经典入口重启清理实测。历史读取尚未接到项目界面，真实视频解码和跨库并发待补 |
| 第 107 批验证 | 清理第 99 批和 Vite 缓存释放约 494 MiB。2413 通过、3 跳过，构建成功。离线脚本 18 项、Windows 与浏览器定向 14 项通过。`80d78f7` 切至 `r107-pack`，134 文件一致，余约 3.76 GiB。S0 未通过，未部署或发布。详见 [S0 记录](workbench-s0.md) |
| 第 100–103 批 | `64b1000` 项目素材绑定和重开日志恢复，`7ada54c` 千分积分预估，`e33db8c` 中断恢复判断，`b939211` 当前账号和任务的待处理账本只读查询。仅内部离线验证，未接图库实体或付费请求。详见 [S0 记录](workbench-s0.md) |
| 第 103 批验证 | 清理第 95 批解包和 Vite 缓存释放约 494 MiB。2409 通过、3 跳过，构建成功，离线脚本 18 项、Windows 定向 12 项通过。`39cf11c` 切至 `r103-pack`，133 文件一致。余约 3.80 GiB，S0 未通过，未部署或发布 |
| 第 96–99 批 | 清理六份旧解包目录和 Vite 缓存，释放 2.85 GiB。`2c3a5ef` 素材定位原始回复，`3740ed2` 语言、轮次和正文筛选及分页，`17a59e7` 跨任务切换验证，`cbcb6fd` 图片视频引用归属校验函数。主进程绑定和持久化未接入。详见 [S0 记录](workbench-s0.md) |
| 第 99 批验证 | `npm test -- --maxWorkers=3` 156 文件 2403 通过、3 跳过，构建成功，离线脚本 15 项通过。开发环境定向 5 项、Windows 免安装环境定向 12 项通过。`828bfb5` 切至 `r99-pack`，包内 130 文件一致，D 盘余约 3.85 GiB。S0 未通过，未重建安装包、部署或发布 |
| 第 93–95 批 | `08324ca` 对话跳转并聚焦对应终端回放结果，`2421be1` 多段预览及同语言代码任选对比，`85ecd5b` 本任务已完成回复的片段索引和语言筛选。每轮最多索引 64 段，真实图片和视频项目索引待补。详见 [S0 记录](workbench-s0.md) |
| 第 95 批验证 | `npm test -- --maxWorkers=3` 154 文件 2399 通过、3 跳过，构建成功，离线脚本 15 项通过。开发环境定向 5 项，Windows 免安装环境定向 12 项均通过。`89b663b` 体验入口切至 `r95-pack`，包内 130 文件一致。S0 未通过，未重建安装包、部署或发布。D 盘余约 1.56 GB |
| 第 89–92 批 | `ecb3162` 对话与终端共享任务工具回放，`b9e0b75` 成功后显示离线示例构图，`41f288c` 标记目录同名类型变化，`04db98f` 比较同任务最近两次完成回复的首段同语言代码。换号后旧回放隔离，同一登录刷新恢复。详见 [S0 记录](workbench-s0.md) |
| 第 92 批验证 | `npm test -- --maxWorkers=3` 152 文件 2394 通过、3 跳过，`npm run build` 成功，离线脚本 15 通过。`6ac64f4` 体验入口切至 `r92-pack`，包内 130 文件一致，Windows Playwright 首轮 45 项全通过。三份真实报告仍缺，S0 未通过。未重建安装包、部署或发布 |
| 第 86–88 批 | `61d0fd9` 双任务交错合并失败回滚，Windows 强制结束后重启两次保留各自草稿、回复且无自动重发。`eb3578c` 跨任务提示旧版读取风险，保存失败保留提示。`0ce5bdf` 等待登录时 Esc 或按钮取消，保留原账户，密钥清空后手动重试。详见 [S0 记录](workbench-s0.md) |
| 第 88 批验证 | 149 文件 2388 通过、3 跳过，构建成功，离线脚本 15 通过，包内 130 文件一致。Playwright 首轮 44 通过，经典 Agent 入口点击超时 1 项，单测三次及并行复测一次均通过，未定位原因。`94361e4` 体验入口切换到独立 `r88-pack`。S0 未通过，三份联测报告仍缺，真实本机工具关闭。未重建安装包、部署或发布 |
| 第 77–79 批 | `3a3f601`、`837f8f9`、`8f2e7c5` 长回复增量计量和 Windows 首次登录持久化。1 MiB 回复普通段保存中位数基线 13.2 ms，修复版两次实测 7.4、10.6 ms。首次保存等待系统加密配置，可能多等数秒。第 32、33、34 段后强制退出、各重启两次，已提交前缀和草稿一致，单次中断，无自动重发 |
| 第 80–83 批 | `bcc9513`、`f014eb3`、`73679e6` 区分扫描 200 项、显示 50 项上限，复查文件变动，截断前后不误报增删。项目专项 25 项通过。`19c6145` 在合并事务中途结束独立进程，通过回滚与重试验证。旧版存储模块无法读取未合并 v3，勿在此时降级 |
| 第 84–85 批 | `b95eb05` 修复 Windows 工作台离线自动检查更新弹窗阻断操作。`061b46d` 校验本地 NSIS 与调试目录，`2b18559` 体验入口 `scripts/workbench/preview-win.cmd` 改用 `r85b-pack` 和独立配置。首轮 `r85-pack` 有弹窗问题，不用于体验。详见 [S0 记录](workbench-s0.md) |
| 第 85 批验证 | 149 文件 2385 通过、3 跳过，构建成功，包内比对 130 文件，修复版 Playwright 45 项通过。Windows 专项 88 通过、2 项因符号链接权限跳过，网络隔离未证实。离线协议与报告检查测试 6 项、事务中断 1 项、NSIS 校验 8 项通过。Codex 只做离线握手，三份真实报告仍缺。**S0 未通过**，真实本机工具关闭。未安装、部署、正式发版或切换下载站清单 |
| 第 76 批 | `1d66c19` 固定示例绑定主进程账户、项目和任务，满 17 个时事务回收同账户最早创建的暂停项，写入失败不发布虚假结果。`2cb0543` 统一 Electron 测试请求拦截，`83983d9` 更新 Windows 体验入口。旧版未记任务的示例不自动关联到已登录任务。S0 未通过，真实本机工具关闭 |
| 第 76 批验证 | `npm test -- --maxWorkers=3` 149 文件 2375 通过、3 跳过，`npm run build` 成功，有包体积提示。离线脚本 6 项通过，三份真实报告仍缺。Windows x64 未签名调试包比对 130 文件，Playwright 41 项通过，见 [S0 记录](workbench-s0.md)。清理第 14、72 批旧解包目录、75 批重复打包文件、Vite 与 TS 缓存和 337 个测试配置的缓存，约 4.65 GB。保留 75 批体验包、测试安装包和验收记录。未部署、安装、正式发布或切换清单 |
| 第 66–70 批 | `c19e6d8` [S0 验收清单](workbench-s0.md)，`3b0eea5` 脱敏报告模板，`95b29a6` 三协议离线两轮工具，`d2792b3` 首增量停止与错误禁止重发，`a956fc3` 本机 Codex `0.180.0-alpha.5.1` 11 个协议方法和事件及初始化握手。用户指定只做离线和本机验证，未发起 Codex 模型任务。缺三份有效真实报告，S0 未通过 |
| 第 71–75 批 | `354d41e` 桌面安全设置，`280d5eb` 打包回归与文件比对，`e3c107b` [Mac 验收单](workbench-mac-acceptance.md)，`552fe78` 20 项交付记录检查。`15e82ee` 修复视频测试接管过晚，`5f36bde` 修复暂停后强制退出丢失运行编号，`9a25d4d` S1 三态四面板体验入口 `scripts/workbench/preview-win.cmd`。仅本地未签名调试包和 NSIS 测试包，未安装、部署、发布或切换站点清单 |
| 第 75 批验证 | `npm test -- --maxWorkers=3` 149 文件 2368 通过、3 跳过。构建通过，旧浏览器数据、混合导入和包体积警告仍在。Windows 独立专项 88 通过，符号链接 2 跳过，网络隔离未证实。离线报告、工具链、交付检查 6 项通过。首次完整回归 6 项失败，视频测试虚拟凭据查询可能到达站点。修复后重新打包，ASAR 比对 130 文件，完整 Playwright 41 项通过，截图 `output/workbench/r75-final/`。详见 [故障与最终复测](workbench-s0.md#故障与最终复测) |
| 第 61–65 批 | `4774319` 主进程固定离线示例写入 SQLite，`a7bbeb8` 限定启动和继续接口、撤权及退出中断，`8899106` 游标补齐和终态恢复，`1a92c37` 桌面终端按配置、项目和任务保存运行编号，`5a49ea0` Windows 刷新、重启和再次刷新回归。主进程按账户校验，任务关联在界面层。仅四种固定示例，最多 17 个未结束示例，无桌面桥时仍用内存模拟。未开放真实工具，S0 未整体验收 |
| 第 65 批验证 | `npm test -- --maxWorkers=3` 149 文件，2350 通过、3 跳过。`npm run build` 成功，浏览器数据、混合导入及包体积警告仍在。第 60 批桌面命令输出改为 `output/workbench/r65`，Windows Electron 12 项、固定视觉 3 项通过。暂停刷新保留 5 条记录，正常退出重开后仅追加一次中断，再刷新无重发。已核对 `output/workbench/r65/runtime-desktop-example-su-a43fb-estart-without-resubmission/interrupted.png`。未测断电、Mac、真实网关、计费和本机工具。未部署、打包、发布或切换清单 |
| 第 56–60 批 | U3 `3c118ba` 按调用编号归并乱序事件，`1b0f773` 渲染进程离线示例执行器，`0e8b958` 隔离任务并保留暂停示例，`ae75f66` 终端显示进度、失败详情和继续模拟，`c9dfbf3` Windows 跨任务回归。当前会话最多保留 16 个已切走的暂停示例，刷新或重启清空。未接主进程通用工具，S0 未整体验收 |
| 第 60 批验证 | `npm test -- --maxWorkers=3` 147 文件、2338 通过、3 跳过。`npm run build` 成功，仍有浏览器数据、混合导入和包体积警告。`npx playwright test -c e2e/workbench/playwright.config.ts agent-tools.spec.ts agent-account.spec.ts agent-recovery.spec.ts projects.spec.ts text-chat.spec.ts connection.spec.ts legacy.spec.ts visual.spec.ts providers.spec.ts runtime.spec.ts --output output/workbench/r60` Windows Electron 11 项、固定视觉 3 项通过。已核对 `output/workbench/r60/runtime-offline-tool-repla-4e923-t-call-and-restarts-cleanly/` 下的暂停和失败截图。未测真实网关、计费、本机工具、Mac 或断电，未部署、打包、发布或切换清单 |
| 第 51–55 批 | R3 `db361de` 按工具定义整批预检，`8cff8ce` 失败后取消同批调用并丢弃迟到结果，`e5754a6` 三协议用量未知时停止，`74d7c99` 绑定项目与任务代次。U3 `0f3a315` 终端加入离线回放和两种暂停提示。未接入真实工具事件、暂停恢复或新增 IPC，S0 未整体验收 |
| 第 55 批验证 | `npm test -- --maxWorkers=3` 144 文件、2327 通过、3 跳过。`npm run build` 成功，仍有浏览器数据、混合导入和包体积警告。第 50 批桌面命令追加 `runtime.spec.ts`，输出改为 `output/workbench/r55`，Windows Electron 11 项、固定视觉 3 项通过。已核对 `output/workbench/r55/runtime-offline-tool-repla-4e923-t-call-and-restarts-cleanly/tool-replay.png`。未测真实网关、账单、Mac、断电或本机工具，未部署、打包、发布或切换清单 |
| 第 47–50 批 | R1 `36742fe` 经典统一账户停止、撤权、重启未重发和中断提示。R3 `e012021` Messages 工具参数分片、`7f8ebff` Gemini 签名和顺序、`69712e8` Responses 与 `general.cjs` 三协议主进程多轮调度。仅测试注入执行器，无新增 IPC 或用户工具入口，S0 未整体验收 |
| 第 50 批验证 | `npm test -- --maxWorkers=3` 143 文件、2304 通过、3 跳过。`npm run build` 成功，浏览器数据、混合导入和包体积警告仍在。`npx playwright test -c e2e/workbench/playwright.config.ts agent-tools.spec.ts agent-account.spec.ts agent-recovery.spec.ts projects.spec.ts text-chat.spec.ts connection.spec.ts legacy.spec.ts visual.spec.ts providers.spec.ts --output output/workbench/r50` Windows Electron 9 项、视觉 3 项通过。三协议模拟两轮、乱序、断流、重播、预算和模型撤权，未验证真实线路、账单、Mac、断电或本机工具。未部署、打包、发布、切换清单 |
| 第 46 批 | R1 `eaaf063` 主进程 `classicTools.cjs` 校验双选择、模型与函数，`2c397b8` 在 `InputBar.tsx`、`store.ts`、`agentApi.ts` 接入经典 Agent 统一扣费。统一模式仅支持原两条 Responses 文本模型的 JSON 回复，禁用联网搜索，保留原分开扣费选项。S0 未整体验收 |
| 第 46 批验证 | `npm test -- --maxWorkers=3` 141 文件 2271 项通过、3 跳过。`npm run build` 成功，浏览器数据、混合导入和包体积警告仍在。`npx playwright test -c e2e/workbench/playwright.config.ts agent-tools.spec.ts projects.spec.ts text-chat.spec.ts connection.spec.ts legacy.spec.ts visual.spec.ts providers.spec.ts --output output/workbench/r46` Windows Electron 7 项及视觉 3 项通过。模拟空旧 Key、标题、连续两次生图回传、续聊 502 不回退。未测真实计费、Mac 或断电。未部署、打包、发布或切换清单 |
| 第 40–45 批 | `4a94c54`、`03a799d` 经典 Agent 生图整链路，`7c9d90a` 工作区文本授权，`8a167b1` Responses，`db02e7a` Messages，`4e05f9e` Gemini，`422338f` 新版三栏切换。S0 未整体验收 |
| 本批验证 | 141 文件、2,270 项单测通过、3 跳过。构建成功，浏览器数据和包体积警告仍在。Windows 目录改名在完整回归多次超时，单独复跑通过。`6717ba6` 排除 Vite 对测试产物的监听，保留原两秒限制，最终 Windows Electron 11 项、固定视觉 3 项全部通过。新版截图 `output/workbench/r45-clean/providers-one-site-login-s-7062e-text-protocols-with-history/models.png` |
| 联测边界 | 同一测试 Key 跨三协议续聊和撤权拦截通过，经典 Agent 工具模式仍用旧配置发文字、标题和搜索。未删除旧密钥。三份真实报告缺失，新增线路只在测试入口注入。未验证真实计费、Mac、断电或工具回传。未部署、未打安装包、未发布、未切换下载站，正式版本核实为 `0.4.6-banana.28` |
| 第三十九批完成 | 第三十九批，S0 未整体验收。R1 `09cc839` 流式回复分段加密写盘，`cf55a1c` 经典 Agent 单图和批量工具可显式选择工作台生图账户，`3fe5dcc` 长历史跨工作区重开续写验证 |
| 第三十九批验证 | `npm test -- --maxWorkers=3` 140 文件、2,252 项通过、3 跳过。`npm run build` 成功，浏览器数据和包体积警告仍在。首次临时目录改名遇到 Windows EPERM，仅对此操作加 2 秒限时重试后，Windows Electron 9 项、固定视觉 3 项全部通过。三栏截图 `output/workbench/r39-final/projects-project-tasks-dra-8c0ee-iginal-login-across-restart/folder.png` 与上批一致 |
| 第三十九批联测 | 单测模拟单图、批量与失败不重试，桌面模拟网关验证选账户与模式互斥。经典 Agent 生图工具模式的文字、标题、搜索仍用旧配置，未删除旧密钥。两任务各 1 MiB 的分段重开、合并失败回滚和缺段拒绝已单测。Windows 1 MiB 旧对话下重开续写及草稿回读通过。未验证真实网关、扣费、Mac、断电。未部署、未打安装包、未发布、未切换下载站，已核实正式版本 `0.4.6-banana.28` |
| 第三十八批完成 | 第三十八批，S0 未整体验收。R2 `ed3b5e7` 当前任务顶层目录预览。U2–U4 `407f917` 在「变更」面板按需显示、刷新和筛选名称变化。`bed7ee8` 调整视觉测试加载等待时间 |
| 第三十八批验证 | `npm test -- --maxWorkers=3` 140 文件、2,246 项通过、3 跳过。`npm run build` 成功，浏览器数据和包体积警告仍在。首轮 Windows Electron 9 项、固定视觉 3 项通过。新增筛选与同名目录替换复测通过。浅色场景复跑两次超时，调整等待后 3 项均通过，像素和布局阈值不变。截图 `output/workbench/r38-final/projects-project-tasks-dra-8c0ee-iginal-login-across-restart/folder.png` |
| 第三十八批联测 | 模拟网关和系统选框、真实临时目录。预览只在本机展示首层名称与类型，最多 50 项。只比较相邻两次未截断的列表，不判定内容变化。刷新发现目录替换会清空绑定，无持续监控，路径复核不保证原子隔离。未开放内容读取、上传、写入或执行。旧凭据迁移和增量写盘仍待推进。真实计费、Mac、断电未验。未部署、未打安装包、未发布、未切换下载站，已核实正式版本 `0.4.6-banana.28` |
| 第三十七批完成 | 第三十七批，S0 未整体验收。U2–U4/R2 `d142283`、`d979f83` 当前任务临时目录选择、更换与解除。R1 `4e69d58` 经典 Agent 工作台纯文本独立无密钥配置，`7fa8b33` 流式回复增量传输，`035accd` 修复重载时偶发误记账户失效并保留部分回复 |
| 第三十七批验证 | `npm test -- --maxWorkers=3` 140 文件、2,243 项通过、3 跳过。`npm run build` 成功，浏览器数据和包体积警告仍在。Windows Electron 9 项、固定视觉 3 项通过。首次发现经典 Agent 重启后中断提示偶发缺失，修复后额外连续复跑 3 次均通过。新版截图 `output/workbench/r37-verified/projects-project-tasks-dra-8c0ee-iginal-login-across-restart/folder.png` |
| 第三十七批联测 | 模拟网关、模拟系统选框和真实临时目录。仅检查目录位置，不读取文件内容、不上传、不执行命令。1 MiB 历史下草稿和两次回复交替保存后回读一致。工作区仍限 16 MiB，变更任务的历史仍整段重新加密。旧凭据尚未全部迁移，真实网关、计费、Mac 和断电未验。未部署、未打安装包、未发布、未切换下载站，正式版本 `0.4.6-banana.28` |
| 第三十六批完成 | 第三十六批，S0 未整体验收。U2–U4 `052c9d9` 项目固定、取消固定、归档恢复。R1 `b7bf920` 设置页显式选择工作台账户查询额度，`53352b7` 当前任务草稿单独传输。R2 `e1cf8c0` 主进程绑定工作区会话与目录预检，真实工具仍关闭 |
| 第三十六批验证 | `npm test` 140 文件、2,234 项通过、3 跳过。`npm run build` 成功，浏览器数据和包体积仍有警告。Windows Electron 模拟测试 8 项及固定视觉场景 3 项通过。截图 `output/workbench/r36-verified/projects-project-tasks-dra-8c0ee-iginal-login-across-restart/project.png`。未打包、未发布、未部署，下载站 `0.4.6-banana.28` |
| 第三十六批联测 | 已测项目固定顺序、归档跨重载恢复、保留独立归档任务、同尾号账户和断开后的额度查询。1 MiB 正文首轮 11 组保存往返中位数为全量 24.8 ms、草稿 8.7 ms，复跑分别为 15.9 ms 和 6.1 ms，不含渲染。工作区仍限 16 MiB，正文和元数据变化仍传全量。旧配置查询、经典 Agent、视频及分享仍保留旧 Key 路径。临时目录模拟预检撤权通过，未开放选目录、文件读写及执行，真实网关、计费、Mac 和断电未验 |
| 第三十五批完成 | 第三十五批，S0 未整体验收。R1 `7f09cfa` 将加密快照拆成索引和独立正文，U2–U4 `81d7775` 新版三栏侧栏接入项目和任务改名、任务归档恢复和最近任务。项目仍为逻辑分组 |
| 第三十五批验证 | `npm test` 140 文件、2,226 项通过、3 跳过。`npm run build` 成功，浏览器数据和包体积仍有警告。Windows Electron 模拟测试 8 项、固定视觉场景 3 项通过。任务菜单样式与执行记录冲突已修复。截图 `output/workbench/r35-verified/projects-project-tasks-dra-8c0ee-iginal-login-across-restart/project.png`。未打包、未发布、未部署，下载站 `0.4.6-banana.28` |
| 第三十五批联测 | 旧 v1 首次成功保存后升级，旧开发版不能读 v2。已测事务失败回滚、同名任务隔离、归档草稿跨账户和重启恢复、不重提。工作区总量上限仍为 16 MiB，IPC 仍传全量。旧余额查询、经典 Agent、视频和带 Key 分享仍有旧凭据依赖。真实网关、计费、Mac、断电和目录授权未验，真实本机工具仍关闭 |
| 第三十四批完成 | 第三十四批，S0 未整体验收。R1 `0dff2bf` 主进程 `workspaceStorage.cjs` 按原密钥隔离加密快照，U2–U4 `0e19530` 新版工作台 `ProjectTree.tsx`、`useTextWorkspace.ts` 实现本地项目分组、任务切换、独立草稿、恢复和后台生成更新忙状态 |
| 第三十四批验证 | `npm test` 140 文件、2,224 项通过、3 跳过。`npm run build` 成功，浏览器数据及包体积警告仍在。Windows Electron 模拟测试 8 项及固定视觉场景 3 项全过，复核 `output/workbench/r34-final/projects-project-tasks-dra-8c0ee-iginal-login-across-restart/project.png`。未打包、未发布、未部署，下载站 `0.4.6-banana.28` |
| 第三十四批联测 | 同尾号不同密钥切换、切回原密钥、重启恢复、单任务草稿、中断不重提、旧会话拒写、失败不提交均验证。旧对话无可信归属，留在经典 Agent，未自动迁移。单个工作区加密快照上限 16 MiB。项目仅分组，不访问目录。未测真实线路、计费、Mac、断电或全部界面。旧密钥尚有依赖，真实本机工具仍关闭 |
| 第三十三批完成 | 第三十三批，S0 未整体验收。R1 `bb06efa` 旧配置显式导入强制系统加密和回读。U2–U5 `97ff111` 新版工作台在三栏界面内直接选模型、对话、停止、重开和只读预览代码。关键文件为 `credentials.cjs`、`connection.cjs`、`DesktopWorkbench.tsx`、`TextChat.tsx`、`Workbench.tsx`、`store.ts` |
| 第三十三批验证 | 凭据等定向 115 项通过。`npm test` 139 文件、2,220 项通过、3 跳过。`npm run build` 成功，浏览器数据和包体积仍有警告。桌面启动在并行测试时一次超过 5 秒，独立复跑 10 项全过（Windows Electron 7 项及三张固定场景）。已复核 `output/workbench/r33-final/text-chat-new-workspace-se-9ba9f-and-restores-without-replay/workbench.png`。未打包、未发布、未部署，下载站 `0.4.6-banana.28` |
| 第三十三批联测 | Windows 模拟网关，未测真实线路、计费、Mac、断电或全部界面。仅开放已授权的两种 GPT 纯文本选项，仍沿用本地 Agent 历史，未完成跨账户历史隔离。旧配置因已有请求仍依赖而保留。首个代码块按文本预览，不执行、不写盘。项目目录、真实变更、创作卡片、Claude/Gemini 文本与本机工具仍待接入 |
| 第三十二批完成 | S0 第三十二批 R1，`efcf17b` 经典 Agent 工作台纯文本对话恢复后显示中断提示，保持文本输入模式，重新选择账户前禁用发送。涉及 `AgentWorkspace.tsx`、`InputBar.tsx`、`nativeAgent.ts`、`store.ts` 和 `agent-recovery.spec.ts` |
| 第三十二批验证 | `npm test` 139 文件、2,217 项通过、3 项跳过。`npm run build` 成功，仍有浏览器数据和包体积警告。Windows Electron 模拟网关 `agent-account.spec.ts`、`agent-recovery.spec.ts`、`connection.spec.ts` 3 项通过。新增滚动位置检查后单独复跑恢复用例通过，已复核截图。未跑完整界面套件、未打包、未发布、未部署，下载站仍为 `0.4.6-banana.28` |
| 第三十二批联测 | 同一测试目录验证页面重载取消旧请求，退出重启保留成功对话、已写入的部分文字，空回复也标记中断。不自动重发，不在对话中保存账户引用，重新选择后仅发送成功历史与新问题。未测断电、Mac、真实网关和上游计费。真实本机工具仍关闭 |
| 第三十一批完成 | S0 第三十一批 R1，`f37d1cd` 主进程解析经典 Agent 工作台纯文本流，`9860294` 按请求向原窗口逐段显示正文，处理停止与切换账户 |
| 第三十一批验证 | Agent、连接和 IPC 52 项通过。`npm test` 139 文件、2,213 项通过、3 项跳过。`npm run build` 成功，仍有浏览器数据和包体积警告。Windows Electron 模拟网关 3 项通过（经典 Agent、余额、图库 GPT-Image-2），已复核生成中截图。未跑完整界面套件、未打包、未调用真实网关、未测 Mac。下载站仍为 `0.4.6-banana.28` |
| 第三十一批联测 | 第一轮分段显示，第二轮兼容 JSON，第三轮停止后保留已显示正文并从后续请求排除，第四轮换号清除未完成正文。停止和换号后的迟到文字均未追加。SSE 需完整完成事件，缺失或正文不一致则报错，不自动重提。仅验证模拟网关，无法据此确认上游停止或计费。仍限纯文本，未开放本机工具 |
| 第三十批完成 | S0 第三十批 R1，`54ddbf0` 主进程绑定工作台账户、校验模型权限并支持中止经典 Agent 文本请求，`c59ef88` 新增显式选择、分支多轮纯文本、停止和编辑重发入口 |
| 第三十批验证 | Agent 主进程、连接和 IPC 41 项通过。`npm test` 139 文件、2,202 项通过、3 项跳过。`npm run build` 成功，仍有浏览器数据和包体积警告。Windows Electron 模拟网关 3 项通过（经典 Agent、余额、图库 GPT-Image-2），已复核输入区截图。未跑完整界面套件、未打包、未调用真实网关、未测 Mac。下载站仍为 `0.4.6-banana.28` |
| 第三十批联测边界 | 仅非托管原生桌面本站配置和持久化工作台密钥。复用经典 Agent 两个文本模型，非流式返回，仅传当前分支成功轮次和本次文字。本地标题，无图片、联网和工具。切换密钥模式需新对话，切换工作台账户后需重新选择，再发送会带当前分支文字。停止仅确认客户端取消，不能证明上游未扣费。未开放工作台原生模型目录或本机工具 |
| 第二十九批完成 | S0 第二十九批 R1，`5c3df14` 主进程使用工作台已保存凭据查询账单，`abc07eb` 桌面「工作台连接」新增查询和刷新余额入口，展示剩余、总计和已用积分 |
| 第二十九批验证 | 工作台连接和经典 API 相关 190 项通过。`npm test` 138 文件、2,195 项通过、3 项跳过。`npm run build` 成功，仍有浏览器数据和包体积警告。Windows Electron `connection.spec.ts`、`legacy.spec.ts` 2 项通过，已检查模拟积分截图。未跑完整界面套件、未打包、未调用真实账单、未测 Mac。下载站清单仍为 `0.4.6-banana.28` |
| 第二十九批联测边界 | 桌面工作台主动查询，固定本站接口，模拟美元、美分、错误账单、迟到响应、同尾号密钥切换、移除和未保存输入。经典设置页保留原有查询。尚未核实真实账单权限和额度，生产本机工具仍关闭 |
| 第二十八批完成 | S0 第二十八批 R2，`ddaa671` 在 Windows 离线联测中确认读取指令分段传输时撤权和断连会阻止交付，正常补全仍可读取 |
| 第二十八批验证 | Windows x64 四组专项 88 项通过，文件与目录符号链接创建权限不足跳过 2 项。`npm test` 138 文件、2,185 项通过、3 项跳过。`npm run build` 成功，仍有浏览器数据和包体积警告。未发现相关临时目录或 AppContainer 配置残留。未重跑界面回归、未打包、未调用真实网关、未测 Mac。下载站清单仍为 `0.4.6-banana.28` |
| 第二十八批联测边界 | 新增 8 个实机场景。主控收到前 8 个字符后回报，6 种模拟撤权和主动关闭输入管道均阻止后半段写入，未交付句柄，工作进程退出且锁释放。正常补全可只读访问。仅覆盖未完成的指令，完整指令到达后仍不能保证撤权与复制原子同步。生产工具仍关闭 |
| 第二十七批完成 | S0 第二十七批 R2，`eb1169f` 复核只读租约并计算剩余毫秒数，`6c5241c` 在 Windows 离线主控复制句柄前检查时效 |
| 第二十七批验证 | 授权、沙箱与项目模块 63/63。Windows x64 四组专项 80 项通过，文件与目录符号链接创建权限不足跳过 2 项。`npm test` 138 文件、2,185 项通过、3 项跳过。`npm run build` 成功，仍有浏览器数据与包体积警告。未发现相关临时目录或 AppContainer 配置残留。未重跑界面回归、未打包、未调用真实网关、未测 Mac。下载站清单仍为 `0.4.6-banana.28` |
| 第二十七批联测边界 | 新增 1 项单测和 8 个实机场景。剩余 100 毫秒时延迟 200 毫秒补全指令，主控拒绝复制，另拒绝 7 种无效期限。工作进程退出，未出现交付和读取标记，文件与目录锁释放。主控从报告匹配前开始计时，可能提前拒绝。最后检查与系统复制调用仍非原子操作。使用固定临时文件、模拟能力和租约时钟，生产工具仍关闭 |
| 第二十六批完成 | S0 第二十六批 R2，`03eb02a` 在 `authorization.cjs` 加入只读审批的一次性交付前检查，`18854ce` 在 Windows 只读审批联测中使用 `sandbox.cjs` 实际租约逻辑 |
| 第二十六批验证 | 授权、沙箱与项目模块 62/62。Windows x64 四组专项 72 项通过，文件与目录符号链接创建权限不足跳过 2 项。`npm test` 138 文件、2,184 项通过、3 项跳过。`npm run build` 成功，仍有浏览器数据与包体积警告。未发现相关临时目录或 AppContainer 配置残留。未重跑界面回归、未打包、未调用真实网关、未测 Mac |
| 第二十六批联测边界 | 新增 8 项单元测试和 8 个实机场景。审批后再次核对状态、目标版本与租约，失败不能重试。使用固定临时文件，时钟、能力报告、版本映射和生命周期事件仍由测试提供。最终检查在 Node 发送交付指令前，尚未验证管道延迟期间的过期。生产工具仍关闭 |
| 第二十五批完成 | S0 第二十五批 R2，`d9dda60` 在 `scripts/workbench/WindowsIsolation.cs` 与 `windows-review.integration.mjs` 验证只读句柄交付后、读取前的撤权与故障回收 |
| 第二十五批验证 | Windows x64 四组专项 64 项通过，文件与目录符号链接创建权限不足跳过 2 项。`npm test` 138 文件、2,176 项通过、3 项跳过。`npm run build` 成功，仍有浏览器数据与包体积警告。未发现相关临时目录或 AppContainer 配置残留。未重跑界面回归、未打包、未调用真实网关、未测 Mac |
| 实验边界 | 新增 10 个场景。协作进程确认句柄有效后等待读取，撤权或故障后没有读取标记，文件与目录锁释放。交付即具备读取权限，等待指令不能约束任意程序。固定临时文件、模拟租约和生命周期事件，生产工具仍关闭 |
| 第二十四批完成 | S0 第二十四批 R2，`9739d77` 在 Windows 审批诊断中改为只传单个已复核文件的只读句柄，`3d5b6c8` 补文件不可用、目标变更和乱序指令测试 |
| 第二十四批验证 | Windows x64 四组专项 54 项通过，文件和目录符号链接创建权限不足跳过 2 项。`npm test` 138 文件、2,176 项通过、3 项跳过。`npm run build` 成功，仍有浏览器数据与包体积警告。未发现相关临时目录或 AppContainer 配置残留。未重跑界面回归、未打包、未调用真实网关、未测 Mac |
| 单文件实验 | `scripts/workbench/WindowsIsolation.cs` 和 `WindowsSnapshot.cs` 由主控读取固定测试文件计算指纹。`windows-review.integration.mjs` 在审批通过后通知主控复制只读句柄。受限进程无法按路径访问项目、目标、相邻文件或模拟 `.env`，持有句柄也不能写入。租约和版本映射为模拟，测试管道仅供诊断，生产工具仍关闭 |
| 第二十三批完成 | S0 第二十三批 R2，`728663c` 在 `scripts/workbench/WindowsIsolation.cs`、`WindowsSnapshot.cs` 和 `windows-review.integration.mjs` 把上层目录身份复核移到诊断主控 |
| 第二十三批验证 | Windows x64 四组专项 48 项通过、2 项因符号链接创建权限不足跳过。`npm test` 138 文件、2,176 项通过、3 项跳过。`npm run build` 成功，仍有浏览器数据与包体积警告。未发现相关临时目录或 AppContainer 配置残留。未重跑界面回归、未打包、未调用真实网关、未测 Mac |
| 最小授权实验 | 沙箱可读临时项目，不能列出上层目录、读取上层测试文件或写入项目。上层目录替换、消失或改成联接点时主控拒绝发送复核指令，故障回收后可改名。仅诊断脚本，当前授予整个测试项目读取权限，独立控制目录可写。未开放生产工具 |
| 第二十二批完成 | S0 第二十二批 R2，`d4b482a` 在 `scripts/workbench/WindowsSnapshot.cs`、`WindowsIsolation.cs` 和对应联测中检查临时项目上层目录身份、联接点与并发改名 |
| 第二十二批验证 | Windows x64 四组专项 45 项通过，文件和目录符号链接 2 项因创建权限不足（EPERM）跳过。`npm test` 138 文件、2,176 项通过、3 项跳过，`npm run build` 成功，仍有浏览器数据与包体积警告。未发现相关临时目录或 AppContainer 配置残留。未重跑界面回归、未打包、未调用真实网关、未测 Mac |
| 目录实验 | 等待审批时仅替换上层目录，原项目与文件不变，AppContainer 复核后拒绝旧审批。仅打开目录属性句柄时普通进程仍能改名，增加列目录访问后本机阻止并发改名。仅对固定临时目录做实验，不能直接推广到用户目录。生产工具仍关闭 |
| 第二十一批完成 | S0 第二十一批 R2，`3866e48` 在 `scripts/workbench/WindowsIsolation.cs` 和 `windows-review.integration.mjs` 补 Windows 审批诊断故障回收 |
| 第二十一批验证 | 四组 Windows 专项合计 40/40 通过。`npm test` 138 文件、2,176 项通过、3 项跳过。`npm run build` 成功，仍有浏览器数据与包体积警告。未发现临时审批目录和 AppContainer 配置残留。未重跑界面回归、未打包、未调用真实网关、未测 Mac |
| 故障实验 | 等待和持锁两个阶段共 12 个新增场景。修复诊断程序误收断线前未换行指令的问题。断线、超时、错误输入和作业主控被结束后均验证进程退出及文件可写、可改名。仅测试固定临时项目，崩溃测试有独立监护进程，未验证完整客户端崩溃或断电。未改产品审批时限，生产工具仍关闭 |
| 第二十批完成 | S0 第二十批 R2，`c3ff249` 在 `scripts/workbench/windows-review.integration.mjs` 联测 Windows x64 AppContainer 只读项目、文件复核与撤权回收 |
| 第二十批验证 | 四组 Windows 专项合计 28/28 通过，含新增 9 个场景及其父测试。`npm test` 138 文件、2,176 项通过、3 项跳过。`npm run build` 成功，仍有浏览器数据与包体积警告。未发现临时审批目录和 AppContainer 配置残留。未重跑界面回归、未打包、未调用真实网关、未测 Mac |
| 联测范围 | 使用实际审批队列和临时受限进程，模拟项目版本映射、租约及生命周期事件。检查同名替换、原地改写、单次接受与拒绝、等待和持锁时停止、切账户、切项目、窗口销毁。进程退出后可重新写入和改名。仅实验脚本，网络隔离仍未证实，生产工具未开启 |
| 第十九批完成 | S0 第十九批 R2，Windows x64 句柄与内容指纹实验 `0a8c450`，新增 `scripts/workbench/WindowsSnapshot.cs` 和 `windows-snapshot.integration.mjs` |
| 第十九批验证 | `node --test scripts/workbench/windows-evidence.test.mjs scripts/workbench/windows-isolation.integration.mjs scripts/workbench/windows-snapshot.integration.mjs` 18/18 通过（含新增 12 个场景及其父测试）。`npm test` 138 文件、2,176 项通过、3 项跳过，`npm run build` 成功，仍有浏览器数据和包体积警告。临时句柄实验目录已清理。未重跑界面回归、未打包、未调用真实网关、未测 Mac |
| 实验范围 | 普通进程检查固定临时项目的文件和目录身份、同句柄内容指纹及改名与写入冲突。工作台仍仅做元数据预检，未开放文件或命令执行。AppContainer 独立复测回环仍为超时，网络隔离未证实 |
| 第十八批完成 | S0 第十八批，R2 独立 Windows x64 实机诊断 `c772d11` 和只读报告 `999eed5`，位于 `scripts/workbench/`。未接入生产探针 |
| 实机结果 | 临时 AppContainer 内可读写测试项目，工作进程及其子进程读取、覆盖相邻目录哨兵文件均被拒绝。关闭作业对象后两者均退出。普通进程前后均能连接本机监听端口，受限进程 IPv4 回环 3 秒超时，网络隔离仍未证实。未发现测试目录或临时配置残留 |
| 第十八批验证 | `node --test scripts/workbench/windows-evidence.test.mjs scripts/workbench/windows-isolation.integration.mjs` 5/5 通过。`npm test` 138 文件、2,176 项通过、3 项跳过，`npm run build` 成功，仍有浏览器数据与包体积警告。本轮未改客户端界面，未重跑 Playwright，未打包、调用真实网关或实测 Mac |
| 第十七批完成 | S0 第十七批，R2 新增 `sandbox.cjs` 及测试 `3334eb0`，`authorization.cjs` 接入预检与审批复核 `2ea0ccf`，测试类型修正 `0ab5f13`，时钟与到期保护 `a55f4c8` |
| 第十七批验证 | Windows x64，使用模拟平台报告，沙箱专项 23/23，`npm test -- src/workbench` 224/224，`npm test` 138 文件、2,176 项通过、3 项跳过。`npm run build` 成功，仍有浏览器数据和包体积警告。时效增强前 Playwright 31/31 通过，截图在 `output/workbench/r2-sandbox-suite/`，已清理 24 个临时测试配置。未打包、未调用真实网关，未验证系统级隔离或 Mac 实机 |
| 沙箱状态 | 未注册生产探针时拒绝授权。离线租约绑定任务、项目与账户，最长 10 秒。审批期间到期、时钟回拨、探针变更期限或能力丢失，均无法沿用旧授权。未接通文件写入或命令执行 |
| 第十六批完成 | S0 第十六批，R2 离线授权上下文 `authorization.cjs` 和测试 `7cc7361`、`fcd7717`、`ec35010`，运行时撤权 `runtime.cjs` 和测试 `fbae823`，账户生命周期 `connection.cjs` 和测试 `24d0e79`，项目选择 `projects.cjs` 和测试 `fb44555` |
| R2 进度 | 离线组合项目预检、审批与主进程授权信号。停止、终态落库失败、切项目或账户、主框架导航、渲染进程退出、窗口销毁会作废授权。取消选择保留原项目，过期对话框结果丢弃。仅模拟已有文件的 read、patch，未通过真实沙箱、内容指纹与目录竞态验证。`ipc.cjs` 继续拒绝 chooseProject 和 decide，暂无面向用户的审批界面或实际文件操作 |
| 第十六批验证 | Windows x64，新增 29 项测试，`npm test -- src/workbench` 199/199 通过，`npm test` 137 个文件、2,151 项通过、3 项跳过。修正测试模拟文件版本的类型后复跑授权模块 20/20 通过，`npm run build` 成功，仍有浏览器数据与包体积警告。两个独立 Node 进程模拟相同任务、窗口和参数，旧审批被拒绝，新审批只能使用一次。项目测试使用真实临时目录与模拟对话框，窗口事件为模拟。Playwright 31/31 通过，截图保存在 `output/workbench/r2-context-suite/`，已清理 24 个临时测试配置。本批未重新打包，未调用真实网关，未测 Mac |
| 第十五批验证 | Windows x64，新加 30 项离线测试，`npm test -- src/workbench` 170/170 通过，`npm test` 136 文件、2,122 项通过、3 项跳过。另枚举七项权限开关、模式、权限等级与工具组合 19,968 种，结果符合预期。`npm run build` 成功，仍有浏览器数据过旧和包体积警告。Playwright 31/31 通过，截图保留在 `output/workbench/r2-suite/`，已清理 24 个临时测试配置。本批未重做调试包。未用真实 Key 或调用收费网关，未测 Mac |
| 停在这里 | **S0 进行中**。原生工作台可选择本站密钥的范围为图库 GPT-Image-2 四条 Images 线路、Nano Banana 目录十条线路和视频 H3。Nano Banana 支持文生图、上传参考图，不接受遮罩。T3 及稳定线路支持内嵌图片和指定 Visionary 地址下载，其他域名仍未开放。换账户须重新选择，不能撤销站点已受理的任务。旧配置仍可能持有明文 Key。输入仍转交经典 Agent，未开放未核验模型、文件、命令或电脑操作 |
| 第十四批测试 | Windows x64，`npm test` 133 文件、2,092 项通过、3 项跳过。生产构建成功，工作台 Playwright 31/31 通过。另对照线路和尺寸表检查 360 种模型、尺寸、比例及输入组合。覆盖空旧密钥下生成及上传参考图编辑、换账户拦截、流式回传和图片入库、H3 账户切换后拒绝旧选择、重新选择后仅提交一次、跨进程参考图传输、同 ID 重复提交拦截、刷新预填回执、提交中断、响应 ID 不一致、重复 ID 拒绝和只读关联。模拟 IndexedDB 事务中止、重载后重试、断开后续查、重新授权后下载和密文清理。未模拟物理断电。使用模拟站点响应和测试密钥，无真实额度消耗。三家真实协议报告均缺。构建仍提示旧浏览器数据、包体积、实验性 SQLite 和打包工具弃用警告 |
| 第十四批界面 | `cd1a3d4`，Windows、Chromium 161、CSS 100% / 2 倍采样、Segoe UI / Noto Sans SC / Microsoft YaHei。浅色 0.628%、深色 0.635%、变更与模型菜单 0.767%，基准框误差均在 2 CSS px 内。截图及差异见本地 `output/workbench/banana-suite/`。离线场景通过不代表 U6 或真实任务通过 |
| 第十四批打包 | Windows x64 调试目录 `output/workbench/r1-banana/win-unpacked/`，app.asar 内 electron 与 dist 共 115 个文件逐一比对一致。直接运行打包 EXE，connection、legacy、recovery、runtime、image-account、video-account 和 video-recovery 场景 22/22 通过。已清理一份旧调试包、46 个测试配置目录和两处构建缓存，保留最新调试包和截图 |
| 备份 | 按每轮规则推送开发分支。交接文件自身的提交与远端同步状态以 Git 核对为准 |
| 续接规则 | 每个独立任务单独提交。阶段结束或每轮开发收尾时更新进度并推送到同一开发分支，核实远端。原目录有 4 份更早的未跟踪计划，与工作台无关，不纳入本次备份 |
| 上线状态 | 仅备份开发代码和资料，未合入 `main`、未部署服务器。Windows 免安装调试目录和 NSIS 测试包仅在本地，未构建或发布正式安装包、未切换下载站清单 |

## 下一次开始

[S0 技术预研有条件通过](workbench-s0.md#技术预研有条件通过)。推进 S1、S2，六项未签收证据保留至对应阶段，未获授权不得正式发布。

1. 在当前项目检查 `git status --short --branch --untracked-files=all`、`git log -3 --oneline`、`git diff --stat` 和 `git diff --cached --stat`。若上轮中途退出，先检查已改文件和对应测试，再决定接续位置。原始代码基线仅用于对照，不要将工作目录重置到该提交。
2. 第 118 批继续项目素材绑定与删除保护，先检查磁盘余量和 [S0 缺口](workbench-s0.md)。沿[运行时 R1、R3](superpowers/plans/2026-12-23-workbench-runtime.md)与[新版 UI U2–U4](superpowers/plans/2026-12-23-workbench-ui.md)继续，优先沿[创作 C2/C3](superpowers/plans/2026-12-23-workbench-media.md)补齐跨进程删除保护、绑定前复查及旧媒体批量回填。离线验证审批快照生成、提交前登记与中断后查单。先运行 `npm test -- src/lib/mediaRetention.test.ts src/workbench/ProjectAssets.test.tsx src/workbench/media src/workbench/runtime/journal.test.ts`，再用独立测试目录复测 `project-assets.spec.ts`、`retention.spec.ts`、`history.spec.ts`、`projects.spec.ts`、`runtime.spec.ts` 和 `text-chat.spec.ts`。禁止自动重发。保留旧配置依赖，物理断电和整套客户端降级仍待测。R2 需在有符号链接权限的环境复跑。安装、升级、网络隔离及 Mac 授权待验证，真实本机工具保持关闭。首轮真实联测已执行，后续从累计用量继续核算，禁止重置 10 元预算，核验真实账单、Gemini Bearer 认证、幂等键、请求查单、原任务 ID 与下载跳转。PowerShell 本地运行 `$env:AITTCO_WORKBENCH='1'; npx electron .`。Vite 的 desktop:dev 不提供运行和凭据桥。
3. [模型 M0/M1](superpowers/plans/2026-12-23-workbench-models.md)已修复 Messages 思考块，GPT 复测通过。本站 48 笔已对账，勿重复付费测试。下一步需隔离组的受限和撤销凭据、三条渠道最终上游路由及商业授权材料。Codex 仅验证转发前中断，上游中断另验。主进程 `providers/verified.cjs` 新增线路清单为空，不能根据模型名推定协议。未有条件时继续离线项目授权和[创作 C1](superpowers/plans/2026-12-23-workbench-media.md)四工作区重启与补播测试。保留之前的 Web、视频、图库和 Agent 行为。
4. 后续按[联调和发布计划](superpowers/plans/2026-12-23-workbench-delivery.md)分别验证界面、真实任务及三平台安装升级。用户已授权日常开发分支提交和推送。合并或推送到主分支、生产部署、创建或推送正式标签、正式发布与清单切换均需另行明确同意。

## 已确认的方向

- [浅色工作台](superpowers/specs/2026-12-23-workbench/aittco-light.png)、[深色工作台](superpowers/specs/2026-12-23-workbench/aittco-dark.png)、[模型菜单与代码变更](superpowers/specs/2026-12-23-workbench/aittco-models.png)同为最终界面基准。使用真实控件，保留图库、视频、经典 Agent、Web 和旧历史。
- 用户只填本站 Key，按权限获取 GPT、Claude、Gemini 等模型。目标覆盖对话、办公、编程、图视频和受控电脑操作。计划优先验证 Codex App Server 和通用多模型引擎，原生线路、计费、授权及 Windows 和 Mac 本机能力均要实测。

## 每次暂停或交付时

更新上面的日期、所在分支与提交、正在做的任务编号、改过的关键文件、已执行的命令及结果、未验证事项、阻碍、上线状态。把“下一次开始”改为当前第一项未完成动作及其验证命令。只有通过对应验收的事项才能在子计划和总计划中勾选。中途停下时写到具体文件或失败用例，便于从断点继续。不要抄入聊天全文或任何真实 Key。
