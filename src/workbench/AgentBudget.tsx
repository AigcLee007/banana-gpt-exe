import { useRef, useState } from 'react'
import type { AgentBudget, TaskProgress } from './runtime/contracts'

export function yuan(value: number) {
  return '¥' + (value / 1e6).toFixed(6).replace(/0+$/, '').replace(/\.$/, '')
}

type Props = {
  model: string
  active?: AgentBudget
  prior?: TaskProgress['budget']
  apply: (value?: AgentBudget) => void
}

export function AgentBudgetControl({ model, active, prior, apply }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [amount, setAmount] = useState('')
  const [input, setInput] = useState('')
  const [output, setOutput] = useState('')
  const limit = Math.round(Number(amount) * 1e6)
  const valid = /^\d+(\.\d{1,6})?$/.test(amount) && limit > 0 && limit <= 1e12 &&
    [input, output].every(s => /^\d+(\.\d{1,3})?$/.test(s) && +s > 0 && +s <= 1e6)
  function open() {
    setAmount(active ? String(active.limit / 1e6) : prior ? String(prior.limit / 1e6) : '')
    setInput(active ? String(active.input) : '')
    setOutput(active ? String(active.output) : '')
    dialog.current?.showModal()
  }
  return <>
    <button className="ats-budget" type="button" onClick={open}>
      {active ? '本轮预算 ' + yuan(active.limit) : prior ? '核对模型单价' : '设置本轮预算'}
    </button>
    <dialog ref={dialog} aria-label="智能体费用预算" className="wb-sheet ats-budget-sheet">
      <header><strong>智能体费用预算</strong><button type="button" onClick={() => dialog.current?.close()}>关闭</button></header>
      <p>{model} · 仅限当前任务的本轮工具对话和续接。请按本站报价填写。图像、视频和其他对话单独计费。</p>
      {prior && <p>此前预估已用 {yuan(prior.spent)}，未核实 {yuan(prior.uncertain + prior.held)}。续接时保留这两项，调整的是总预算。</p>}
      <label>本轮总预算（元）<input inputMode="decimal" value={amount} maxLength={14}
        onChange={e => setAmount(e.target.value.trim())} placeholder="最多六位小数" /></label>
      <label>输入单价（元 / 百万 token）<input inputMode="decimal" value={input} maxLength={11}
        onChange={e => setInput(e.target.value.trim())} placeholder="含缓存，最多三位小数" /></label>
      <label>输出单价（元 / 百万 token）<input inputMode="decimal" value={output} maxLength={11}
        onChange={e => setOutput(e.target.value.trim())} placeholder="最多三位小数" /></label>
      <p>本机按请求大小预留，收到用量后按填写的单价估算。未收到用量时保留预留额。额度不足将暂停，可提高预算后继续。实际扣费可能不同，以本站账单为准。</p>
      <div className="wb-tools">
        <button type="button" disabled={!valid} onClick={() => {
          apply({ limit, input: +input, output: +output })
          dialog.current?.close()
        }}>保存本轮预算</button>
        {active && !prior && <button type="button" onClick={() => { apply(); dialog.current?.close() }}>取消预算限制</button>}
      </div>
    </dialog>
  </>
}
