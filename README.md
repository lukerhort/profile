# profile

Luke Horton's personal site: **www.lukehorton.me**

Next.js (App Router) + TypeScript + Tailwind CSS v4, GSAP ScrollTrigger + Lenis smooth scroll, exported as a fully static site.

## Develop

```bash
npm install
npm run dev        # http://localhost:3000
npm run build      # static export -> ./out
npm start          # serve ./out locally
```

## Editing content

All copy lives in [`lib/content.ts`](lib/content.ts). The e2e suite fails if the text `TODO` appears anywhere on the rendered page.

## Media

- **Hero video/image:** put `hero.mp4` (optional `hero.webm`) and/or `hero.jpg` in `public/media/`. They're picked up automatically at build time; without them a starfield placeholder is shown.
- **Photos:** originals live in `assets/photos/` (not served). Web-sized WebP copies are generated into `public/images/` by `node scripts/optimize-images.mjs` (edit the job list in that script to add more).
- **Resume:** the canonical file is `public/Luke-Horton-Resume.pdf` (`site.resume`). A copy is kept at the old filename so old links keep working; update both when the resume changes.

## Deploy

**GitHub Pages (current host):** `.github/workflows/deploy.yml` builds and publishes `./out` on every push to `main`.
One-time setup: repo **Settings → Pages → Build and deployment → Source: GitHub Actions**. The custom domain is kept via `public/CNAME`.

**Vercel:** import the repo; framework preset Next.js, no settings needed (output is static).

The previous hand-written site is kept for reference in `legacy/index.html` (not deployed).

## Tests and social card

- `npm run test:e2e` builds the static export and runs the Playwright suite (desktop + mobile Chromium); `npm run test:e2e:only` skips the build and tests the existing `./out`. First run: `npx playwright install chromium`.
- Set `E2E_PORT` (default 4173) to give a checkout its own test server, e.g. to run two checkouts at once: `E2E_PORT=4273 npm run test:e2e:only`. With it set, an existing server is never reused.
- `npm run og` regenerates `public/og.png` (1200x630) via `scripts/generate-og.mjs`.
- The deploy workflow runs the e2e suite before publishing; if it fails nothing is deployed, and the Playwright report and test results are uploaded as a workflow artifact.

