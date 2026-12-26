import { createRequire } from 'node:module'
import { expect, it } from 'vitest'
import { filmTimeline } from '../../../electron/workbench/media/site.mjs'
const { validLocalCode } = createRequire(import.meta.url)('../../../electron/workbench/localCode.cjs')
it('accepts only a scoped homepage request, never renderer paths or file bytes', () => {
  const request = {
    kind: 'site',
    selection: crypto.randomUUID(),
    localId: crypto.randomUUID(),
    seconds: 5,
    code: 'x',
    assets: ['a', 'b', 'c'].map((id) => ({ id, digest: 'a'.repeat(64) })),
  }
  expect(validLocalCode(request)).toBe(true)
  for (const patch of [
    { path: 'index.html' },
    { bytes: [1] },
    { seconds: -1 },
    { assets: [] },
    { assets: Array(3).fill(request.assets[0]) },
    { assets: [{ id: '../a', digest: 'a'.repeat(64) }, ...request.assets.slice(1)] },
  ]) {
    expect(validLocalCode({ ...request, ...patch })).toBe(false)
  }
})
const word = (...words: number[]) => {
  const b = Buffer.alloc(words.length * 4)
  words.forEach((w, i) => b.writeUInt32BE(w, i * 4))
  return b
}
const box = (name: string, ...parts: Buffer[]) =>
  Buffer.concat([word(8 + parts.reduce((n, p) => n + p.length, 0)), Buffer.from(name), ...parts])
it('limits a constant-rate movie to complete chunks and keeps the source and unsupported media unchanged', () => {
  const table = box(
    'stbl',
    box('stts', word(0, 1, 52, 100)),
    box('stsc', word(0, 1, 1, 1, 1)),
    box('stsz', word(0, 0, 52, ...Array(52).fill(1))),
    box('stco', word(0, 52, ...Array(52).fill(0))),
  )
  const movie = box(
    'moov',
    box('mvhd', word(0, 0, 0, 1000, 5200)),
    box(
      'trak',
      box('tkhd', word(0, 0, 0, 1, 0, 5200)),
      box('edts', box('elst', word(0, 1, 5200, 0, 65536))),
      box('mdia', box('mdhd', word(0, 0, 0, 1000, 5200)), box('minf', table)),
    ),
  )
  const copy = filmTimeline(movie, 5)
  expect(copy).not.toBe(movie)
  expect(movie.readUInt32BE(movie.indexOf('mvhd') + 20)).toBe(5200)
  expect(Buffer.from(copy).readUInt32BE(movie.indexOf('mvhd') + 20)).toBe(5000)
  expect(Buffer.from(copy).readUInt32BE(movie.indexOf('stsz') + 12)).toBe(50)
  for (const input of [movie.subarray(0, -1), Buffer.alloc(0), Buffer.concat([movie, box('moof')])]) {
    expect(filmTimeline(input, 5)).toBe(input)
  }
  expect(filmTimeline(movie, 4)).toBe(movie)
  expect(filmTimeline(movie, 6)).toBe(movie)
})
