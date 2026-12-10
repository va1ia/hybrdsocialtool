import test from 'node:test';
import assert from 'node:assert/strict';
import { exportSize, mp4Type } from '../src/video.js';
import { render } from '../src/render.js';
import { defaults } from '../src/model.js';

test('video output keeps source proportions, avoids upscaling and uses even encoding dimensions', () => {
  for (const [w,h] of [[1080,1920],[1920,1080],[2160,3840],[640,640],[721,1281],[360,640]]) {
    const size=exportSize(w,h);
    assert.equal(size.width%2,0);assert.equal(size.height%2,0);
    assert.ok(Math.max(size.width,size.height)<=1920);
    assert.ok(Math.abs(size.width/size.height-w/h)<.005);
    assert.ok(size.width<=w+1&&size.height<=h+1);
  }
});
test('MP4 capability detection does not silently substitute a WebM file', () => {
  assert.equal(mp4Type({isTypeSupported:()=>false}),null);
  assert.equal(mp4Type({isTypeSupported:type=>type==='video/mp4'}),'video/mp4');
  assert.match(mp4Type({isTypeSupported:()=>true}),/avc1.*mp4a/);
  assert.doesNotMatch(mp4Type({isTypeSupported:()=>true},true),/mp4a/);
});
test('video frames are drawn uncropped and overlays stay inside portrait and landscape frames', () => {
  for (const [w,h] of [[360,640],[640,360],[640,640]]) for (const template of ['center','top','bottom','archive']) {
    const source={videoWidth:w,videoHeight:h};const calls=[],text=[];
    const context=new Proxy({
      drawImage:(...args)=>calls.push(args),fillText:(value,x,y)=>text.push({x,y}),
      measureText:value=>({width:value.length*10}),createLinearGradient:()=>({addColorStop(){}})
    },{get:(target,key)=>target[key]??(()=>{})});
    const canvas={getContext:()=>context};const art={centerWordmark:{},wordmark:{},lined:{},archiveLined:{}};
    render(canvas,{...defaults(),template,crop:{zoom:4,x:999,y:999,angle:40}},source,art,w);
    assert.equal(canvas.width,w);assert.equal(canvas.height,h);
    const image=calls.find(call=>call[0]===source);
    assert.deepEqual(image.slice(1),[-306,-612*h/w/2,612,612*h/w]);
    assert.ok(text.every(({y})=>y>=0&&y<612*h/w));
    const logo=calls.find(call=>Object.values(art).includes(call[0]));assert.ok(logo[2]>=0);
  }
});

// Exercise cleanup and failure handling independently of the actual browser encoder.
async function withRecordingBrowser(run) {
  const names=['document','HTMLCanvasElement','MediaRecorder','AudioContext','requestAnimationFrame','cancelAnimationFrame'];
  const previous=Object.fromEntries(names.map(key=>[key,globalThis[key]]));
  const state={videos:[],tracks:[],closed:0,stops:0};
  class Track { constructor(){this.stopped=false;state.tracks.push(this);} stop(){this.stopped=true;} }
  class Stream { constructor(){this.tracks=[new Track()];} getTracks(){return this.tracks;}getAudioTracks(){return this.tracks;}addTrack(t){this.tracks.push(t);} }
  class Video extends EventTarget {
    constructor(){super();this.duration=4;this.videoWidth=360;this.videoHeight=640;this.currentTime=0;this.ended=false;state.videos.push(this);}
    setAttribute(){} removeAttribute(){} remove(){this.removed=true;} pause(){this.paused=true;}
    load(){if(state.decodeError)this.error={code:state.decodeError};queueMicrotask(()=>this.dispatchEvent(new Event(state.decodeError?'error':'loadeddata')));}
    async play(){this.currentTime=1;this.paused=false;if(state.autoEnd!==false)setTimeout(()=>{this.ended=true;this.currentTime=4;this.onended?.();},5);}
  }
  class Canvas {captureStream(){return new Stream();}}
  class Recorder {
    static isTypeSupported(){return true;}
    constructor(){this.state='inactive';this.mimeType='video/mp4';state.recorder=this;}
    start(){this.state='recording';if(state.earlyStop)setTimeout(()=>this.stop(),0);}
    stop(){this.state='inactive';state.stops++;queueMicrotask(()=>{this.ondataavailable?.({data:new Blob(['encoded'])});this.onstop?.();});}
  }
  class Audio {
    constructor(){this.state='running';}
    async resume(){} async close(){state.closed++;}
    createMediaElementSource(){return {connect(){},disconnect(){}};}
    createMediaStreamDestination(){return {stream:new Stream(),disconnect(){}};}
  }
  globalThis.document=Object.assign(new EventTarget(),{hidden:false,body:{append(){}},createElement:type=>type==='video'?new Video():new Canvas()});
  globalThis.HTMLCanvasElement=Canvas;globalThis.MediaRecorder=Recorder;globalThis.AudioContext=Audio;
  globalThis.requestAnimationFrame=fn=>setTimeout(fn,16);globalThis.cancelAnimationFrame=clearTimeout;
  try {await run(state);} finally {for(const key of names){if(previous[key]===undefined)delete globalThis[key];else globalThis[key]=previous[key];}}
}
const {recordVideo,loadVideo}=await import('../src/video.js');
test('loading progress uses actual buffered ranges, excludes gaps and stops after readiness', async()=>{
  await withRecordingBrowser(async state=>{
    const progress=[];
    const pending=loadVideo('blob:fixture',new AbortController().signal,p=>progress.push(p));
    const video=state.videos[0];
    video.dispatchEvent(new Event('progress'));
    assert.equal(progress.at(-1),null);
    video.buffered={length:2,start:i=>[0,2][i],end:i=>[1,3][i]};
    video.dispatchEvent(new Event('progress'));
    assert.equal(progress.at(-1),.5);
    video.duration=NaN;video.dispatchEvent(new Event('loadedmetadata'));
    assert.equal(progress.at(-1),null);
    video.duration=4;
    await pending;
    assert.equal(progress.at(-1),.5);
    const count=progress.length;
    video.dispatchEvent(new Event('progress'));
    assert.equal(progress.length,count);
  });
});
test('completed exports release decoder, audio context and every captured track', async()=>{
  await withRecordingBrowser(async state=>{
    const progress=[];
    const result=await recordVideo({url:'blob:fixture',muted:false,signal:new AbortController().signal,draw(){},onProgress:p=>progress.push(p)});
    assert.ok(result.blob.size>0);assert.equal(result.width,360);assert.equal(progress.at(-1),100);
    assert.equal(state.closed,1);assert.ok(state.tracks.every(track=>track.stopped));assert.ok(state.videos.every(video=>video.removed));
  });
});
test('cancelled exports reject without a partial file and can immediately retry', async()=>{
  await withRecordingBrowser(async state=>{
    state.autoEnd=false;const controller=new AbortController();
    await assert.rejects(recordVideo({url:'blob:fixture',muted:false,signal:controller.signal,draw(){},onProgress:()=>controller.abort()}),{name:'AbortError'});
    assert.ok(state.tracks.every(track=>track.stopped));assert.equal(state.closed,1);
    state.autoEnd=true;
    const result=await recordVideo({url:'blob:fixture',muted:true,signal:new AbortController().signal,draw(){},onProgress(){}});
    assert.ok(result.blob.size>0);assert.ok(state.videos.every(video=>video.removed));
  });
});
test('an encoder stopping early is an error, never a successful truncated export', async()=>{
  await withRecordingBrowser(async state=>{
    state.autoEnd=false;state.earlyStop=true;
    await assert.rejects(recordVideo({url:'blob:fixture',muted:false,signal:new AbortController().signal,draw(){},onProgress(){}}),/before the video finished/);
    assert.ok(state.tracks.every(track=>track.stopped));assert.equal(state.closed,1);
  });
});
test('hiding the page cancels instead of producing a frozen video', async()=>{
  await withRecordingBrowser(async state=>{
    state.autoEnd=false;
    await assert.rejects(recordVideo({url:'blob:fixture',muted:false,signal:new AbortController().signal,draw(){},onProgress(){document.hidden=true;document.dispatchEvent(new Event('visibilitychange'));}}),/page was hidden/);
    assert.ok(state.tracks.every(track=>track.stopped));assert.equal(state.closed,1);
  });
});
test('cancelling during video loading disposes the source without starting an encoder', async()=>{
  await withRecordingBrowser(async state=>{
    const controller=new AbortController();controller.abort();
    await assert.rejects(recordVideo({url:'blob:fixture',muted:false,signal:controller.signal,draw(){},onProgress(){}}),{name:'AbortError'});
    assert.equal(state.recorder,undefined);assert.ok(state.videos.every(video=>video.removed));assert.equal(state.closed,1);
  });
});

const {animationTimeline,logoFrame,LOGO_DURATION,LOGO_LAST_FRAME}=await import('../src/logo-animation.js');
test('logo ending starts only at the end, finishes once and holds its final frame for two seconds',()=>{
  const timeline=animationTimeline(20);
  assert.equal(timeline.duration,20);assert.equal(timeline.hold,2);
  assert.equal(logoFrame(timeline.start-.01,20),null);
  assert.equal(logoFrame(timeline.start,20),0);
  assert.equal(logoFrame(18,20),LOGO_LAST_FRAME);
  assert.equal(logoFrame(19.9,20),LOGO_LAST_FRAME);
  assert.equal(logoFrame(20,20),LOGO_LAST_FRAME);
  const short=animationTimeline(1);
  assert.equal(short.start,0);assert.equal(short.duration,LOGO_DURATION+2);
});
test('short-video ending renders a black background instead of holding the source frame',()=>{
  const source={videoWidth:360,videoHeight:640,duration:1,currentTime:1};const calls=[],fills=[];
  const context=new Proxy({drawImage:(...args)=>calls.push(args),fillRect(){fills.push(this.fillStyle);}}, {get:(t,k)=>t[k]??(()=>{})});
  const tileContext=new Proxy({}, {get:(t,k)=>t[k]??(()=>{})});
  const tile={width:512,height:511,getContext:()=>tileContext};const animation={sheets:[{},{}],tile,cached:''};
  const canvas={getContext:()=>context};
  render(canvas,{...defaults(),template:'animation',animationTime:LOGO_DURATION,color:'white'},source,{logoAnimation:animation},360);
  assert.ok(fills.includes('#000'));assert.ok(!calls.some(c=>c[0]===source));
  const logo=calls.find(c=>c[0]===tile);
  assert.ok(logo);assert.ok(Math.abs(logo[1]+logo[3]/2-306)<1e-8);
  assert.ok(Math.abs(logo[2]+logo[4]/2-612*640/360/2)<1e-8);
});
test('extended export continues drawing beyond source end and can be cancelled there',async()=>{
  await withRecordingBrowser(async state=>{
    const controller=new AbortController();const times=[];
    await assert.rejects(recordVideo({url:'blob:fixture',muted:true,signal:controller.signal,outputDuration:d=>d+2,draw(canvas,video,size,time){times.push(time);},onProgress(){if(times.at(-1)>4)controller.abort();}}),{name:'AbortError'});
    assert.ok(times.some(t=>t>4));assert.ok(state.tracks.every(track=>track.stopped));
  });
});
test('long videos retain the source background at the very last frame',()=>{
  const source={videoWidth:360,videoHeight:640,duration:20,currentTime:20};const images=[];
  const context=new Proxy({drawImage:(...args)=>images.push(args)}, {get:(t,k)=>t[k]??(()=>{})});
  render({getContext:()=>context},{...defaults(),template:'animation',animationTime:20},source,{},360);
  assert.ok(images.some(call=>call[0]===source));
});

const {logoPlacement}=await import('../src/logo-animation.js');
const {readFileSync}=await import('node:fs');
const logoGeometry=JSON.parse(readFileSync(new URL('../public/assets/logo-animation/manifest.json',import.meta.url),'utf8'));
test('logo adds three original drops for four times total travel and keeps final content centered',()=>{
  for(const [width,height] of [[612,1088],[1088,612],[612,765]]){
    const first=logoPlacement(0,width,height,logoGeometry),middle=logoPlacement(14,width,height,logoGeometry),end=logoPlacement(LOGO_LAST_FRAME,width,height,logoGeometry);
    assert.ok(Math.abs(first.offsetY + Math.min(width*.55,height*.55)*(200/3)/3176*3)<1e-8);
    assert.ok(first.y<middle.y&&middle.y<end.y);assert.equal(end.offsetY,0);
    const bounds=logoGeometry.settledBounds,scale=end.width/logoGeometry.frameWidth;
    assert.ok(Math.abs(end.x+(bounds.x+bounds.width/2)*scale-width/2)<1e-8);
    assert.ok(Math.abs(end.y+(bounds.y+bounds.height/2)*scale-height/2)<1e-8);
    assert.deepEqual(logoPlacement(LOGO_LAST_FRAME,width,height,logoGeometry),logoPlacement(LOGO_LAST_FRAME+60,width,height,logoGeometry));
  }
});

test('unsupported video codecs produce a useful error and release the failed decoder',async()=>{
  await withRecordingBrowser(async state=>{
    state.decodeError=4;
    await assert.rejects(recordVideo({url:'blob:unsupported',muted:true,signal:new AbortController().signal,draw(){},onProgress(){}}),/could not decode.*H\.264/);
    assert.ok(state.videos.every(video=>video.removed));assert.equal(state.recorder,undefined);
  });
});
