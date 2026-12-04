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

test('centered text has a backdrop around its actual position instead of the bottom edge', () => {
  for (const template of ['center','archive']) {
    const gradients = [], textPositions = [];
    const context = new Proxy({
      fillText: (_, x, y) => textPositions.push(y),
      measureText: value => ({width:value.length * 10}),
      createLinearGradient: (_, start, __, end) => {
        const stops = []; gradients.push({start,end,stops});
        return {addColorStop:(position,color) => stops.push({position,color})};
      }
    }, {get:(target,key) => target[key] ?? (() => {})});
    const state = {...defaults(),template,textMode:'sentence'};
    render({getContext:() => context},state,null,{wordmark:{},archiveLined:{}},612);
    assert.equal(gradients.length,1);
    const gradient = gradients[0];
    assert.ok(gradient.start < Math.min(...textPositions));
    assert.ok(gradient.end > Math.max(...textPositions) + 30);
    assert.ok(gradient.end < 792);
    assert.match(gradient.stops[0].color,/,0\)$/);
    assert.match(gradient.stops.at(-1).color,/,0\)$/);
    gradients.length = 0;
    render({getContext:() => context},{...state,gradient:false},null,{wordmark:{},archiveLined:{}},612);
    assert.equal(gradients.length,0);
  }
});
