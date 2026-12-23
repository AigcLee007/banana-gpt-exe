// src/workbench/models/catalog.test.ts
import { it, expect } from 'vitest'
import { createRequire } from 'node:module'
const { buildCatalog } = createRequire(import.meta.url)('../../../electron/workbench/providers/catalog.cjs')
it('仅交付已授权且验证过的显示字段', () => {
  const row = {
    modelId: 'a',
    displayName: '演示',
    protocol: 'messages',
    capabilities: ['text', 'stream', 'tools'],
    engines: ['general'],
  }
  expect(
    buildCatalog(
      [{ id: 'a' }, { id: 'a' }, { id: 'b' }],
      [
        { ...row, apiKey: 'fixture', engines: ['codex', 'general'] },
        { ...row, modelId: 'b', protocol: 'other' },
        { ...row, modelId: 'c' },
      ],
    ),
  ).toEqual([row])
  expect(buildCatalog([{ id: 'a' }], [row, row])).toEqual([])
})
