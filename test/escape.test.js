const test = require('node:test');
const assert = require('node:assert');
const { escapeMarkdown, escapeLabel, encodeUrl, markdownLink, joinLink } = require('../src/escape.js');

const raw = String.raw;
const cases = (fn, pairs) => {
  for (const [input, expected] of pairs) assert.strictEqual(fn(input), expected, input);
};
const same = (inputs) => cases(escapeMarkdown, inputs.map((s) => [s, s]));

test('a bracket that can form a link, image or definition is escaped', () => cases(escapeMarkdown, [
  ['![p](u)', raw`![p\](u)`],
  ['[a][b] c', raw`[a\][b] c`],
  ['[a]: u', raw`[a\]: u`],
  ['see [a]', raw`see [a\]`]
]));

test('a possible HTML tag is escaped', () => cases(escapeMarkdown, [
  ['<img src=x> </p> <!-- <?x', raw`\<img src=x> \</p> \<!-- \<?x`],
  ['a <', raw`a \<`]
]));

test('a fence opener is escaped wherever it can open', () => cases(escapeMarkdown, [
  ['```js', raw`\`\`\`js`],
  ['a\n   ~~~~', 'a\n   ' + raw`\~\~\~\~`],
  ['> ~~~', raw`> \~\~\~`],
  ['- 1. ```', raw`- 1. \`\`\``]
]));

test("an author's backslash cannot cancel an escape", () => cases(escapeMarkdown, [
  [raw`\](u)`, raw`\\\](u)`],
  [raw`\<img`, raw`\\\<img`],
  [raw`\\<img`, raw`\\\\\<img`],
  [raw`\~~~`, raw`\\\~\~\~`]
]));

test('text that cannot go live stays unescaped', () => same([
  '[1/5] text', '<3 and a < b', '`code` and ``` mid-line', '    ~~~', '~~gone~~ *a* _b_ &nbsp;',
  raw`C:\Users \x end\ `, 'Great!', '- a\n> b\n# c\n1. d'
]));

test('a link label cannot be ended early', () => cases(escapeLabel, [
  ['[a', raw`\[a`],
  ['a] b', raw`a\] b`],
  [raw`a\]`, raw`a\\\]`],
  ['end\\', 'end\\\\'],
  ['<b> a_b', raw`\<b> a_b`]
]));

test('a url cannot close its link destination early', () => {
  assert.strictEqual(encodeUrl('https://e.example/a (b)<c>\\\n%20?q=1&r=2'),
    'https://e.example/a%20%28b%29%3Cc%3E%5C%0A%20?q=1&r=2');
  assert.strictEqual(markdownLink('[a]', 'u)'), raw`[\[a\]](u%29)`);
});

test('nothing before a link can turn it into an image or cancel it', () => {
  assert.strictEqual(joinLink('a!', '[l](u)'), raw`a\![l](u)`);
  assert.strictEqual(joinLink('a\\!', '[l](u)'), raw`a\\\![l](u)`);
  assert.strictEqual(joinLink('a\\', '[l](u)'), raw`a\\[l](u)`);
  assert.strictEqual(joinLink('a! ', '[l](u)'), 'a! [l](u)');
});
