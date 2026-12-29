---
name: verify
description: Load and check the Tweet to Markdown extension after a change to what it does. Not for docs or tests alone.
---

1. Needs: Playwright with its bundled Chromium, installed outside the repo. No services, no env vars. Branded Chrome
   ignores `--load-extension`, so use Chromium.
2. Start: a throwaway script outside the repo that calls `chromium.launchPersistentContext('', { headless: false, args:
   ['--headless=new', '--disable-extensions-except=<repo>', '--load-extension=<repo>'] })`. Ready when
   `.ttm-convert-btn` is attached.
3. Reach it: X answers headless browsers with 403, so fulfil every request with `context.route('**/*', ...)` and a small
   HTML page served at `https://x.com/<handle>/status/<id>` as `text/html; charset=utf-8`. Copy the structure X uses: an
   `<article>` with an exact permalink, a `div[dir=auto][lang]` text and a `div[role=group]` action row whose controls
   carry `data-engagement-action`. A video is a second `div[role=group]` placed before that row.
4. Check:
   - The button is in the action row, right before share, with and without a video.
   - A single click fills the textarea in `#ttm-panel-host`'s shadow root; a video becomes a `[video](permalink)` line.
   - Hostile text (`![p](url)`, `<img>`, a line-start fence, `!` before a link) comes out inert.
5. Stop: close the browser context.
