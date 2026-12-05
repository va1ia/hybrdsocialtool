import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {allowsManualRefresh,refreshWindow,snapshotResponse,startRefreshResponse,refreshStatusResponse,cachedImageResponse} from '../src/sync.js';
function setup() {
  const database = new DatabaseSync(':memory:');
  database.exec(readFileSync(new URL('../drizzle/0000_instagram_sync.sql',import.meta.url),'utf8'));
  const objects = new Map();
  const env = {APIFY_ENABLED:'true',APIFY_TOKEN:'test-secret',DB:{prepare(sql){let values=[];return {bind(...args){values=args;return this;},async first(){return database.prepare(sql).get(...values) || null;},async run(){return database.prepare(sql).run(...values);}};}},BUCKET:{async put(key,body,options){objects.set(key,{body,httpMetadata:options.httpMetadata});},async get(key){return objects.get(key);},async delete(key){objects.delete(key);}}};
  return {env,database,objects};
}
const manual = () => new Request('https://hybrd-social-studio.cocoon-stora-7868.chatgpt.site/api/profile/refresh',{method:'POST',headers:{Origin:'https://va1ia.github.io','X-HYBRD-Refresh':'1'}});
test('only explicit permitted manual refresh requests can start a provider run',async()=>{
  const {env}=setup();let calls=0;
  for (const request of [new Request(manual().url),new Request(manual().url,{method:'POST',headers:{Origin:'https://unrelated.example','X-HYBRD-Refresh':'1'}})]) {
    assert.equal(allowsManualRefresh(request),false);
    assert.equal((await startRefreshResponse(request,env,()=>{calls++;})).status,403);
  }
  assert.equal(calls,0);assert.equal(allowsManualRefresh(manual()),true);
  assert.equal((await snapshotResponse(env)).status,404);
});
test('concurrent refresh clicks share one run and reserve one attempt',async()=>{
  const {env,database}=setup();let calls=0;
  const fetcher=async(url,options)=>{calls++;assert.ok(!String(url).includes('test-secret'));assert.equal(new URL(url).searchParams.get('maxTotalChargeUsd'),'0.003');assert.deepEqual(JSON.parse(options.body),{usernames:['hybrd.studios']});return Response.json({data:{id:'RUN1'}});};
  const responses=await Promise.all(Array.from({length:8},()=>startRefreshResponse(manual(),env,fetcher)));
  assert.ok(responses.every(response=>response.status===202));assert.equal(calls,1);
  const row=database.prepare('SELECT * FROM instagram_sync').get();assert.equal(row.day_count,1);assert.equal(row.month_count,1);
});
test('daily and monthly budgets block new runs even without a snapshot',async()=>{
  for(const [dayCount,monthCount] of [[30,30],[0,900]]) {
    const {env,database}=setup();const w=refreshWindow();
    database.prepare('INSERT INTO instagram_sync (id,day_key,day_count,month_key,month_count) VALUES(1,?,?,?,?)').run(w.day,dayCount,w.month,monthCount);
    assert.equal((await startRefreshResponse(manual(),env,()=>{throw new Error('Must not spend');})).status,429);
  }
});
test('completed runs cache image bytes and expose a durable shared snapshot',async()=>{
  const {env,database,objects}=setup();let starts=0;
  const fetcher=async(url)=>{
    const path=String(url);
    if(path.includes('/acts/')) {starts++;return Response.json({data:{id:'RUN1'}});}
    if(path.includes('/actor-runs/')) return Response.json({data:{status:'SUCCEEDED',finishedAt:'2026-12-05T16:00:00Z',defaultDatasetId:'DATA1'}});
    if(path.includes('/datasets/')) return Response.json([{username:'hybrd.studios',fullName:'HYBRD',latestPosts:[{id:'1',shortCode:'ABC',displayUrl:'https://a.cdninstagram.com/image.jpg',isPinned:true}]}]);
    return new Response(new Uint8Array([1,2,3]),{headers:{'Content-Type':'image/jpeg'}});
  };
  await startRefreshResponse(manual(),env,fetcher);
  const response=await refreshStatusResponse(env,fetcher);assert.equal(response.status,200);
  const profile=await response.json();assert.equal(profile.media.length,1);assert.equal(objects.size,1);
  const key=profile.imageKeys[profile.media[0].thumbnail];assert.match(key,/^[a-f0-9]{64}$/);
  const image=await cachedImageResponse(new Request('https://example.com/api/cached-image/'+key),env);
  assert.deepEqual([...new Uint8Array(await image.arrayBuffer())],[1,2,3]);
  assert.deepEqual(await (await snapshotResponse(env)).json(),profile);
  const reused=await startRefreshResponse(manual(),env,fetcher);assert.equal(reused.status,200);assert.equal(starts,1);
  database.prepare("UPDATE instagram_sync SET run_id='RUN2',lease_until=? WHERE id=1").run(Date.now()+60000);
  assert.equal((await refreshStatusResponse(env,async()=>Response.json({data:{status:'FAILED'}}))).status,503);
  assert.deepEqual(await (await snapshotResponse(env)).json(),profile);
});
