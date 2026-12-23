import { expect, it } from 'vitest'
import { selectModel, type ModelDescriptor } from './selection'
it('不把下架模型回退到默认 GPT，也不让文本模型执行工具', () => {
  const model: ModelDescriptor = {
    modelId: 'a',
    displayName: 'A',
    protocol: 'gemini',
    capabilities: ['text', 'stream'],
    engines: ['general'],
  }
  expect(selectModel([model], 'old', false)).toBeNull()
  expect(selectModel([model], 'a', true)).toBeNull()
  expect(selectModel([model], 'a', false)).toEqual(model)
})
