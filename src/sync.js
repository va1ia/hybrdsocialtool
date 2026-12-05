import { safeImageURL, normalizeApifyProfile } from './profile.js';
const SYNC_HEADERS = { 'Cache-Control': 'no-store' };
const SYNC_ORIGIN = 'https://hybrd-social-studio.cocoon-stora-7868.chatgpt.site';
export function allowsManualRefresh(request) {
  return request.method === 'POST' && request.headers.get('X-HYBRD-Refresh') === '1' &&
    [SYNC_ORIGIN, 'https://va1ia.github.io', 'http://127.0.0.1:5173'].includes(request.headers.get('Origin'));
}
export function refreshWindow(now = Date.now()) {
  const iso = new Date(now).toISOString();
  return { now, day: iso.slice(0,10), month: iso.slice(0,7), lease: now + 180000, cooldown: now - 60000 };
}
function syncJSON(value, status = 200) { return Response.json(value, {status,headers:SYNC_HEADERS}); }
async function syncRow(env) { return env.DB.prepare('SELECT * FROM instagram_sync WHERE id = 1').first(); }
async function storedProfile(env) {
  const row = await syncRow(env);
  return row?.snapshot ? JSON.parse(row.snapshot) : null;
}
export async function snapshotResponse(env) {
  if (!env.DB) return syncJSON({error:'The shared preview is not configured.'},503);
  const profile = await storedProfile(env);
  return profile ? syncJSON(profile) : syncJSON({error:'No saved profile yet.'},404);
}
export async function startRefreshResponse(request, env, fetcher = fetch) {
  if (!allowsManualRefresh(request)) return syncJSON({error:'Use the Refresh button to update the preview.'},403);
  if (env.APIFY_ENABLED !== 'true' || !env.APIFY_TOKEN || !env.DB || !env.BUCKET) return syncJSON({error:'Instagram sync is not configured.'},503);
  await env.DB.prepare('INSERT OR IGNORE INTO instagram_sync (id) VALUES (1)').run();
  const w = refreshWindow();
  // Reserve the attempt atomically across visitors, including failed provider runs.
  const reservation = await env.DB.prepare(`UPDATE instagram_sync SET lease_until = ?, last_attempt = ?, day_key = ?, day_count = CASE WHEN day_key = ? THEN day_count + 1 ELSE 1 END, month_key = ?, month_count = CASE WHEN month_key = ? THEN month_count + 1 ELSE 1 END WHERE id = 1 AND lease_until < ? AND last_attempt < ? AND (day_key != ? OR day_count < 30) AND (month_key != ? OR month_count < 900) RETURNING id`)
    .bind(w.lease,w.now,w.day,w.day,w.month,w.month,w.now,w.cooldown,w.day,w.month).first();
  if (!reservation) {
    const row = await syncRow(env);
    if (row.lease_until >= w.now) return syncJSON({refreshing:true},202);
    if (row.last_attempt >= w.cooldown && row.snapshot) return syncJSON({...JSON.parse(row.snapshot),reused:true});
    return syncJSON({error:'Refresh is temporarily limited. Please try again later. Your saved preview is still available.'},429);
  }
  try {
    const url = new URL('https://api.apify.com/v2/acts/apify~instagram-profile-scraper/runs');
    url.searchParams.set('timeout','90'); url.searchParams.set('maxItems','1'); url.searchParams.set('maxTotalChargeUsd','0.003');
    const response = await fetcher(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),headers:{Authorization:`Bearer ${env.APIFY_TOKEN}`,'Content-Type':'application/json'},body:JSON.stringify({usernames:['hybrd.studios']})});
    if (!response.ok) throw new Error(`Apify HTTP ${response.status}`);
    const run = (await response.json()).data;
    if (!/^[\w-]+$/.test(run?.id || '')) throw new Error('Invalid run');
    await env.DB.prepare('UPDATE instagram_sync SET run_id = ? WHERE id = 1 AND last_attempt = ?').bind(run.id,w.now).run();
    return syncJSON({refreshing:true},202);
  } catch (error) {
    console.warn('Instagram refresh start failed:', error.name, error.message);
    await env.DB.prepare('UPDATE instagram_sync SET lease_until = 0, run_id = NULL WHERE id = 1 AND last_attempt = ?').bind(w.now).run();
    return syncJSON({error:'Could not start the refresh. Your saved preview is still available.',code:String(error.message).replaceAll(env.APIFY_TOKEN,'[redacted]').slice(0,180)},503);
  }
}
async function apifyRead(path, env, fetcher) {
  const response = await fetcher(`https://api.apify.com/v2/${path}`,{redirect:'error',headers:{Authorization:`Bearer ${env.APIFY_TOKEN}`},signal:AbortSignal.timeout(15000)});
  if (!response.ok) throw new Error(`Apify HTTP ${response.status}`);
  return response.json();
}
export async function cacheProfileImages(profile, bucket, fetcher = fetch) {
  const urls = [...new Set([profile.avatar,...profile.media.map(item=>item.thumbnail)].filter(Boolean))];
  const imageKeys = {};
  // Limit concurrent CDN requests while keeping the complete last successful snapshot.
  let index = 0;
  await Promise.all(Array.from({length:Math.min(4,urls.length)},async()=>{
    while (index < urls.length) {
      const url = urls[index++];
      if (!safeImageURL(url)) throw new Error('Invalid profile image');
      const bytes = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(url));
      const key = Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
      const response = await fetcher(url,{redirect:'error',signal:AbortSignal.timeout(15000)});
      const type = response.headers.get('content-type')?.split(';')[0];
      if (!response.ok || !['image/jpeg','image/png','image/webp','image/avif'].includes(type)) throw new Error('Image unavailable');
      const body = await response.arrayBuffer();
      if (!body.byteLength || body.byteLength > 8*1024*1024) throw new Error('Invalid image size');
      await bucket.put(`instagram/${key}`,body,{httpMetadata:{contentType:type}});
      imageKeys[url] = key;
    }
  }));
  return {...profile,imageKeys};
}
export async function refreshStatusResponse(env, fetcher = fetch) {
  if (!env.DB || !env.APIFY_TOKEN || !env.BUCKET) return syncJSON({error:'Instagram sync is not configured.'},503);
  const row = await syncRow(env);
  if (!row?.run_id) return row?.snapshot ? syncJSON(JSON.parse(row.snapshot)) : syncJSON({error:'No refresh is running.'},404);
  try {
    const run = (await apifyRead(`actor-runs/${encodeURIComponent(row.run_id)}`,env,fetcher)).data;
    if (['READY','RUNNING','TIMING-OUT','ABORTING'].includes(run?.status) && row.lease_until > Date.now()) return syncJSON({refreshing:true},202);
    if (run?.status !== 'SUCCEEDED' || !/^[\w-]+$/.test(run.defaultDatasetId || '')) throw new Error('Refresh failed');
    const items = await apifyRead(`datasets/${run.defaultDatasetId}/items?clean=true`,env,fetcher);
    const profile = normalizeApifyProfile(items.find(item=>item.username === 'hybrd.studios'),new Date(run.finishedAt));
    if (!profile.media.length) throw new Error('No images returned');
    const next = await cacheProfileImages(profile,env.BUCKET,fetcher);
    const saved = await env.DB.prepare('UPDATE instagram_sync SET snapshot = ?, run_id = NULL, lease_until = 0 WHERE id = 1 AND run_id = ? RETURNING id').bind(JSON.stringify(next),row.run_id).first();
    if (saved && row.snapshot) {
      const oldKeys = Object.values(JSON.parse(row.snapshot).imageKeys || {});
      const current = new Set(Object.values(next.imageKeys));
      await Promise.allSettled(oldKeys.filter(key=>!current.has(key)).map(key=>env.BUCKET.delete(`instagram/${key}`)));
    }
    return syncJSON(next);
  } catch (error) {
    console.warn('Instagram refresh completion failed:', error.name, error.message);
    await env.DB.prepare('UPDATE instagram_sync SET run_id = NULL, lease_until = 0 WHERE id = 1 AND run_id = ?').bind(row.run_id).run();
    return syncJSON({error:'Could not finish the refresh. Your saved preview is still available.'},503);
  }
}
export async function cachedImageResponse(request, env) {
  const key = new URL(request.url).pathname.split('/').pop();
  if (!/^[a-f0-9]{64}$/.test(key) || !env.BUCKET) return new Response('Not found',{status:404});
  const image = await env.BUCKET.get(`instagram/${key}`);
  return image ? new Response(image.body,{headers:{'Content-Type':image.httpMetadata?.contentType || 'image/jpeg','Cache-Control':'public, max-age=86400'}}) : new Response('Image unavailable',{status:404});
}
