# 艾特智绘工作台第二阶段交付记录

2026-12-26 本地核对。开发分支 `codex/workbench-v1`，基线 `ddd4460`，客户端功能至 `b1040bd`，实机测试至 `3147f26`。本阶段按用户指定的六项操作核对[总计划](superpowers/plans/2026-12-23-workbench.md)的 P04。Windows x64 本机流程已通过，S3 的其他复合任务和线上验收单独跟踪。

## 本机试跑

本开发机的 `output/workbench/phase-two/` 中有 `启动工作台.cmd`、`加法示例` 和 `实机验收.html`。入口指定 `%LOCALAPPDATA%\AittcoWorkbench\PhaseTwo\UserData`，与第一阶段分开。双击入口后连接并保存本站账户。这个体验版不安装、不检查更新，不带预置账户。上述目录、截图、示例和日志仅保留在本机。

1. 在新任务点击「打开编程项目」，选择 `加法示例` 文件夹。也可以在「变更」中点「选择文件夹」。在「审阅变更」查看已暂存的 `README.md`、未暂存的 `src/sum.js` 和未跟踪的 `草稿.md`。示例是独立的小型 Git 仓库，没有远端。
2. 在「终端」保留 `node --test`，目标留空，点击「确认命令」。核对项目和副本范围，点「允许本次」。应看到加法断言失败、失败 1 项、退出码 1。
3. 点「查看编程项目」或「变更」，选择「浏览文件」，查找 `a - b`。打开 `src/sum.js`，点击「编辑文件」，只把第 2 行的 `a - b` 改成 `a + b`，保留第 1 行注释。点「审阅修改」，核对补丁后再允许写入。
4. 在「终端」重新运行同一条命令。应看到通过 1/1 项和退出码 0。回到「审阅变更」，分别检查「工作台修改」和「Git 差异」。
5. 点击「撤销此文件」，核对系统对话框。确认后原来的注释、暂存说明和草稿仍在，测试恢复为失败状态。若内容已被其他编辑器改过，工作台将保留文件并标记冲突。

上述手动操作无需选择模型。已验证打开项目、编辑、新建、测试、语法检查、运行与停止脚本、撤销期间没有新增模型请求或网关授权查询。首次保存本站账户需要联网验证。

### 让智能体修复

在同一目录、空草稿中点「终端」的「填入测试修复任务」。选择标有工具能力的模型，切换至「智能体」，选择「编程执行 · 逐次确认」。确认可将项目文字、相对路径、Git 差异和命令输出发给模型后再发送。每次写入和执行前各有一次确认。可拒绝当前操作，也可停止整个任务。

默认不发送目录。「只读分析」只提供读取、搜索和审阅。内置修复模板在未授权编程执行时阻止发送。换任务、模型或重启后按需重新选择目录并授权。已经进入对话历史的文字仍可能出现在后续上下文中。只选择可信且允许外发的项目，敏感内容过滤无法识别全部私人信息。

体验清单按本站授权匹配 `GPT-6.3 Astra`、`Claude Sonnet 5.6`、`Gemini 4 Neon`。这些是[体验配置](../electron/workbench/providers/preview.cjs)中的本站显示名。实际可用性取决于账户、网关和本机核心。发送和手动续做均可能计费，停止无法撤回已有请求。账单以本站为准。

## 六项开发结果

| 操作 | Windows 体验版行为 | 对应代码 |
| --- | --- | --- |
| 项目目录读取 | 系统选目录，主进程保留绝对路径。递归列举、字面搜索、命中行高亮和分页回读。目录身份或文件版本发生变化时提示重新读取 | [目录](../electron/workbench/projects.cjs)、[文件](../electron/workbench/tools/files.cjs)、[浏览器](../src/workbench/CodeBrowser.tsx) |
| 文件编辑 | 本机可编辑单页文件或新建文件，模型按最新文件版本和唯一原文提出替换。先看补丁，先存加密快照，事务写入再复核。保留 UTF-8 文件头和原有换行约定 | [文件事务](../electron/workbench/tools/WindowsFiles.cs)、[手动操作](../src/workbench/LocalCode.tsx)、[审批](../src/workbench/CodeApproval.tsx) |
| 终端执行 | Windows AppContainer 与作业对象运行临时项目副本。实时展示标准输出与错误、耗时、退出码、停止和截断。可复制经处理的日志 | [命令](../electron/workbench/tools/terminal.cjs)、[进程](../electron/workbench/tools/WindowsTerminal.cs) |
| 测试修复 | 三种协议按轮注册工具。模型可以列计划、读取失败输出、申请修复、复测及查看真实差异。跳过文件、未发现测试、测试统计不明或输出截断均会提示 | [编程会话](../electron/workbench/codeSession.cjs)、[调度](../electron/workbench/taskAgent.cjs)、[本机操作](../electron/workbench/localCode.cjs) |
| Git 差异审阅 | 以独立 Git 元数据和索引副本只读审阅。分别列出暂存、未暂存、未跟踪和工作台自身修改，显示文本增删行与补丁。换行规则推断时同时提供原始统计 | [Git](../electron/workbench/tools/git.cjs)、[审阅及终端界面](../src/workbench/CodeWorkspace.tsx) |
| 安全撤销 | 按账户、工作区、任务和物理目录隔离。连续执行只合并同轮且版本相连的修改。系统确认后逐项复核，跳过冲突，未确认结果不自动重放。新建文件只有仍匹配时才可撤销删除 | [加密记录](../electron/workbench/checkpoints.cjs)、[分区](../electron/workbench/workspaceStorage.cjs)、[系统确认](../electron/main.cjs) |

### 范围和限制

- 浏览每页最多 60 项，一次递归最多扫描 5,000 项、列出 2,000 项。关键字最多 80 个 UTF-16 代码单元，每次最多 20 个命中。过滤点开头的路径、链接、依赖目录和部分敏感内容。文本限 UTF-8，每文件最多 512 KiB，每页最多 8,000 个代码单元。手动编辑限一页且换行一致。模型单次查找和替换各最多 16,000 个代码单元。新文件需位于已有目录内。
- 写入和终端仅对具备系统 .NET Framework 编译器的 Windows x64 环境开放。写入另需本机 NTFS 文件事务可用。拒绝审批、权限失效或版本不符会停止该操作。每次审批限 60 秒，确认撤销也有时限。磁盘异常或进程中断后若显示「结果未确认」，先核对原文件和记录。
- 支持 `node --test`、`node --test 相对路径`、`node --check 相对路径` 和 `node 相对脚本路径`。测试固定 `--test-isolation=none`，文件共享进程。命令在副本中执行，最多 1,000 个文件、16 MiB，排除 `node_modules`，不会把副本写回项目。运行限 15 秒、64 KiB 输出、16 个进程、768 MiB 作业内存。未提供通用 Shell、依赖安装或常驻服务。依赖第三方库的项目可能无法测试。
- 授权目录后单次智能体执行最多 17 次模型请求、16 轮工具、32 次调用，按已报告用量限制为 65,536 token，智能体时限 5 分钟。恢复或换模型接续会发起新的执行。项目工具有 `list_project`、`search_project`、`read_file`、`git_diff`、`edit_file`、`run_command`，后两项受授权和平台限制。
- Git 审阅面向带标准 `.git` 目录的 SHA-1 仓库根目录和指定系统 Git，仅展示受支持的文本变更。最多 100 项、约 512 Ki 个补丁字符，部分属性和过滤器可能导致结果与用户本机 Git 设置不同。暂存、提交、分支切换和推送均未提供给工作台。无 Git 项目仍可用本机撤销。
- 审阅最近 128 条未折叠记录，最多展示 16 条命令。大补丁按需加载，单批最多撤销 32 项。每个任务与目录分区的编程记录限 64 MiB，超过 85% 提示，余量不足时阻止新写入或命令。请保留项目自身的备份。

## 本机验证

实际运行 Electron、Codex App Server、SQLite、Git、Windows 文件事务、AppContainer 及 Node 子进程。脚本提供本站授权、模型响应、用量以及系统目录选择框和撤销确认框的回答。模型提案由脚本安排，验证范围是协议、工具执行和交互。尚未据此验证线上模型独立定位新问题的成功率。

| 场景 | 已核对结果 |
| --- | --- |
| Codex 测试修复 | 实际启动固定核心，搜索定位长文件第 776 行，计划 4/4。修复前后两次命令退出码依次为 1、0。重启后取消一次再确认撤销，原文件、原有草稿和索引字节一致 |
| Claude 与 Gemini | 只读限制、拒绝、审批中停止、实时取消脚本、窄窗、新建与复测。未刷新即批量撤销时，保留外部追加的文件，只撤销仍匹配的新建文件。新任务看不到原任务的执行记录 |
| 本机手动 | 从新任务直接打开项目。未选模型，拒绝仍保留草稿，修复后复测 1/1，通过语法检查。新建脚本、停止、分别撤销，跳过文件且发现 0 项测试时明确警示 |
| 无 Git 目录 | 确认框打开期间由外部进程保存，旧提案确认后被拒绝，草稿保留。重新读取、编辑、撤销后，文件与外部保存后的版本逐字节相同，保留 UTF-8 BOM、中文和 CRLF，未创建 Git 仓库 |
| 本机示例 | 用工作台模块再次读取随入口提供的项目。列出 6 个条目、5 个文件，匹配第 2 行及三种 Git 状态。只在内存副本应用提案，实际运行结果从 1 到 0，原文和索引保持不变 |

### 验证记录

日志位于本机 `output/workbench/phase-two/`。可在 Windows x64 项目根目录依次复验。源码 Electron 回归直接读取 `dist`，运行期间保持这份构建不变。

| 检查 | 结果 | 日志 |
| --- | --- | --- |
| `npm test -- --maxWorkers=3` | 190 个文件、2,699 项通过。3 项仅 Linux 的发布测试跳过 | `all-verified.log` |
| `npm run build` | TypeScript 与 Vite 构建成功，保留既有浏览器数据和分块大小提示 | `build-verified.log` |
| `node --test scripts/workbench/*.test.mjs scripts/workbench/checkpoint.integration.mjs` | 26 项通过 | `scripts-final.log` |
| `node --test scripts/workbench/codex-host.integration.mjs` | 原生 Codex App Server 进程 15 项通过 | `host-final.log` |
| `node --test scripts/workbench/windows-isolation.integration.mjs scripts/workbench/windows-snapshot.integration.mjs scripts/workbench/windows-review.integration.mjs` | 84 项通过。系统拒绝创建文件、目录符号链接，相关 2 项跳过。联接点与硬链接覆盖通过 | `windows.log` |
| `node --test scripts/workbench/phase-two.integration.mjs` | 源码及独立体验包各 4 个场景连续通过 | `all-four-source.log`、`all-four-packed.log` |
| `node --test scripts/workbench/phase-one.integration.mjs` | 源码及独立体验包各 2 个场景通过，覆盖强制退出、重启及中断不重发 | `verified-source-one.log`、`packed-one.log` |
| `npx playwright test --config e2e/workbench/playwright.config.ts --workers=1` | 完整回归 67 项通过，耗时 14.2 分钟 | `regression-verified.log` |
| 加法示例及验收页 | 25 张打包版截图，Chromium 离线在 1440、390、320 像素宽度核对原图、目录、翻页和说明 | `sample-integrated.log`、`report-check.log` |

并行测试中发现 Windows 上 Vite 监听目录会阻碍临时 Git 项目改名。相同创建、提交、改名步骤在仓库根目录下 12 次均收到 `EPERM`，在 `output/workbench` 下 12 次均成功。`6d56610` 将五组测试夹具放入已有排除目录，未放宽产品权限、改名或索引断言。原失败、对照和复验分别见 `all-entry.log`、`rename-check.log`、`rename-green.log` 和 `all-verified.log`。

桌面回归首轮 `regression.log` 为 66 通过、1 失败。`runtime.spec.ts` 在本地 03:23:04 刷新遇到 `ERR_UNEXPECTED`，当时另一进程正重建 `dist`，入口文件在 03:23:07 写回。保留原断言，在固定构建上连续执行该场景 3 次均通过，见 `reload-repro.log`。之后完整回归 67 项全部通过。

### 包与入口

本地体验目录使用 `--win --x64 --dir --publish never` 生成。`check-pack-entry.log` 核对同一次构建的 153 份应用文件、预览标志、`0.180.0-alpha.5.1` 核心、许可声明和依赖。`PhaseTwo\win-unpacked\resources\app.asar` 的 SHA-256 为 `97c71f417fd160b3969719c533d6b9c2e80459e8506f1abe6802fa9259224b88`。

打包前在工作区验证新入口，随后提交为 `b1040bd`，所以体验包的构建信息显示上一个提交 `5b64d60`。后续 `npm run build` 生成新的时间戳和资源名，不能用新的 `dist` 直接校验上一份归档。`build-compare.log` 记录对照结果，142 份逐字节一致，9 个脚本和两个入口或清单文件在对应构建时间、提交号及资源名后内容一致。体验包已从新入口实际跑完手动流程。

要在其他开发机复验，在 PowerShell 的项目根目录执行下列命令。它会重建 `dist`，并把体验包放进新目录。脚本使用独立测试资料，不传入日常工作资料目录。

```powershell
$originalOutput = $env:AITTCO_PREVIEW_OUTPUT
$originalExe = $env:WORKBENCH_PACKED_EXE
$env:AITTCO_PREVIEW_OUTPUT = Join-Path $env:LOCALAPPDATA "AittcoWorkbench\Verify-$([guid]::NewGuid())"
try {
  npm.cmd run workbench:pack
  if ($LASTEXITCODE) { throw '构建失败' }
  $payload = Join-Path $env:AITTCO_PREVIEW_OUTPUT 'win-unpacked'
  node scripts/workbench/check-packed.mjs "$payload\resources\app.asar" win32-x64 preview
  if ($LASTEXITCODE) { throw '包内容与本次构建不一致' }
  $env:WORKBENCH_PACKED_EXE = Join-Path $payload '艾特智绘工作台体验版.exe'
  node --test scripts/workbench/phase-two.integration.mjs
  if ($LASTEXITCODE) { throw '编程演练未通过' }
  node --test scripts/workbench/phase-one.integration.mjs
  if ($LASTEXITCODE) { throw '智能体回归未通过' }
} finally {
  $env:WORKBENCH_PACKED_EXE = $originalExe
  $env:AITTCO_PREVIEW_OUTPUT = $originalOutput
}
```

### 开发提交索引

| 范围 | 提交 |
| --- | --- |
| 受限目录、文件读写和分页 | `f5d1781`、`cc6118b`、`0c594a1`、`d935f4d` |
| Git 及换行、删除和文件头 | `6cdbfba`、`5d92720`、`63ba742` |
| 历史、限额和冲突保护 | `c874416`、`118236a`、`3d8abe2`、`68aaefd` |
| 进程、覆盖提示、输出和失败统计 | `47ef638`、`b521917`、`4e16bf7`、`5b64d60` |
| 协议、IPC、窗口及修复模板 | `ea2f844`、`695e6bd`、`5ac38d7`、`a39821a`、`97f43b2`、`9d10db9` |
| 本机操作、入口和测试 | `d5029a8`、`0cf48d9`、`e276c62`、`b1040bd`、`6d56610`、`3147f26` |

## 待验与发布

1. `node scripts/workbench/check-probes.mjs` 仍未通过。Responses、Messages、Gemini 每份都缺 `denied`、`revoked`、`native`、`usageRights`。下一步按[模型子计划](superpowers/plans/2026-12-23-workbench-models.md)核实受限和撤销账户、原生上游路由、商业使用权、实际中断与账单。三家新增正式清单保持为空。本次没有付费调用。
2. Windows 已测相邻目录拒绝、进程树回收及 IPv4 回环。在独立隔离专项中回环观察为超时，完整网络隔离仍待验证。macOS 受限写入和终端、不同系统版本、干净安装、真实升级和回滚均未签收。P05、P06 及 S3 其余条件仍在[总计划](superpowers/plans/2026-12-23-workbench.md)中保留。
3. 本次只交付桌面开发分支和本机体验目录，网页与模型目录服务无需部署。`package.json`、锁文件和下载站清单均核对为 `0.4.6-banana.28`。未变更版本、合并主分支、打标签、构建二期 NSIS 或 DMG、正式发布或切换清单。发行前按[版本更新说明](../版本更新说明.md)再次核对版本、批准正式能力和入口、提交版本文件并单独取得发布授权。
