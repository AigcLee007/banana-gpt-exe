# 生图模型管理（方案 C）

Goal: 管理当前 7 个模型分组、24 条线路的显示名称、顺序和画廊／Agent 显隐，预览后发布，可回滚。

Architecture: 独立的展示目录覆盖现有模型注册表的展示字段；不改变模型 ID、请求协议、价格或能力。网页启动时读取公开目录，失败使用有效缓存或内置配置。独立 Node 服务保存草稿、发布历史和管理员身份；管理页面与用户设置隔离。

Tech Stack: React / TypeScript / Vite / Node 原生 HTTP、crypto、fs / Vitest。

## 实施清单

- [x] 共享严格目录校验和当前 7 分组 / 24 线路默认配置；远程加载及降级测试。
- [x] 管理服务：一次性初始化、密码登录、会话和 CSRF、保存草稿、乐观锁、发布和回滚、原子持久化及测试。
- [x] 管理页面：分组和线路改名、上下移动、分模式显隐、预览、保存、发布和历史回滚；只读模型 ID / 价格 / 能力。
- [x] 画廊与 Agent 共用目录，隐藏选项不删除历史元数据，保留线路记忆和请求适配。
- [x] 开发／预览和生产服务接线、可选持久化容器配置、本地操作说明。
- [x] 独立审查、npm test、npm run build、页面检查。

## 固定接口

页面验收清单：初始化链接清理、登录、7 分组 / 24 线路、改名、上移、分别显隐、草稿不影响公开列表、两模式预览、发布后真实选择器同步、指定版本回滚、移动端无横向溢出。异常路径覆盖未登录访问、非法目录、并发版本冲突、失效初始化、离线降级。

目录 `{schemaVersion:1,families:[{id,label,visibleIn:{gallery,agent},lines:[{model,label,shortLabel,visibleIn:{gallery,agent}}]}]}`。数组顺序即显示顺序。全部既有 ID 必须出现且只出现一次，不能新增、删除或改换归属；每个模式至少保留一条有效可见线路。展示名最多 60 字，不接受控制字符或未知字段。

共享模块 `shared/imageModelCatalog.mjs` 导出 `parseImageModelCatalog(value)`（有效返回规范目录，无效返回 null），类型见 `.d.mts`；默认目录 `src/lib/imageModelCatalog.json`。

服务 `server/modelCatalogAdmin.mjs` 导出异步 `createModelCatalogAdmin({dataDir,origin,secureCookies?})`，返回 `{handle(req,res),close()}`，handle 对未匹配路由返回 false。CLI `setup` 输出有效 15 分钟的一次性初始化链接，CLI `serve` 独立监听。默认数据目录 `.local/model-catalog-admin`。

公开 GET `/image-model-catalog.json` 返回已发布目录。管理 API `/model-admin-api/`：GET session → `{authenticated,configured,csrfToken?}`；POST setup `{token,password}`；POST login `{password}`；POST logout；GET state → `{draft,draftVersion,published,publishedRevision,history:[{revision,at}]}`；PUT draft `{catalog,draftVersion}`；POST publish `{draftVersion}`；POST rollback `{revision,expectedPublishedRevision}`。成功修改返回最新 state，登录／setup 返回 session。写请求验证 Origin；登录后修改同时要求 `X-Model-Catalog-CSRF`。错误返回 `{error:string}` 和合适状态码。版本冲突 409。

密码使用 scrypt 盐化散列，cookie HttpOnly / SameSite=Strict / 生产 Secure；不读取 New API Key。禁止默认管理员密码、公开注册和保存明文密码。持久化原子写、串行更新、会话过期、登录限流及请求体大小限制。

管理入口 `/model-admin/`，无普通用户入口。页面首次从 URL fragment 读取 setup token 并清除 fragment。页面读取现有注册表，只读展示价格和能力；预览完成后才能发布。发布历史可回滚为新版本。

实现阶段仅进行本地修改和验证；后续按用户要求将改动提交并推送 main。服务器部署及桌面安装包正式发布需另行执行。

## 验收结果（2026-11-28）

- 独立审查发现的初始选择、Portal 隐藏选择、隐藏线路记忆覆盖、控制字符与代理客户端限流问题均已修复，复核无阻塞项。
- `npm test`：110 个文件通过，1762 项通过，3 项跳过。
- `npm run build`：通过。保留既有 bundle 体积、动态导入与 Browserslist 提醒。
- `git diff --check`：通过。
- 真实本地浏览器：一次性初始化链接清除、密码设置／登录／退出、未登录管理请求 401、7 分组 24 线路、改名／上移／显隐、草稿不改变公开数据、分模式预览、发布后真实 Gallery / Agent 列表同步、回滚恢复基线，均通过。
- 1440px 桌面和 390px 移动视口检查通过，无横向溢出。生产构建预览验证 `/model-admin/` 正确转到 `/model-admin`，目录接口 200，普通应用正常载入，无页面异常。
- 页面测试使用独立本地数据目录，未更改实际用户目录、未触发收费生成。生产 Docker 运行环境、已安装 Electron 客户端和正式部署尚未实测。
