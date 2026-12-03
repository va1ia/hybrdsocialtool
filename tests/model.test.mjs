import test from 'node:test';
import assert from 'node:assert/strict';
import { defaults, clampCrop, imageRect, shuffleStyle, restoreState, WIDTH, HEIGHT } from '../src/model.js';
test('crop always covers the frame for portrait, landscape, and extreme drags', () => {
  for (const [w,h] of [[4000,2000],[1000,4000],[1000,1000],[20,8000]]) {
    for (const zoom of [1,1.5,6]) for (const x of [-1e6,0,1e6]) for (const y of [-1e6,0,1e6]) {
      const r = imageRect({zoom,x,y}, w,h);
      assert.ok(r.x <= 1e-8 && r.y <= 1e-8); assert.ok(r.x + r.width >= WIDTH - 1e-8 && r.y + r.height >= HEIGHT - 1e-8);
    }
  }
});
test('shuffle covers every supported event combination and preserves content and crop', () => {
  const state = { ...defaults(), template:'archive', left:'Keep this', sentence:'Keep my sentence', crop:{zoom:2,x:3,y:4} };
  const outcomes = new Set();
  for (let i=0;i<36;i++) { const next = shuffleStyle(state, () => (i+.01)/36); outcomes.add([next.template,next.stroke,next.color,next.textMode].join(':'));
    assert.equal(next.left,state.left); assert.equal(next.sentence,state.sentence); assert.deepEqual(next.crop,state.crop); assert.notEqual(next.template,'archive'); }
  assert.equal(outcomes.size,36);
});
test('shuffle never repeats the current visible event style', () => {
  for (const template of ['center','top','bottom']) for (let i=0;i<100;i++) {
    const state={...defaults(),template}; const next=shuffleStyle(state,()=>i/100);
    assert.ok(next.template!==state.template || next.color!==state.color || next.textMode!==state.textMode || (next.template!=='center' && next.stroke!==state.stroke));
  }
});
test('restoration validates saved options without losing entered text', () => {
  const state = restoreState({version:1, template:'effect', stroke:'bad', left:'My event', crop:{zoom:99,x:Infinity,y:NaN}});
  assert.equal(state.template,'center'); assert.equal(state.left,'My event'); assert.deepEqual(state.crop,{zoom:6,x:0,y:0});
});
