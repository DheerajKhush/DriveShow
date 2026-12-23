<div align="center">

![DriveShow](https://capsule-render.vercel.app/api?type=waving&color=0:0D1117,100:6C5CE7&height=180&section=header&text=DriveShow&fontColor=ffffff&fontSize=52&desc=Photo%20slideshows%20for%20shared%20Google%20Drive%20folders&descSize=18&descAlignY=68)

**Paste a shared Google Drive folder link and get a fast, clean slideshow, including camera RAW files.**

**[Live demo → dheerajkhush.github.io/DriveShow](https://dheerajkhush.github.io/DriveShow/)** (try the built-in sample slideshow)

![React](https://img.shields.io/badge/React_19-6C5CE7?style=flat-square&logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-6C5CE7?style=flat-square&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-6C5CE7?style=flat-square&logo=vite&logoColor=white)
![Tailwind](https://img.shields.io/badge/Tailwind_CSS-6C5CE7?style=flat-square&logo=tailwindcss&logoColor=white)
![WebAssembly](https://img.shields.io/badge/WebAssembly-6C5CE7?style=flat-square&logo=webassembly&logoColor=white)

![License](https://img.shields.io/badge/license-MIT-6C5CE7?style=flat-square)
![CI](https://github.com/DheerajKhush/DriveShow/actions/workflows/ci.yml/badge.svg)

</div>

## Why

Google Drive is a poor photo viewer: slow thumbnails, no real slideshow, and no way to open Sony ARW or other RAW files. DriveShow runs entirely in the browser, lists a shared folder through the Drive API and plays it as a slideshow.

## Features

- Open any "Anyone with the link" Drive folder by URL, with breadcrumbs and nested folder browsing.
- RAW decoding in the browser (Sony ARW and other camera formats) via `libraw-wasm`. Files are decoded locally and never sent to a conversion service.
- Slideshow with play/pause, timed transitions, speed settings, shuffle and loop.
- Zoom, fullscreen, keyboard navigation and touch swipe.
- Original downloads and move-to-Trash through Google authorization.
- On-demand 100-item paging for large folders; settings persist locally.
- Built-in sample slideshow that works without an API key.

<p align="center">
  <img src="docs/landing.jpg" alt="DriveShow landing page" width="48%" />
  <img src="docs/slideshow.jpg" alt="DriveShow slideshow view with the built-in sample photos" width="48%" />
</p>

## Tech stack

React 19, TypeScript, Vite, Tailwind CSS 4, Zustand, Framer Motion, `libraw-wasm`, Vitest.

## Architecture

```mermaid
%%{init: {'theme':'dark','themeVariables':{'primaryColor':'#6C5CE7','primaryTextColor':'#fff','lineColor':'#6C5CE7'}}}%%
flowchart LR
  U[Folder URL] --> P[URL parser]
  P --> D[Drive API v3]
  D --> S[Zustand store]
  S --> V[Slideshow viewer]
  D --> R[libraw-wasm worker]
  R --> V
  A[Google OAuth] --> D
```

## Getting started

Prerequisites: Node.js 20.19+ or 22.12+ and a Google Cloud project.

```sh
git clone https://github.com/DheerajKhush/DriveShow.git
cd DriveShow
npm ci
cp .env.example .env.local
npm run dev
```

### Bring your own Google keys

DriveShow ships with no credentials. Create your own:

1. In [Google Cloud Console](https://console.cloud.google.com/), create a project and enable the **Google Drive API**.
2. Under **APIs & Services > Credentials**, create an **API key**. Restrict it to the Drive API and to **HTTP referrers** (`http://localhost:5173/*` and your deployed domain). Browser keys are visible to visitors, so referrer restriction is what protects it.
3. Create a **Web application OAuth client**. Add `http://localhost:5173` and your deployed origin as authorized JavaScript origins. Never use or commit a client secret.
4. Configure the consent screen for the `https://www.googleapis.com/auth/drive` scope (needed for original downloads and Trash).
5. Put the values in `.env.local`:

```sh
VITE_GOOGLE_DRIVE_API_KEY=your_api_key_here
VITE_GOOGLE_CLIENT_ID=your_web_oauth_client_id.apps.googleusercontent.com
```

`.env*` files are git-ignored; only `.env.example` is tracked. Share your Drive folder as **Anyone with the link: Viewer**.

### Deploy

The live demo is deployed from `main` to GitHub Pages by `.github/workflows/deploy.yml` (Vite `base` is `/DriveShow/`). To browse your own folders on your fork, add `VITE_GOOGLE_DRIVE_API_KEY` (and optionally `VITE_GOOGLE_CLIENT_ID`) as repository secrets, then add your Pages domain to the API key referrers and OAuth origins. Vercel and Netlify work too: set `base` back to `/`.

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Development server |
| `npm test` | Unit tests |
| `npm run build` | Type-check and production build |
| `npm run preview` | Serve the production build |

## Limitations

- API keys can list public folders but cannot authorize every original download. RAW files returning 401/403 trigger the Google authorization prompt, and you need access to the source file.
- The live demo's Google sign-in (needed only for RAW originals that the API key cannot download) runs in Google's OAuth **Testing** mode, so only approved test users can authorize. The built-in sample slideshow and listings of public folders work without signing in. To use RAW originals on your own deployment, create your own Google Cloud OAuth client.
- Each view lists direct children of a folder; use tiles and breadcrumbs for nested folders.

## Roadmap

- [x] RAW decode in the browser
- [x] Slideshow, zoom, swipe, shuffle, loop
- [x] Screenshots
- [ ] Demo GIF
- [ ] Installable PWA
- [ ] Optional EXIF overlay

## License

MIT, see [LICENSE](LICENSE).

---
Built by [Dheeraj Khushalani](https://github.com/DheerajKhush) · [LinkedIn](https://www.linkedin.com/in/dheeraj-khushalani) · [Medium](https://medium.com/@dheerajkhushalani2000)
