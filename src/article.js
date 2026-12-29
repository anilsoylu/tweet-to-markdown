(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const dep = isNode
    ? Object.assign({}, require('./selectors.js'), require('./escape.js'))
    : (root.TTM || {});
  const { SELECTORS, isExternalLink, toOriginalImage,
          escapeMarkdown, escapeLabel, encodeUrl, markdownLink, joinLink } = dep;

  const BLANK = { bold: false, italic: false, href: null };

  const computedStyle = (el) =>
    (typeof getComputedStyle === 'function' ? getComputedStyle(el) : null);

  // The old Draft.js body styles spans (computed weight/style); the new body uses tags.
  function emphasisOf(node, ctx, style) {
    const tag = node.nodeName;
    const tagged = {
      bold: ctx.bold || tag === 'B' || tag === 'STRONG',
      italic: ctx.italic || tag === 'I' || tag === 'EM',
      href: ctx.href
    };
    const cs = style(node);
    if (!cs) return tagged;
    return {
      bold: tagged.bold || parseInt(cs.fontWeight, 10) >= 700,
      italic: tagged.italic || cs.fontStyle === 'italic',
      href: ctx.href
    };
  }

  // Formatting is carried as per-run flags rather than markers so the serializer can
  // merge adjacent same-format runs; X splits one bold phrase across several spans.
  function runsFromNode(node, style, ctx, out) {
    if (node.nodeType === 3) out.push({ text: node.textContent, ...ctx });
    else if (node.nodeName === 'IMG') out.push({ text: node.getAttribute('alt') || '', ...ctx });
    else if (node.nodeName === 'BR') out.push({ text: '\n', ...ctx });
    else if (node.nodeName === 'A') {
      const href = node.getAttribute('href') || '';
      runsFrom(node, style, { ...ctx, href: isExternalLink(href) ? href : ctx.href }, out);
    } else runsFrom(node, style, emphasisOf(node, ctx, style), out);
  }

  function runsFrom(el, style, ctx, out) {
    for (const node of el.childNodes) runsFromNode(node, style, ctx, out);
    return out;
  }

  const runsOf = (el, style) => runsFrom(el, style, BLANK, []);
  const plainText = (el) => runsOf(el, () => null).map((r) => r.text).join('').trim();

  const listDepth = (li) => {
    const m = String(li.className).match(/depth(\d+)/);
    return m ? Number(m[1]) : 0;
  };

  function codeBlock(el) {
    const code = el.querySelector('pre code') || el.querySelector('pre');
    const lang = code && String(code.className).match(/language-([\w+-]+)/);
    return {
      type: 'code',
      lang: lang ? lang[1] : '',
      text: code ? code.textContent.replace(/\n+$/, '') : ''
    };
  }

  function tableBlock(table, style) {
    const rows = Array.from(table.querySelectorAll('tr'));
    const head = rows.find((tr) => tr.querySelector('th'));
    const cells = (tr) => Array.from(tr.children).map((c) => runsOf(c, style));
    return {
      type: 'table',
      header: head ? cells(head) : [],
      rows: rows.filter((tr) => tr !== head).map(cells)
    };
  }

  // New-UI body: semantic HTML, so the tag decides the block (no Draft.js class names).
  function listItems(list, style, depth, out) {
    for (const li of list.children) {
      const runs = [];
      const nested = [];
      for (const node of li.childNodes) {
        if (node.nodeName === 'UL' || node.nodeName === 'OL') nested.push(node);
        else runsFromNode(node, style, BLANK, runs);
      }
      out.push({ depth, runs });
      for (const sub of nested) listItems(sub, style, depth + 1, out);
    }
    return out;
  }

  function htmlBlocks(root, style) {
    const blocks = [];
    for (const el of root.children) {
      const tag = el.nodeName;
      if (/^H[1-6]$/.test(tag)) blocks.push({ type: 'heading', level: Number(tag[1]), text: plainText(el) });
      else if (tag === 'UL' || tag === 'OL') {
        blocks.push({ type: 'list', ordered: tag === 'OL', items: listItems(el, style, 0, []) });
      } else if (tag === 'HR') blocks.push({ type: 'rule' });
      else if (tag === 'PRE') blocks.push(codeBlock(el));
      else if (tag === 'TABLE') blocks.push(tableBlock(el, style));
      else if (tag === 'BLOCKQUOTE') blocks.push({ type: 'quote', blocks: htmlBlocks(el, style) });
      else if (tag === 'FIGURE') {
        blocks.push(...Array.from(el.querySelectorAll(SELECTORS.photo))
          .map((img) => ({ type: 'image', url: toOriginalImage(img.src) })));
      } else {
        const runs = runsOf(el, style);
        if (runs.map((r) => r.text).join('').trim()) blocks.push({ type: 'para', runs });
      }
    }
    return blocks;
  }

  // One segment of the new body: prose (html), an embedded post, or a code block.
  function segmentBlocks(el, style) {
    if (el.matches(SELECTORS.articleHtml)) return htmlBlocks(el, style);
    const frame = el.querySelector(SELECTORS.embeddedTweet);
    if (frame) {
      const id = (frame.getAttribute('data-href') || '').match(/\/status\/(\d+)/);
      if (!id) return [];
      const author = Array.from(frame.querySelectorAll('a[href]'))
        .map((a) => (a.getAttribute('href') || '').match(/^\/(?!i\/)([^/]+)$/))
        .find(Boolean);
      return [{ type: 'embed', id: id[1], handle: author ? author[1] : '' }];
    }
    return el.querySelector('pre') ? [codeBlock(el)] : [];
  }

  function blocksFrom(el, style) {
    const heading = el.querySelector('h1, h2');
    if (heading) {
      return [{ type: 'heading', level: heading.nodeName === 'H1' ? 1 : 2, text: plainText(heading) }];
    }
    const ordered = el.classList.contains('public-DraftStyleDefault-ol');
    if (ordered || el.classList.contains('public-DraftStyleDefault-ul')) {
      const items = Array.from(el.querySelectorAll('li'))
        .map((li) => ({ depth: listDepth(li), runs: runsOf(li, style) }));
      return [{ type: 'list', ordered, items }];
    }
    if (el.querySelector(SELECTORS.articleCodeBlock)) return [codeBlock(el)];
    const table = el.querySelector('table');
    if (table) return [tableBlock(table, style)];
    // Must match the photo selector, not a bare img: X renders emoji as <img> in prose.
    const photos = Array.from(el.querySelectorAll(SELECTORS.photo));
    if (photos.length) return photos.map((img) => ({ type: 'image', url: toOriginalImage(img.src) }));
    const runs = runsOf(el, style);
    return runs.map((r) => r.text).join('').trim() ? [{ type: 'para', runs }] : [];
  }

  function extractArticle(article, style) {
    // The old UI wraps the article in a read view; the new one has only the parts.
    const view = article.querySelector(SELECTORS.articleReadView);
    const scope = view || article;
    const body = scope.querySelector(SELECTORS.articleBody);
    if (!view && !body) return null;
    const titleEl = scope.querySelector(SELECTORS.articleTitle);
    // The new body also holds a <style> before its segment container.
    const container = body && Array.from(body.children).find((c) => c.nodeName !== 'STYLE');
    const walk = view ? blocksFrom : segmentBlocks;
    const st = style || computedStyle;
    const blocks = [];
    if (container) {
      for (const el of container.children) blocks.push(...walk(el, st));
    }
    return { title: titleEl ? titleEl.textContent.trim() : '', blocks };
  }

  function mergeRuns(runs) {
    const out = [];
    for (const r of runs || []) {
      if (!r.text) continue;
      const prev = out[out.length - 1];
      if (prev && prev.bold === !!r.bold && prev.italic === !!r.italic && (prev.href || null) === (r.href || null)) {
        prev.text += r.text;
      } else out.push({ text: r.text, bold: !!r.bold, italic: !!r.italic, href: r.href || null });
    }
    return out;
  }

  function renderRun(r) {
    let out = r.href ? escapeLabel(r.text) : escapeMarkdown(r.text);
    if (r.bold || r.italic) {
      // Whitespace between a marker and its text stops most parsers closing the span.
      const [, lead, core, tail] = out.match(/^(\s*)([\s\S]*?)(\s*)$/);
      if (core) {
        let mid = r.italic ? '*' + core + '*' : core;
        if (r.bold) mid = '**' + mid + '**';
        out = lead + mid + tail;
      }
    }
    return r.href ? '[' + out + '](' + encodeUrl(r.href) + ')' : out;
  }

  const renderRuns = (runs) => mergeRuns(runs)
    .reduce((out, r) => (r.href ? joinLink(out, renderRun(r)) : out + renderRun(r)), '');
  const inlineOneLine = (runs) => renderRuns(runs).replace(/\s*\n+\s*/g, ' ').trim();

  function listLines(block) {
    const counters = [];
    return block.items.map((it) => {
      const depth = it.depth || 0;
      counters.length = depth + 1;
      counters[depth] = (counters[depth] || 0) + 1;
      const marker = block.ordered ? counters[depth] + '.' : '-';
      return '  '.repeat(depth) + marker + ' ' + inlineOneLine(it.runs);
    });
  }

  function tableLines(block) {
    const rows = block.rows || [];
    const width = Math.max(block.header ? block.header.length : 0, ...rows.map((r) => r.length), 0);
    if (!width) return [];
    const line = (cells) => '| ' + Array.from({ length: width },
      (_, i) => inlineOneLine(cells[i] || []).replace(/\|/g, '\\|')).join(' | ') + ' |';
    return [line(block.header || []), '| ' + Array(width).fill('---').join(' | ') + ' |', ...rows.map(line)];
  }

  function renderBlocks(blocks) {
    const lines = [];
    for (const b of blocks) {
      if (b.type === 'heading') lines.push('#'.repeat(b.level + 1) + ' ' + escapeMarkdown(b.text));
      else if (b.type === 'para') lines.push(renderRuns(b.runs));
      else if (b.type === 'image') lines.push('!' + markdownLink('image', b.url));
      else if (b.type === 'code') {
        // A body holding its own ``` line would close the fence early, so outrun it.
        const longest = (b.text.match(/`+/g) || []).reduce((n, r) => Math.max(n, r.length), 0);
        const fence = '`'.repeat(Math.max(3, longest + 1));
        lines.push(fence + (b.lang || '') + '\n' + b.text + '\n' + fence);
      }
      else if (b.type === 'list') lines.push(listLines(b).join('\n'));
      else if (b.type === 'table') lines.push(tableLines(b).join('\n'));
      else if (b.type === 'rule') lines.push('---');
      else if (b.type === 'embed') {
        const label = 'Embedded post' + (b.handle ? ' by @' + b.handle : '');
        lines.push(markdownLink(label, 'https://x.com/i/status/' + b.id));
      } else if (b.type === 'quote') {
        lines.push(renderBlocks(b.blocks).split('\n').map((l) => ('> ' + l).trim()).join('\n'));
      } else continue;
      lines.push('');
    }
    return lines.join('\n').trim();
  }

  function articleToMarkdown(art) {
    if (!art || !Array.isArray(art.blocks) || art.blocks.length === 0) return '';
    return renderBlocks(art.blocks);
  }

  const api = { extractArticle, articleToMarkdown, renderRuns, blocksFrom, segmentBlocks };
  if (isNode) module.exports = api;
  root.TTM = root.TTM || {};
  Object.assign(root.TTM, api);
})(typeof globalThis !== 'undefined' ? globalThis : this);
