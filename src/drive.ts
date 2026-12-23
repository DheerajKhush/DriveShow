export type DriveImage = { id: string; name: string; mimeType: string; thumbnailLink?: string; webContentLink?: string; resourceKey?: string; size?: string }
export type DriveFolder = { id: string; name: string; mimeType: 'application/vnd.google-apps.folder' }
export type DriveFolderContents = { folders: DriveFolder[]; images: DriveImage[]; nextPageToken?: string }
const endpoint = 'https://www.googleapis.com/drive/v3/files'
const browserImageTypes = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif', 'image/bmp', 'image/svg+xml'])
const rawExtensions = /\.(arw|cr2|cr3|nef|nrw|dng|raf|orf|rw2|pef|srw|3fr|fff|iiq|kdc|mos|mrw|raw)$/i

export function browserCanRender(image: DriveImage) {
  return browserImageTypes.has(image.mimeType)
}

export function isRawImage(image: DriveImage) {
  return rawExtensions.test(image.name) || /\b(raw|arw|cr2|cr3|nef|dng|raf|orf|rw2|pef)\b/i.test(image.mimeType)
}

export function getFolderId(input: string): string | null {
  try {
    const url = new URL(input.trim())
    if (url.hostname !== 'drive.google.com') return null
    const parts = url.pathname.split('/').filter(Boolean)
    const index = parts.findIndex(part => part === 'folders')
    const id = index >= 0 ? parts[index + 1] : null
    return id && /^[\w-]{10,}$/.test(id) ? id : null
  } catch { return null }
}

async function driveFetch(url: string, signal?: AbortSignal) {
  let response: Response
  try { response = await fetch(url, { signal }) }
  catch (error) { if ((error as Error).name === 'AbortError') throw error; throw new Error('NETWORK') }
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}))
    const reason = payload?.error?.errors?.[0]?.reason
    const message = String(payload?.error?.message ?? '')
    if (/api key not valid/i.test(message) || reason === 'keyInvalid') throw new Error('INVALID_API_KEY')
    if (['API_KEY_HTTP_REFERRER_BLOCKED', 'API_KEY_SERVICE_BLOCKED', 'API_KEY_IP_ADDRESS_BLOCKED'].includes(reason)) throw new Error('RESTRICTED_API_KEY')
    if (response.status === 403 && (reason === 'dailyLimitExceeded' || reason === 'quotaExceeded' || reason === 'rateLimitExceeded')) throw new Error('QUOTA')
    if (response.status === 403 || response.status === 404) throw new Error('ACCESS')
    if (response.status === 400) throw new Error('INVALID_FOLDER')
    throw new Error('DRIVE_API')
  }
  return response.json()
}

export async function getFolderMetadata(folderId: string, apiKey: string, signal?: AbortSignal): Promise<DriveFolder> {
  if (!apiKey) throw new Error('MISSING_KEY')
  const query = new URLSearchParams({ fields: 'id,name,mimeType', key: apiKey, supportsAllDrives: 'true' })
  const folder = await driveFetch(`${endpoint}/${encodeURIComponent(folderId)}?${query}`, signal) as DriveFolder
  if (folder.mimeType !== 'application/vnd.google-apps.folder') throw new Error('NOT_FOLDER')
  return folder
}

export async function listFolderContents(folderId: string, apiKey: string, pageToken?: string, signal?: AbortSignal): Promise<DriveFolderContents> {
  if (!apiKey) throw new Error('MISSING_KEY')
  const query = new URLSearchParams({
    q: `'${folderId}' in parents and trashed = false`,
    fields: 'nextPageToken,files(id,name,mimeType,thumbnailLink,webContentLink,size,resourceKey)', pageSize: '100', orderBy: 'name', key: apiKey,
    supportsAllDrives: 'true', includeItemsFromAllDrives: 'true',
  })
  if (pageToken) query.set('pageToken', pageToken)
  const data = await driveFetch(`${endpoint}?${query}`, signal) as { files?: DriveImage[]; nextPageToken?: string }
  const files = data.files ?? []
  return {
    folders: files.filter(file => file.mimeType === 'application/vnd.google-apps.folder') as DriveFolder[],
    images: files.filter(file => file.mimeType.startsWith('image/')),
    nextPageToken: data.nextPageToken,
  }
}

export async function listFolderImages(folderId: string, apiKey: string, signal?: AbortSignal): Promise<DriveImage[]> {
  const images: DriveImage[] = []
  let pageToken: string | undefined
  do {
    const page = await listFolderContents(folderId, apiKey, pageToken, signal)
    images.push(...page.images)
    pageToken = page.nextPageToken
  } while (pageToken)
  return images
}

export function driveMediaUrl(image: DriveImage, apiKey: string) {
  return `${endpoint}/${encodeURIComponent(image.id)}?alt=media&key=${encodeURIComponent(apiKey)}`
}

export function imageUrl(image: DriveImage, apiKey: string) {
  // webContentLink is Drive's supported browser download link; alt=media is kept as fallback.
  if (image.webContentLink) return image.webContentLink
  if (!browserCanRender(image) && image.thumbnailLink) return image.thumbnailLink
  return driveMediaUrl(image, apiKey)
}
