import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../store', () => ({
  ensureImageCached: vi.fn(),
}))

import { ensureImageCached } from '../store'
import { downloadImageIds } from './downloadImages'

function installDownloadDomMock() {
  const anchor = {
    href: '',
    download: '',
    click: vi.fn(),
  }
  const appendChild = vi.fn()
  const removeChild = vi.fn()

  vi.stubGlobal('document', {
    createElement: vi.fn((tagName: string) => {
      if (tagName !== 'a') throw new Error(`unexpected element: ${tagName}`)
      return anchor
    }),
    body: {
      appendChild,
      removeChild,
    },
  })
  vi.stubGlobal('window', {
    open: vi.fn(),
    setTimeout: vi.fn(),
  })
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:download-url')
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})

  return { anchor, appendChild, removeChild }
}

describe('downloadImageIds', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it.each([
    ['image/svg+xml;charset=utf-8', 'svg'],
    ['image/gif', 'gif'],
  ])('downloads %s using the original format and %s extension', async (mime, extension) => {
    const dom = installDownloadDomMock()
    const blob = new Blob(['original-image'], { type: mime })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(blob)))

    expect(await downloadImageIds([`data:${mime};base64,YQ==`], 'original')).toEqual({ successCount: 1, failCount: 0 })
    expect(dom.anchor.download).toBe(`original.${extension}`)
    expect(URL.createObjectURL).toHaveBeenCalledWith(blob)
  })

  it.each([
    ['https://visionary.beer/api/generations/result.png?token=one&signature=two', '/image-result/1/api/generations/result.png?token=one&signature=two'],
    ['https://media.visionary.beer/media/result.webp?signature=two', '/image-result/2/media/result.webp?signature=two'],
  ])('saves known Visionary results directly through the first-party route', async (url, route) => {
    const dom = installDownloadDomMock()
    vi.mocked(ensureImageCached).mockResolvedValue(url)
    const fetchMock = vi.fn(async () => new Response(new Blob(['image'], { type: 'image/png' })))
    vi.stubGlobal('fetch', fetchMock)
    expect(await downloadImageIds(['image-id'], 'task-a')).toEqual({ successCount: 1, failCount: 0 })
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(route, { credentials: 'omit', redirect: 'error' })
    expect(window.open).not.toHaveBeenCalled()
    expect(dom.anchor.click).toHaveBeenCalledOnce()
    expect(dom.anchor.download).toBe('task-a.png')
  })

  it('downloads file1 redirected images through the same-origin proxy blob path', async () => {
    const dom = installDownloadDomMock()
    const imageUrl = 'https://file1.aitohumanize.com/file/result.png'
    const imageBlob = new Blob(['image'], { type: 'image/png' })
    vi.mocked(ensureImageCached).mockResolvedValue(imageUrl)
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === `/download-proxy?url=${imageUrl}`) {
        return new Response(imageBlob, { status: 200, headers: { 'Content-Type': 'image/png' } })
      }
      throw new Error(`unexpected fetch: ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)

    const result = await downloadImageIds(['image-id'], 'task-a')

    expect(result).toEqual({ successCount: 1, failCount: 0 })
    expect(fetchMock).toHaveBeenCalledWith(`/download-proxy?url=${imageUrl}`)
    expect(dom.anchor.href).toBe('blob:download-url')
    expect(dom.anchor.download).toBe('task-a.png')
    expect((dom.anchor as unknown as { target?: string }).target).not.toBe('_blank')
    expect(dom.anchor.click).toHaveBeenCalledTimes(1)
  })

  it('downloads file2 images through the same-origin proxy blob path instead of falling back to a new tab', async () => {
    const dom = installDownloadDomMock()
    const imageUrl = 'https://file2.aitohumanize.com/file/result.png'
    const imageBlob = new Blob(['image'], { type: 'image/png' })
    vi.mocked(ensureImageCached).mockResolvedValue(imageUrl)
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === `/download-proxy?url=${imageUrl}`) {
        return new Response(imageBlob, { status: 200, headers: { 'Content-Type': 'image/png' } })
      }
      throw new Error(`unexpected fetch: ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)

    const result = await downloadImageIds(['image-id'], 'task-b')

    expect(result).toEqual({ successCount: 1, failCount: 0 })
    expect(fetchMock).toHaveBeenCalledWith(`/download-proxy?url=${imageUrl}`)
    expect(dom.anchor.href).toBe('blob:download-url')
    expect(dom.anchor.download).toBe('task-b.png')
    expect((dom.anchor as unknown as { target?: string }).target).not.toBe('_blank')
    expect(dom.anchor.click).toHaveBeenCalledTimes(1)
  })

  it('downloads file4 images through the same-origin proxy blob path', async () => {
    const dom = installDownloadDomMock()
    const imageUrl = 'https://file4.aitohumanize.com/file/result.png'
    const imageBlob = new Blob(['image'], { type: 'image/png' })
    vi.mocked(ensureImageCached).mockResolvedValue(imageUrl)
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === `/download-proxy?url=${imageUrl}`) {
        return new Response(imageBlob, { status: 200, headers: { 'Content-Type': 'image/png' } })
      }
      throw new Error(`unexpected fetch: ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)

    const result = await downloadImageIds(['image-id'], 'task-file4')

    expect(result).toEqual({ successCount: 1, failCount: 0 })
    expect(fetchMock).toHaveBeenCalledWith(`/download-proxy?url=${imageUrl}`)
    expect(dom.anchor.href).toBe('blob:download-url')
    expect(dom.anchor.download).toBe('task-file4.png')
    expect((dom.anchor as unknown as { target?: string }).target).not.toBe('_blank')
    expect(dom.anchor.click).toHaveBeenCalledTimes(1)
  })

  it('downloads file5 images through the same-origin proxy blob path', async () => {
    const dom = installDownloadDomMock()
    const imageUrl = 'https://file5.aitohumanize.com/file/result.png'
    const imageBlob = new Blob(['image'], { type: 'image/png' })
    vi.mocked(ensureImageCached).mockResolvedValue(imageUrl)
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === `/download-proxy?url=${imageUrl}`) {
        return new Response(imageBlob, { status: 200, headers: { 'Content-Type': 'image/png' } })
      }
      throw new Error(`unexpected fetch: ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)

    const result = await downloadImageIds(['image-id'], 'task-file5')

    expect(result).toEqual({ successCount: 1, failCount: 0 })
    expect(fetchMock).toHaveBeenCalledWith(`/download-proxy?url=${imageUrl}`)
    expect(dom.anchor.href).toBe('blob:download-url')
    expect(dom.anchor.download).toBe('task-file5.png')
    expect((dom.anchor as unknown as { target?: string }).target).not.toBe('_blank')
    expect(dom.anchor.click).toHaveBeenCalledTimes(1)
  })

  it('reports an expired result as failed without opening any external page', async () => {
    const dom = installDownloadDomMock()
    vi.mocked(ensureImageCached).mockResolvedValue('https://visionary.beer/api/generations/expired/image?token=expired')
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await downloadImageIds(['image-id'], 'task-expired')).toEqual({ successCount: 0, failCount: 1 })
    expect(window.open).not.toHaveBeenCalled()
    expect(dom.anchor.click).not.toHaveBeenCalled()
  })

  it('saves bytes without sending credentials or opening a tab on a static deployment', async () => {
    vi.stubEnv('DEV', false)
    vi.stubEnv('VITE_DOCKER_DEPLOYMENT', 'false')
    const dom = installDownloadDomMock()
    const url = 'https://media.visionary.beer/media/result.webp?signature=two'
    vi.mocked(ensureImageCached).mockResolvedValue(url)
    const fetchMock = vi.fn(async () => new Response(new Blob(['image'], { type: 'image/webp' })))
    vi.stubGlobal('fetch', fetchMock)

    expect(await downloadImageIds(['image-id'], 'task-static')).toEqual({ successCount: 1, failCount: 0 })
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(url, { credentials: 'omit' })
    expect(window.open).not.toHaveBeenCalled()
    expect(dom.anchor.download).toBe('task-static.webp')
  })

  it('keeps data url downloads on blob urls and delays revocation', async () => {
    const dom = installDownloadDomMock()
    const imageUrl = 'data:image/png;base64,aW1hZ2U='
    vi.mocked(ensureImageCached).mockResolvedValue(imageUrl)
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === imageUrl) {
        return new Response(new Blob(['image'], { type: 'image/png' }))
      }
      throw new Error(`unexpected fetch: ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)

    const result = await downloadImageIds([imageUrl], 'task-c')

    expect(result).toEqual({ successCount: 1, failCount: 0 })
    expect(fetchMock).toHaveBeenCalledWith(imageUrl)
    expect(dom.anchor.href).toBe('blob:download-url')
    expect(dom.anchor.download).toBe('task-c.png')
    expect(dom.anchor.click).toHaveBeenCalledTimes(1)
    expect(window.setTimeout).toHaveBeenCalledWith(expect.any(Function), 60000)
  })
})
