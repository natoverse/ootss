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

test('Antipode High progress counts unique upstairs stars of the same discipline', () => {
  const hero = puzzle('alpha@one', 'UPSTAIRS|HEROES');
  const mirrors = puzzle('mirror', 'MIRRORS|UPSTAIRS');
  const lower = puzzle('lower', 'HEROES|MIRRORS|DOWNSTAIRS');
  const mixed = puzzle('mixed', 'HEROES|PROMESST|UPSTAIRS');
  const regular = puzzle('regular', 'HEROES|UPSTAIRS', undefined, null);
  const index = new Index([
    hero, puzzle('alpha@two', 'HEROES|UPSTAIRS'), puzzle('beta', 'HEROES|UPSTAIRS'),
    mirrors, lower, mixed, regular, puzzle('surface', 'HEROES'),
  ], name => name.split('@')[0]);
  const marked = { alpha: true, lower: true, mixed: true, regular: true, surface: true };
  assert.deepEqual(index.highProgressFor(hero.properties, marked),
    { badge: 'H', label: 'Heroes', required: 12, solved: 1, total: 2 });
  assert.deepEqual(index.highProgressFor(mirrors.properties, marked),
    { badge: 'M', label: 'Mirrors', required: 6, solved: 0, total: 1 });
  marked.beta = true;
  assert.equal(index.highProgressFor(hero.properties, marked).solved, 2);
  for (const { properties } of [lower, mixed, regular]) assert.equal(index.highProgressFor(properties, marked), null);
});

test('upstairs star icons show a discipline badge and the overlay reports progress toward the requirement', () => {
  const beam = puzzle('beam', 'PROMESST|UPSTAIRS');
  const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const source = html.slice(html.indexOf('function getIconHTML('), html.indexOf('\nlet baseIcon ='))
    + html.slice(html.indexOf('function getAntipodeHighProgress('), html.indexOf('\nfunction youTubeId('));
  const settings = { markedItems: { beam: true }, activeLayers: {} };
  const { render, tooltip } = vm.runInNewContext(source + '\n({ render: getIconHTML, tooltip: getTooltip });', {
    settings, LevelMarkers, goldPuzzles: new Index([beam]), getBaseLayer: () => 'overworld_high',
    getTooltipTitle: () => 'Puzzle', solutions: {}, level_audio: {},
  });
  assert.match(render(beam), /<text class="level-marker-gold-number" x="12" y="12">B<\/text>/);
  assert.equal(tooltip({ feature: beam }), 'Puzzle');
  settings.activeLayers.gold_numbers = true;
  assert.match(tooltip({ feature: beam }), /Antipode High \(Beamcasters\): 1 solved, 10 needed \(1 available\)/);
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
    settings: { markedItems: {} },
  });
  for (const feature of [gold, puzzle('associated', 'PROMESST|HEROES|DOWNSTAIRS')]) {
    assert.match(render(feature), /<svg[^>]*>.*<text class="level-marker-gold-number" x="12" y="12">1<\/text><\/svg>/);
  }
  for (const feature of [puzzle('single', 'HEROES'), puzzle('regular', 'HEROES|PROMESST', undefined, null)]) {
    assert.doesNotMatch(render(feature), /level-marker-gold-number/);
  }
});

test('gold progress counts unique associated completions across floors, excluding the gold itself and unrelated puzzles', () => {
  const gold = puzzle('gold-hp', 'HEROES|PROMESST', 'GOLD_HP');
  const associated = puzzle('alpha@downstairs', 'PROMESST|HEROES|DOWNSTAIRS');
  const otherGold = puzzle('gold-hm', 'HEROES|MIRRORS', 'GOLD_HM');
  const index = new Index([
    gold, otherGold, associated,
    puzzle('alpha@upstairs', 'HEROES|PROMESST|UPSTAIRS'),
    puzzle('beta', 'HEROES|PROMESST|UPSTAIRS'),
    puzzle('other-group', 'HEROES|MIRRORS'),
    puzzle('regular', 'HEROES|PROMESST', undefined, null),
    puzzle('single', 'HEROES'),
  ], name => name.split('@')[0]);
  const marked = { 'gold-hp': true, 'other-group': true, regular: true, single: true, beta: false };
  assert.deepEqual(index.progressFor(gold.properties, marked), { solved: 0, total: 2 });
  marked.alpha = true;
  assert.deepEqual(index.progressFor(gold.properties, marked), { solved: 1, total: 2 });
  marked.beta = true;
  assert.deepEqual(index.progressFor(gold.properties, marked), { solved: 2, total: 2 });
  delete marked.alpha;
  assert.deepEqual(index.progressFor(gold.properties, marked), { solved: 1, total: 2 });
  assert.deepEqual(index.progressFor(otherGold.properties, marked), { solved: 1, total: 1 });
  assert.equal(index.progressFor(associated.properties, marked), null);
});

test('gold progress separates map layers and their solved counts and totals add up to the combined group', () => {
  const gold = puzzle('gold-hp', 'HEROES|PROMESST', 'GOLD_HP');
  const layerForFeature = feature => feature.properties.layer;
  const features = [
    gold,
    puzzle('surface@one', 'HEROES|PROMESST'), puzzle('surface@two', 'HEROES|PROMESST'),
    puzzle('downstairs', 'HEROES|PROMESST|DOWNSTAIRS'),
    puzzle('downstairs-two', 'HEROES|PROMESST|DOWNSTAIRS'),
    puzzle('upstairs', 'HEROES|PROMESST|UPSTAIRS'),
    puzzle('regular', 'HEROES|PROMESST', undefined, null),
  ];
  for (const { properties } of features) {
    properties.layer = properties.tower_flags.includes('DOWNSTAIRS') ? 'overworld_low'
      : properties.tower_flags.includes('UPSTAIRS') ? 'overworld_high' : 'overworld';
  }
  const index = new Index(features, name => name.split('@')[0], layerForFeature);
  const marked = { surface: true, downstairs: true, upstairs: true, regular: true, 'gold-hp': true };
  const counts = ['overworld', 'overworld_low', 'overworld_high'].map(layer => index.progressFor(gold.properties, marked, layer));
  assert.deepEqual(counts, [{ solved: 1, total: 1 }, { solved: 1, total: 2 }, { solved: 1, total: 1 }]);
  assert.deepEqual(counts.reduce((sum, count) => ({ solved: sum.solved + count.solved, total: sum.total + count.total }), { solved: 0, total: 0 }),
    index.progressFor(gold.properties, marked));
  assert.deepEqual(index.progressFor(gold.properties, marked, 'intro'), { solved: 0, total: 0 });
  delete marked.downstairs;
  assert.deepEqual(index.progressFor(gold.properties, marked, 'overworld'), { solved: 1, total: 1 });
  assert.deepEqual(index.progressFor(gold.properties, marked, 'overworld_low'), { solved: 0, total: 2 });
});

test('only gold stars render counters, and progress changes update existing counters without rebuilding markers', () => {
  const gold = puzzle('gold-hp', 'HEROES|PROMESST', 'GOLD_HP');
  const associated = puzzle('alpha', 'HEROES|PROMESST');
  const downstairs = puzzle('beta', 'HEROES|PROMESST|DOWNSTAIRS');
  const layerForFeature = feature => feature.properties.tower_flags.includes('DOWNSTAIRS') ? 'overworld_low' : 'overworld';
  const settings = { markedItems: {} };
  const counter = { textContent: '', setAttribute(name, value) { this[name] = value; } };
  class Marker {
    constructor() {
      this.feature = gold;
      this._icon = {
        classList: { add() {}, remove() {} },
        querySelector: selector => selector === '.level-marker-gold-progress' ? counter : null,
      };
    }
    isPopupOpen() { return false; }
  }
  const marker = new Marker();
  const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const source = html.slice(html.indexOf('function getIconHTML('), html.indexOf('\nlet baseIcon ='))
    + html.slice(html.indexOf('function markItems()'), html.indexOf('\nfunction toggleFound('));
  const { render, update } = vm.runInNewContext(source + '\n({ render: getIconHTML, update: markItems });', {
    LevelMarkers, goldPuzzles: new Index([gold, associated, downstairs], name => name, layerForFeature), getBaseLayer: layerForFeature, settings,
    L: { Marker, LayerGroup: class {} }, map: { eachLayer: callback => callback(marker) },
    baseName: name => name || '', updateScreenCompletion() {}, gridAddressControl: null,
    refreshUnsolvedHighlights() {}, messageBoard: null, puzzleNotebook: null,
    document: { querySelectorAll: () => [] },
    PuzzleTitles: { refresh() {} },
  });
  assert.match(render(gold), /class="level-marker-gold-progress"[^>]*>0\/1<\/span>/);
  assert.doesNotMatch(render(associated), /level-marker-gold-progress/);
  settings.markedItems.beta = true;
  update();
  assert.equal(counter.textContent, '0/1');
  settings.markedItems.alpha = true;
  update();
  assert.equal(counter.textContent, '1/1');
  assert.equal(counter['aria-label'], '1 of 1 associated puzzles complete on this map layer');
  delete settings.markedItems.alpha;
  update();
  assert.equal(counter.textContent, '0/1');
});
