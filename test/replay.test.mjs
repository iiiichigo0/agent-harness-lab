import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

class Element {
  children = [];
  textContent = '';
  handlers = new Map();
  attributes = new Map();
  classList = { toggle() {} };
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  addEventListener(name, handler) { this.handlers.set(name, handler); }
  setAttribute(name, value) { this.attributes.set(name, value); }
  removeAttribute(name) { this.attributes.delete(name); }
  click() { this.handlers.get('click')(); }
}

test('standalone replay moves through the saved kill and restart phases of both comparisons', async () => {
  const html = await readFile(new URL('../replay/index.html', import.meta.url), 'utf8');
  const data = html.match(/<script id="replay-data" type="application\/json">([^<]+)<\/script>/u)[1];
  const script = html.match(/<script>\s*([\s\S]+?)\s*<\/script>/u)[1];
  const ids = new Map(['description', 'status', 'advance', 'play', 'reset', 'scenarios', 'replay-data']
    .map((id) => ['#' + id, new Element()]));
  ids.get('#replay-data').textContent = data;
  const titles = [new Element(), new Element()];
  const phases = Array.from({ length: 3 }, () => new Element());
  const tracks = Array.from({ length: 2 }, () => new Map(['h2', '.metric', '.count', '.trace', '.outcome']
    .map((selector) => [selector, new Element()])));
  const channels = tracks.map((track) => ({ querySelector: (selector) => track.get(selector) }));
  const lists = new Map([['#headline span', titles], ['.phases li', phases], ['.channel', channels]]);
  let tick = null;
  runInNewContext(script, {
    document: {
      querySelector: (selector) => ids.get(selector),
      querySelectorAll: (selector) => lists.get(selector),
      createElement: () => new Element(),
    },
    setInterval: (callback) => { tick = callback; return 1; },
    clearInterval: () => { tick = null; },
  });

  const counts = () => tracks.map((track) => track.get('.count').textContent);
  const tags = (index) => tracks[index].get('.trace').children.map((line) => line.children[0].textContent);
  const advance = ids.get('#advance');
  assert.deepEqual(counts(), [1, 1]);
  assert.equal(advance.textContent, 'Kill both workers');
  advance.click();
  assert.equal(tags(1).at(-1), 'KILL');
  assert.equal(advance.textContent, 'Restart both workers');
  advance.click();
  assert.deepEqual(counts(), [2, 1]);
  assert.deepEqual(tags(0), ['TOOL', 'CREATE', 'SAVED', 'PASS']);
  assert.deepEqual(tags(1), ['TOOL', 'FOUND', 'SAVED', 'PASS']);

  ids.get('#scenarios').children[1].click();
  assert.deepEqual(counts(), [3, 3]);
  ids.get('#play').click();
  tick();
  assert.equal(phases[1].attributes.get('aria-current'), 'step');
  tick();
  assert.deepEqual(counts(), [6, 3]);
  assert.equal(tags(1).filter((tag) => tag === 'REUSE').length, 3);
  assert.equal(tick, null);
  ids.get('#reset').click();
  assert.deepEqual(counts(), [3, 3]);
});
