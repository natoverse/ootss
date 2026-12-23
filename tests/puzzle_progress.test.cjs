const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Index, setPuzzleSolved } = require('../js/puzzle_progress.js');

const conf = { corner: [-24, -2], size: [190, 156], grid: [19, 13], addressPrefix: 'O', addressOrigin: [5, 5] };
const feature = (name, x, y, layer = 'overworld', type = 'Level_Entry') => ({
  properties: { type, name, layer }, geometry: { coordinates: [x, y, 0] },
});
const progress = new Index({
  configs: { overworld: conf, overworld_high: { ...conf, addressPrefix: 'OH' } },
  features: [
    feature('First@location', 80, 69), feature('First@mirror', 81, 69),
    feature('Second', 82, 69), feature('Neighbor', 90, 69),
    feature('Sky', 80, 69, 'overworld_high'), feature('Freezer', 83, 69, 'overworld', 'Freezer'),
  ],
  layerForFeature: feature => feature.properties.layer,
  completionId: name => name.split('@')[0],
});

test('solving a puzzle reveals its title and clears Working without changing other puzzles', () => {
  const settings = { workingItems: { First: true, Second: true } };
  setPuzzleSolved(settings, 'First', true);
  assert.deepEqual(settings.markedItems, { First: true });
  assert.deepEqual(settings.revealedPuzzleTitles, { First: true });
  assert.deepEqual(settings.workingItems, { Second: true });

  setPuzzleSolved(settings, 'First', false);
  assert.deepEqual(settings.markedItems, {});
  assert.deepEqual(settings.revealedPuzzleTitles, { First: true });
  assert.deepEqual(settings.workingItems, { Second: true });
});

test('a partial screen checks all puzzles; undoing one leaves the others solved', () => {
  const marked = { First: true, Neighbor: true };
  assert.deepEqual(progress.screenState('O+00+00', marked), { count: 2, solved: 1, checked: false, indeterminate: true });
  progress.setScreenSolved('O+00+00', { markedItems: marked }, true);
  assert.deepEqual(marked, { First: true, Second: true, Neighbor: true });
  assert.deepEqual(progress.screenState('O+00+00', marked), { count: 2, solved: 2, checked: true, indeterminate: false });
  delete marked.Second;
  assert.deepEqual(progress.screenState('O+00+00', marked), { count: 2, solved: 1, checked: false, indeterminate: true });
  assert.equal(marked.First, true);
});

test('clearing a screen affects only its puzzles, not neighboring screens, layers or objects', () => {
  const marked = { First: true, Second: true, Neighbor: true, Sky: true, Freezer: true };
  progress.setScreenSolved('O+00+00', { markedItems: marked }, false);
  assert.deepEqual(marked, { Neighbor: true, Sky: true, Freezer: true });
  assert.deepEqual(progress.screenState('O+00+00', marked), { count: 2, solved: 0, checked: false, indeterminate: false });
  assert.deepEqual(progress.screenState('OH+00+00', marked), { count: 1, solved: 1, checked: true, indeterminate: false });
  assert.deepEqual(progress.screenState('O+03+03', marked), { count: 0, solved: 0, checked: false, indeterminate: false });
  assert.throws(() => progress.setScreenSolved('O+03+03', { markedItems: marked }, true), /no puzzles/);
});

test('bulk completion persists solved and revealed titles and clears Working for that screen', () => {
  const settings = {
    markedItems: {}, workingItems: { First: true, Second: true, Neighbor: true },
    fogOfWar: true, revealedScreens: { 'O+00+00': true },
  };
  progress.setScreenSolved('O+00+00', settings, true);
  const restored = JSON.parse(JSON.stringify(settings));
  assert.deepEqual(progress.screenState('O+00+00', restored.markedItems), { count: 2, solved: 2, checked: true, indeterminate: false });
  assert.deepEqual(restored.revealedPuzzleTitles, { First: true, Second: true });
  assert.deepEqual(restored.workingItems, { Neighbor: true });
  assert.equal(restored.fogOfWar, true);
  assert.deepEqual(restored.revealedScreens, { 'O+00+00': true });
});

test('unsolved highlights exclude fog-covered cells and other map layers', () => {
  const settings = { fogOfWar: true, revealedScreens: { 'O+00+00': true }, markedItems: { First: true } };
  assert.deepEqual(progress.unsolvedCells(conf, settings).map(cell => cell.address), ['O+00+00LG']);
  settings.fogOfWar = false;
  assert.deepEqual(progress.unsolvedCells(conf, settings).map(cell => cell.address), ['O+00+00LG', 'O+01+00AG']);
  settings.fogOfWar = true;
  progress.setScreenSolved('O+00+00', settings, true);
  assert.deepEqual(progress.unsolvedCells(conf, settings), []);
  delete settings.markedItems.Second;
  assert.deepEqual(progress.unsolvedCells(conf, settings).map(cell => cell.address), ['O+00+00LG']);
});

test('visible progress follows revealed screens, completion and the selected map', () => {
  const settings = {
    fogOfWar: true, revealedScreens: { 'O+00+00': true, 'OH+00+00': true },
    markedItems: { First: true, Neighbor: true, Sky: true, Freezer: true },
  };
  assert.deepEqual(progress.visibleState(conf, settings), { count: 2, solved: 1 });
  settings.revealedScreens['O+01+00'] = true;
  assert.deepEqual(progress.visibleState(conf, settings), { count: 3, solved: 2 });
  settings.markedItems.Second = true;
  assert.deepEqual(progress.visibleState(conf, settings), { count: 3, solved: 3 });
  settings.revealedScreens['O+01+00'] = false;
  assert.deepEqual(progress.visibleState(conf, settings), { count: 2, solved: 2 });
  settings.fogOfWar = false;
  assert.deepEqual(progress.visibleState(conf, settings), { count: 3, solved: 3 });
  settings.markedItems.Neighbor = false;
  assert.deepEqual(progress.visibleState(conf, settings), { count: 3, solved: 2 });
  settings.fogOfWar = true;
  assert.deepEqual(progress.visibleState({ ...conf, addressPrefix: 'OH' }, settings), { count: 1, solved: 1 });
  settings.revealedScreens = {};
  assert.deepEqual(progress.visibleState(conf, settings), { count: 0, solved: 0 });
});

test('total solved includes hidden screens and other layers without counting aliases or non-puzzles', () => {
  const settings = { fogOfWar: true, revealedScreens: {}, markedItems: { First: true, Second: false, Neighbor: true, Sky: true, Freezer: true } };
  assert.equal(progress.visibleState(conf, settings).solved, 0);
  assert.equal(progress.totalSolved(settings.markedItems), 3);
  delete settings.markedItems.Sky;
  assert.equal(progress.totalSolved(settings.markedItems), 2);
});

test('visible progress counts a puzzle once even when aliases span multiple screens', () => {
  const aliases = new Index({
    configs: { overworld: conf },
    features: [feature('Shared@first', 80, 69), feature('Shared@second', 90, 69), feature('Other', 81, 69)],
    layerForFeature: feature => feature.properties.layer,
    completionId: name => name.split('@')[0],
  });
  const settings = { fogOfWar: false, markedItems: { Shared: true } };
  assert.deepEqual(aliases.visibleState(conf, settings), { count: 2, solved: 1 });
  settings.markedItems.Other = true;
  assert.deepEqual(aliases.visibleState(conf, settings), { count: 2, solved: 2 });
  assert.deepEqual(aliases.visibleState({ ...conf, addressPrefix: 'OH' }, settings), { count: 0, solved: 0 });
});

test('a cell stays highlighted until every puzzle at that cell is solved', () => {
  const shared = new Index({
    configs: { overworld: conf },
    features: [feature('First', 80, 69), feature('Second', 80, 69)],
    layerForFeature: feature => feature.properties.layer,
    completionId: name => name,
  });
  const settings = { fogOfWar: false, markedItems: { First: true } };
  assert.equal(shared.unsolvedCells(conf, settings).length, 1);
  settings.markedItems.Second = true;
  assert.equal(shared.unsolvedCells(conf, settings).length, 0);
});
