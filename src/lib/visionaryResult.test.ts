import { createRequire } from 'node:module'
import { describe, expect, it, vi } from 'vitest'
import { visionaryResultProxyPath } from './visionaryResult'

const { handleVisionaryResult } = createRequire(import.meta.url)('../../electron/visionary-result.cjs') as {
  handleVisionaryResult: (request: Request, fetchImpl: typeof fetch) => Promise<Response>
}

describe('Visionary result download', () => {
  it('preserves signed query parameters and follows the known media redirect internally without credentials', async () => {
    const path = visionaryResultProxyPath('https://visionary.beer/api/generations/id/image?token=a%2Bb&signature=c%26d')
    expect(path).toBe('/image-result/1/api/generations/id/image?token=a%2Bb&signature=c%26d')
    const fetchMedia = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 302, headers: { Location: 'https://media.visionary.beer/media/result?signature=value' } }))
      .mockResolvedValueOnce(new Response(new Blob(['image-bytes'], { type: 'image/webp' }), { headers: { 'Set-Cookie': 'session=test' } }))
    const response = await handleVisionaryResult(new Request(`app://local${path}`, { headers: { Authorization: 'Bearer fake-key', Cookie: 'session=fake' } }), fetchMedia)
    expect(await response.text()).toBe('image-bytes')
    expect(response.headers.get('Location')).toBeNull()
    expect(response.headers.get('Set-Cookie')).toBeNull()
    expect(fetchMedia.mock.calls.map(([url]) => url)).toEqual([
      'https://visionary.beer/api/generations/id/image?token=a%2Bb&signature=c%26d',
      'https://media.visionary.beer/media/result?signature=value',
    ])
    for (const [, init] of fetchMedia.mock.calls) {
      expect(init?.credentials).toBe('omit')
      expect(init?.headers).toBeUndefined()
    }
  })

  it('rejects URLs outside the two media paths and does not follow an unexpected redirect', async () => {
    const fetchMedia = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 302, headers: { Location: 'https://other.example/media/result' } }))
    expect(visionaryResultProxyPath('https://visionary.beer:8443/api/generations/id/image')).toBeUndefined()
    expect((await handleVisionaryResult(new Request('app://local/image-result/1/api/other'), fetchMedia)).status).toBe(403)
    expect(fetchMedia).not.toHaveBeenCalled()
    const response = await handleVisionaryResult(new Request('app://local/image-result/1/api/generations/id/image'), fetchMedia)
    expect(response.status).toBe(403)
    expect(response.headers.get('Location')).toBeNull()
    expect(fetchMedia).toHaveBeenCalledOnce()
  })
})
