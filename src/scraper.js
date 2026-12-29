(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const dep = isNode
    ? Object.assign({}, require('./selectors.js'), require('./escape.js'), require('./article.js'))
    : (root.TTM || {});
  const { SELECTORS, parsePermalink, snowflakeDate, tweetArticles, pageAuthorHandle, isExternalLink, pageStatusId,
          toOriginalImage, extractArticle,
          escapeMarkdown, markdownLink, joinLink } = dep;

  // Reconstruct tweet text from the tweetText node, preserving emoji and newlines.
  // Returns Markdown. Text is escaped a whole stretch at a time, not per node, so that
  // syntax split across nodes is still seen.
  function extractText(el) {
    if (!el) return '';
    let out = '';
    let raw = '';
    const walk = (parent) => {
      for (const node of parent.childNodes) {
        if (node.nodeType === 3 /* TEXT_NODE */) raw += node.textContent;
        else if (node.nodeName === 'IMG') raw += node.getAttribute('alt') || '';
        else if (node.nodeName === 'BR') raw += '\n';
        else if (node.nodeName === 'BUTTON') continue; // the truncation "Show more" toggle
        else if (node.nodeName === 'A') {
          const href = node.getAttribute('href') || '';
          if (isExternalLink(href)) {
            out = joinLink(out + escapeMarkdown(raw), markdownLink(node.textContent, href));
            raw = '';
          } else raw += node.textContent;
        } else walk(node); // SPAN/DIV/etc.
      }
    };
    walk(el);
    return out + escapeMarkdown(raw);
  }

  // Elements of this tweet only — a quoted tweet embeds a full copy of every selector.
  // The frame may itself sit inside a feed-entry wrapper that is also a role=link, so only
  // a frame within this article counts.
  const own = (article, selector) => Array.from(article.querySelectorAll(selector)).filter((el) => {
    const frame = el.closest(SELECTORS.quotedTweet);
    return !frame || !article.contains(frame);
  });

  // The permalink is the anchor whose href is exactly /handle/status/ID. Links typed into
  // the text or an article body can point at other tweets, so they are skipped.
  function tweetPermalink(article) {
    const prose = SELECTORS.tweetText + ', ' + SELECTORS.articleBody;
    for (const a of own(article, SELECTORS.permalink)) {
      const link = parsePermalink(a.getAttribute('href'));
      if (link && !a.closest(prose)) return link;
    }
    return null;
  }

  // The article page has no permalink anchor, so its caller supplies the link.
  function parseTweet(article, link = tweetPermalink(article)) {
    if (!link) return null; // tweets without a parseable permalink are skipped
    const textEl = own(article, SELECTORS.tweetText)[0];
    // An article's inline photos are emitted by the block walk in their own positions;
    // only the cover, which sits outside the body, belongs in `images`.
    const images = own(article, SELECTORS.photo)
      .filter((img) => !img.closest(SELECTORS.articleBody))
      .map((img) => toOriginalImage(img.src));
    const links = [];
    const seenHref = new Set();
    for (const a of own(article, SELECTORS.cardLink)) {
      const href = a.href; // absolute
      if (!isExternalLink(href) || seenHref.has(href)) continue;
      seenHref.add(href);
      const label = (a.getAttribute('aria-label') || a.textContent || href).trim();
      links.push({ text: label || href, href });
    }
    return {
      id: link.id,
      handle: link.handle,
      text: extractText(textEl).trim(),
      article: extractArticle(article),
      images,
      links,
      hasVideo: own(article, SELECTORS.videoPlayer).length > 0,
      permalink: 'https://x.com/' + link.handle + '/status/' + link.id,
      timestamp: snowflakeDate(link.id)
    };
  }

  // Resolve as soon as the DOM stops changing instead of after a flat wait: X mounts
  // tweets and article images lazily, so most of a fixed wait was idle time.
  function settle(capMs, quietMs) {
    return new Promise((resolve) => {
      let quiet, cap, obs;
      const done = () => { obs.disconnect(); clearTimeout(quiet); clearTimeout(cap); resolve(); };
      const restart = () => { clearTimeout(quiet); quiet = setTimeout(done, quietMs); };
      obs = new MutationObserver(restart);
      obs.observe(document.body, { childList: true, subtree: true });
      cap = setTimeout(done, capMs);
      restart();
    });
  }

  // The new UI cuts a long tweet short and leaves a button inside the text element; the
  // rest of the text is not in the DOM until it is clicked. Structural, not by label,
  // because the label is localized. Returns whether anything was clicked.
  function expandTruncated(articles) {
    let clicked = false;
    for (const art of articles) {
      for (const textEl of own(art, SELECTORS.tweetText)) {
        for (const btn of textEl.querySelectorAll('button')) { btn.click(); clicked = true; }
      }
    }
    return clicked;
  }

  // Re-reading a tweet must never trade a parse that saw images for one that saw fewer:
  // X can unmount media that was mounted earlier in the descent.
  const betterParse = (prev, next) => (next.images.length >= prev.images.length ? next : prev);

  function scrollPercent() {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    if (max <= 0) return 100;
    return Math.max(0, Math.min(100, Math.round((window.scrollY / max) * 100)));
  }

  // Scroll-and-accumulate to defeat virtualization. Captures the contiguous run
  // of tweets authored by `author`, stopping once a different author's tweet
  // appears below the author run (the thread boundary).
  async function scrapeThread(opts) {
    const o = opts || {};
    const maxScrolls = o.maxScrolls || 60;
    const settleMs = o.settleMs || 700;
    const quietMs = o.quietMs || 150;
    const onProgress = o.onProgress;
    const shouldStop = o.shouldStop;
    const author = pageAuthorHandle();
    if (!author) throw new Error('NOT_A_TWEET_PAGE');
    const authorLc = author.toLowerCase();

    const byId = new Map();
    let foreignAfterAuthor = false;
    let stable = 0;
    const startY = window.scrollY;

    try {
      for (let i = 0; i < maxScrolls && !foreignAfterAuthor && stable < 3; i++) {
        // Throw rather than break: the finally then restores the scroll at once, and a
        // half-collected thread never reaches the focal-tweet check below.
        if (shouldStop && shouldStop()) throw new Error('ABORTED');
        const before = byId.size;
        // Expanded before the parse, so a tweet is never stored in its truncated form.
        let arts = tweetArticles();
        if (expandTruncated(arts)) { await settle(settleMs, quietMs); arts = tweetArticles(); }
        for (const art of arts) {
          // Permalink first: it is cheap, and re-parsing a known tweet every scroll pass
          // would re-walk an article body of thousands of nodes for nothing.
          const link = tweetPermalink(art);
          if (!link) continue;
          if (link.handle.toLowerCase() === authorLc) {       // #4: case-insensitive
            if (byId.has(link.id)) continue;
            byId.set(link.id, { ...parseTweet(art), order: byId.size });
          } else if (byId.size > 0) {
            foreignAfterAuthor = true;                        // #2: stop AT the boundary
            break;                                            //     within this pass too
          }
        }
        const grew = byId.size !== before;
        const atBottom = (window.innerHeight + window.scrollY) >= (document.documentElement.scrollHeight - 200);
        stable = (!grew && atBottom) ? stable + 1 : 0;        // #3: only count no-growth at page bottom
        window.scrollBy(0, window.innerHeight * 0.85);
        if (onProgress) onProgress(scrollPercent());
        await settle(settleMs, quietMs);
      }
      // Each tweet keeps its first parse, which on an Article is taken before X has
      // mounted a single one of its lazily loaded images. Re-read what is still mounted.
      for (const art of tweetArticles()) {
        const link = tweetPermalink(art);
        const prev = link && byId.get(link.id);
        if (!prev) continue;
        byId.set(link.id, { ...betterParse(prev, parseTweet(art)), order: prev.order });
      }
    } finally {
      window.scrollTo(0, startY);
    }
    // Missing the tweet the URL points at means we latched onto the wrong run of
    // tweets — a plausible-looking wrong thread is worse than an error.
    if (!byId.has(pageStatusId())) throw new Error('FOCAL_TWEET_NOT_FOUND');

    const tweets = [...byId.values()].sort((a, b) => a.order - b.order)
      .map(({ order, ...rest }) => rest);
    return {
      author: tweets[0].handle,                             // canonical casing from the tweet
      sourceUrl: location.href.split('?')[0],
      tweets
    };
  }

  // /<handle>/article/<id>: the Article is rendered whole and outside any <article>, so
  // there is nothing to scroll for. Everything else goes through the usual parse.
  function scrapeArticlePage() {
    const author = pageAuthorHandle();
    const id = pageStatusId();
    const body = document.querySelector(SELECTORS.articleBody);
    if (!author || !id || !body) throw new Error('FOCAL_TWEET_NOT_FOUND');
    // Cover, title and body share a parent; the rest of the page (sidebar) stays out.
    const tweet = parseTweet(body.parentElement, { handle: author, id });
    return { author, sourceUrl: location.href.split('?')[0], tweets: [tweet] };
  }

  const api = { toOriginalImage, extractText, tweetPermalink, parseTweet, scrapeThread, scrapeArticlePage, expandTruncated, betterParse };
  if (isNode) module.exports = api;
  root.TTM = root.TTM || {};
  Object.assign(root.TTM, api);
})(typeof globalThis !== 'undefined' ? globalThis : this);
