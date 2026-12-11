# 生图模型管理（方案 C）

管理当前 8 个分组、27 条线路的名称、顺序，以及画廊和 Agent 的可见范围。模型 ID、接口、价格和参数能力显示为只读信息；New API 继续负责权限、令牌、渠道和实际扣费。旧管理员状态会保留现有目录设置并补入 Nano Banana 3 family。旧客户端仍收到不包含新 family 的 24 条兼容目录。新增线路的旧数据迁移与客户端兼容方式见 [Midjourney 官转特价线路](midjourney-fast-line.md)。

## 本地使用

在项目目录启动开发网页（已有开发服务则不必重复启动）：

```powershell
cd D:\gpt-iamge-2
npm run dev -- --host 127.0.0.1 --port 5187 --strictPort
```

另开一个终端生成有效 15 分钟的一次性初始化链接：

```powershell
cd D:\gpt-iamge-2
$env:MODEL_ADMIN_ORIGIN = 'http://127.0.0.1:5187'
npm run model-admin:setup
```

打开输出的完整链接，自行设置至少 12 字的管理员密码。初始化链接不要转发；链接使用后失效，页面读取后会立即移除地址栏中的初始化信息。再次运行 setup 不能覆盖已设置的管理员。

以后打开 `http://127.0.0.1:5187/model-admin`，用管理员密码登录。务必使用相同主机名；`localhost` 和 `127.0.0.1` 属于不同来源，不要混用。非默认端口由 Vite 的实际 `--port` 设置确定，建议使用 `--strictPort`，避免端口占用时自动换端口。

操作顺序：

1. 修改分组／线路名称，用上下箭头调整顺序，分别勾选画廊和 Agent 的可见范围。
2. 保存草稿。此时用户看到的列表不变。
3. 预览已保存草稿，可以切换画廊和 Agent 检查。
4. 发布目录。刷新网页或重新打开支持本功能的客户端后读取新列表。
5. 需要撤销时，在发布历史选择具体版本，回滚发布为新版本。回滚同时恢复草稿，旧版本保留。

至少为画廊、Agent 各保留一条有效可见线路。分组隐藏会覆盖其内线路的勾选状态。隐藏只影响选择列表，不是调用权限控制；历史任务和已保存线路记忆保留实际模型 ID。新打开应用时，当前隐藏的内置模型选择会回退到可见线路，自定义供应商配置不修改。

## 数据与恢复

默认数据目录为 `.local/model-catalog-admin`，已排除 Git 和 Docker 构建上下文。保存管理员密码的盐化散列、草稿、已发布目录和完整发布历史，不保存 New API Key 或用户生成图片。备份时整体备份此目录；不要只复制公开目录。

同一数据目录只允许一个服务进程写入。不要同时用开发服务、预览服务和独立服务打开同一目录。需要并行测试时，为每个进程设置不同 `MODEL_CATALOG_DATA_DIR`。会话保存在内存，重启服务或 12 小时后需重新登录。

客户端启动时访问 `/image-model-catalog.json`。优先使用有效远程目录，失败则使用有效本地缓存，最后使用内置目录。配置有严格 ID 白名单，不能通过后台新增协议、改模型 ID、改价格或突破模型参数限制；这些仍需代码更新。首次支持该后台的客户端需要发布新安装包，旧安装包不会自行获得本功能。

## 生产接线（本次未执行）

网页仍使用 `deploy/Dockerfile`，管理服务使用 `deploy/model-catalog.Dockerfile`。`deploy/model-catalog.compose.yml` 提供独立服务和持久卷的参考组合。现有生产容器不要直接用参考组合覆盖；需先核对原有端口、下载目录和代理参数。

网页容器新增环境变量：

```text
MODEL_CATALOG_ADMIN_URL=http://model-catalog:5190
```

管理服务变量：

```text
MODEL_CATALOG_DATA_DIR=/data
MODEL_ADMIN_HOST=0.0.0.0
MODEL_ADMIN_PORT=5190
MODEL_ADMIN_ORIGIN=https://m.aittco.com
MODEL_ADMIN_SECURE_COOKIES=true
MODEL_ADMIN_TRUST_PROXY=true
```

两个容器需要加入同一 Docker 网络，管理服务不对公网映射端口，数据挂载到持久卷。生产入口必须使用 HTTPS；管理员 cookie 为 HttpOnly / SameSite=Strict / Secure，修改请求另验证来源和 CSRF。`MODEL_ADMIN_ORIGIN` 必须是浏览器访问的站点来源，不是容器内部地址。

网页容器的 Nginx resolver 使用 Docker 内置 DNS `127.0.0.11`。不要混入 `1.1.1.1`、`8.8.8.8` 等公网 DNS：Nginx 会轮询所有配置的解析服务器，公网 DNS 无法解析 `model-catalog`，从而随机返回 502，使客户端回退到旧目录。外部域名由 Docker DNS 转发解析。遇到目录不同步时，先检查公开目录响应及网页容器日志中的 `model-catalog could not be resolved`，确认接口稳定返回已发布配置。

仅在管理服务完全处于受信任的内部网络时启用 `MODEL_ADMIN_TRUST_PROXY`。外层站点 Nginx 必须用客户端真实地址覆盖 `X-Real-IP`（例如 `proxy_set_header X-Real-IP $remote_addr;`），内部网页 Nginx 才会将它转为专用客户端 IP 头，供登录限流使用。不要让管理服务端口或内部网页容器端口直接暴露公网。默认不信任任何代理头，也不会直接信任 `X-Forwarded-For`。

管理服务就绪后，在该容器中运行 `node server/modelCatalogAdmin.mjs setup` 取得生产一次性链接。用户界面不提供管理入口，已发布目录是唯一匿名公开数据。未部署管理服务时，普通应用仍按缓存／内置目录运行，管理入口提示服务不可用。

Vite 开发和预览自动嵌入管理服务，无需额外运行 `model-admin:serve`。独立服务仅处理 JSON API，需要前端／Nginx 提供管理页面。公开目录允许跨域匿名读取，管理 API 不开放跨域。

## 本次验证边界

自动化覆盖严格配置校验、远程读取与离线降级、两种模式显隐、旧记录元数据、管理员鉴权、草稿与公开版本隔离、冲突、发布、回滚和重启恢复。页面检查使用隔离数据和临时管理员；不会读取用户的 New API 密钥或触发付费生成。生产容器及已安装 Electron 客户端需在后续部署／发布后验收。

2026-11-28 本地结果：完整测试 110 个文件通过、1762 项通过、3 项跳过；生产构建和差异空白检查通过。已在真实浏览器检查完整管理流程、两个模式实际模型选择器、桌面／移动视口及构建后页面。

## 本次主要改动文件

- `shared/imageModelCatalog.mjs` 和类型声明：共享展示目录严格校验。
- `src/lib/imageModelCatalog.json`、`.ts`、`.test.ts`：8 个分组默认配置、远程读取、缓存和回退。
- `server/modelCatalogAdmin.mjs`、类型与测试：管理员初始化／认证、草稿、发布／回滚和持久化。
- `src/admin/`：独立管理页面、接口客户端、样式和交互测试。
- `src/main.tsx`、`bananaModels.ts`、`imageModelSelection.ts`、`apiProfiles.ts`、`ImageModelPicker.tsx`：启动加载、展示配置、分模式选择、隐藏选项回退及线路记忆。
- `vite.config.ts`、`package.json`、`deploy/nginx.conf`、`deploy/Dockerfile`、`deploy/model-catalog.*`：本地开发／构建接线及可选生产服务配置。
- `.gitignore`、`.dockerignore`、`README.md` 和本文：本地数据隔离与操作说明。
