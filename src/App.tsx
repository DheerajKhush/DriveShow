import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Aperture, ArrowLeft, ArrowRight, Check, ChevronDown, ChevronRight, CircleHelp, Download, Expand, FolderOpen, Image as ImageIcon, LoaderCircle, Maximize, Minimize, Minus, Pause, Play, Plus, RotateCcw, Settings2, Shuffle, Sparkles, Trash2, X } from 'lucide-react'
import { browserCanRender, getFolderId, getFolderMetadata, imageUrl, isRawImage, listFolderContents, type DriveFolder, type DriveImage } from './drive'
import { decodeRawImage } from './services/rawImageService'
import { prepareGoogleIdentity, requestDriveAccessToken } from './services/googleAuth'

const API_KEY = import.meta.env.VITE_GOOGLE_DRIVE_API_KEY ?? ''
const OAUTH_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID ?? ''
const DEFAULT_FOLDER_URL = ''
const demoPhotos = [
  { src: 'https://images.unsplash.com/photo-1470770841072-f978cf4d019e?w=1800&q=88', label: 'Alpine stillness', sub: 'Dolomites, Italy' },
  { src: 'https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?w=1800&q=88', label: 'Open road', sub: 'Somewhere out west' },
  { src: 'https://images.unsplash.com/photo-1470252649378-9c29740c9fa8?w=1800&q=88', label: 'First light', sub: 'The quiet hours' },
  { src: 'https://images.unsplash.com/photo-1501785888041-af3ef285b470?w=1800&q=88', label: 'A place to pause', sub: 'Lake Braies, Italy' },
]
type Settings = { seconds: number; transition: 'crossfade' | 'fade' | 'slide' | 'none'; shuffle: boolean; loop: boolean }
const savedSettings = (): Settings => { try { return { seconds: 5, transition: 'crossfade', shuffle: false, loop: true, ...JSON.parse(localStorage.getItem('driveshow-settings') ?? '{}') } } catch { return { seconds: 5, transition: 'crossfade', shuffle: false, loop: true } } }

let activeThumbnailRequests = 0
const waitingThumbnailRequests: Array<() => void> = []
function acquireThumbnailRequest(): Promise<() => void> {
  return new Promise(resolve => {
    const grant = () => {
      activeThumbnailRequests += 1
      let released = false
      resolve(() => {
        if (released) return
        released = true
        activeThumbnailRequests -= 1
        waitingThumbnailRequests.shift()?.()
      })
    }
    if (activeThumbnailRequests < 4) grant()
    else waitingThumbnailRequests.push(grant)
  })
}

function DriveThumbnail({ image, className = '' }: { image: DriveImage; className?: string }) {
  const [nearViewport, setNearViewport] = useState(false)
  const [permitted, setPermitted] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const host = useRef<HTMLSpanElement>(null)
  const releaseRequest = useRef<(() => void) | null>(null)
  const retryTimer = useRef<number | undefined>(undefined)
  const source = image.thumbnailLink
  useEffect(() => {
    const node = host.current
    if (!node || !('IntersectionObserver' in window)) { setNearViewport(true); return }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { setNearViewport(true); observer.disconnect() }
    }, { rootMargin: '280px' })
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (!source || !nearViewport || failed || loaded) return
    let cancelled = false
    void acquireThumbnailRequest().then(release => {
      if (cancelled) { release(); return }
      releaseRequest.current = release
      setPermitted(true)
    })
    return () => {
      cancelled = true
      releaseRequest.current?.()
      releaseRequest.current = null
      setPermitted(false)
    }
  }, [source, nearViewport, failed, loaded, attempt])
  useEffect(() => () => window.clearTimeout(retryTimer.current), [])
  function release() { releaseRequest.current?.(); releaseRequest.current = null }
  function retry() {
    release(); setPermitted(false); setLoaded(false)
    if (attempt < 1) retryTimer.current = window.setTimeout(() => setAttempt(value => value + 1), 3000)
    else setFailed(true)
  }
  if (!source || failed) return <span ref={host} className={`thumbnail-placeholder ${className}`} aria-label={`Preview unavailable for ${image.name}`}><ImageIcon size={21}/></span>
  return <span ref={host} className={`thumbnail-shell ${className}`}>{(permitted || loaded) && <img className="thumbnail-image" src={source} alt={image.name} decoding="async" onLoad={() => { setLoaded(true); release() }} onError={retry}/>} {!loaded && <span className="thumbnail-placeholder"><ImageIcon size={21}/></span>}</span>
}

export default function App() {
  const [url, setUrl] = useState(DEFAULT_FOLDER_URL)
  const [images, setImages] = useState<DriveImage[]>([])
  const [folders, setFolders] = useState<DriveFolder[]>([])
  const [nextPageToken, setNextPageToken] = useState<string>()
  const [loadingMore, setLoadingMore] = useState(false)
  const [path, setPath] = useState<DriveFolder[]>([])
  const [showSlideshow, setShowSlideshow] = useState(false)
  const [thumbStart, setThumbStart] = useState(0)
  const [visibleImageLimit, setVisibleImageLimit] = useState(100)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [current, setCurrent] = useState(0)
  const [loadedSrc, setLoadedSrc] = useState('')
  const [rawSources, setRawSources] = useState<Record<string, { preview?: string; full?: string }>>({})
  const [rawAccessToken, setRawAccessToken] = useState('')
  const [rawAccessRequired, setRawAccessRequired] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [authorizingSlideshow, setAuthorizingSlideshow] = useState(false)
  const [failedRawThumbnails, setFailedRawThumbnails] = useState<Record<string, boolean>>({})
  const [playing, setPlaying] = useState(true)
  const [settings, setSettings] = useState<Settings>(savedSettings)
  const [controls, setControls] = useState(true)
  const [thumbs, setThumbs] = useState(false)
  const [panel, setPanel] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const [scale, setScale] = useState(1)
  const [sample, setSample] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const viewer = useRef<HTMLDivElement>(null)
  const thumbTray = useRef<HTMLDivElement>(null)
  const timer = useRef<number | undefined>(undefined)
  const hideTimer = useRef<number | undefined>(undefined)
  const preloadCache = useRef(new Map<string, HTMLImageElement>())
  const rawSourceCache = useRef(new Map<string, string>())
  const rawSourcePromises = useRef(new Map<string, Promise<string>>())
  const rawPreviewUrls = useRef(new Map<string, string>())
  const pageLoadInProgress = useRef(false)
  const startX = useRef(0)
  const visible = sample || showSlideshow
  const count = sample ? demoPhotos.length : images.length
  const photo = sample ? demoPhotos[current % demoPhotos.length] : null
  const image = images[current]
  const currentFolder = path[path.length - 1]
  const thumbEnd = Math.min(images.length, thumbStart + 20)
  const visibleImages = images.slice(0, visibleImageLimit)
  const rawSource = image ? rawSources[image.id] : undefined
  const rawThumbnail = image && !failedRawThumbnails[image.id] ? image.thumbnailLink : undefined
  const src = photo?.src ?? (image ? (isRawImage(image) ? rawSource?.full ?? rawSource?.preview ?? rawThumbnail ?? '' : imageUrl(image, API_KEY)) : '')
  const fullSourceReady = !image || !isRawImage(image) || Boolean(rawSource?.full)
  const name = photo?.label ?? image?.name ?? ''
  useEffect(() => { void prepareGoogleIdentity().catch(() => undefined) }, [])
  function getRawSource(item: DriveImage, accessToken = rawAccessToken): Promise<string> {
    const cached = rawSourceCache.current.get(item.id)
    if (cached) return Promise.resolve(cached)
    const pending = rawSourcePromises.current.get(item.id)
    if (pending) return pending
    const task = decodeRawImage(item, preview => {
      const previousPreview = rawPreviewUrls.current.get(item.id)
      if (previousPreview) URL.revokeObjectURL(previousPreview)
      rawPreviewUrls.current.set(item.id, preview)
      setRawSources(current => ({ ...current, [item.id]: { ...current[item.id], preview } }))
      }, accessToken || undefined).then(source => {
      rawSourceCache.current.set(item.id, source)
      while (rawSourceCache.current.size > 3) {
        const oldestId = rawSourceCache.current.keys().next().value as string
        const oldSource = rawSourceCache.current.get(oldestId)
        if (oldSource) URL.revokeObjectURL(oldSource)
        rawSourceCache.current.delete(oldestId)
        const oldPreview = rawPreviewUrls.current.get(oldestId)
        if (oldPreview) URL.revokeObjectURL(oldPreview)
        rawPreviewUrls.current.delete(oldestId)
        setRawSources(current => { const next = { ...current }; delete next[oldestId]; return next })
      }
      rawSourcePromises.current.delete(item.id)
      setRawSources(current => ({ ...current, [item.id]: { ...current[item.id], full: source } }))
      return source
    }).catch(error => {
      rawSourcePromises.current.delete(item.id)
      throw error
    })
    rawSourcePromises.current.set(item.id, task)
    void task.catch(() => undefined)
    return task
  }
  const errorCopy: Record<string, string> = {
    INVALID_URL: 'That link doesn’t look like a Google Drive folder. Paste a folder link to get started.',
    MISSING_KEY: 'Add your Google Drive API key to .env.local, then restart the app.',
    INVALID_API_KEY: 'Google rejected the configured API key. Check VITE_GOOGLE_DRIVE_API_KEY in .env.local, then restart Vite.',
    RESTRICTED_API_KEY: 'Google blocked this API key because of its restrictions. Allow the Drive API and this site’s HTTP referrer in Google Cloud Console.',
    ACCESS: 'Drive couldn’t open this folder. Check that it’s shared with “Anyone with the link” and that the Drive API is enabled.',
    QUOTA: 'Google Drive API quota reached. Try again later or check your Google Cloud quota settings.',
    NETWORK: 'Couldn’t reach Google Drive. Check your connection and try again.',
    INVALID_FOLDER: 'Google Drive couldn’t find that folder. Check the link and try again.',
    NOT_FOLDER: 'That Drive link points to a file, not a folder. Paste a folder link to browse it.',
    EMPTY: 'No image files were found in this folder.',
    DRIVE_API: 'Google Drive couldn’t load this folder. Check your API key restrictions and try again.',
  }
  async function loadFolder(value = url) {
    setError(''); setSample(false)
    const id = getFolderId(value)
    if (!id) { setError(errorCopy.INVALID_URL); input.current?.focus(); return }
    setLoading(true)
    try {
      const [root, contents] = await Promise.all([getFolderMetadata(id, API_KEY), listFolderContents(id, API_KEY)])
      if (!contents.images.length && !contents.folders.length) { setError(errorCopy.EMPTY); return }
      setPath([root]); setFolders(contents.folders); setImages(contents.images); setNextPageToken(contents.nextPageToken); setShowSlideshow(false); setCurrent(0); setPlaying(false); setScale(1); setVisibleImageLimit(100); setThumbStart(0)
    } catch (err) { setError(errorCopy[(err as Error).message] ?? errorCopy.DRIVE_API) }
    finally { setLoading(false) }
  }
  async function openFolder(folderToOpen: DriveFolder) {
    setLoading(true); setError('')
    try {
      const contents = await listFolderContents(folderToOpen.id, API_KEY)
      setPath(currentPath => [...currentPath, folderToOpen]); setFolders(contents.folders); setImages(contents.images); setNextPageToken(contents.nextPageToken); setCurrent(0); setShowSlideshow(false); setVisibleImageLimit(100); setThumbStart(0)
    } catch (err) { setError(errorCopy[(err as Error).message] ?? errorCopy.DRIVE_API) }
    finally { setLoading(false) }
  }
  async function navigateToFolder(index: number) {
    const destination = path[index]
    if (!destination) return
    setLoading(true); setError('')
    try {
      const contents = await listFolderContents(destination.id, API_KEY)
      setPath(currentPath => currentPath.slice(0, index + 1)); setFolders(contents.folders); setImages(contents.images); setNextPageToken(contents.nextPageToken); setCurrent(0); setShowSlideshow(false); setVisibleImageLimit(100); setThumbStart(0)
    } catch (err) { setError(errorCopy[(err as Error).message] ?? errorCopy.DRIVE_API) }
    finally { setLoading(false) }
  }
  async function loadNextPage() {
    const folder = path[path.length - 1]
    const token = nextPageToken
    if (!folder || !token || pageLoadInProgress.current) return
    pageLoadInProgress.current = true
    setLoadingMore(true)
    try {
      const page = await listFolderContents(folder.id, API_KEY, token)
      setFolders(currentFolders => [...currentFolders, ...page.folders])
      setImages(currentImages => [...currentImages, ...page.images])
      setNextPageToken(page.nextPageToken)
      setVisibleImageLimit(limit => limit + 100)
    } catch (err) { setError(errorCopy[(err as Error).message] ?? errorCopy.DRIVE_API) }
    finally { pageLoadInProgress.current = false; setLoadingMore(false) }
  }
  async function downloadFullResolution(item: DriveImage) {
    if (downloading) return
    setDownloading(true)
    setError('')
    try {
      const token = rawAccessToken || await requestDriveAccessToken()
      setRawAccessToken(token)
      const headers = new Headers({ Authorization: `Bearer ${token}` })
      if (item.resourceKey) headers.set('X-Goog-Drive-Resource-Keys', `${item.id}/${item.resourceKey}`)
      const response = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(item.id)}?alt=media&supportsAllDrives=true`, { headers })
      if (!response.ok) throw new Error(`DOWNLOAD_${response.status}`)
      const objectUrl = URL.createObjectURL(await response.blob())
      const anchor = document.createElement('a')
      anchor.href = objectUrl
      anchor.download = item.name
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000)
    } catch (reason) {
      const status = (reason as Error).message
      setError(status.startsWith('DOWNLOAD_') ? `Drive could not download the original (${status.slice(9)}). Check that your Google account can access this file.` : 'Google Drive authorization is needed to download the full-resolution original.')
    } finally { setDownloading(false) }
  }
  async function movePhotoToTrash(item: DriveImage) {
    if (deleting || !window.confirm(`Move “${item.name}” to Google Drive Trash? You can restore it from Drive Trash.`)) return
    setDeleting(true)
    setError('')
    try {
      const token = rawAccessToken || await requestDriveAccessToken()
      setRawAccessToken(token)
      const headers = new Headers({ Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' })
      if (item.resourceKey) headers.set('X-Goog-Drive-Resource-Keys', `${item.id}/${item.resourceKey}`)
      const response = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(item.id)}?supportsAllDrives=true`, {
        method: 'PATCH', headers, body: JSON.stringify({ trashed: true }),
      })
      if (!response.ok) throw new Error(`DELETE_${response.status}`)
      const deletedIndex = images.findIndex(photoItem => photoItem.id === item.id)
      const cachedUrl = rawSourceCache.current.get(item.id)
      if (cachedUrl) URL.revokeObjectURL(cachedUrl)
      rawSourceCache.current.delete(item.id)
      const previewUrl = rawPreviewUrls.current.get(item.id)
      if (previewUrl) URL.revokeObjectURL(previewUrl)
      rawPreviewUrls.current.delete(item.id)
      setRawSources(currentSources => { const next = { ...currentSources }; delete next[item.id]; return next })
      setImages(currentImages => currentImages.filter(photoItem => photoItem.id !== item.id))
      setCurrent(currentIndex => Math.max(0, Math.min(currentIndex > deletedIndex ? currentIndex - 1 : currentIndex, images.length - 2)))
      setPlaying(images.length > 1 && playing)
      if (images.length <= 1) setShowSlideshow(false)
      setLoadedSrc('')
    } catch (reason) {
      const message = (reason as Error).message
      setError(message.startsWith('DELETE_')
        ? `Google Drive could not move this photo to Trash (${message.slice(7)}). Check that your account can edit it.`
        : 'Google Drive authorization is needed to move this photo to Trash.')
    } finally { setDeleting(false) }
  }
  function returnToLanding() {
    setShowSlideshow(false); setPath([]); setFolders([]); setImages([]); setSample(false); setError('')
  }
  async function startSlideshow() {
    if (sample) { setSample(false); setShowSlideshow(true); setPlaying(true); return }
    if (!rawAccessToken) {
      setAuthorizingSlideshow(true)
      setError('')
      try { setRawAccessToken(await requestDriveAccessToken()) }
      catch { setError('Google Drive authorization is required before the slideshow can start. Check that your account is an approved test user.') ; setAuthorizingSlideshow(false); return }
      setAuthorizingSlideshow(false)
    }
    setShowSlideshow(true)
    setPlaying(true)
  }
  const updateSettings = (patch: Partial<Settings>) => setSettings(currentSettings => {
    const next = { ...currentSettings, ...patch }; localStorage.setItem('driveshow-settings', JSON.stringify(next)); return next
  })
  const move = (direction: number) => {
    if (!count) return
    setCurrent(n => {
      const shuffled = direction > 0 && settings.shuffle && count > 1 ? Math.floor(Math.random() * count) : n + direction
      if (shuffled < 0) return settings.loop ? count - 1 : 0
      if (shuffled >= count) { if (!settings.loop) { setPlaying(false); return count - 1 }; return 0 }
      return shuffled
    })
    setScale(1)
  }
  useEffect(() => {
    window.clearInterval(timer.current)
    if (playing && visible && count > 1 && fullSourceReady && src && loadedSrc === src) timer.current = window.setTimeout(() => move(1), settings.seconds * 1000)
    return () => window.clearTimeout(timer.current)
  }, [playing, visible, count, current, fullSourceReady, loadedSrc, src, settings.seconds, settings.shuffle, settings.loop])
  useEffect(() => {
    if (!visible || count < 2) return
    const neighborIndices = [current + 1, current - 1]
      .map(index => settings.loop ? (index + count) % count : index)
      .filter((index, position, list) => index >= 0 && index < count && index !== current && list.indexOf(index) === position)
    for (const index of neighborIndices) {
      const neighbor = images[index]
      if (!sample && neighbor && isRawImage(neighbor)) continue
      const neighborSrc = sample ? demoPhotos[index].src : neighbor ? imageUrl(neighbor, API_KEY) : ''
      if (!neighborSrc || preloadCache.current.has(neighborSrc)) continue
      const preloader = new window.Image()
      preloader.decoding = 'async'
      preloader.onerror = () => preloadCache.current.delete(neighborSrc)
      preloader.src = neighborSrc
      preloadCache.current.set(neighborSrc, preloader)
    }
  }, [current, images, sample, count, visible, settings.loop])
  useEffect(() => {
    if (sample || !image || !isRawImage(image)) return
    let active = true
    setError('')
    setRawAccessRequired(false)
    void getRawSource(image).catch((reason: Error) => {
      if (!active) return
      setPlaying(false)
      const issue = reason.message
      const needsAuthorization = issue === 'RAW_AUTH_REQUIRED' || issue === 'RAW_CORS' || issue === 'RAW_DOWNLOAD_401' || issue === 'RAW_DOWNLOAD_403'
      setRawAccessRequired(needsAuthorization)
      setError(needsAuthorization
        ? 'Drive denied the RAW file download. Authorize Drive access to load its full resolution preview.'
        : 'DriveShow downloaded this file but could not decode its RAW format. Try a JPEG version.')
    })
    return () => { active = false }
  }, [sample, image?.id, rawAccessToken])
  useEffect(() => {
    if (!visible || sample || !settings.loop && current >= count - 1) return
    const nextImage = images[(current + 1) % count]
    if (nextImage && isRawImage(nextImage)) void getRawSource(nextImage).catch(() => undefined)
  }, [current, images, sample, visible, count, settings.loop])
  useEffect(() => () => {
    for (const objectUrl of rawSourceCache.current.values()) URL.revokeObjectURL(objectUrl)
    for (const objectUrl of rawPreviewUrls.current.values()) URL.revokeObjectURL(objectUrl)
  }, [])
  useEffect(() => {
    if (!thumbs || sample || !showSlideshow) return
    const start = Math.min(Math.max(0, current - 8), Math.max(0, images.length - 20))
    setThumbStart(start)
    requestAnimationFrame(() => thumbTray.current?.scrollTo({ left: Math.max(0, current * 104 - 9 * 104), behavior: 'smooth' }))
  }, [current, thumbs, sample, showSlideshow, images.length])
  useEffect(() => {
    if (!visible) return
    const onKey = (event: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA'].includes((event.target as HTMLElement).tagName)) return
      if (event.key === 'Escape') { if (panel) setPanel(false); else if (document.fullscreenElement) document.exitFullscreen(); else { setShowSlideshow(false); setSample(false) } }
      if (event.key === ' ') { event.preventDefault(); setPlaying(value => !value) }
      if (event.key === 'ArrowRight') move(1); if (event.key === 'ArrowLeft') move(-1)
      if (event.key === '+' || event.key === '=') setScale(s => Math.min(5, s + .25)); if (event.key === '-') setScale(s => Math.max(1, s - .25)); if (event.key === '0') setScale(1)
      if (event.key.toLowerCase() === 'f') toggleFullscreen(); if (event.key.toLowerCase() === 's') updateSettings({ shuffle: !settings.shuffle }); if (event.key.toLowerCase() === 'l') updateSettings({ loop: !settings.loop }); if (event.key.toLowerCase() === 't') setThumbs(t => !t)
    }
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey)
  }, [visible, current, count, panel, settings])
  useEffect(() => { const fn = () => setFullscreen(Boolean(document.fullscreenElement)); document.addEventListener('fullscreenchange', fn); return () => document.removeEventListener('fullscreenchange', fn) }, [])
  const transition = useMemo(() => settings.transition === 'slide' ? { initial: { opacity: 0, x: 60 }, animate: { opacity: 1, x: 0 }, exit: { opacity: 0, x: -60 } } : settings.transition === 'none' ? { initial: {}, animate: {}, exit: {} } : { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }, [settings.transition])
  async function toggleFullscreen() { try { if (!document.fullscreenElement) await viewer.current?.requestFullscreen(); else await document.exitFullscreen() } catch { setFullscreen(v => !v) } }
  function onWheel(event: React.WheelEvent) { if (event.ctrlKey || event.metaKey) { event.preventDefault(); setScale(s => Math.max(1, Math.min(5, s - event.deltaY * .002))) } }

  if (visible) return <main ref={viewer} className="viewer" onMouseMove={() => { setControls(true); window.clearTimeout(hideTimer.current); hideTimer.current = window.setTimeout(() => !panel && setControls(false), 3200) }} onTouchStart={e => { startX.current = e.touches[0].clientX }} onTouchEnd={e => { const diff = e.changedTouches[0].clientX - startX.current; if (Math.abs(diff) > 60 && scale === 1) move(diff < 0 ? 1 : -1) }} onWheel={onWheel}>
    <div className="viewer-backdrop" />
    <header className={`viewer-top ${controls || panel ? '' : 'hidden-ui'}`}><button className="brand-mini" onClick={() => { setShowSlideshow(false); setSample(false) }}><Aperture className="brand-icon" size={18}/><span>DriveShow</span></button><span className="folder-label"><FolderOpen size={14}/>{sample ? 'Field notes · sample' : (currentFolder?.name ?? 'Drive folder')}</span><div className="top-actions"><span className="counter">{String(current + 1).padStart(2, '0')} <i>/</i> {String(count).padStart(2, '0')}</span><button className="icon-button" aria-label="Settings" onClick={() => setPanel(!panel)}><Settings2 size={18}/></button><button className="icon-button" aria-label="Exit slideshow" onClick={() => { setShowSlideshow(false); setSample(false) }}><X size={18}/></button></div></header>
    <div className="photo-stage" onDoubleClick={() => setScale(s => s === 1 ? 2 : 1)}>
      {src && <AnimatePresence mode="wait"><motion.img key={photo ? `sample-${current}` : image?.id ?? current} src={src} alt={name} className="hero-photo" style={{ scale, cursor: scale > 1 ? 'zoom-out' : 'zoom-in' }} initial={transition.initial} animate={transition.animate} exit={transition.exit} transition={{ duration: settings.transition === 'none' ? 0 : .48, ease: 'easeInOut' }} onLoad={() => {
        setLoadedSrc(src)
        if (image && rawSources[image.id]?.full === src) {
          const previewUrl = rawPreviewUrls.current.get(image.id)
          if (previewUrl) URL.revokeObjectURL(previewUrl)
          rawPreviewUrls.current.delete(image.id)
        }
      }} onError={() => {
        if (image && isRawImage(image) && !rawSource?.full) {
          setFailedRawThumbnails(current => ({ ...current, [image.id]: true }))
          return
        }
        setPlaying(false)
        setError(image && !browserCanRender(image) && !image.thumbnailLink ? 'This camera RAW format could not be previewed.' : 'Drive’s preview could not be loaded. The file may have been moved, deleted, or made private.')
      }} draggable={false}/></AnimatePresence>}
      {loadedSrc !== src && <div className="image-loading" aria-label="Loading image"><LoaderCircle className="spin" size={20}/></div>}
      <button className="stage-nav prev" aria-label="Previous image" onClick={() => move(-1)}><ArrowLeft size={20}/></button><button className="stage-nav next" aria-label="Next image" onClick={() => move(1)}><ArrowRight size={20}/></button>
      <div className="photo-caption"><span>{photo?.sub ?? name}</span><div className="photo-dots">{Array.from({ length: count }, (_, i) => <button key={i} className={i === current ? 'active' : ''} aria-label={`Go to image ${i + 1}`} onClick={() => setCurrent(i)}/>)}</div></div>
    </div>
    <footer className={`viewer-bottom ${controls || panel ? '' : 'hidden-ui'}`}><div className="play-controls"><button className="icon-button" aria-label="Previous image" onClick={() => move(-1)}><ArrowLeft size={18}/></button><button className="play-button" aria-label={playing ? 'Pause slideshow' : 'Play slideshow'} onClick={() => setPlaying(!playing)}>{playing ? <Pause size={18} fill="currentColor"/> : <Play size={18} fill="currentColor"/>}</button><button className="icon-button" aria-label="Next image" onClick={() => move(1)}><ArrowRight size={18}/></button></div><div className="progress-wrap"><div className="progress-line"><span key={`${current}-${playing}`} className={playing && fullSourceReady && loadedSrc === src ? 'progress-fill running' : 'progress-fill'} style={{ animationDuration: `${settings.seconds}s` }}/></div><div className="progress-meta"><span>{name}</span><button className="speed-select" onClick={() => updateSettings({ seconds: settings.seconds === 30 ? 2 : [2,3,5,8,10,15,30][[2,3,5,8,10,15,30].indexOf(settings.seconds)+1] })}>{settings.seconds}s <ChevronDown size={13}/></button></div></div><div className="tool-controls"><button className={`icon-button ${settings.shuffle ? 'selected' : ''}`} aria-label="Toggle shuffle" onClick={() => updateSettings({ shuffle: !settings.shuffle })}><Shuffle size={17}/></button><button className={`icon-button ${settings.loop ? 'selected' : ''}`} aria-label="Toggle loop" onClick={() => updateSettings({ loop: !settings.loop })}><RotateCcw size={17}/></button><span className="tool-divider"/><button className="icon-button" aria-label="Zoom out" onClick={() => setScale(s => Math.max(1, s - .25))}><Minus size={17}/></button><span className="zoom-value">{Math.round(scale * 100)}%</span><button className="icon-button" aria-label="Zoom in" onClick={() => setScale(s => Math.min(5, s + .25))}><Plus size={17}/></button><button className="icon-button" aria-label="Reset zoom" onClick={() => setScale(1)}><Expand size={16}/></button><button className="icon-button" aria-label="Download full-resolution original" title="Download full-resolution original" disabled={downloading || sample} onClick={() => image && void downloadFullResolution(image)}>{downloading ? <LoaderCircle className="spin" size={17}/> : <Download size={17}/>}</button><button className="icon-button" aria-label="Move photo to Google Drive Trash" title="Move photo to Google Drive Trash" disabled={deleting || sample} onClick={() => image && void movePhotoToTrash(image)}>{deleting ? <LoaderCircle className="spin" size={17}/> : <Trash2 size={17}/>}</button><button className="icon-button" aria-label="Toggle thumbnails" onClick={() => setThumbs(!thumbs)}><ImageIcon size={17}/></button><button className="icon-button" aria-label="Toggle fullscreen" onClick={toggleFullscreen}>{fullscreen ? <Minimize size={17}/> : <Maximize size={17}/>}</button></div></footer>
    {thumbs && !sample && <div ref={thumbTray} className="thumb-tray" onScroll={event => {
      const nextStart = Math.min(Math.max(0, Math.floor(event.currentTarget.scrollLeft / 104) - 2), Math.max(0, images.length - 20))
      if (Math.abs(nextStart - thumbStart) > 3) setThumbStart(nextStart)
    }}>
      <span className="thumb-spacer" style={{ width: thumbStart * 104 }} aria-hidden="true"/>
      {images.slice(thumbStart, thumbEnd).map((item, offset) => {
        const index = thumbStart + offset
        return <button key={item.id} data-thumb-index={index} className={index === current ? 'thumb current' : 'thumb'} aria-label={`Show ${item.name}`} onClick={() => { setCurrent(index); setScale(1) }}><DriveThumbnail image={item}/></button>
      })}
      <span className="thumb-spacer" style={{ width: (images.length - thumbEnd) * 104 }} aria-hidden="true"/>
    </div>}
    <AnimatePresence>{panel && <motion.aside className="settings-panel" initial={{ x: 360, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 360, opacity: 0 }}><div className="panel-heading"><div><small>PERSONALIZE</small><h2>Viewing settings</h2></div><button className="icon-button" aria-label="Close settings" onClick={() => setPanel(false)}><X size={18}/></button></div><div className="setting-group"><label>Slideshow speed</label><div className="speed-grid">{[2,3,5,8,10,15,30].map(n => <button key={n} className={settings.seconds === n ? 'chosen' : ''} onClick={() => updateSettings({ seconds: n })}>{n}s</button>)}</div></div><div className="setting-group"><label>Image transition</label><select value={settings.transition} onChange={e => updateSettings({ transition: e.target.value as Settings['transition'] })}><option value="crossfade">Crossfade</option><option value="fade">Fade</option><option value="slide">Slide</option><option value="none">None</option></select></div><div className="setting-group toggle-row"><div><label>Shuffle photos</label><small>Show images in a different order</small></div><button className={`toggle ${settings.shuffle ? 'on' : ''}`} onClick={() => updateSettings({ shuffle: !settings.shuffle })}><span/></button></div><div className="setting-group toggle-row"><div><label>Loop slideshow</label><small>Start over after the last photo</small></div><button className={`toggle ${settings.loop ? 'on' : ''}`} onClick={() => updateSettings({ loop: !settings.loop })}><span/></button></div><div className="panel-hint"><CircleHelp size={15}/>Keyboard shortcuts: Space to play, F for fullscreen.</div></motion.aside>}</AnimatePresence>
    {error && <div className="toast" role="alert"><span>{error}</span>{rawAccessRequired && <button className="authorize-drive" onClick={async () => {
      if (!OAUTH_CLIENT_ID) { setError('Add VITE_GOOGLE_CLIENT_ID to .env.local, allow this app origin in the OAuth client, and restart Vite.'); return }
      try { const token = await requestDriveAccessToken(); setRawAccessToken(token); setRawAccessRequired(false); setError('') }
      catch { setError('Google Drive authorization did not complete. Check the OAuth client ID and allowed JavaScript origin.') }
    }}>Authorize Drive</button>}<button onClick={() => setError('')} aria-label="Dismiss"><X size={16}/></button></div>}
  </main>

  if (path.length && !visible) return <main className="library">
    <header className="library-top">
      <button className="brand library-brand" onClick={returnToLanding}><Aperture className="brand-icon" size={20}/><span>DriveShow</span></button>
      <nav className="breadcrumbs" aria-label="Folder path">{path.map((entry, index) => <span className="crumb" key={entry.id}>{index > 0 && <ChevronRight size={14}/>}<button disabled={index === path.length - 1} onClick={() => navigateToFolder(index)}>{entry.name}</button></span>)}</nav>
      <div className="library-actions">{images.length > 0 && <button className="slideshow-start" disabled={authorizingSlideshow} title={rawAccessToken ? "Start slideshow" : "Authorize Google Drive and start slideshow"} onClick={() => void startSlideshow()}>{authorizingSlideshow ? <LoaderCircle className="spin" size={15}/> : <Play size={15} fill="currentColor"/>} {authorizingSlideshow ? "Authorizing…" : rawAccessToken ? "Start slideshow" : "Authorize & start"} <span>{images.length}</span></button>}<button className="open-another" onClick={returnToLanding}>Open another folder</button></div>
    </header>
    <section className="library-body">
      <div className="library-heading"><div className="eyebrow"><span className="eyebrow-line"/> GOOGLE DRIVE FOLDER</div><h1>{currentFolder?.name}</h1><p>{folders.length}{nextPageToken ? '+' : ''} {folders.length === 1 && !nextPageToken ? 'folder' : 'folders'}<span>/</span>{images.length}{nextPageToken ? '+' : ''} {images.length === 1 && !nextPageToken ? 'photo' : 'photos'} loaded</p></div>
      {error && <div className="library-error" role="alert">{error}</div>}
      {loading && <div className="library-loading"><LoaderCircle className="spin" size={17}/> Loading folder contents...</div>}
      {folders.length > 0 && <section className="library-section"><h2>Folders</h2><div className="folder-grid">{folders.map(item => <button className="folder-tile" key={item.id} disabled={loading} onClick={() => openFolder(item)}><FolderOpen size={22}/><span><strong>{item.name}</strong><small>Browse folder <ArrowRight size={12}/></small></span></button>)}</div></section>}
      {images.length > 0 && <section className="library-section photo-section"><div className="section-heading"><h2>Photos</h2><span>{images.length}{nextPageToken ? '+' : ''} loaded</span></div><div className="photo-grid">{visibleImages.map((item, index) => <button className={current === index ? 'grid-photo selected' : 'grid-photo'} key={item.id} aria-pressed={current === index} onClick={() => { setCurrent(index); startSlideshow() }}><DriveThumbnail image={item} className="grid-photo-image"/><span className="grid-photo-name" title={item.name}>{item.name}</span></button>)}</div>{visibleImageLimit < images.length && <button className="load-more-photos" onClick={() => setVisibleImageLimit(limit => Math.min(images.length, limit + 100))}>Show more loaded photos ({images.length - visibleImageLimit} remaining)</button>}</section>}
      {nextPageToken && <button className="load-more-photos" disabled={loadingMore} onClick={() => void loadNextPage()}>{loadingMore ? <><LoaderCircle className="spin" size={14}/> Loading next page…</> : 'Load next 100 Drive items'}</button>}
      {!loading && folders.length === 0 && images.length === 0 && <div className="library-empty">This folder is empty.</div>}
      {images.length > 0 && <div className="library-bottom"><span>Select a photo, then start a slideshow when you're ready.</span><button className="slideshow-start" disabled={authorizingSlideshow} title={rawAccessToken ? "Start slideshow" : "Authorize Google Drive and start slideshow"} onClick={() => void startSlideshow()}>{authorizingSlideshow ? <LoaderCircle className="spin" size={15}/> : <Play size={15} fill="currentColor"/>} {authorizingSlideshow ? "Authorizing…" : rawAccessToken ? "Start slideshow" : "Authorize & start"} <span>{images.length}</span></button></div>}
    </section>
  </main>

  return <main className="home"><nav className="nav"><a className="brand" href="#"><Aperture className="brand-icon" size={20}/><span>DriveShow</span></a><a className="nav-note" href="#how">A little more room to see</a></nav><section className="hero"><div className="hero-copy"><div className="eyebrow"><span className="eyebrow-line"/> A calmer kind of photo viewer</div><h1>Your photos,<br/><em>beautifully</em> displayed.</h1><p className="hero-description">A little more room to see the moments you have saved. Bring a Google Drive folder into a quieter, more considered slideshow.</p><form className="load-card" onSubmit={e => { e.preventDefault(); loadFolder() }}><label htmlFor="drive-url">SLIDESHOW VIEWER FOR GOOGLE DRIVE</label><div className="input-row"><FolderOpen size={18}/><input ref={input} id="drive-url" value={url} onChange={e => { setUrl(e.target.value); setError('') }} placeholder="Paste a folder link here"/><button disabled={loading} type="submit">{loading ? <LoaderCircle className="spin" size={17}/> : <>Browse folder <ArrowRight size={16}/></>}</button></div><p className="privacy-note"><Check className="privacy-check" size={13}/> Public folders only · No sign-in required</p>{error && <div className="home-error" role="alert">{error}</div>}</form><div className="sample-link"><span>Need a first look?</span><button onClick={() => { setCurrent(0); setSample(true); setPlaying(true); setError('') }}>Explore the sample slideshow <ArrowRight size={14}/></button></div><div className="folder-example">A Drive folder link looks like <code>drive.google.com/drive/folders/…</code></div></div><div className="hero-art" aria-label="A mountain landscape photo displayed in DriveShow"><div className="art-frame"><img src="https://images.unsplash.com/photo-1470770841072-f978cf4d019e?w=1400&q=90" alt="Mountain lake beneath the Dolomites"/><div className="art-overlay"/><div className="art-top"><span><Aperture size={13}/> DRIVESHOW</span><span>01 — 04</span></div><div className="art-caption"><div><small>FIELD NOTES · 2024</small><h3>Quiet places,<br/>kept close.</h3></div><div className="art-play"><Play size={15} fill="currentColor"/></div></div><div className="art-progress"><span/></div></div><div className="float-card"><Sparkles className="float-icon" size={16}/><div><strong>Made for the moment</strong><small>One photo at a time.</small></div></div><div className="art-index"><span>01</span><i/>04</div></div></section><section className="feature-row" id="how"><div className="feature"><span className="feature-number">01</span><div><strong>Drop in a folder</strong><p>Paste a public Drive link. That’s the whole setup.</p></div></div><div className="feature"><span className="feature-number">02</span><div><strong>Settle into the story</strong><p>Big, crisp photos with nothing in the way.</p></div></div><div className="feature"><span className="feature-number">03</span><div><strong>Stay in the moment</strong><p>Let the slideshow find its own gentle pace.</p></div></div></section><footer className="home-footer"><span>Designed for the photos worth revisiting.</span><span><span className="footer-dot"/> A little less interface. A little more image.</span></footer></main>
}
