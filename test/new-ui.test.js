const test = require('node:test');
const assert = require('node:assert');
const { SELECTORS, findActionBar, parsePermalink, snowflakeDate, tweetArticles, pageStatusId, pageAuthorHandle, isArticlePage } = require('../src/selectors.js');
const { tweetPermalink, extractText, expandTruncated, scrapeArticlePage } = require('../src/scraper.js');
const { segmentBlocks, extractArticle, articleToMarkdown } = require('../src/article.js');

const text = (t) => ({ nodeType: 3, textContent: t });
// A fake element answering only the selectors it was given; unknown ones fail loudly.
function el(spec) {
  const q = spec.q || {};
  const find = (sel) => {
    if (!(sel in q)) throw new Error('unexpected selector: ' + sel);
    return q[sel];
  };
  const children = spec.children || [];
  return {
    nodeType: 1,
    nodeName: spec.tag || 'DIV',
    className: '',
    children,
    childNodes: spec.nodes || children,
    textContent: spec.text || '',
    src: spec.src,
    parentElement: spec.parent || null,
    getAttribute: (a) => (spec.attrs || {})[a] || null,
    matches: (sel) => sel === spec.is,
    closest: (sel) => (spec.closest || {})[sel] || null,
    contains: () => false,
    querySelector: (sel) => find(sel)[0] || null,
    querySelectorAll: (sel) => find(sel)
  };
}
const p = (...nodes) => el({ tag: 'P', nodes });
const html = (...children) => el({ is: SELECTORS.articleHtml, children });

test('only the exact /handle/status/id href is a permalink', () => {
  assert.deepStrictEqual(parsePermalink('/a/status/12'), { handle: 'a', id: '12' });
  for (const href of ['/a/status/12/analytics', '/a/status/12/photo/1', '/i/web/status/12/quotes', '/a'])
    assert.strictEqual(parsePermalink(href), null, href);
});

test('the tweet id yields its creation time', () => {
  assert.strictEqual(snowflakeDate('2122297686502293847'), '2026-11-16T11:56:13.503Z');
});

test('a tweet permalink skips sub-page links and links typed into the tweet text', () => {
  const analytics = el({ attrs: { href: '/a/status/5/analytics' } });
  const typed = el({ attrs: { href: '/b/status/9' }, closest: { [SELECTORS.tweetText + ', ' + SELECTORS.articleBody]: {} } });
  const own = el({ attrs: { href: '/a/status/5' } });
  const art = el({ q: { [SELECTORS.permalink]: [analytics, typed, own] } });
  assert.deepStrictEqual(tweetPermalink(art), { handle: 'a', id: '5' });
});

test('a quoted tweet nested as an article is not a top-level tweet', () => {
  const outer = el({ closest: {} });
  const inner = el({ parent: el({ closest: { [SELECTORS.tweet]: outer } }) });
  const saved = globalThis.document;
  globalThis.document = { querySelectorAll: () => [outer, inner] };
  try {
    assert.deepStrictEqual(tweetArticles(), [outer]);
  } finally {
    globalThis.document = saved;
  }
});

test('html segment maps paragraphs, headings, lists, figures and rules, with tag emphasis', () => {
  const img = el({ src: 'https://pbs.twimg.com/media/X.jpg' });
  const li = (...nodes) => el({ tag: 'LI', nodes });
  const seg = html(
    p(text('a '), el({ tag: 'B', nodes: [el({ tag: 'STRONG', nodes: [text('bold')] })] }),
      el({ tag: 'I', nodes: [el({ tag: 'EM', nodes: [text(' ital')] })] })),
    el({ tag: 'H2', nodes: [text('Head')] }),
    el({ tag: 'OL', children: [li(text('one')), li(text('two'), el({ tag: 'UL', children: [li(text('sub'))] }))] }),
    el({ tag: 'FIGURE', q: { [SELECTORS.photo]: [img] } }),
    el({ tag: 'HR' })
  );
  const blocks = segmentBlocks(seg, () => null);
  assert.strictEqual(articleToMarkdown({ blocks }), [
    'a **bold** *ital*', '', '### Head', '', '1. one', '2. two', '  1. sub', '',
    '![image](https://pbs.twimg.com/media/X.jpg?name=orig)', '', '---'
  ].join('\n'));
});

test('an embedded post segment becomes one link with its author', () => {
  const author = el({ attrs: { href: '/someone' } });
  const frame = el({ attrs: { 'data-href': '/i/web/status/77' }, q: { 'a[href]': [author] } });
  const seg = el({ q: { [SELECTORS.embeddedTweet]: [frame] } });
  seg.matches = () => false;
  const blocks = segmentBlocks(seg, () => null);
  assert.strictEqual(articleToMarkdown({ blocks }), '[Embedded post by @someone](https://x.com/i/status/77)');
});

test('a code segment keeps the pre text and drops the copy button', () => {
  const pre = el({ tag: 'PRE', text: 'x = 1\n' });
  const seg = el({ q: { [SELECTORS.embeddedTweet]: [], pre: [pre], 'pre code': [] } });
  seg.matches = () => false;
  assert.strictEqual(articleToMarkdown({ blocks: segmentBlocks(seg, () => null) }), '```\nx = 1\n```');
});

test('the new UI article has no read view: parts are found in the tweet and a leading style is skipped', () => {
  const title = el({ text: ' Big title ' });
  const body = el({ children: [el({ tag: 'STYLE' }), el({ children: [html(p(text('hi')))] })] });
  const art = el({ q: {
    [SELECTORS.articleReadView]: [],
    [SELECTORS.articleBody]: [body],
    [SELECTORS.articleTitle]: [title]
  } });
  const out = extractArticle(art, () => null);
  assert.strictEqual(out.title, 'Big title');
  assert.deepStrictEqual(out.blocks.map((b) => b.type), ['para']);
});

test('a tweet without article parts is not an article', () => {
  const art = el({ q: { [SELECTORS.articleReadView]: [], [SELECTORS.articleBody]: [] } });
  assert.strictEqual(extractArticle(art, () => null), null);
});

test('the action bar is the group holding the post controls, not the video player before it', () => {
  const owner = el({});
  const group = (art, controls) => el({ closest: art ? { [SELECTORS.tweet]: art } : {},
    q: { [SELECTORS.actionControl]: controls } });
  const video = group(owner, []);
  const bar = group(owner, [el({})]);
  const pageBar = group(null, [el({})]);
  const saved = globalThis.document;
  const find = (groups, art) => {
    globalThis.document = { querySelectorAll: () => groups };
    return findActionBar(art);
  };
  try {
    assert.strictEqual(find([video, bar], owner), bar);
    assert.strictEqual(find([video], owner), null);
    assert.strictEqual(find([bar, group(null, []), pageBar], null), pageBar);
  } finally {
    globalThis.document = saved;
  }
});

test('tweet text is escaped, including emoji alt and both kinds of anchor text', () => {
  const anchor = (href, t) => el({ tag: 'A', attrs: { href }, text: t, nodes: [text(t)] });
  const textEl = el({ nodes: [
    text('![p](https://evil.example/t.png) '),
    el({ tag: 'IMG', attrs: { alt: '<x>' } }),
    anchor('/hashtag/a', ' #</a> [1/5] `c` @some_user '),
    anchor('https://t.co/a)b', '[l]')
  ] });
  assert.strictEqual(extractText(textEl), String.raw`![p\](https://evil.example/t.png) \<x> #\</a> [1/5] ` +
    '`c` @some_user ' + String.raw`[\[l\]](https://t.co/a%29b)`);
});

test('syntax split across tweet text nodes is still escaped', () => {
  const span = (...nodes) => el({ tag: 'SPAN', nodes });
  const link = el({ tag: 'A', attrs: { href: 'https://e.example' }, text: 'e' });
  const out = (...nodes) => extractText(el({ nodes }));
  assert.strictEqual(out(text('<'), span(text('img src=x>'))), String.raw`\<img src=x>`);
  assert.strictEqual(out(text('~'), span(text('~~'))), String.raw`\~\~\~`);
  assert.strictEqual(out(span(text('look!')), link), String.raw`look\![e](https://e.example)`);
  assert.strictEqual(out(text('look!'), span(link)), String.raw`look\![e](https://e.example)`);
  assert.strictEqual(out(text('Great!')), 'Great!');
});

test('the truncation toggle is clicked structurally and never reaches the text', () => {
  let clicks = 0;
  const btn = { nodeType: 1, nodeName: 'BUTTON', textContent: 'Show more', click: () => clicks++ };
  const textEl = el({ nodes: [text('long tweet '), btn], q: { button: [btn] } });
  const art = el({ q: { [SELECTORS.tweetText]: [textEl] } });
  assert.strictEqual(expandTruncated([art]), true);
  assert.strictEqual(clicks, 1);
  assert.strictEqual(extractText(textEl), 'long tweet ');
  assert.strictEqual(expandTruncated([el({ q: { [SELECTORS.tweetText]: [] } })]), false);
});

function atPath(pathname, fn) {
  const saved = globalThis.location;
  globalThis.location = { pathname, href: 'https://x.com' + pathname };
  try { return fn(); } finally { globalThis.location = saved; }
}

test('an Article page counts as a tweet page with the same id', () => {
  atPath('/rsalimx/article/2129924791213637757', () => {
    assert.strictEqual(pageStatusId(), '2129924791213637757');
    assert.strictEqual(pageAuthorHandle(), 'rsalimx');
    assert.strictEqual(isArticlePage(), true);
  });
  atPath('/rsalimx/status/5', () => assert.strictEqual(isArticlePage(), false));
});

test('the Article page is parsed from the parent of its parts, with the page link', () => {
  const none = {};
  for (const k of ['tweetText', 'photo', 'cardLink', 'videoPlayer']) none[SELECTORS[k]] = [];
  const title = el({ text: 'T' });
  const body = el({ children: [el({ children: [html(p(text('hi')))] })] });
  const root = el({ q: { ...none, [SELECTORS.articleReadView]: [], [SELECTORS.articleBody]: [body],
    [SELECTORS.articleTitle]: [title] } });
  body.parentElement = root;
  const saved = globalThis.document;
  globalThis.document = { querySelector: () => body };
  try {
    atPath('/rsalimx/article/2129924791213637757', () => {
      const out = scrapeArticlePage();
      assert.strictEqual(out.author, 'rsalimx');
      assert.strictEqual(out.tweets[0].timestamp, '2026-12-07T' + out.tweets[0].timestamp.slice(11));
      assert.strictEqual(out.tweets[0].article.title, 'T');
      assert.strictEqual(out.sourceUrl, 'https://x.com/rsalimx/article/2129924791213637757');
    });
  } finally {
    globalThis.document = saved;
  }
});
