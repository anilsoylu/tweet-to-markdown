(function (root) {
  'use strict';

  // ── The ONLY place X-specific selectors live. Fix breakage here. ──────────
  const SELECTORS = {
    // Each entry unions the old data-testid UI with the rewritten one (Tailwind, no
    // data-testid), which X is rolling out gradually. A quoted tweet is an <article> there,
    // so use tweetArticles() rather than querying this directly.
    tweet: 'article',
    tweetText: 'div[data-testid="tweetText"], div[dir="auto"][lang]',
    // Candidates for a tweet's own permalink; parsePermalink picks the exact one.
    permalink: 'a[href*="/status/"]',
    // Bare media URLs only: profile_images (avatars) must stay out.
    photo: 'div[data-testid="tweetPhoto"] img, img[src*="pbs.twimg.com/media/"]',
    videoPlayer: 'div[data-testid="videoPlayer"], div[data-testid="videoComponent"], video',
    actionBar: 'div[role="group"]',
    actionControl: '[data-engagement-action], [data-testid="reply"]',
    cardLink: '[data-testid="card.wrapper"] a[href], a[data-testid="card.wrapper"][href]',
    quotedTweet: 'div[role="link"][tabindex]',
    articleReadView: '[data-testid="twitterArticleReadView"]',
    articleTitle: '[data-testid="twitter-article-title"], [data-article-part="title"]',
    articleBody: '[data-testid="longformRichTextComponent"], [data-article-part="body"]',
    // New-UI article body segments, in document order.
    articleHtml: '[data-article-body-html]',
    embeddedTweet: '[data-slot="embedded-tweet-frame"]',
    articleCodeBlock: '[data-testid="markdown-code-block"]'
  };

  // Parse "/handle/status/12345" from a permalink href. Returns {handle, id} or null.
  // Exact match only: /status/ID/analytics, /quotes and /photo/1 sit beside it on a tweet.
  function parsePermalink(href) {
    if (!href) return null;
    const m = href.match(/^\/([^/]+)\/status\/(\d+)$/);
    return m ? { handle: m[1], id: m[2] } : null;
  }

  // A tweet id is a snowflake: the creation time (ms since X's epoch) sits above 22 bits.
  // Reading it from the id works on both UIs; the new one has no <time datetime>.
  function snowflakeDate(id) {
    return new Date(Number(BigInt(id) >> 22n) + 1288834974657).toISOString();
  }

  // Top-level tweets only: the new UI nests a quoted tweet as an <article> in its quoter.
  function tweetArticles() {
    return Array.from(document.querySelectorAll(SELECTORS.tweet))
      .filter((art) => !(art.parentElement && art.parentElement.closest(SELECTORS.tweet)));
  }

  // The author whose self-thread we capture = the handle in the page URL.
  // Tweet page URL is always /<handle>/status/<id>.
  function pageAuthorHandle() {
    const m = location.pathname.match(/^\/([^/]+)\/(?:status|article)\/\d+/);
    return m ? m[1] : null;
  }

  // True for off-platform links (the ones worth capturing: github.com, t.co, …).
  // Excludes x.com / twitter.com internal links (mentions, hashtags, permalinks).
  function isExternalLink(href) {
    return /^https?:\/\//i.test(href) && !/^https?:\/\/(www\.)?(x|twitter|mobile\.twitter)\.com\//i.test(href);
  }

  // The focal tweet's numeric id from the page URL (/<handle>/status/<id>).
  // An X Article's own page (/<handle>/article/<id>) carries the same id as its status.
  function pageStatusId() {
    const m = location.pathname.match(/^\/[^/]+\/(?:status|article)\/(\d+)/);
    return m ? m[1] : null;
  }

  const isArticlePage = () => /^\/[^/]+\/article\/\d+/.test(location.pathname);

  function toOriginalImage(url) {
    try {
      const u = new URL(url);
      if (u.hostname === 'pbs.twimg.com') u.searchParams.set('name', 'orig');
      return u.toString();
    } catch { return url; }
  }

  // A bar belongs to its nearest <article>: a tweet embedded in an Article body sits before
  // the Article's own bar in document order. On an Article's own page the Article is not
  // inside any <article>, so its bar is the one with no article around it (owner null).
  // The control check: X's video player is a role=group too, and comes before the bar.
  function findActionBar(owner) {
    return Array.from(document.querySelectorAll(SELECTORS.actionBar))
      .find((g) => g.closest(SELECTORS.tweet) === owner && g.querySelector(SELECTORS.actionControl)) || null;
  }

  const api = { findActionBar, SELECTORS, parsePermalink, snowflakeDate, tweetArticles, pageAuthorHandle, isExternalLink, pageStatusId, isArticlePage, toOriginalImage };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.TTM = root.TTM || {};
  Object.assign(root.TTM, api);
})(typeof globalThis !== 'undefined' ? globalThis : this);
