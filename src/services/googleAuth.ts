type TokenResponse = { access_token?: string; error?: string; error_description?: string }
type TokenClient = { requestAccessToken: (options?: { prompt?: string }) => void }
type GoogleIdentity = {
  accounts: {
    oauth2: {
      initTokenClient: (options: {
        client_id: string
        scope: string
        callback: (response: TokenResponse) => void
        error_callback?: (error: { type?: string; message?: string }) => void
      }) => TokenClient
    }
  }
}

declare global {
  interface Window { google?: GoogleIdentity }
}

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID ?? ''
const GIS_URL = 'https://accounts.google.com/gsi/client'

let loadPromise: Promise<void> | undefined
function loadGoogleIdentity(): Promise<void> {
  if (window.google?.accounts.oauth2) return Promise.resolve()
  if (!loadPromise) loadPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GIS_URL}"]`)
    const script = existing ?? document.createElement('script')
    script.src = GIS_URL
    script.async = true
    script.defer = true
    script.onload = () => resolve()
    script.onerror = () => reject(new Error('GOOGLE_SIGN_IN_LOAD_FAILED'))
    if (!existing) document.head.appendChild(script)
  })
  return loadPromise
}

export function prepareGoogleIdentity(): Promise<void> {
  if (!CLIENT_ID) return Promise.resolve()
  return loadGoogleIdentity()
}

export async function requestDriveAccessToken(): Promise<string> {
  if (!CLIENT_ID) throw new Error('MISSING_OAUTH_CLIENT_ID')
  await loadGoogleIdentity()
  return new Promise((resolve, reject) => {
    const client = window.google?.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: 'https://www.googleapis.com/auth/drive',
      callback: response => response.access_token ? resolve(response.access_token) : reject(new Error(response.error_description || response.error || 'GOOGLE_SIGN_IN_FAILED')),
      error_callback: error => reject(new Error(error.message || error.type || 'GOOGLE_SIGN_IN_FAILED')),
    })
    if (!client) { reject(new Error('GOOGLE_SIGN_IN_UNAVAILABLE')); return }
    client.requestAccessToken({ prompt: '' })
  })
}
