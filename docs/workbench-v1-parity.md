# V1.0 核心创作体验对照与验收

2026-12-25，从开发分支 `37ea267` 开始。保留经典入口。桌面只允许使用已验证的本站协议，不将经典网页适配器自动当作原生授权。下表为代码审查基线，交付状态见后文。

| 用户操作 | 经典版已有能力与依据 | 新版起点 | 本轮验收动作 |
| --- | --- | --- | --- |
| 选模型与配置 | ImageModelPicker、ImageOutputOptions、bananaModels、Midjourney 线路 | ImageCreator 有 GPT Image、Gemini、Nano Banana 共 14 配置，比例、档位、数量 | 核对模型能力和禁用条件，检查实际请求 |
| 上传参考与编辑 | InputBar、MaskEditorModal、CompressReferenceImagesButton | 文件选择、多图移除、转本机画布 | 拖入、粘贴、调整顺序、局部编辑后核对提交 |
| 结果管理 | TaskGrid、TaskCard、ImageContextMenu，筛选、多选、下载、收藏、删除和调色 | 放大、逐张下载、参数复用、转视频 | 检索、批处理、复用结果、重启 |
| 视频模型 | videoModels、videoAdapters，H3、Wan、Grok、Omni、SD、SD Media | 可信桌面桥只开放 MiniMax H3 | 核对请求授权和已开放模式，不展示不可执行的线路 |
| 视频输入 | VideoInputBar、VideoMentionPicker、VideoPromptEditor，按模型选择图片、音视频参考 | 文生、首帧、首尾帧 | 参考素材、费用与模式联动、生成前确认 |
| 视频结果 | VideoTaskGrid、VideoDetailModal，播放、查询、下载、收藏、筛选 | 自动续查、播放、下载、重试、暂停查询 | 恢复、复用、检索、项目隔离 |
| Agent | AgentWorkspace、AgentInputOptions，模型、附件、多轮、工具与历史 | 三类文字协议、选段、手动转交 | 根据需求制定多步计划，确认后进入工具，检查结果再继续 |
| 任务中心 | 图片与视频任务各自管理 | 独立历史，图像切换任务中断，视频进入页面后续查 | 统一查看、后台执行、取消、恢复、不自动重发 |
| 项目 | 经典按会话与任务管理 | ProjectTree 有多项目、重命名、搜索与归档 | 检查切换、恢复和项目隔离 |
| 素材 | VideoAssetLibrary 有上传、分类、重命名、多选、预览 | ProjectAssets 有绑定、预览、移出与复用，ProjectDocuments 有加密文本副本 | 检索、组织、复用与重启 |
| 工作现场 | 经典按模块保存输入和历史 | 保存对话草稿，创作表单及页面位置可能丢失 | 重启后按账号与项目恢复，禁止恢复扣费确认状态 |
| 账户与发布 | 既有账户与支付体系、安装更新链路 | S0 技术预研有条件通过 | 不产生新费用，真实模型、账单、安装升级另验 |
