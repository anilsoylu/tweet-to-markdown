# Threat model

Tweet to Markdown is a Manifest V3 content script on `x.com` and `twitter.com`. It reads the rendered page and shows
Markdown in an in-page panel. It has no backend, accounts, stored data or runtime dependencies.

## What is worth protecting

- The user's logged-in X session: the script runs in that page and can click and read whatever the user can.
- Content only the user may see, such as posts from protected accounts.
- The user's clipboard and the downloaded `thread.md`, which get pasted into other tools.

## Who could attack it, and from where

- An author of a post, Article or link card: controls text, link targets, image alt text and code blocks.
- X's own page scripts: they share the DOM with the extension and can read or change the panel. X is trusted with
  its own content.
- A contributor or a compromised release: any code that ships runs in the user's X session.

## Trust boundaries

- X DOM to scraper (`src/scraper.js`, `src/article.js`): everything read here is untrusted.
- Markdown to panel (`src/ui.js`): untrusted text enters the extension's UI.
- Panel to clipboard or file: the output leaves the extension and is rendered by other software.

## Rules that must hold

1. No network calls: no `fetch`, `XMLHttpRequest`, `WebSocket`, `sendBeacon` or remote scripts in `src/`.
2. `manifest.json` requests no `permissions` or `host_permissions` and matches only `x.com` and `twitter.com`.
3. Untrusted text reaches the DOM only through `textContent` or `value`, never `innerHTML`, `insertAdjacentHTML`
   or `eval` (`src/ui.js`).
4. Links taken from post text, Articles and cards pass `isExternalLink`, which allows only `http` and `https`
   (`src/selectors.js`; used in `src/scraper.js` and `src/article.js`).
5. The only page controls the script clicks are buttons inside a post's text element (`expandTruncated` in
   `src/scraper.js`). It never likes, posts, follows or submits.
6. Copy and download run only on a user click (`src/ui.js`), and nothing is stored between pages.

## Out of scope

- A compromised browser, operating system or X itself, and other extensions with access to the same page.
- Whether a post's content is true or safe to follow.
