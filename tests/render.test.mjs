import test from 'node:test';
import assert from 'node:assert/strict';
import { defaults } from '../src/model.js';
import { render } from '../src/render.js';

test('gray image blocks preview editable tags and paragraphs without an uploaded photo', () => {
  for (const textMode of ['none', 'tags', 'sentence']) {
    const text = [];
    const context = new Proxy({
      fillText: value => text.push(value),
      measureText: value => ({width: value.length * 10}),
      createLinearGradient: () => ({addColorStop() {}})
    }, {get: (target, key) => target[key] ?? (() => {})});
    const canvas = {getContext: () => context};
    render(canvas, {...defaults(),textMode}, null, {wordmark:{}}, 612);
    if (textMode === 'none') assert.deepEqual(text, []);
    if (textMode === 'tags') assert.deepEqual(text, ['Event name','New York, NY','@hybrd.studios']);
    if (textMode === 'sentence') assert.equal(text.join(' '), defaults().sentence);
  }
});
