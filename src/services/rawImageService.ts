import LibRaw from 'libraw-wasm'
import type { DriveImage } from '../drive'

export async function decodeRawImage(image: DriveImage, onPreview?: (source: string) => void, accessToken?: string): Promise<string> {
  let response: Response
  if (!accessToken) throw new Error('RAW_AUTH_REQUIRED')
  const headers = new Headers({ Authorization: `Bearer ${accessToken}` })
  if (image.resourceKey) headers.set('X-Goog-Drive-Resource-Keys', `${image.id}/${image.resourceKey}`)
  try {
    response = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(image.id)}?alt=media&supportsAllDrives=true`, { headers })
  } catch { throw new Error('RAW_CORS') }
  if (!response.ok) throw new Error(`RAW_DOWNLOAD_${response.status}`)

  const decoder = new LibRaw()
  try {
    await decoder.open(new Uint8Array(await response.arrayBuffer()), {
      halfSize: false,
      outputBps: 8,
      outputColor: 1,
      useCameraWb: true,
    })
    const embeddedPreview = await decoder.thumbnailData()
    if (embeddedPreview?.format === 'jpeg' && embeddedPreview.data.byteLength > 0) {
      const previewBuffer = embeddedPreview.data.slice().buffer as ArrayBuffer
      const previewUrl = URL.createObjectURL(new Blob([previewBuffer], { type: 'image/jpeg' }))
      onPreview?.(previewUrl)
    }
    const decoded = await decoder.imageData()
    if (!decoded) throw new Error('RAW_DECODE_EMPTY')

    const { width, height, colors, data } = decoded
    const channels = Math.max(1, Math.min(colors, 4))
    const rgba = new Uint8ClampedArray(width * height * 4)
    for (let source = 0, target = 0; target < rgba.length; source += channels, target += 4) {
      const red = data[source] ?? 0
      rgba[target] = red
      rgba[target + 1] = channels > 1 ? data[source + 1] : red
      rgba[target + 2] = channels > 2 ? data[source + 2] : red
      rgba[target + 3] = 255
    }

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('RAW_CANVAS_UNAVAILABLE')
    context.putImageData(new ImageData(rgba, width, height), 0, 0)
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(result => result ? resolve(result) : reject(new Error('RAW_ENCODE_FAILED')), 'image/jpeg', 0.92))
    return URL.createObjectURL(blob)
  } catch (error) {
    if ((error as Error).message.startsWith('RAW_')) throw error
    throw new Error('RAW_DECODE_FAILED')
  } finally {
    decoder.dispose()
  }
}
