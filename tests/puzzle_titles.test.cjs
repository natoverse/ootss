const assert = require('node:assert/strict');
const { test } = require('node:test');
const Titles = require('../js/puzzle_titles.js');
const Settings = require('../js/settings_sync.js');

test('titles begin hidden and canonical puzzle reveals survive settings round trips and aliases', () => {
  const settings = {};
  const hidden = Titles.html('answer@entrance', settings);
  assert.match(hidden, />Puzzle title hidden</);
  assert.match(hidden, /aria-label="Reveal puzzle title"/);
  assert.doesNotMatch(hidden, />answer</);
  Titles.toggle(settings, 'answer@entrance');
  const saved = Settings.decode(Settings.encode(settings));
  assert.equal(saved.revealedPuzzleTitles.answer, true);
  assert.match(Titles.html('answer@other-entrance', saved), />answer</);
  assert.match(Titles.html('answer', saved), /aria-label="Hide puzzle title"/);
  Titles.toggle(saved, 'answer@other-entrance');
  assert.doesNotMatch(Titles.html('answer', saved), />answer</);
  assert.throws(() => Settings.validate({ revealedPuzzleTitles: { answer: 'yes' } }), /boolean/);
});

test('title controls escape names safely without leaking hidden names into accessible labels', () => {
  const name = '<script>"clue"&';
  const hidden = Titles.html(name, {});
  assert.doesNotMatch(hidden, /<script>|aria-label="[^"]*clue/);
  assert.match(hidden, /&lt;script&gt;&quot;clue&quot;&amp;/);
  assert.match(Titles.html(name, { revealedPuzzleTitles: { [name]: true } }), />&lt;script&gt;&quot;clue&quot;&amp;</);
});
