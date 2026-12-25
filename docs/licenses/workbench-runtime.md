# 工作台随包的 Codex 核心

本项目按平台使用固定版本 `0.180.0-alpha.5.1` 的 OpenAI Codex CLI。来源为 npm 官方仓库中的 `@openai/codex` 平台归档，原始代码见 [OpenAI Codex](https://github.com/openai/codex)。随包提供未修改的可执行文件及[来源和 Apache 2.0 许可全文](../../build/codex-notice.txt)。工作台不分发 Claude Code、Gemini CLI 或用户个人的 Codex 配置。

| 平台 | 文件 | SHA-256 |
| --- | --- | --- |
| Windows x64 | `codex.exe` | `0b53216fc02efdb798c4fb386ed67521fac391196b29a6e8d2eaef70151de486` |
| macOS Apple 芯片 | `codex` | `6101acfa1c3c67baa1e6134fd4012f9aae121691855aaf9261ed6625e878cbf0` |
| macOS Intel | `codex` | `38806b6ba08a2018fa6dd50c715b2db0c9d5a921db9b310269cb2eec0943734f` |

`npm run workbench:prepare -- <平台>` 只使用[固定清单](../../electron/workbench/coreBinary.cjs)中的 `win32-x64`、`darwin-arm64` 或 `darwin-x64`。先验证归档的 SHA-512，再单独提取和校验可执行文件。打包后文件在 `resources/workbench-core` 或 `Contents/Resources/workbench-core` 下，与 `NOTICE.txt` 同目录。签名阶段须保留第三方原件。工作台每次启动核心前会再次检查文件和 SHA-256，不能使用全局安装替换。

升级时复核上游版本、许可和随包声明，同步更新固定清单、哈希与三平台测试。模型服务的渠道、上游商用权限与费用需要单独核实，详见[模型验收计划](../superpowers/plans/2026-12-23-workbench-models.md)。
