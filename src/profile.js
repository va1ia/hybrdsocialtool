const ACCOUNT = 'hybrd.studios';
const PROFILE_URL = `https://www.instagram.com/${ACCOUNT}/`;
export function decodeEntities(value = '') {
  return value.replace(/&(?:#(x[0-9a-f]+|\d+)|amp|quot|apos|lt|gt);/gi, (match, code) => {
    if (code) { const number = code[0].toLowerCase() === 'x' ? parseInt(code.slice(1), 16) : parseInt(code, 10); return number <= 0x10ffff && number > 0 ? String.fromCodePoint(number) : ''; }
    return ({ '&amp;': '&', '&quot;': '"', '&apos;': "'", '&lt;': '<', '&gt;': '>' })[match.toLowerCase()] || match;
  });
}
function meta(html, key) {
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = {};
    for (const attribute of match[0].matchAll(/([\w:-]+)\s*=\s*(["'])(.*?)\2/gs)) attrs[attribute[1].toLowerCase()] = decodeEntities(attribute[3]);
    if (attrs.property === key || attrs.name === key) return attrs.content || '';
  }
  return '';
}
export function safeImageURL(value) {
  try { const url = new URL(value); return url.protocol === 'https:' && (url.hostname.endsWith('.cdninstagram.com') || url.hostname.endsWith('.fbcdn.net')) && !url.port && !url.username && !url.password ? url.href : null; }
  catch { return null; }
}
function safeWebsite(value) { try { const url = new URL(value); return ['http:', 'https:'].includes(url.protocol) ? url.href : null; } catch { return null; } }
function mediaItem(node) {
  const thumbnail = safeImageURL(node.display_url || node.thumbnail_src || node.image_versions2?.candidates?.[0]?.url || node.carousel_media?.[0]?.image_versions2?.candidates?.[0]?.url);
  const shortcode = node.shortcode || node.code;
  if (!thumbnail || typeof shortcode !== 'string' || !/^[\w-]+$/.test(shortcode)) return null;
  return { id: String(node.id || node.pk || shortcode), shortcode, thumbnail,
    caption: node.edge_media_to_caption?.edges?.[0]?.node?.text || node.caption?.text || '',
    pinned: Boolean(node.is_pinned || node.pinned_for_users?.length), timestamp: node.taken_at_timestamp || node.taken_at || null };
}
function numberFromText(text) {
  const match = text.replace(/,/g, '').match(/^(\d+(?:\.\d+)?)([kmb])?$/i);
  if (!match) return null;
  // Rounded public counts remain strings so the UI never claims false precision.
  return match[2] ? text : Number(match[1]);
}
export function parseProfile(html, now = new Date()) {
  const description = meta(html, 'description'); const summary = meta(html, 'og:description') || description;
  const title = meta(html, 'og:title'); const canonical = meta(html, 'og:url');
  if (!title.includes(`@${ACCOUNT}`) && canonical.replace(/\/$/, '') !== PROFILE_URL.replace(/\/$/, '')) throw new Error('Instagram did not return the requested public profile.');
  const stats = summary.match(/([\d.,]+[kmb]?)\s+Followers,?\s+([\d.,]+[kmb]?)\s+Following,?\s+([\d.,]+[kmb]?)\s+Posts/i);
  const result = { username: ACCOUNT, name: title.split(' (@')[0] || 'HYBRD', avatar: safeImageURL(meta(html, 'og:image')),
    followers: stats ? numberFromText(stats[1]) : null, following: stats ? numberFromText(stats[2]) : null,
    posts: stats ? numberFromText(stats[3]) : null, bio: null, website: null, media: [], fetchedAt: now.toISOString(), missing: [] };
  const bio = description.match(/on Instagram:\s*"([\s\S]*)"\s*$/i); if (bio) result.bio = bio[1];
  let visited = 0;
  function visit(value, depth = 0) {
    if (!value || typeof value !== 'object' || depth > 35 || ++visited > 100000) return;
    if (value.username === ACCOUNT) {
      if (typeof value.full_name === 'string') result.name = value.full_name;
      if (typeof value.biography === 'string') result.bio = value.biography;
      result.avatar = safeImageURL(value.profile_pic_url_hd || value.profile_pic_url) || result.avatar;
      result.website = safeWebsite(value.external_url) || result.website;
      for (const [field, number] of [['followers', value.edge_followed_by?.count ?? value.follower_count], ['following', value.edge_follow?.count ?? value.following_count], ['posts', value.edge_owner_to_timeline_media?.count ?? value.media_count]]) if (Number.isFinite(number)) result[field] = number;
      const nodes = value.edge_owner_to_timeline_media?.edges?.map(edge => edge.node) || value.items || [];
      for (const node of nodes) { const item = mediaItem(node); if (item && !result.media.some(old => old.id === item.id)) result.media.push(item); }
    }
    // Only accept timeline items whose owner is the requested account.
    if (value.user?.username === ACCOUNT || value.owner?.username === ACCOUNT) {
      const item = mediaItem(value); if (item && !result.media.some(old => old.id === item.id)) result.media.push(item);
    }
    for (const child of Object.values(value)) if (child && typeof child === 'object') visit(child, depth + 1);
  }
  for (const match of html.matchAll(/<script\b[^>]*type=["']application\/(?:ld\+)?json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { visit(JSON.parse(match[1])); } catch { /* Ignore non-profile bootstrap data. */ }
  }
  result.media = result.media.slice(0, 12);
  for (const [label, value] of [['avatar', result.avatar], ['bio', result.bio], ['website', result.website], ['post count', result.posts], ['followers', result.followers], ['following', result.following]]) if (value === null || value === undefined) result.missing.push(label);
  if (!result.media.length) result.missing.push('posts and pinned order');
  if (!result.avatar && result.followers === null && !result.bio) throw new Error('Instagram returned no usable public profile data.');
  return result;
}
async function boundedFetch(url, options = {}) {
  const response = await fetch(url, { ...options, redirect: 'manual', signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error('The public resource is unavailable.');
  const length = Number(response.headers.get('content-length'));
  if (length > 8 * 1024 * 1024) throw new Error('The public resource is too large.');
  return response;
}
export function normalizeApifyProfile(value, now = new Date()) {
  if (!value || value.username !== ACCOUNT || value.private === true || value.isPrivate === true) throw new Error('The provider did not return the requested public account.');
  const media = (Array.isArray(value.latestPosts) ? value.latestPosts : []).map(node => {
    const thumbnail = safeImageURL(node.displayUrl || node.thumbnailUrl || node.images?.[0]);
    const shortcode = node.shortCode || node.shortcode;
    if (!thumbnail || typeof shortcode !== 'string' || !/^[\w-]+$/.test(shortcode)) return null;
    return { id: String(node.id || shortcode), shortcode, thumbnail, caption: typeof node.caption === 'string' ? node.caption : '',
      pinned: typeof node.isPinned === 'boolean' ? node.isPinned : null,
      timestamp: node.timestamp || null };
  }).filter(Boolean).slice(0, 12);
  const count = number => Number.isFinite(number) && number >= 0 ? number : null;
  const result = { username: ACCOUNT, name: typeof value.fullName === 'string' ? value.fullName : 'HYBRD',
    avatar: safeImageURL(value.profilePicUrlHD || value.profilePicUrl), bio: typeof value.biography === 'string' ? value.biography : null,
    website: safeWebsite(value.externalUrl || value.externalUrls?.[0]?.url), followers: count(value.followersCount),
    following: count(value.followsCount), posts: count(value.postsCount), media, fetchedAt: now.toISOString(), source: 'Apify', missing: [] };
  for (const [label, data] of [['avatar', result.avatar], ['bio', result.bio], ['website', result.website], ['post count', result.posts], ['followers', result.followers], ['following', result.following]]) if (data === null) result.missing.push(label);
  if (!media.length) result.missing.push('posts and pinned order');
  else if (media.some(item => item.pinned === null)) result.missing.push('pinned order');
  return result;
}
export async function fetchApifyProfile(env = {}, fetcher = fetch) {
  // Both switches are required. An unconfigured installation never makes billable requests.
  if (env.APIFY_ENABLED !== 'true' || !env.APIFY_TOKEN) return null;
  const url = new URL('https://api.apify.com/v2/actors/apify~instagram-profile-scraper/run-sync-get-dataset-items');
  url.searchParams.set('timeout', '15'); url.searchParams.set('maxItems', '1');
  url.searchParams.set('maxTotalChargeUsd', '0.003');
  const response = await fetcher(url, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(18000),
    headers: { Authorization: `Bearer ${env.APIFY_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ usernames: [ACCOUNT] }) });
  if (!response.ok) throw new Error('The external profile service is unavailable.');
  const rows = await response.json(); if (!Array.isArray(rows)) throw new Error('Invalid provider response.');
  const account = rows.find(row => row.username === ACCOUNT); return normalizeApifyProfile(account);
}
export async function profileResponse(env = {}) {
  const direct = async () => {
    const response = await boundedFetch(PROFILE_URL + '?hl=en', { headers: { Accept: 'text/html', 'Accept-Language': 'en-US,en;q=0.9' }, cache: 'no-store' });
    const html = await response.text(); if (html.length > 8 * 1024 * 1024) throw new Error('The profile page is too large.');
    return { ...parseProfile(html), source: 'Instagram' };
  };
  const [instagram, external] = await Promise.allSettled([direct(), fetchApifyProfile(env)]);
  const nativeProfile = instagram.status === 'fulfilled' ? instagram.value : null;
  const externalProfile = external.status === 'fulfilled' ? external.value : null;
  let profile = externalProfile || nativeProfile;
  if (profile && nativeProfile && externalProfile) {
    // A partial provider response must not erase fields available from Instagram itself.
    profile = { ...externalProfile };
    for (const key of ['avatar', 'bio', 'website', 'followers', 'following', 'posts']) if (profile[key] === null) profile[key] = nativeProfile[key];
    if (!profile.media.length && nativeProfile.media.length) profile.media = nativeProfile.media;
    profile.missing = profile.missing.filter(label => ({ avatar: profile.avatar, bio: profile.bio, website: profile.website,
      followers: profile.followers, following: profile.following, 'post count': profile.posts })[label] == null);
  }
  if (profile) return Response.json(profile, { headers: { 'Cache-Control': 'no-store' } });
  return Response.json({ error: 'Instagram is not returning public profile data. Please retry.', username: ACCOUNT },
    { status: 503, headers: { 'Cache-Control': 'no-store' } });
}
export async function imageResponse(request) {
  const input = new URL(request.url).searchParams.get('url'); const url = safeImageURL(input);
  if (!url || url.length > 5000) return new Response('Invalid image URL', { status: 400 });
  try {
    const response = await boundedFetch(url); const type = response.headers.get('content-type')?.split(';')[0];
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(type)) return new Response('Unsupported image type', { status: 415 });
    const bytes = await response.arrayBuffer(); if (bytes.byteLength > 8 * 1024 * 1024) throw new Error('Image too large.');
    return new Response(bytes, { headers: { 'Content-Type': type, 'Cache-Control': 'private, max-age=300', 'X-Content-Type-Options': 'nosniff' } });
  } catch { return new Response('Image unavailable', { status: 502 }); }
}
