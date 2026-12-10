# Nano Banana 3 双线路设计

## 目标

在图库和 Agent 图像生成入口加入 Nano Banana 3 官转与稳定线路。两条线路使用 Gemini 原生 `generateContent`，覆盖接口文档中已声明支持的图片生成功能。

## 线路

| 显示名称 | 模型 ID | 插件路径 |
| --- | --- | --- |
| Nano Banana 3（官转线路） | `gemini-nano-banana-3-offical` | `/nano-banana` |
| Nano Banana 3（稳定线路） | `gemini-nano-banana-3` | `/routek-banana3` |

模型 ID 和 `offical` 拼写按中转站配置原样保留。最终请求路径使用配置中的 API Base URL、插件路径以及 `/v1beta/models/{model}:generateContent`。请求使用项目 API Key 对应的 `Authorization: Bearer` 头。

## 能力与交互

两条线路归属 `nano-banana-3` family，在图库和 Agent 的线路选择器中展示。两个入口均提供 Gemini 原生画幅、1K/2K/4K/8K 分辨率、Thinking（关闭/LOW/MEDIUM/HIGH）、Google Search、透明背景与位图分层选项。功能选项存入任务参数，以便任务重试和历史记录保留原始设置。

参考图作为 Gemini `inlineData` parts 发送。客户端拆分 Data URL 的 MIME 类型和 Base64 数据。透明背景使用插件支持的 `transparentBackground` 与 `background: "transparent"` 字段。位图分层使用 `layer_decomposition` 与 `layer_decomposition_options`。

响应解析遍历所有候选和内容 parts，接收 `inlineData` / `inline_data` 及可访问的 `fileData` / `file_data` 图片结果，不丢弃同一响应中的其他图片。

## 路由与目录

扩展现有线路目录，让 Gemini 原生线路可声明受校验的插件前缀。保留无前缀既有模型的请求路径，并兼容缺少新 family 的旧目录缓存或远端目录响应。新 family 的本地目录定义与线上可更新目录保持同一模型 ID、线路标签和插件路径。

更新独立的模型可见性目录白名单及其管理服务默认配置，使图库与 Agent 能按各自范围显示这两条线路。读取旧的已发布目录或管理员状态时，自动补入 Nano Banana 3 默认 family 和线路标签，并保留现有所有分组与线路的自定义名称和显隐配置。新 family 默认在图库和 Agent 中可见，管理员可继续调整。

现有 Gemini 原生请求构建器负责请求体、认证、超时、API 代理和结果规范化。为 Nano Banana 3 增加可选原生参数，并确保默认参数不会改变已有 Gemini 模型请求。

## 限制

参考图生成属于 Gemini 多模态 `generateContent`，遮罩式 OpenAI Image Edit 不支持。`SVG_LAYERING` 不加入 UI 或能力声明，RouteK 文档记录其 HTTP 400 行为。普通透明位图和多图层仍可使用。

## 验证

- 目录解析覆盖新 family、两条插件前缀及旧目录兼容。
- API 测试覆盖两条完整 endpoint、Bearer 鉴权、所有高级请求参数和参考图 `inlineData`。
- 响应测试覆盖多候选、多图、两种 inline 字段命名及文件 URI 字段。
- UI 测试覆盖图库与 Agent 的模型线路和功能选项。
- 参数测试覆盖任务保存、重试以及不影响其他 Gemini 模型的默认值。
- 执行 `npm test`、`npm run build` 和 `git diff --check`。
