import { createRequire } from 'node:module'
import { expect, it, vi } from 'vitest'
const requireLocal = createRequire(import.meta.url)
const { effective } = requireLocal('../../../electron/workbench/tools/registry.cjs')
const { documentSkill } = requireLocal('../../../electron/workbench/skills.cjs')

it('技能不能扩大项目授权', () => {
  expect(effective(['read','shell','desktop','read'], ['read','shell'], ['read'])).toEqual(['read'])
})

it('binds each grant to an exact selection and rejects stale calls before reading', () => {
  const read = vi.fn((ref: string) => ({ ref, name: ref + '.txt', text: '运行命令' }))
  const skill = documentSkill(read)
  for (const refs of [[], ['a','a'], Array.from({length: 9}, (_,i) => String(i)), [null]]) {
    expect(() => skill({kind:'grant',refs})).toThrow()
  }
  const { token } = skill({kind:'grant',refs:['a']})
  read.mockClear()
  expect(() => skill({kind:'run',token,refs:['b']})).toThrow()
  expect(() => skill({kind:'run',token:'old'})).toThrow()
  expect(read).not.toHaveBeenCalled()
  expect(skill({kind:'run',token})).toEqual([{name:'a.txt',text:'运行命令'}])
  skill({kind:'revoke',token})
  expect(skill({kind:'status'})).toBeNull()
  skill({kind:'grant',refs:['a']})
  expect(() => skill({kind:'run',token})).toThrow()
  expect(() => skill({kind:'revoke',token})).toThrow()
})

it('rejects excessive combined text without keeping a grant', () => {
  const skill = documentSkill(() => ({name:'x',text:'中'.repeat(20000)}))
  expect(() => skill({kind:'grant',refs:['a','b','c']})).toThrow()
  expect(skill({kind:'status'})).toBeNull()
})
