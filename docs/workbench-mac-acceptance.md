# 工作台 macOS 实机验收单

第 73 批准备。Apple 芯片和 Intel 真机分别保留一份记录。当前两项均未实测。关联 [S0 验收记录](workbench-s0.md) 和 [Q2 验收表](superpowers/plans/2026-12-23-workbench-delivery.md)。

## 1. 确认环境与测试包

在独立测试用户下使用空白钥匙串和合成项目，退出其他同名程序。使用同一提交的原生架构测试包。不要覆盖日常安装、调整全局安全策略或使用个人凭据。先在仓库根目录记录环境。

```sh
git rev-parse HEAD
git status --short
sw_vers
uname -m
node -p 'process.arch'
```

使用本机构建时先准备锁文件依赖。以下命令在本机生成测试 DMG，不发布。Apple 芯片应显示 `arm64` 和 `arm64`，Intel 应显示 `x86_64` 和 `x64`。转译环境不得计作 Intel 真机。

```sh
case "$(uname -m):$(node -p 'process.arch')" in
  arm64:arm64) npm run desktop:dist:mac:arm64 ;;
  x86_64:x64) npm run desktop:dist:mac:x64 ;;
  *) echo '请核对机器和 Node 架构' >&2; exit 1 ;;
esac
```

记录实际 DMG 的 `shasum -a 256` 结果。挂载 DMG，将应用复制到测试用户的空白应用目录后卸载镜像。若系统拦截，记录签名类型和提示，停止该安装项。以下用测试用户 `~/Applications` 举例。比对 ASAR 时必须保留该包对应构建的 `dist` 和 `electron`。

```sh
APP="$HOME/Applications/艾特智绘.app"
EXE="$APP/Contents/MacOS/艾特智绘"
test -x "$EXE" || exit 1
file "$EXE"
codesign --verify --deep --strict --verbose=2 "$APP" || exit 1
node scripts/workbench/check-packed.mjs "$APP/Contents/Resources/app.asar" || exit 1
WORKBENCH_PACKED_EXE="$EXE" npx playwright test -c e2e/workbench/playwright.config.ts \
  desktop.spec.ts runtime.spec.ts --output "output/workbench/mac-$(uname -m)-$(date +%Y%m%d%H%M%S)"
```

## 2. 手工验收

| 场景 | 操作和判定 |
| --- | --- |
| 桌面与旧入口 | 观察正常启动和工作台开关两组结果。三态切换、四面板、草稿、经典入口返回均可用。记录 Retina 比例和窗口大小 |
| 中断恢复 | 运行固定离线示例，暂停后刷新，再退出重开。只新增一次中断，无自动继续。再用测试进程异常退出单独验证，不把正常退出计作崩溃测试 |
| 系统凭据 | 仅用模拟站点与测试账户，分别拒绝和允许钥匙串提示。拒绝后不得退回明文。更换同版本测试签名后验证再次授权，取消后旧授权失效 |
| 文件与网络 | 在专用隔离实验程序可用后，用临时项目及相邻测试目录检查读写边界和链接替换。核对父子进程停止、受控网络拒绝和正常对照。超时本身不足以证明拒绝。没有程序或证据时保持工具关闭 |
| 原生窗口 | 在受控操作功能可用后，首次拒绝辅助功能和录屏仍可使用对话。仅授权空白文本编辑窗口，输入测试句，保存并回读。切走后停止，其他窗口无输入。撤权、重启和升级后复测。不得采集私人窗口 |
| 手动升级 | 在独立测试目录替换为下一测试版，核对项目、历史、授权和版本。两种芯片各测一次，不操作正式更新清单 |

## 3. 记录结果

每项填写提交、DMG 哈希、系统版本、原生架构、操作、预期、实测、脱敏证据位置、复核人及结论。未实现、无权限或无设备统一标为未验证。分别对应 `macArm` 和 `macIntel`，同一包的自动化测试通过不能代替手工权限验收。
