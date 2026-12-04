import test from 'node:test';
import assert from 'node:assert/strict';
import { EXAMPLE_TEXT, defaults, clampCrop, cropGeometry, imageRect, shuffleStyle, restoreState, WIDTH, HEIGHT } from '../src/model.js';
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
  for (let i=0;i<40;i++) { const next = shuffleStyle(state, () => (i+.01)/40); outcomes.add([next.template,next.stroke,next.color,next.textMode,next.template === 'center' && next.textMode === 'sentence' ? next.sentencePosition : ''].join(':'));
    assert.equal(next.left,state.left); assert.equal(next.sentence,state.sentence); assert.deepEqual(next.crop,state.crop); assert.notEqual(next.template,'archive'); }
  assert.equal(outcomes.size,40);
});
test('shuffle never repeats the current visible event style', () => {
  for (const template of ['center','top','bottom']) for (let i=0;i<100;i++) {
    const state={...defaults(),template}; const next=shuffleStyle(state,()=>i/100);
    assert.ok(next.template!==state.template || next.color!==state.color || next.textMode!==state.textMode || (next.template!=='center' && next.stroke!==state.stroke));
  }
});
test('restoration validates saved options without losing entered text', () => {
  const state = restoreState({version:1, template:'effect', stroke:'bad', left:'My event', crop:{zoom:99,x:Infinity,y:NaN}});
  assert.equal(state.template,'center'); assert.equal(state.left,'My event'); assert.deepEqual(state.crop,{zoom:6,x:0,y:0,angle:0});
});


test('rotated crop covers every frame corner after extreme drags and zoom changes', () => {
  for (const [width, height] of [[4000,2000],[1000,4000],[1000,1000],[30,8000]]) {
    for (const angle of [-45,-31,-.1,0,.1,22,45]) for (const zoom of [1,1.5,6]) {
      for (const x of [-1e6,0,1e6]) for (const y of [-1e6,0,1e6]) {
        const c = cropGeometry({angle,zoom,x,y},width,height);
        const cosine = Math.cos(c.radians), sine = Math.sin(c.radians);
        for (const [frameX,frameY] of [[0,0],[WIDTH,0],[WIDTH,HEIGHT],[0,HEIGHT]]) {
          const dx=frameX-WIDTH/2-c.x, dy=frameY-HEIGHT/2-c.y;
          const imageX=cosine*dx+sine*dy, imageY=-sine*dx+cosine*dy;
          assert.ok(Math.abs(imageX)<=c.width/2+1e-7);
          assert.ok(Math.abs(imageY)<=c.height/2+1e-7);
        }
      }
    }
  }
});
test('rotation and gradient choices survive draft restoration and shuffle',()=>{
 const state={...defaults(),imageKind:'upload',gradient:false,crop:{zoom:2,x:5,y:-3,angle:-23.4}};
 const restored=restoreState(JSON.parse(JSON.stringify(state)));
 assert.equal(restored.gradient,false);assert.deepEqual(restored.crop,state.crop);
 const shuffled=shuffleStyle(restored,()=>.7);assert.equal(shuffled.gradient,false);assert.deepEqual(shuffled.crop,state.crop);
});
test('fresh and legacy sample drafts use neutral imagery and editable example text',()=>{
 assert.equal(defaults().imageKind,'empty');assert.equal(defaults().left,EXAMPLE_TEXT.left);
 const restored=restoreState({version:1,imageKind:'sample',left:'US Open week',archiveText:'Demo',crop:{zoom:2,x:3,y:4}});
 assert.equal(restored.imageKind,'empty');assert.equal(restored.left,EXAMPLE_TEXT.left);assert.equal(restored.archiveText,EXAMPLE_TEXT.archiveText);assert.deepEqual(restored.crop,defaults().crop);
});

test('empty legacy text migrates once while custom text and later clears survive restoration', () => {
  const migrated = restoreState({version:1,left:'My event',sentence:''});
  assert.equal(migrated.left,'My event');
  assert.equal(migrated.sentence,EXAMPLE_TEXT.sentence);
  const cleared = restoreState({...migrated,center:'',sentence:''});
  assert.equal(cleared.center,''); assert.equal(cleared.sentence,'');
});
test('shuffle populates empty text modes without replacing entered text', () => {
  const empty = {...defaults(),template:'archive',left:'',center:'',right:'',sentence:''};
  const modes = new Set();
  for (let i=0;i<40;i++) {
    const next = shuffleStyle(empty, () => (i+.01)/40); modes.add(next.textMode);
    if (next.textMode === 'tags') for (const key of ['left','center','right']) assert.equal(next[key],EXAMPLE_TEXT[key]);
    if (next.textMode === 'sentence') assert.equal(next.sentence,EXAMPLE_TEXT.sentence);
  }
  assert.equal(modes.size,3);
});

test('sentence placement restores safely and shuffle includes both centered-logo placements', () => {
  assert.equal(restoreState({version:1}).sentencePosition,'center');
  assert.equal(restoreState({...defaults(),sentencePosition:'bottom'}).sentencePosition,'bottom');
  assert.equal(restoreState({...defaults(),sentencePosition:'invalid'}).sentencePosition,'center');
  const positions = new Set();
  const state = {...defaults(),template:'archive',sentence:'My words'};
  for (let i=0;i<40;i++) {
    const next = shuffleStyle(state,() => (i+.01)/40);
    if (next.template === 'center' && next.textMode === 'sentence') positions.add(next.sentencePosition);
    assert.equal(next.sentence,'My words');
  }
  assert.deepEqual([...positions].sort(),['bottom','center']);
});
