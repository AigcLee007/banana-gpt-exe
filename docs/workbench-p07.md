# P07 Windows 电脑操作与 P06 计费保障

2026-12-26，开发分支 `codex/workbench-v1`。P07 的 Windows 首版和 P06 的单机服务验证完成。跨平台验收和线上计费接入仍未完成。

## 体验与撤权

1. 正常退出原工作台。运行本机 `output/workbench/p07/启动工作台.cmd`，复用 PhaseTwo 资料目录。旧入口保留。打开任务，准备一个普通权限、空白、可见的 Windows 记事本。
2. 进入「电脑操作」。可直接输入一行文字。若在对话框选择了文字模型，可填写操作要求并确认一次计费调用。仅发送要求和固定格式说明。模型只能提议文字和是否单击。生成后可编辑或放弃。
3. 点「打开授权窗口」，把置顶面板移到编辑区外。按进程号、位置和尺寸选择窗口，分别确认本机观察回读、输入及可选单击。点「授权本次」，再手动点击目标编辑区并静止一秒。未选中时先刷新窗口。面板可直接关闭。
4. 输入中移动鼠标、按键、切换前台或改变窗口位置会暂停。核对原窗口和光标，重新授权才可继续。按「停止并接管」终止，已输入的文字保留在记事本。关闭对话框或切换任务会取消，恢复工作台不会自动重放。
5. 全文回读一致后，可通过原项目审批流程申请新建 `工作台回读.txt`。仅在已绑定可写目录时可用，拒绝覆盖。它是核对过的副本。记事本自身的保存由用户处理。

## 原生边界和回归

`905f15f` 仅启用 Windows x64。由本机 .NET Framework 编译短生命周期辅助进程。拒绝提权目标，仅识别系统记事本和受支持的 Microsoft.WindowsNotepad。授权后用 UI Automation 检查控件角色和密码属性，通过窗口消息对指定编辑控件单击和输入，逐字检查内容、插入点、前台焦点、窗口进程及创建时间、DPI、几何位置和最后输入时间。遮挡用九点采样，无法保证识别所有局部覆盖。没有全局按键、任意坐标、剪贴板、截图或上传桌面。敏感文本用规则过滤，不能识别所有隐私信息。请只用无敏感信息的空白测试文档。

单行至多 240 个 BMP 字符，单次授权 25 秒，最多六次，整个辅助进程限时 150 秒。只向页面报告状态和字符数。未实现持久脱敏审计。尚需签名辅助程序、干净安装、不同缩放和多屏遮挡、完整人工授权至文件落盘回读，以及 macOS 双架构 TextEdit 验证。

在没有其他记事本进程的 Windows 测试桌面运行以下命令。会打开唯一临时文件和接管测试窗，验证结束时撤销测试句并关闭。异常时请检查测试文档。

```powershell
New-Item -ItemType Directory -Force output/workbench | Out-Null
$fw="$env:windir\Microsoft.NET\Framework64\v4.0.30319"
& "$fw\csc.exe" /nologo /utf8output /target:exe /main:Probe /debug /platform:x64 /codepage:65001 /reference:"$fw\WPF\UIAutomationClient.dll" /reference:"$fw\WPF\UIAutomationTypes.dll" /reference:"$fw\WPF\WindowsBase.dll" /out:output\workbench\Probe.exe electron\workbench\tools\WindowAgent.cs scripts\workbench\WindowProbe.cs
if($LASTEXITCODE -eq 0){& .\output\workbench\Probe.exe}
```

- 真机探针在独立记事本中完成单击、输入「艾特 P07」、回读，并验证错误前缀、过期观察、暂停、切至另一输入框和停止均拒绝下一字符。切换后两个窗口都未新增字符。首次固定等待未发现窗口，改为等目标就绪后通过。探针直接调用原生操作层，未自动勾选用户授权。
- `npm test -- --maxWorkers=3` 首轮接口清单未更新，补齐接口及隔离断言后 195 个文件、2766 项通过、3 项跳过。`npm run workbench:pack` 含 `npm run build` 通过，保留浏览器数据和包体积警告。体验包 159 份文件与核心通过，启动器检查返回 0。
- 指定 `WORKBENCH_PACKED_EXE` 后运行 `npx playwright test --config e2e/workbench/playwright.config.ts desktop-control.spec.ts payment-recovery.spec.ts`，两项通过。模型与网关离线模拟，真实启动本机授权面板并在授权前暂停和停止。本轮没有新增付费请求。

## P06 服务接入边界

`041efe6` 给工作台 GPT 图片和 H3 创建请求附加稳定的 `X-Workbench-Request-Id`。单机服务默认接收带标识的三个 POST 路径 `/v1/images/generations`、`/v1/images/edits`、`/v1/videos`。查询及下载保留原线路。SQLite 在转发前原子预占额度，按完整授权请求头摘要与请求号摘要去重。相同请求已知视频号时返回原号，其他重复、请求体或 multipart 边界变化返回 409。上游失败或结果不明保留预占，不自动补发。额度按 UTC 日及单个凭据统计，按每次请求预设整数单位。不同凭据、不同请求号、多主机独立数据库和其他模型线路不共享保护。

生产网关源码在本仓库之外。没有改线上路由。以下只用于具备 Node 24 的隔离验证机，在仓库根目录运行。参数由验证环境注入，数据库使用受限本地持久目录，禁止临时库、网络盘或多个副本各自建库。上游必须指向可信的独立 HTTPS 源站，避免回环。预占值应覆盖获准参数的最高收费，计量单位须与回执一致。

```sh
set -eu
umask 077
node --test server/workbenchBilling.test.mjs
: "${BILLING_DB:?}" "${BILLING_UPSTREAM:?}" "${BILLING_DAILY_LIMIT:?}" "${BILLING_IMAGE_HOLD:?}" "${BILLING_VIDEO_HOLD:?}"
node server/workbenchBilling.mjs
```

另一终端执行 `curl -fsS http://127.0.0.1:5191/ready` 检查存活。该进程仅监听回环地址，只验证请求头格式。上线前须由可信入口完成身份校验、限流、模型和数量约束、预算与价格核验，确保所有受保请求均通过同一账本。还需联调真实计费回调、凭据轮换与多节点一致性。不得直接对公网开放。

`ba30f49` 提供可信管理员本机对账。由独立账单核实后，通过标准输入传入单个 JSON 对象，字段为 `principal` 和 `request`（库内两个 64 位十六进制摘要）、`receipt`（唯一可信回执号）和 `actual`（非负整数实扣单位，仅确认未扣时为零）。命令为 `node server/settleWorkbench.mjs < "$VERIFIED_RECEIPT_FILE"`，沿用同一绝对路径 `BILLING_DB`。该工具不自行验签，禁止接收客户端自报账单。首次结算输出 settled，相同回执重放输出 unchanged，冲突拒绝。三项服务测试通过，覆盖本机双实例、响应丢失、重启、预算及幂等对账。回滚验证服务时先停新建入口，保留账本及 WAL、核清未决单，再停进程并还原原路由。不得清库重试。

`012ac7c` 支持可选文字线路。隔离机启动前额外导出正整数 `BILLING_TEXT_HOLD`，通过同一验证服务转发带请求号的 `/v1/responses`，JSON 上限 1 MiB。按凭据和请求号预占，记录请求体指纹，重复或冲突返回 409，透传流。用 `ledger.audit()` 核对预占、实际金额、阶段及上游标识。文字结算在上述四字段之外还必须提供 `upstream`，即可信账单对应的 `x-oneapi-request-id` 或 `x-request-id` 的 SHA256 十六进制摘要，缺失或不匹配则不结算。四项服务测试通过。新调用可能生成新请求号，保护不跨号。未接入生产网关或真实回执。

## 发布状态

本轮只推开发分支。网页和生产服务无需随本次体验版部署。下载站与本地包版本均为 `0.4.6-banana.28`，未递增。没有合并 main、推标签、制作正式安装包、发布或切换下载清单。完成验收并另获授权后，按[版本更新说明](../版本更新说明.md)重新核对版本、提交新版本并运行 Desktop Build。
