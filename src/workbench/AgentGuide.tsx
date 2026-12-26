import { Icon } from './Icon'

export const sampleTask = '请先列计划，再用计算工具核对 6 盒春茶每盒 7 元的总价。写一句不超过 20 个字的宣传语，调用文字工具核对字数，最后更新计划并汇总。'

export function AgentGuide({ connected, hasDraft, useExample }: {
  connected: boolean; hasDraft: boolean; useExample: () => void
}) {
  return <section className="ats-agent-guide" aria-label="智能体使用指南">
    <header><Icon name="agent" />智能体预览</header>
    <h2>从一条任务开始</h2>
    <ol>
      <li><strong>在项目里直接提问</strong>
        <p>点击左侧「打开项目文件夹」，模型自动选好后就能问「这个项目怎么启动？」。新对话会沿用这个文件夹。</p>
      </li>
      <li><strong>查看读取结果</strong>
        <p>普通文字模型会收到相关摘录。支持工具的模型还能查找文件、查看代码和 Git 差异。回复旁会显示读过的文件。</p>
      </li>
      <li><strong>需要修改时再切换到智能体</strong>
        <p>点输入框左下角，选「请求批准」。写入或运行命令前会逐次确认。中断后可点击「继续本轮」。</p>
      </li>
    </ol>
    {connected && <div>
      <p>{sampleTask}</p>
      <button type="button" disabled={hasDraft} onClick={useExample}>
        <Icon name="plus" />填入核算示例
      </button>
      <small>{hasDraft ? '已保留当前草稿，清空后可填入示例。' : '只填入草稿，确认后再发送。'}</small>
    </div>}
    <small>点击对话下方的文件夹可暂停读取。智能体可持续调用工具，按次计费。发送前点「…」可设置本轮预算，执行中可随时停止。</small>
  </section>
}
