import test from 'node:test';
import assert from 'node:assert/strict';
import { defaults, HEIGHT } from '../src/model.js';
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
    assert.ok(gradient.end < HEIGHT);
    assert.match(gradient.stops[0].color,/,0\)$/);
    assert.match(gradient.stops.at(-1).color,/,0\)$/);
    gradients.length = 0;
    render({getContext:() => context},{...state,gradient:false},null,{wordmark:{},archiveLined:{}},612);
    assert.equal(gradients.length,0);
  }
});

test('centered logo and paragraph remain one centered group as line count changes', () => {
  let previousLogoTop = Infinity;
  for (const lineCount of [1,3,7,14]) {
    const centerWordmark = {}, logos = [], lines = [], gradients = [];
    const context = new Proxy({
      drawImage: (asset,x,y,width,height) => {if (asset === centerWordmark) logos.push({x,y,width,height});},
      fillText: (value,x,y) => lines.push({value,x,y,font:context.font}),
      measureText: value => ({width:value.length * 10}),
      createLinearGradient: (_,start,__,end) => {
        const stops = []; gradients.push({start,end,stops});
        return {addColorStop:(position,color) => stops.push({position,color})};
      }
    }, {get:(target,key) => target[key] ?? (() => {})});
    render({getContext:() => context},{...defaults(),textMode:'sentence',sentence:Array(lineCount).fill('A short line').join('\n')},null,{centerWordmark},612);
    assert.equal(logos.length,1); const logo = logos[0];
    const fontSize = Number(lines[0].font.match(/ ([\d.]+)px/)[1]);
    const lineHeight = fontSize * 1.2;
    const groupBottom = lines.at(-1).y + lineHeight;
    assert.equal(logo.width,352);
    assert.ok(Math.abs(lines[0].y - logo.y - logo.height - 8.0083) < 1e-8);
    assert.ok(Math.abs((logo.y + groupBottom) / 2 - (HEIGHT / 2)) < 1e-8);
    if (lineCount <= 7) assert.ok(logo.y < previousLogoTop);
    previousLogoTop = logo.y;
    const gradient = gradients[0];
    assert.ok(gradient.end - gradient.start >= 500);
    assert.ok(Math.abs((gradient.start + gradient.end) / 2 - (HEIGHT / 2)) < 1e-8);
    assert.ok(gradient.stops.every(stop => Number(stop.color.split(',').at(-1).slice(0,-1)) <= .26));
  }
});

test('bottom sentences keep a fixed inset and add lines upward', () => {
  let previousTop = Infinity;
  for (const count of [1,2,3,6]) {
    const lines = [];
    const context = new Proxy({
      fillText: (text,x,y) => lines.push({text,y,font:context.font}),
      measureText: text => ({width:text.length * 10})
    }, {get:(target,key) => target[key] ?? (() => {})});
    render({getContext:() => context},{...defaults(),template:'top',textMode:'sentence',gradient:false,sentence:Array(count).fill('Short line').join('\n')},null,{wordmark:{},lined:{}},612);
    assert.equal(lines.length,count);
    assert.equal(lines[0].font,'400 25px "Albert Sans"');
    assert.equal(lines.at(-1).y + 30,HEIGHT - 24);
    assert.ok(lines[0].y < previousTop); previousTop = lines[0].y;
  }
});

test('center logo keeps its Figma size for no text, tags, and bottom sentences', () => {
  for (const textMode of ['none','tags','sentence']) for (const count of [1,3]) {
    const centerWordmark = {}, logos = [], lines = [];
    const context = new Proxy({
      drawImage: (asset,x,y,width,height) => {if (asset === centerWordmark) logos.push({x,y,width,height});},
      fillText: (text,x,y) => lines.push({text,y}),
      measureText: text => ({width:text.length * 10})
    }, {get:(target,key) => target[key] ?? (() => {})});
    render({getContext:() => context},{...defaults(),textMode,sentencePosition:'bottom',gradient:false,sentence:Array(count).fill('A short line').join('\n')},null,{centerWordmark},612);
    assert.equal(logos.length,1);
    assert.equal(logos[0].width,352);
    assert.ok(Math.abs(logos[0].y + logos[0].height / 2 - (HEIGHT / 2)) < 1e-8);
    if (textMode === 'sentence') {
      assert.equal(lines.length,count);
      assert.equal(lines.at(-1).y + 30,(HEIGHT - 24));
    }
    if (textMode === 'tags') assert.equal(lines.length,3);
    if (textMode === 'none') assert.equal(lines.length,0);
  }
});
