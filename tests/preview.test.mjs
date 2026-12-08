import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
function panel() {
  return {
    builds:0, image:null, existing:null,
    set innerHTML(value) {this.html=value;this.builds++;this.image={src:'initial',classList:{contains:()=>false}};this.existing={src:'saved-post',classList:{contains:()=>false}};this.button={};},
    get innerHTML() {return this.html;},
    querySelector(selector) {return selector.endsWith(' img') ? this.image : this.button;}
  };
}
test('custom design updates preserve existing preview images and rebuild only for new profile data',async()=>{
  const elements={'instagram-main':panel(),'instagram-post':panel(),'sync-status':panel()};
  const document={createElement:()=>({}),getElementById:id=>elements[id],querySelectorAll:()=>[]};
  const source=(await readFile(new URL('../src/app.js',import.meta.url),'utf8')).replace(/^import .*;\n/gm,'').replace(/initialize\(\);\s*$/,'');
  const context=vm.createContext({document,defaults:()=>({previewTab:'main',caption:''}),apiURL:path=>path,console});
  vm.runInContext(source+`\nlet designRevision=0; croppedArtwork=()=> 'data:custom-'+(++designRevision);\n globalThis.previewTest={render:renderPreview,tab:value=>{state.previewTab=value;},profile:value=>{profile=value;}};`,context);
  const api=context.previewTest;
  const profile={username:'hybrd.studios',avatar:'https://a.cdninstagram.com/avatar.jpg',media:[{thumbnail:'https://a.cdninstagram.com/post.jpg'}],fetchedAt:'2026-12-05T18:00:00Z'};
  api.profile(profile);api.render();
  const main=elements['instagram-main'],existing=main.existing,custom=main.image;
  api.render();api.render();
  assert.equal(main.builds,1);assert.equal(main.existing,existing);assert.equal(main.image,custom);assert.equal(custom.src,'data:custom-3');
  api.tab('post');api.render();const post=elements['instagram-post'],postImage=post.image;
  api.render();assert.equal(post.builds,1);assert.equal(post.image,postImage);
  api.tab('main');api.render();assert.equal(main.existing,existing);assert.equal(main.builds,1);
  api.profile({...profile,fetchedAt:'2026-12-05T19:00:00Z'});api.render();
  assert.equal(main.builds,2);assert.notEqual(main.existing,existing);
});

test('playback redraws keep the same button content until play/pause actually changes',async()=>{
  let label='Play',replacements=0;
  const button={getAttribute:()=>label,setAttribute:(_,value)=>{label=value;},set innerHTML(value){replacements++;this.markup=value;}};
  const elements={'video-play':button};
  const document={createElement:()=>({}),getElementById:id=>elements[id]??(elements[id]={})};
  const source=(await readFile(new URL('../src/app.js',import.meta.url),'utf8')).replace(/^import .*;\n/gm,'').replace(/initialize\(\);\s*$/,'');
  const context=vm.createContext({document,defaults:()=>({template:'center'}),mp4Type:()=>true,cancelAnimationFrame(){}});
  vm.runInContext(source+`\nvideo={paused:false,currentTime:1,duration:20,videoWidth:1080,videoHeight:1920,mute:false,pause(){this.paused=true;}};globalThis.playbackTest={update:updateVideoControls,pause:pausePlayback,video};`,context);
  const api=context.playbackTest;
  api.update();assert.equal(label,'Pause');assert.equal(replacements,1);
  const icon=button.markup;
  for(let i=0;i<60;i++){api.video.currentTime+=1/60;api.update();}
  assert.equal(replacements,1);assert.equal(button.markup,icon);
  api.pause();assert.equal(api.video.paused,true);assert.equal(label,'Play');assert.equal(replacements,2);
  for(let i=0;i<10;i++)api.update();
  assert.equal(replacements,2);
});
