(function () {
  'use strict';

  const COLLECTING = 'Thread toplanıyor… (sayfa otomatik kayacak, lütfen bekleyin)';

  const ERRORS = {
    NOT_A_TWEET_PAGE: 'Bir tweet sayfasında (x.com/<kullanıcı>/status/<id>) olduğundan emin ol.',
    FOCAL_TWEET_NOT_FOUND: 'Bu sayfadaki tweet okunamadı. Sayfayı yenileyip tekrar dene; adres eski bir kullanıcı adı içeriyorsa güncel linkle dene.'
  };

  function focalArticle() {
    const id = TTM.pageStatusId();
    const arts = TTM.tweetArticles();
    if (id) {
      for (const art of arts) {
        const link = TTM.tweetPermalink(art);
        if (link && link.id === id) return art;
      }
    }
    return arts[0] || null; // fallback: first tweet
  }

  // A bar belongs to its nearest <article>: a tweet embedded in an Article body sits before
  // the Article's own bar in document order. On an Article's own page the Article is not
  // inside any <article>, so its bar is the one with no article around it.
  function actionBar() {
    const { SELECTORS } = TTM;
    const onArticlePage = TTM.isArticlePage();
    const owner = onArticlePage ? null : focalArticle();
    if (!owner && !onArticlePage) return null;
    return Array.from(document.querySelectorAll(SELECTORS.actionBar))
      .find((g) => g.closest(SELECTORS.tweet) === owner) || null;
  }

  function injectIntoFirstTweet() {
    if (!TTM.pageStatusId()) return; // tweet and Article pages only
    const bar = actionBar();
    if (!bar || bar.querySelector('.ttm-convert-btn')) return; // already injected
    const sample = bar.firstElementChild;   // X's reply cell — mirror its layout classes
    // The button goes right before share. The old UI ends the bar with the share cell; the
    // new one groups bookmark + share in a trailing wrapper, so the button joins that group.
    const share = bar.querySelector('[data-engagement-action="share"]') || bar.lastElementChild;
    const grouped = !!share && share.parentElement !== bar;
    const cell = document.createElement('div');
    // The reply cell is flex-1 with min-w-0, which would collapse to nothing in the wrapper.
    if (sample && !grouped) cell.className = sample.className;
    cell.style.display = 'flex';
    cell.style.alignItems = 'center';
    // X colours each action glyph on the icon itself, not on the bar, and the grey
    // differs per theme — copy it from a neighbour instead of hardcoding one.
    const ref = sample && sample.querySelector('svg');
    if (ref) cell.style.color = getComputedStyle(ref).fill;
    cell.appendChild(TTM.createButton(onConvertClick));
    if (share && share !== sample) share.parentElement.insertBefore(cell, share);
    else bar.appendChild(cell);
  }

  async function onConvertClick() {
    TTM.showPanel(COLLECTING, '', true);
    try {
      const thread = TTM.isArticlePage() ? TTM.scrapeArticlePage() : await TTM.scrapeThread({
        onProgress: (pct) => TTM.showProgress(COLLECTING, '%' + pct),
        shouldStop: TTM.isDismissed
      });
      if (!TTM.isDismissed()) TTM.showPanel(TTM.buildMarkdown(thread));
    } catch (err) {
      if (TTM.isDismissed()) return;   // the user closed the panel; the abort is not an error
      const code = (err && err.message) || String(err);
      TTM.showPanel(ERRORS[code] || ('Hata: ' + code));
    }
  }

  // Debounced observer: X is a SPA, the tweet re-renders on navigation.
  let timer = null;
  const schedule = () => { clearTimeout(timer); timer = setTimeout(injectIntoFirstTweet, 400); };
  new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
  schedule();
})();
