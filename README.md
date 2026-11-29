<div align="center">

# 🎨 GPT Image Playground

[![GitHub Repo stars](https://img.shields.io/github/stars/CookSleep/gpt_image_playground?style=flat-square&color=eab308)](https://github.com/CookSleep/gpt_image_playground/stargazers)
[![GitHub forks](https://img.shields.io/github/forks/CookSleep/gpt_image_playground?style=flat-square&color=3b82f6)](https://github.com/CookSleep/gpt_image_playground/network/members)
[![License](https://img.shields.io/badge/license-MIT-10b981?style=flat-square)](https://github.com/CookSleep/gpt_image_playground/blob/main/LICENSE)
[![React](https://img.shields.io/badge/React-19-20232A?style=flat-square&logo=react&logoColor=61DAFB)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)

**基于 OpenAI gpt-image-2 API 的图片生成与编辑工具**

提供简洁精美的 Web UI，支持 OpenAI / OpenAI 兼容接口、fal.ai 与可导入的自定义 HTTP 服务商。<br>
支持文本生图、参考图与遮罩编辑，数据纯本地化存储，带来流畅的历史记录与参数管理体验。

<br>

[![Vercel 在线体验](https://img.shields.io/badge/Vercel-%E5%9C%A8%E7%BA%BF%E4%BD%93%E9%AA%8C-black?style=for-the-badge&logo=vercel&logoColor=white)](https://gpt-image-playground.cooksleep.dev)
&nbsp;&nbsp;&nbsp;
[![GitHub Pages 在线体验](https://img.shields.io/badge/GitHub%20Pages-%E5%9C%A8%E7%BA%BF%E4%BD%93%E9%AA%8C-222222?style=for-the-badge&logo=github&logoColor=white)](https://cooksleep.github.io/gpt_image_playground)

</div>

<br>

> 💡 **提示**：若需调用非 HTTPS 的内网或本地 HTTP API，请使用 GitHub Pages 版本或自行部署，Vercel 部署的体验版绑定的 `.dev` 域名因安全策略通常要求接口必须为 HTTPS。

生图模型管理后台（方案 C）已支持当前 7 个分组、25 条线路的改名、排序、画廊／Agent 显隐、草稿预览、发布与回滚。首次初始化、本地入口与独立管理服务配置见 [操作说明](docs/model-catalog-admin.md)。Midjourney 新增固定 8.2、8 💎/组的[官转特价线路](docs/midjourney-fast-line.md)，保留全系列线路。

---

## 📸 界面预览

<details>
<summary><b>点击展开截图展示</b></summary>
<br>

<div align="center">
  <b>桌面端主界面</b><br>
  <img src="docs/images/example_pc_1.jpg" alt="桌面端主界面" />
</div>

<br>

<div align="center">
  <b>任务详情与实际参数</b><br>
  <img src="docs/images/example_pc_2.jpg" alt="任务详情与实际参数" />
</div>

<br>

<div align="center">
  <b>桌面端批量选择</b><br>
  <img src="docs/images/example_pc_3.jpg" alt="桌面端批量选择" />
</div>

<br>

<div align="center">
  <b>桌面端 Agent 模式</b><br>
  <img src="docs/images/example_pc_4.jpg" alt="桌面端 Agent 模式" />
</div>

<br>

<div align="center">
  <b>移动端主界面</b><br>
  <img src="docs/images/example_mb_1.jpg" alt="移动端主界面" width="420" />
</div>

<br>

<div align="center">
  <b>移动端侧滑多选</b><br>
  <img src="docs/images/example_mb_2.jpg" alt="移动端侧滑多选" width="420" />
</div>

</details>

---

## ✨ 核心特性

### 🎬 视频工作台

支持 MiniMax H3、Grok Imagine Video 1.5、`gemini-omni-flash-10s`、`sd2.0-15s`、`sd2.5-30s`、`wan3.0-video-720p`、`sd2-933-3`、`sd2-933-全` 与 `sd2.5-10-全`。
选择 `gemini-omni-flash-10s` 时，可使用文生视频、单图生视频或参考图模式（最多 7 张图片）；
参数固定为 10 秒、720P、1 个视频，画面比例支持 16:9 和 9:16。
该模型不支持严格首尾帧、尾帧、参考视频、参考音频、seed、负面提示词或自定义音频开关。
本地图片从 IndexedDB 读取并转换为图片 Data URL，接口使用 JSON `images` 数组。

在 **设置 → API 配置** 中选择或填写已有中转站配置和 API Key，再在视频工作台选择模型。
视频提交、轮询及完成后的内容下载复用同源 `/api-proxy/v1/videos` 代理与当前 API 配置的密钥；
本地开发需配置视频代理目标，部署环境需配置 `API_PROXY_URL`。
桌面安装版使用 API 配置中的中转站地址直接请求视频接口，支持已包含 `/v1` 的地址。
任务完成后通过带鉴权的 `/content` 下载视频并保存到本地媒体存储。

`sd2.0-15s` 和 `sd2.5-30s` 分别固定为 15 秒和 30 秒，支持 720P/1080P、六种画面比例和最多 30 张图片参考；不支持严格首尾帧、参考视频或参考音频。参考图片支持 JPEG/JPG、PNG、WEBP，单张最多 15 MB。
这两个旧 SD 模型仅从新建任务模型列表和模型对比表隐藏，历史任务、历史配置和模型定义仍保留以保证兼容。

新增三个按条计费的 SD 素材模型，使用中转站公开模型名称，固定 720P、每次 1 条视频。价格换算沿用 ¥1 = 12.5 积分，模型列表、创建按钮和任务详情统一显示准确积分：

| 模型 | 标签 | 单条价格 | 积分/条 | 时长 | 多参考模式素材上限 | 比例 |
| --- | --- | --- | --- | --- | --- | --- |
| `sd2-933-3` | 原生真人脸、稳定 | ¥3.5 | 45 | 4–15 秒，整数 | 9 图 / 3 视频 / 3 音频 | 1:1、16:9、9:16 |
| `sd2-933-全` | 原生真人脸、全比例、稳定 | ¥4.5 | 60 | 4–15 秒，整数 | 9 图 / 3 视频 / 3 音频 | 六种比例 |
| `sd2.5-10-全` | 几率卡人脸、30S | ¥3 | 37.5 | 固定 30 秒 | 10 图，不支持视频/音频参考 | 六种比例，实际出片支持仍在验证 |

六种比例为 21:9、16:9、4:3、1:1、3:4、9:16，默认 16:9。三个模型均支持文生、单图、首尾帧及参考模式；首尾帧计入图片总数。前两个支持真人图片参考，第三个可能遇到人脸校验失败。没有自定义声音开关、seed 或负面提示词。

这三个模型复用下述 Uguu 上传流程，先校验全部本地素材，再按素材顺序上传。单个本地文件不超过 50 MiB，这是工作台上传限制，不代表模型服务的素材上限。请求使用顶层 JSON `model`、`prompt`、`seconds`、`resolution`、`aspect_ratio`，素材统一放入 `media` 数组，每项为 `{type, url}`，类型为 `first_frame`、`last_frame`、`reference_image`、`reference_video` 或 `reference_voice`。不沿用 Wan 的帧率、参考时长或音频搭配限制。任务每 30 秒查询一次（包括暂时查询失败后的重试），`unknown` 或暂未识别的状态继续等待，完成后带鉴权下载 `/content` 并保存到本地。

`wan3.0-video-720p` 支持文生、单图及图片/视频/音频混合参考，固定 720P、1 个视频，默认 8 秒、16:9；六种比例为 16:9、9:16、4:3、3:4、1:1、21:9。输出 4–30 秒，有参考视频时为 4–15 秒。图片最多 10 张、30 MB/张；视频最多 5 个、50 MB/个、MP4/MOV、2–15 秒、24–60 FPS，总时长不超过 15 秒；音频最多 5 个、15 MB/个、MP3/WAV、2–15 秒，总时长不超过 15 秒；音频需搭配图片或视频。不支持尾帧或生成声音开关，价格为 5 积分/秒。提示词中的素材标签按类型转换为 `@image1`、`@video1`、`@audio1`。

Wan 保留本地素材，点击创建时先校验全部素材，再自动上传到 [Uguu](https://uguu.se/) 获得公网直链，最后以 JSON 提交视频任务。上传失败不会创建远程视频任务。Uguu 文件约 3 小时后过期，每次重新创建任务重新上传；第三方服务仍可能因限流或网络不可用导致上传失败。素材直链可公开访问，不发送视频 API Key。Wan 的 `unknown` 状态继续轮询，完成后视频成品保存在本地。

开发和预览服务器提供同源 `POST /media-upload/uguu`，Docker 的 `deploy/nginx.conf` 包含相同固定目标代理。更新网页时需同时更新这份代理配置；纯静态托管需要额外实现该上传路由。桌面安装版通过主进程固定转发到 Uguu，不依赖网页代理，也不关闭浏览器安全设置。素材上传无需新增密钥配置。

### 🎨 强大的图像生成与编辑
- **Seedream 5.5**：官转线路 `seedream-v5.5`；`seedream-5-pro` 已退出可选列表，旧配置升级为 Seedream 5.5 官转线路，历史记录保留。画廊和 Agent 均可选；支持 1K / 1.5K / 2K 清晰度，以及自动、1:1、16:9、9:16、4:3、3:4、3:2、2:3、21:9 画幅；选择固定比例时按清晰度计算合法宽高像素，历史复用保留尺寸。支持文生图和最多 10 张有序参考图。统一通过现有 API Profile、用户令牌及 Web/开发/Electron 代理，以 JSON 调用 `/v1/images/generations`，文生图省略 `image`，参考图放入 `image` 数组，每次请求固定 `n=1`，复用 URL/Base64 解析与历史功能。按清晰度计费：1K 出图 4.5 💎/张、1.5K 出图 5 💎/张、2K 出图 6.2 💎/张，参考图均为 0.6 💎/张；预估为「出图数 ×（当前清晰度出图价 + 每次参考图数 × 0.6）」，最终按 New API 实际结算。此线路不提供 GPT 专用参数或局部遮罩入口。
- **Seedream 5.5 · 特价线路**：同一分组新增实际模型 `seedream-5.5`，官转线路 `seedream-v5.5` 的能力与价格保留。特价线路（Visionary）仅支持 1K / 2K、auto/1:1/16:9/9:16/4:3/3:4/3:2/2:3/21:9 比例及最多 9 张有序参考图；参考图为 HTTPS 或 PNG/JPEG/WebP Base64，单张解码后不超过 20 MiB。文生图 JSON 调用 `/v1/images/generations`，参考图 JSON 调用 `/v1/images/edits`，固定单张请求，不使用 multipart、遮罩或 GPT 专用参数。各线路分别校验参数、保存历史与偏好；特价线路出图 3.75 💎/张，出图费用按实际出图张数预估，不继承官转线路参考图单价。同步等待超时会提示查询 New API 原任务，Agent 停止本轮生成，不自动重发或换线。
- **Midjourney 全系列**：统一使用 `Midjourney-全系列`，支持 Midjourney 8.2/8.1/8/7/6.1/6/5.2/5.1/5 和 Niji 7/6/5，版本字段互斥，默认 Midjourney 8.2。画廊和 Agent 均可选版本；历史复用、重新生成和任务恢复保留版本及图片分组。数量按任务组数计算，每次提交 `n=1`、`quality=auto`，通常返回四张，完整保留全部结果；不再提供旧高清和数值质量控件。Low/High 仅用于精确迁移旧 OpenAI 配置及偏好，不代表品质或价格差异，自定义供应商配置不自动迁移。界面按已确认价格显示 3 💎/图，12 💎/组；一组为一次任务，通常四张，最终扣费以本站规则为准。
- **Midjourney 参考图与恢复**：最多五张，沿用本地参考图经 `/media-upload/uguu` 上传、按原顺序以公网链接提交的方案；单张不超过 50 MiB。链接可公开访问，约 3 小时后过期，本地原图保留，新建任务重新上传。生成接口仍为站点根路径 `/midjourney-v82/generations`，保存本站 `task_id` 后约每 5 秒查询 `/midjourney-v82/tasks/{task_id}`，恢复已有任务不重新上传或提交，也不依赖本地参考图仍然存在。未知提交结果会阻止盲目重发；结果下载复用受限图片代理和本站产物接口，本站 Key 不发送给第三方图片域名。
- **GPT Image 2.6 Sunburst** 包含官转（`gpt-image-2.6-sunburst-official`）、稳定优质（`gpt-image-2.6-sunburst-better`，1K / 2K / 4K 均为 3.75 积分）、4K 专线（`gpt-image-2.6-sunburst-better-4K`，仅 4K，5 积分）、特价（`gpt-image-2.6-sunburst`）和 1K 动图（`gpt-image-2.6-sunburst-1k`）。1K 动图线路提供 PNG/JPEG/WebP/SVG/GIF 格式和 auto/low/medium/high 复杂度选项，尺寸限定为 1K。GIF 默认 9 帧、每帧 200 ms，可调整为 2–16 帧、20–2000 ms。SVG 仅支持画廊文生图，可在 API 配置中选择 SVG 模型（默认 `gpt-6.1-sol`）。
- **保留矢量与动画**：SVG/GIF 按原格式保存、下载和备份；作为参考图提交时自动转为 PNG，GIF 使用第一帧。SVG/GIF 使用接口原生透明背景，并关闭中间图流式预览。
- **双模接口支持**：自由切换使用常规 `Images API` (`/v1/images`) 或 `Responses API` (`/v1/responses`)。
- **参考图与遮罩**：支持上传最多 16 张参考图（支持剪贴板和拖拽）。内置可视化遮罩编辑器，自动预处理以符合官方分辨率限制。
- **批量与迭代**：支持单次多图生成；一键将满意结果转为参考图，无缝开启下一轮修改。
- **流式生成预览**：Responses API 模式下支持流式接收图像，缓解连接超时问题。

### 🤖 Agent 多轮对话模式
- **多轮对话与上下文记忆**：基于 Responses API 的对话式生成，Agent 会理解上下文并按需调用图像工具；支持 `@` 引用参考图或前面轮次生成的图片，并自动识别上下文中的图片。
- **并发批量生成**：内置 `generate_image_batch` 工具，让 Agent 在一次轮次中并发生成多张关联图像，并通过 `continue_generation` 自动追加新一轮以处理依赖关系。
- **分支与重新生成**：编辑某轮消息重新发送或重新生成某轮消息会产生可切换的分支，引用解析严格限定在当前分支路径内，避免误用其他分支的图片。
- **画廊同步与隔离删除**：Agent 生成的图片会同步到画廊；删除对话默认保留画廊记录，删除画廊任务时也会自动清理对话中残留的图片引用。
- **可选 Web 搜索**：可开启 `web_search` 工具，Agent 会在需要时搜索网络信息并附带引用链接。

### ⚙️ 精细化参数追踪
- **智能尺寸控制**：提供 1K/2K/4K 快速预设，自定义宽高时会自动规整至模型安全范围（16 的倍数、总像素校验等）。
- **实际参数对比**：自动提取 API 响应中真实生效的尺寸、质量、耗时以及**模型改写后的提示词**，与你的请求参数高亮对比。支持定制化的参数列表横向平滑滚动体验。

### 📁 高效历史管理 (纯本地)
- **瀑布流与画廊**：历史任务自动保存，支持按状态过滤、全屏大图预览与快捷下载。
- **快捷批量操作**：桌面端支持鼠标拖拽框选、Ctrl/⌘ 连选，移动端支持顺滑侧滑多选；轻松实现批量收藏与清理。
- **优化的图片查看与下载**：大图预览支持左右滑动切换、移动端长按弹出操作菜单，支持快捷下载与批量下载。
- **极致性能与隐私**：所有记录与图片均存放在浏览器 IndexedDB 中（采用 SHA-256 去重压缩），不经过任何第三方服务器。支持一键打包导出 ZIP 备份。

### 🔌 多配置与服务商增强
- **多配置管理**：支持创建并保存多个 API 配置（包含服务商、API Key、模型等），按需快速切换；支持一键复制当前配置到列表底部，并通过拖拽对配置列表与服务商列表进行自定义排序。
- **多服务商接入**：内置 OpenAI 兼容接口（含 `Images API` 和 `Responses API`）、fal.ai（支持队列），并支持通过 JSON 导入自定义 HTTP 服务商配置（兼容同步/异步任务）。
- **API 代理**：OpenAI 兼容接口与 fal.ai 均可配置自定义代理。其中 OpenAI 兼容接口可开启同源 `/api-proxy/` 代理，交由 Docker 或本地开发环境转发至真实 API，绕开浏览器 CORS 限制。
- **Codex CLI 兼容模式**：对上游为 Codex CLI 的 API，开启后应用 Codex CLI 实际支持的参数，并将多图生成拆分为并发单图。
- **提示词防改写**：Responses API 会始终在请求文本前加入强制指令防止提示词被改写；开启 Codex CLI 模式后，Images API 也会获得同等保护。
- **智能诊断提示**：当检测到接口异常改写行为或缺少常规参数时，自动提示开启相应的兼容模式。
- **习惯配置**：支持设置提交后清空输入、重启后保留历史输入、临时复用历史任务 API 配置等。

---

## 🚀 部署与使用

支持多种部署与开发方式。无论使用哪种方式，你都可以预设默认的 API 节点。

<details>
<summary><strong>▲ 方式一：Vercel 一键部署 (推荐)</strong></summary>

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FCookSleep%2Fgpt_image_playground&project-name=gpt-image-playground&repository-name=gpt-image-playground)

点击上方按钮导入仓库即可，Vercel 会自动执行构建并部署静态文件。

**配置默认 API URL**：在 Vercel 项目的 **Settings → Environment Variables** 中添加 `VITE_DEFAULT_API_URL`（如 `https://api.openai.com/v1`），然后重新部署即可生效。

**绑定自定义域名 (国内直连)**：Vercel 默认分配的 `.vercel.app` 域名在国内通常无法直接访问。如果你希望在国内直连访问，请在 Vercel 项目的 **Settings → Domains** 中绑定你自己的域名。

**配置自动更新**：

本项目已在 `vercel.json` 中关闭了默认的自动部署。若需在同步 GitHub 上游代码后自动更新 Vercel 部署：

1. 在 Vercel 项目设置 **Settings -> Git** 的 **Deploy Hooks** 中创建一个名为 `Release` 的 Hook（Branch 填 `main`）并复制生成的 URL。
2. 在你 Fork 的 GitHub 仓库设置 **Settings -> Secrets and variables -> Actions** 中，新建 Secret `VERCEL_DEPLOY_HOOK`，填入刚才的 URL。

此后，每次在 GitHub 点击 **Sync fork** 同步上游，都会自动触发 Vercel 构建部署最新版。

</details>

<details>
<summary><strong>☁️ 方式二：Cloudflare Workers 部署</strong></summary>

项目已内置 Wrangler 配置，可将 Vite 构建产物作为 Cloudflare Workers 静态资源部署。

**1. 登录 Cloudflare**

```bash
npx wrangler login
```

**2. 部署到 Workers**

```bash
npm run deploy:cf
```

部署脚本会先执行 `npm run build`，再通过 `wrangler deploy` 上传 `dist/` 目录。

**配置默认 API URL**：Cloudflare Workers 的环境变量不会自动改写已经构建好的静态文件。若需预设默认 API 地址，请在构建前设置 `VITE_DEFAULT_API_URL` 后再部署。

```bash
VITE_DEFAULT_API_URL=https://api.openai.com/v1 npm run deploy:cf
```

PowerShell 示例：

```powershell
$env:VITE_DEFAULT_API_URL="https://api.openai.com/v1"; npm run deploy:cf
```

</details>

<details>
<summary><strong>🐳 方式三：Docker 部署</strong></summary>

官方镜像已发布至 GitHub Container Registry。Docker 部署支持在运行时注入默认配置。

**环境变量说明：**

- `DEFAULT_API_URL`：设置页面上默认显示的 API 地址。
- `API_PROXY_URL`：配置内置代理实际转发到的目标 API 地址（仅开启代理时有效）。
- `ENABLE_API_PROXY`：设为 `true` 开启容器内置 Nginx 同源代理，用于解决浏览器跨域（CORS）限制。开启后，前端 **API 代理** 开关默认开启，浏览器会请求同源的 `/api-proxy/`，再由 Nginx 转发至 `API_PROXY_URL`；用户仍可在设置中手动关闭。
- `LOCK_API_PROXY`：设为 `true` 时，在 `ENABLE_API_PROXY=true` 的前提下将前端 **API 代理** 开关强制锁定为开启，用户无法关闭。
- `HOST` / `PORT`：指定容器内 Nginx 监听的地址和端口（默认 `0.0.0.0:80`）。

> ⚠️ **安全警告**：开启 API 代理后，任何人都能将你的服务器作为代理来请求目标 API。建议仅在有访问控制（如 IP 白名单）或本地网络中开启。

> 💡 **兼容迁移**：旧版本中的 `API_URL` 已拆分为 `DEFAULT_API_URL` 和 `API_PROXY_URL`。容器启动时会自动将遗留的 `API_URL` 作为两个新变量的兜底值，实现无缝兼容。建议更新配置文件，逐步迁移至新变量。

**1. Docker CLI 示例**

```bash
docker run -d -p 8080:80 \
  -e DEFAULT_API_URL=https://api.openai.com/v1 \
  -e ENABLE_API_PROXY=true \
  -e LOCK_API_PROXY=true \
  -e API_PROXY_URL=https://api.openai.com/v1 \
  ghcr.io/cooksleep/gpt_image_playground:latest
```

*(注：使用 host 网络时加 `--network host`，修改容器监听端口使用 `-e PORT=28080`)*

**2. Docker Compose 示例**

```yaml
services:
  gpt-image-playground:
    image: ghcr.io/cooksleep/gpt_image_playground:latest
    environment:
      - DEFAULT_API_URL=https://api.openai.com/v1
    ports:
      - "8080:80"
    restart: unless-stopped
```

**更新说明：**

使用 `latest` 标签时，重新拉取镜像并重启即可更新（如 `docker compose pull && docker compose up -d`）。若需固定版本可使用官方提供的版本号标签（如 `0.2.x`）。

</details>

<details>
<summary><strong>💻 方式四：本地开发与静态构建</strong></summary>

**1. 环境准备与启动**

你可以在项目根目录新建 `.env.local` 文件配置默认 API URL（如 `VITE_DEFAULT_API_URL=https://api.openai.com/v1`）。然后安装依赖并启动：

```bash
npm install
npm run dev
```

**2. 本地开发跨域代理 (可选)**

如果在本地开发时遇到浏览器的 CORS 限制，可开启本地代理转发：

```bash
cp dev-proxy.config.example.json dev-proxy.config.json
```

修改 `dev-proxy.config.json`，将 `target` 设置为真实的图片接口地址。重启开发服务器后，在页面设置中开启 **API 代理** 即可（请求将被转发如 `http://localhost:5173/api-proxy/... -> target/...`）。此功能仅在 `npm run dev` 阶段生效，不会影响打包产物。

**3. 本地故障模拟 API (可选)**

如果需要复现图片 URL 跨域、接口返回结构异常、原始响应查看等问题，可启动内置模拟服务：

```powershell
npm run mock:api
```

使用方式见 [本地故障模拟 API](docs/mock-image-api.md)。

**4. 构建静态产物**

```bash
npm run build
```

构建输出的文件位于 `dist/` 目录下，可将其部署至任何静态文件服务器（如普通 Nginx、GitHub Pages、Netlify 等）。

**桌面客户端版本更新提示**

Windows 和 macOS 桌面客户端会定期检查自有下载站的
`https://m.aittco.com/downloads/version.json`。当清单中的 `version` 高于客户端版本时，客户端会显示更新提示；点击“下载新版本”只会打开
`desktop.downloadPage` 指向的下载页面，由用户手动选择并安装对应系统的安装包，不会自动下载或安装。

每次发布桌面版本时，请在下载站同步更新 `version.json`，并确保该地址通过 HTTPS 返回 `application/json`，允许桌面客户端跨域 GET。可参考
[`docs/download-pages/version.json.example`](docs/download-pages/version.json.example)：

```json
{
  "version": "0.4.6-banana.11",
  "notes": "新增功能与问题修复",
  "desktop": {
    "downloadPage": "https://m.aittco.com/downloads/"
  }
}
```

</details>

---

## 🛠️ URL 传参快速填充

应用支持通过 URL 查询参数快速填入配置，非常适合创建书签或集成分享。根据你的服务商类型，选择对应的方式：

**方式一：标准 OpenAI 兼容服务商**
直接使用简短的查询参数配置：
- `?apiUrl=https://你的代理地址.com`
- `?apiKey=sk-xxxx`
- `?apiMode=images` 或 `?apiMode=responses`（未传时默认为 `images`）
- `?model=gpt-image-2`（未传时按 `apiMode` 使用默认模型）
- `?codexCli=true`（开启 Codex CLI 兼容模式）

例如，集成到 New API 的聊天系统：

```text
https://gpt-image-playground.cooksleep.dev?apiUrl={address}&apiKey={key}&model={model}
```

```text
https://cooksleep.github.io/gpt_image_playground?apiUrl={address}&apiKey={key}&model={model}
```

**方式二：自定义格式服务商**
如果需要导入自定义格式的 API 配置，请使用 `settings` 参数并传入 URL 编码后的完整 JSON：
- `?settings={URL编码后的JSON}`（只读取 `customProviders` 和 `profiles` 列表）

> 推荐先在项目内完成配置生成与导入：
>
> **设置 - API 配置 - 服务商类型 - 创建自定义服务商 - AI 一键生成与导入**
>
> 完成后可在 **API 配置 - 当前配置** 使用右侧快捷按钮：
>
> - **链接按钮**：复制可导入配置的 URL。复制时可选择不包含 API Key，并使用 `{address}`、`{key}`、`{model}` 等变量，便于在 New API 等平台中集成分享。
> - **复制按钮**：将当前配置复制一份到配置列表底部，新配置名称会追加“（复制）”。

JSON 结构示例：

```json
{
  "customProviders": [
    {
      "id": "custom-example-task",
      "name": "示例异步任务服务商",
      "submit": {
        "path": "images/generations",
        "method": "POST",
        "contentType": "json",
        "body": {
          "model": "$profile.model",
          "prompt": "$prompt",
          "size": "$params.size",
          "quality": "$params.quality",
          "output_format": "$params.output_format",
          "output_compression": "$params.output_compression",
          "n": "$params.n",
          "image_urls": "$inputImages.dataUrls"
        },
        "taskIdPath": "data.0.task_id"
      },
      "poll": {
        "path": "tasks/{task_id}",
        "method": "GET",
        "intervalSeconds": 5,
        "statusPath": "data.status",
        "successValues": ["completed"],
        "failureValues": ["failed", "cancelled"],
        "errorPath": "data.error.message",
        "result": {
          "imageUrlPaths": ["data.result.images.*.url.*"],
          "b64JsonPaths": []
        }
      }
    }
  ],
  "profiles": [
    {
      "name": "示例异步任务服务商",
      "provider": "custom-example-task",
      "baseUrl": "https://api.example.com/v1",
      "model": "example-image-model",
      "apiMode": "images"
    }
  ]
}
```

第三方服务商可以参考 [自定义服务商 LLM 提示词](docs/custom-provider-llm-prompt.md)，让 LLM 根据自己的 API 文档生成可导入的完整配置。导入后只需要在设置里补充 API Key。

---

## 💻 技术栈

<div align="center">
  <br>
  <a href="https://react.dev/"><img src="https://img.shields.io/badge/React_19-20232A?style=for-the-badge&logo=react&logoColor=61DAFB" alt="React 19" /></a>
  <a href="https://www.typescriptlang.org/"><img src="https://img.shields.io/badge/TypeScript-007ACC?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript" /></a>
  <a href="https://vite.dev/"><img src="https://img.shields.io/badge/Vite-B73BFE?style=for-the-badge&logo=vite&logoColor=FFD62E" alt="Vite" /></a>
  <a href="https://tailwindcss.com/"><img src="https://img.shields.io/badge/Tailwind_CSS_3-38B2AC?style=for-the-badge&logo=tailwind-css&logoColor=white" alt="Tailwind CSS 3" /></a>
  <a href="https://zustand.docs.pmnd.rs/"><img src="https://img.shields.io/badge/Zustand-764ABC?style=for-the-badge&logo=react&logoColor=white" alt="Zustand" /></a>
  <br>
  <br>
</div>

## 📄 许可证 & 致谢

本项目基于 [MIT License](LICENSE) 开源。

特别致谢：[LINUX DO](https://linux.do)

## 💜 赞助支持

<div align="center">

如果这个项目对你有帮助，欢迎通过爱发电赞助支持，你的每一份鼓励都是持续更新的动力！

<br>
<br>

<a href="https://www.ifdian.net/a/cooksleep">
  <img src="https://img.shields.io/badge/%E7%88%B1%E5%8F%91%E7%94%B5-%E8%B5%9E%E5%8A%A9%E4%BD%9C%E8%80%85-946ce6?style=for-the-badge&logo=data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCIgZmlsbD0id2hpdGUiPjxwYXRoIGQ9Ik0xMiAyMS4zNWwtMS40NS0xLjMyQzUuNCAxNS4zNiAyIDEyLjI4IDIgOC41IDIgNS40MiA0LjQyIDMgNy41IDNjMS43NCAwIDMuNDEuODEgNC41IDIuMDlDMTMuMDkgMy44MSAxNC43NiAzIDE2LjUgMyAxOS41OCAzIDIyIDUuNDIgMjIgOC41YzAgMy43OC0zLjQgNi44Ni04LjU1IDExLjU0TDEyIDIxLjM1eiIvPjwvc3ZnPg==&logoColor=white" alt="爱发电赞助" />
</a>

<br>
<br>

</div>

## ⭐ Star History

<div align="center">
  <a href="https://www.star-history.com/#CookSleep/gpt_image_playground&Date">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=CookSleep/gpt_image_playground&type=Date&theme=dark" />
      <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=CookSleep/gpt_image_playground&type=Date" />
      <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=CookSleep/gpt_image_playground&type=Date" />
    </picture>
  </a>
</div>
