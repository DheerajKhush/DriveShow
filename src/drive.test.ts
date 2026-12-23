import { afterEach, describe, expect, it, vi } from 'vitest'
import { getFolderId, listFolderContents, listFolderImages } from './drive'

describe('Google Drive links', () => {
  it('extracts the folder ID from the supplied test URL, including its query string', () => {
    expect(getFolderId('https://drive.google.com/drive/u/0/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz012345?sort=13&direction=a')).toBe('1AbCdEfGhIjKlMnOpQrStUvWxYz012345')
  })

  it('rejects links outside Google Drive and malformed folder links', () => {
    expect(getFolderId('https://example.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz012345')).toBeNull()
    expect(getFolderId('not a link')).toBeNull()
  })
})

describe('Drive image listing', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('follows all pages and only returns images', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ files: [
        { id: 'a', name: 'a.jpg', mimeType: 'image/jpeg' },
        { id: 'b', name: 'subfolder', mimeType: 'application/vnd.google-apps.folder' },
      ], nextPageToken: 'page-2' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ files: [{ id: 'c', name: 'c.png', mimeType: 'image/png' }] }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    const result = await listFolderImages('folder-id-123456', 'test-key')
    expect(result.map(file => file.id)).toEqual(['a', 'c'])
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls[1][0]).toContain('pageToken=page-2')
  })

  it('reports a missing API key before making a request', async () => {
    await expect(listFolderImages('folder-id-123456', '')).rejects.toThrow('MISSING_KEY')
  })

  it('separates child folders from images for clickable folder browsing', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ files: [
      { id: 'child-folder-123', name: 'CARD 01', mimeType: 'application/vnd.google-apps.folder' },
      { id: 'photo-123456789', name: 'photo.jpg', mimeType: 'image/jpeg' },
      { id: 'document-1234', name: 'notes.pdf', mimeType: 'application/pdf' },
    ] }), { status: 200 })))

    const result = await listFolderContents('folder-id-123456', 'test-key')
    expect(result.folders.map(folder => folder.name)).toEqual(['CARD 01'])
    expect(result.images.map(file => file.name)).toEqual(['photo.jpg'])
  })
})
