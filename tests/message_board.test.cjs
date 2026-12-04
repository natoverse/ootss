const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const { Model, Panel, sentences } = require('../js/message_board.js');
const { Index } = require('../js/puzzle_progress.js');

const conf = { corner: [-24, -2], size: [190, 156], grid: [19, 13], addressPrefix: 'O', addressOrigin: [5, 5] };
const feature = (name, x, y, layer = 'overworld', type = 'Level_Entry') => ({
  properties: { type, name, layer, id: name, ...(type === 'Teleporter' ? { target_id: 'Marker' } : {}) },
  geometry: { coordinates: [x, y, 0] },
});
const configs = { overworld: conf, overworld_high: { ...conf, addressPrefix: 'OH' } };
const progress = new Index({
  configs,
  features: [
    feature('Puzzle@area', 80, 69), feature('Another', 80, 69), feature('Sky', 80, 69, 'overworld_high'),
    ...['Freezer', 'Teleporter', 'Marker', 'Voice_Log', 'Treasure', 'Sign']
      .map((type, i) => feature(type, 81 + i, 69, 'overworld', type)),
    feature('Area label', 87, 69, 'overworld', 'Area_Pin'),
    feature('Unused anchor', 88, 69, 'overworld', 'Marker'),
    feature('Outside', -25, 69),
  ],
  layerForFeature: feature => feature.properties.layer,
  completionId: name => name.split('@')[0],
});
const model = new Model({ configs, progress });

test('spoilers combine screen exploration with all puzzles at the exact cell', () => {
  const state = { fogOfWar: true, revealedScreens: {}, markedItems: {} };
  assert.deepEqual(model.spoilers('O+00+00JG', state), ['Unexplored screen', 'Unsolved puzzle']);
  state.revealedScreens['O+00+00'] = true;
  assert.deepEqual(model.spoilers('O+00+00JG', state), ['Unsolved puzzle']);
  state.markedItems.Puzzle = true;
  assert.deepEqual(model.spoilers('O+00+00JG', state), ['Unsolved puzzle']);
  state.markedItems.Another = true;
  assert.deepEqual(model.spoilers('O+00+00JG', state), []);
  assert.deepEqual(model.spoilers('OH+00+00JG', state), ['Unexplored screen', 'Unsolved puzzle']);
});

test('turning fog off exposes screens but does not expose unsolved puzzle messages', () => {
  const state = { fogOfWar: false, revealedScreens: {}, markedItems: {} };
  assert.deepEqual(model.spoilers('O+00+00JG', state), ['Unsolved puzzle']);
  assert.deepEqual(model.spoilers('O+00+00KG', state), []);
  assert.deepEqual(model.spoilers('general', { fogOfWar: true }), []);
  assert.deepEqual(model.spoilers('O+99+99AA', state), ['Unknown cell']);
});

test('board navigation keeps layer prefixes and normalizes signed zero', () => {
  assert.equal(model.resolve('oh-0+0jg').layer, 'overworld_high');
  assert.equal(model.resolve('oh-0+0jg').address, 'OH+00+00JG');
  assert.equal(model.resolve('I+00+00AA'), null);
});

test('discussions require a mapped object, not an empty cell or area label', () => {
  for (const column of 'JKLMNOP') assert.equal(model.canDiscuss(`O+00+00${column}G`), true);
  assert.equal(model.canDiscuss('o-0+0kg'), true);
  assert.equal(model.canDiscuss('OH+00+00JG'), true);
  for (const address of ['O+00+00QG', 'O+00+00RG', 'O+00+00SG', 'OH+00+00KG', 'O+99+99AA', 'general']) {
    assert.equal(model.canDiscuss(address), false, address);
  }
  assert.equal(model.resolve('O+00+00SG').address, 'O+00+00SG', 'Old empty-cell messages retain their coordinates and spoiler checks');
});

test('posting to an empty cell is rejected without losing its draft', async () => {
  const drafts = new Map([['O+00+00SG', 'Keep this draft']]);
  let failure;
  await Panel.prototype.send.call({
    boardId: () => 'O+00+00SG',
    drafts, model, sending: false,
    account: { user: {}, client: { messages: { send: () => assert.fail('An empty-cell post must not reach Firestore') } } },
    showError: error => { failure = error; },
  });
  assert.match(failure.message, /cells containing map objects/);
  assert.equal(drafts.get('O+00+00SG'), 'Keep this draft');
});

test('sentence hints preserve punctuation, decimals, line breaks, and all original whitespace', () => {
  for (const text of ['First hint. Second hint! Last hint?', 'Use 1.5 squares. Then move.', '\nFirst hint.\n\nSecond hint!  ', 'A hint without punctuation']) {
    assert.equal(sentences(text).join(''), text);
    assert.ok(sentences(text).every(sentence => sentence.trim()));
  }
  assert.deepEqual(sentences('Use 1.5 squares. Then move.'), ['Use 1.5 squares. ', 'Then move.']);
  assert.deepEqual(sentences('A hint without punctuation'), ['A hint without punctuation']);
});

class Element {
  constructor(tag) { this.tag = tag; this.children = []; this.attributes = {}; this.listeners = {}; this.text = ''; }
  set textContent(text) { this.text = String(text); this.children = []; }
  get textContent() { return this.text + this.children.map(child => child.textContent).join(''); }
  append(...children) { this.children.push(...children); }
  setAttribute(key, value) { this.attributes[key] = value; }
  addEventListener(name, callback) { this.listeners[name] = callback; }
}

function find(root, className) {
  return [root, ...root.children.flatMap(child => find(child, className))].filter(node => node.className === className);
}

const renderMessageText = vm.runInNewContext(fs.readFileSync(require.resolve('../js/message_board.js'), 'utf8') + '\nMessageBoards.renderMessageText;', {
  GridCoordinates: {}, FogOfWar: {}, Intl,
  document: { createElement: tag => new Element(tag) },
});

test('cell messages start behind bars even without spoiler reasons and reveal exactly one sentence per click', () => {
  const message = { boardId: 'O+00+00JG', text: 'First hint. Second hint! Last hint?' };
  let count = 0;
  const render = () => renderMessageText(message, count, [], next => { count = next; }, () => { count = 0; });
  const parts = sentences(message.text);
  for (let index = 0; index < parts.length; index++) {
    const view = render();
    assert.equal(find(view, 'message-text')[0].textContent, parts.slice(0, index).join(''));
    assert.equal(find(view, 'message-spoiler-bar').length, parts.length - index);
    assert.equal(view.textContent.includes(parts[index].trim()), false, 'Unrevealed text must not enter the DOM');
    find(view, 'message-reveal-sentence')[0].listeners.click();
    assert.equal(count, index + 1);
  }
  const complete = render();
  assert.equal(find(complete, 'message-text')[0].textContent, message.text);
  assert.equal(find(complete, 'message-spoiler-bar').length, 0);
  assert.equal(find(complete, 'message-reveal-sentence').length, 0);
  find(complete, 'message-hide-spoiler')[0].listeners.click();
  assert.equal(find(render(), 'message-spoiler-bar').length, parts.length);
});

test('general chat is visible without reveal controls and a punctuation-free hint reveals in one click', () => {
  const general = renderMessageText({ boardId: 'general', text: 'Hello. Welcome!' }, 0, [], () => assert.fail(), () => assert.fail());
  assert.equal(find(general, 'message-text')[0].textContent, 'Hello. Welcome!');
  assert.equal(find(general, 'message-spoiler-bar').length, 0);
  assert.equal(find(general, 'message-reveal-sentence').length, 0);
  let count = 0;
  const message = { boardId: 'O+00+00JG', text: 'An entire hint without punctuation' };
  const view = renderMessageText(message, count, ['Unsolved puzzle'], next => { count = next; }, () => {});
  find(view, 'message-reveal-sentence')[0].listeners.click();
  assert.equal(count, 1);
  assert.equal(find(renderMessageText(message, count, [], () => {}, () => {}), 'message-text')[0].textContent, message.text);
});

test('revealing a hint preserves other message progress, reading position, and keyboard focus', () => {
  let focused = false;
  const panel = {
    revealed: new Map([['other', 2]]),
    list: { scrollTop: 45, children: [{ dataset: { messageId: 'hint' }, querySelector: () => ({ focus: () => { focused = true; } }) }] },
    render() { this.list.scrollTop = 100; },
  };
  Panel.prototype.revealSentences.call(panel, 'hint', 1);
  assert.equal(panel.revealed.get('hint'), 1);
  assert.equal(panel.revealed.get('other'), 2);
  assert.equal(panel.list.scrollTop, 45);
  assert.equal(focused, true);
  Panel.prototype.revealSentences.call(panel, 'hint', 0);
  assert.equal(panel.revealed.has('hint'), false);
  assert.equal(panel.revealed.get('other'), 2);
});

test('only the signed-in author bypasses cell spoilers, not another user with the same name or a guest', () => {
  const message = { boardId: 'O+00+00JG', authorUid: 'owner', authorName: 'Same Name', text: 'My first hint. My second hint.' };
  const own = renderMessageText(message, 0, ['Unsolved puzzle'], () => assert.fail(), () => assert.fail(), 'owner');
  assert.equal(find(own, 'message-text')[0].textContent, message.text);
  assert.equal(find(own, 'message-spoiler-bar').length, 0);
  for (const uid of ['other', undefined]) {
    const view = renderMessageText(message, 0, [], () => {}, () => {}, uid);
    assert.equal(find(view, 'message-text')[0].textContent, '');
    assert.equal(find(view, 'message-spoiler-bar').length, 2);
  }
});
