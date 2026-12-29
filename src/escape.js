(function (root) {
  'use strict';

  // The output is often read as plain text, so only what can go live is escaped: images,
  // links, HTML and fences that would swallow the rest of the document.

  // The author's own backslashes before a target are doubled, or they would cancel ours.
  const escapeAt = (text, target) => text.replace(target,
    (m, before, slashes, chars) => before + slashes + slashes + chars.replace(/./g, '\\$&'));

  // Also behind quote and list markers, where a fence opens all the same.
  const FENCE = /^((?: {0,3}(?:>|[*+-] |\d{1,9}[.)] ))* {0,3})(\\*)(`{3,}|~{3,})/gm;
  // At the end of the string too: whatever is appended next may complete the link or tag.
  const TEXT = /()(\\*)(\](?=[([:]|$)|<(?=[a-z/!?]|$))/gi;
  // In a label any bracket could unbalance the link around it.
  const LABEL = /()(\\*)([[\]]|<(?=[a-z/!?]|$))/gi;

  const escapeMarkdown = (text) => escapeAt(escapeAt(String(text), FENCE), TEXT);
  const escapeLabel = (text) => escapeAt(escapeAt(String(text), FENCE), LABEL).replace(/\\+$/, '$&$&');

  // Whatever could end a link destination early; existing %xx stays as it is.
  const encodeUrl = (url) => String(url).replace(/[\x00-\x20\x7f()<>\\]/g,
    (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'));

  const markdownLink = (label, url) => '[' + escapeLabel(label) + '](' + encodeUrl(url) + ')';

  // A `!` right before a link makes it an image, and a backslash there cancels the link.
  const joinLink = (before, link) => before.replace(/(\\*)(!?)$/,
    (m, slashes, bang) => slashes + slashes + (bang ? '\\!' : '')) + link;

  const api = { escapeMarkdown, escapeLabel, encodeUrl, markdownLink, joinLink };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.TTM = root.TTM || {};
  Object.assign(root.TTM, api);
})(typeof globalThis !== 'undefined' ? globalThis : this);
