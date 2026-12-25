import { Icon } from './Icon'

export const sampleTask = '请先列计划，再用计算工具核对 6 盒春茶每盒 7 元的总价。写一句不超过 20 个字的宣传语，调用文字工具核对字数，最后更新计划并汇总。'

export function AgentGuide({ connected, hasDraft, useExample }: {
  connected: boolean; hasDraft: boolean; useExample: () => void
}) {
  return <section className="ats-agent-guide" aria-label="智能体使用指南">
    <header><Icon name="agent" />智能体预览</header>
    <h2>从一条任务开始</h2>
    <ol>
      <li><strong>选择工具模型</strong>
        <p>连接后，模型菜单会标明 Codex App Server、Claude 或 Gemini 工具能力。可用线路取决于本站授权。</p>
      </li>
      <li><strong>切换到智能体</strong>
        <p>让模型列出计划、执行并核对结果。需要项目资料时，请在「素材」中添加文字文件，并在发送前勾选本轮授权。</p>
      </li>
      <li><strong>跟踪执行进度</strong>
        <p>在回复中查看步骤和工具结果。中断后可选择其他模型，点击「继续本轮」。</p>
      </li>
    </ol>
    {connected && <div>
      <p>{sampleTask}</p>
      <button type="button" disabled={hasDraft} onClick={useExample}>
        <Icon name="plus" />填入核算示例
      </button>
      <small>{hasDraft ? '已保留当前草稿，清空后可填入示例。' : '只填入草稿，确认后再发送。'}</small>
    </div>}
    <small>编程时在「变更」选择项目目录，再授予本轮权限。写入和命令逐次确认。普通智能体最多 9 次模型请求，授权目录后最多 17 次，按本站规则计费。</small>
  </section>
}
