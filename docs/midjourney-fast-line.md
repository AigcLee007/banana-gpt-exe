# Midjourney 官转特价线路

在既有 Midjourney 分组中新增第二条线路，原全系列线路保留。Gallery 和 Agent 的线路记忆、任务历史、重新生成均保存实际模型 ID。

| 项目 | 官转特价线路 |
| --- | --- |
| 实际 model | `Midjourney-v8.2-Fast` |
| familyId | `midjourney-v82` |
| 价格 | 2 💎/图，8 💎/组（用户确认） |
| 版本 | 固定 Midjourney 8.2 |
| 参考图 | 最多 5 张，公网 HTTP(S) URL 或 PNG/JPEG/WebP/GIF Base64 data URL |
| 输出 | 每次一组，通常四张，展示全部实际返回图片 |

通过用户当前 New API Profile、本站令牌和已有代理访问；客户端不访问插件内部的上游域名，也不需要上游密钥。

## 请求与恢复

创建：`POST https://vip.aittco.com/mouxihub-midjourney-v82/generations`

```json
{
  "model": "Midjourney-v8.2-Fast",
  "prompt": "白色桌面上的陶瓷杯，柔和棚拍光线",
  "size": "16:9",
  "n": 1
}
```

图生图使用同一 JSON 接口，增加 `images` 数组即可。本线路将 data URL 直接发送到本站，不先上传临时图床。size 是整数宽高比，每个整数为 1–9999；界面沿用现有比例选项。禁止遮罩；不发送 version、niji_version、quality、hd 或 GPT 专用字段。插件会固定使用 8.2。

本插件只提供 Imagine 基础绘图任务，不包含 Midjourney 原生放大、变体或 Niji 操作。客户端显示确认后的 2 💎/图，8 💎/组，实际扣费仍由中转站 New API 配置和结算。

创建成功持久化本站 task_id，约每 5 秒通过 `GET /mouxihub-midjourney-v82/tasks/{task_id}` 查询。原全系列线路仍使用 `/midjourney-v82/...`。恢复按历史保存的实际模型选择路径，只查询原任务，不自动重发或换线。上述路径均处于站点根目录，不能添加 `/v1`。

SUCCESS 后读取完整 `result.data`；价格按提交次数计费，不将通常四张写成严格四张，也不把每组价格冒充每张价格。下载沿用不带本站令牌的图片代理及本站任务 artifacts；认证只发给配置的本站源。

## 后台和旧客户端兼容

- 新默认目录为 7 分组、25 线路。已有 24 线路目录、草稿、已发布版本和历史自动补入新线路，原名称、顺序、显隐和管理员信息保留。
- 为避免升级时意外公开新线路，旧目录迁移补入的官转特价线路默认隐藏。部署后在后台勾选需要的 Gallery / Agent 范围，保存、预览、发布。
- 新客户端请求 `/image-model-catalog.json?catalogVersion=2` 读取全部 25 条线路。旧客户端请求原 URL，收到仍可识别的 24 条兼容目录；两者读取同一次发布的设置。
- 每种模式仍须保留至少一条原有可见线路，让旧客户端始终能读取有效目录。后台会阻止仅剩新线路的配置。
- 新线路包含新请求协议，需要发布支持它的新客户端一次。既有 `.25` 客户端不会凭远程目录自行获得本线路的请求适配能力。
- 本次同时修改网页代理、Electron 前后端代理及开发代理；以后部署必须包含这些更新，尤其需要保留公开目录的查询参数。

## 验证范围

自动化覆盖模型分组／价格／线路记忆、固定版本和请求白名单、参考图边界、一次任务多图、失败与查询重试、任务恢复、Agent 重新生成与备份恢复、Web／开发／桌面根路径限制、旧后台目录迁移及其他模型回归。

真实 New API 文生图、参考图生成、实际扣费和已安装桌面程序尚待实测。本次本地验证未使用临时聊天密钥、未触发付费生成，也未部署或发布安装包。

主要改动：`midjourneyVersions.ts`、`midjourneyModels.ts`、`midjourneyImageApi.ts`、`bananaModels.ts`、`paramCompatibility.ts`；`InputBar`、`ImageModelPicker`；`store.ts`、类型和 `localWorkspaceData.ts`；`desktopApiFetch.ts`、Electron / Vite / Nginx 代理；默认目录、共享校验和管理服务；相应协议、历史、备份、目录迁移与代理测试。

本地结果：111 个测试文件通过、1823 项通过、3 项跳过；构建及差异检查通过。构建后实际浏览器检查了两条线路、固定版本、价格、两种模式的刷新记忆和移动视口，均通过。Nginx 容器运行时及桌面安装后的调用仍待后续验证。
