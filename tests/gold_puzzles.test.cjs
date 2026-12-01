const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const { Index } = require('../js/gold_puzzles.js');
const LevelMarkers = require('../js/level_markers.js');

function puzzle(name, flags, achievement, style = 'SIXTEEN_POINTS') {
  return { properties: { type: 'Level_Entry', name, tower_flags: flags, achievement, style } };
}

test('gold screens and their associated sixteen-point stars share numbers regardless of floor or flag order', () => {
  const gold = puzzle('gold-hp', 'HEROES|PROMESST', 'GOLD_HP');
  const other = puzzle('gold-hm', 'HEROES|MIRRORS', 'GOLD_HM');
  const index = new Index([gold, other]);
  const group = index.groupFor(gold.properties);
  assert.notEqual(group.number, index.groupFor(other.properties).number);
  assert.equal(group.name, 'gold-hp');
  for (const flags of ['HEROES|PROMESST', 'PROMESST|HEROES', 'HEROES|PROMESST|DOWNSTAIRS', 'PROMESST|UPSTAIRS|HEROES']) {
    assert.deepEqual(index.groupFor(puzzle('associated', flags).properties), group);
  }
});

test('numbering is stable across input order and unrelated puzzles; ambiguous associations remain unnumbered', () => {
  const golds = [
    puzzle('gold-sp', 'SKIPPING|PROMESST', 'GOLD_SP'),
    puzzle('gold-hm', 'HEROES|MIRRORS', 'GOLD_HM'),
    puzzle('gold-hp', 'HEROES|PROMESST', 'GOLD_HP'),
  ];
  const unrelated = puzzle('single', 'HEROES|UPSTAIRS');
  const index = new Index(golds);
  const shuffled = new Index([golds[2], unrelated, golds[0], golds[1]]);
  for (const gold of golds) assert.deepEqual(index.groupFor(gold.properties), shuffled.groupFor(gold.properties));
  for (const feature of [
    unrelated, puzzle('end1'), puzzle('unmatched-pair', 'MIRRORS|SKIPPING'),
    puzzle('three', 'HEROES|MIRRORS|PROMESST'), puzzle('unknown', 'HEROES|UNKNOWN'),
    puzzle('regular', 'HEROES|MIRRORS', undefined, null),
  ]) {
    assert.equal(index.groupFor(feature.properties), null);
  }
  assert.equal(index.groupFor({ type: 'Freezer', style: 'SIXTEEN_POINTS', tower_flags: 'HEROES|MIRRORS' }), null);
});

test('invalid or duplicate gold pair assignments fail explicitly', () => {
  assert.throws(() => new Index([puzzle('invalid', 'HEROES', 'GOLD_HM')]), /unique two-discipline/);
  assert.throws(() => new Index([
    puzzle('one', 'HEROES|MIRRORS', 'GOLD_HM'),
    puzzle('two', 'MIRRORS|HEROES', 'GOLD_OTHER'),
  ]), /unique two-discipline/);
});

test('puzzle icons place matching group numbers inside their stars without numbering regular or unrelated puzzles', () => {
  const gold = puzzle('gold-hp', 'HEROES|PROMESST', 'GOLD_HP');
  const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const source = html.slice(html.indexOf('function getIconHTML('), html.indexOf('\nlet baseIcon ='));
  const render = vm.runInNewContext(source + '\ngetIconHTML;', {
    LevelMarkers, goldPuzzles: new Index([gold]), getBaseLayer: () => 'overworld',
  });
  for (const feature of [gold, puzzle('associated', 'PROMESST|HEROES|DOWNSTAIRS')]) {
    assert.match(render(feature), /<svg[^>]*>.*<text class="level-marker-gold-number" x="12" y="12">1<\/text><\/svg>/);
  }
  for (const feature of [puzzle('single', 'HEROES'), puzzle('regular', 'HEROES|PROMESST', undefined, null)]) {
    assert.doesNotMatch(render(feature), /level-marker-gold-number/);
  }
});
