import test from 'node:test';
import assert from 'node:assert/strict';
import { parseProfile, safeImageURL } from '../src/profile.js';
const base = `<meta property="og:url" content="https://www.instagram.com/hybrd.studios/"><meta property="og:title" content="HYBRD (@hybrd.studios) • Instagram"><meta property="og:description" content="2,752 Followers, 136 Following, 243 Posts"><meta name="description" content="HYBRD on Instagram: &quot;Where culture is felt&quot;"><meta property="og:image" content="https://scontent.cdninstagram.com/avatar.jpg">`;
test('public metadata is parsed without inventing absent feed or website data', () => {
 const p=parseProfile(base,new Date('2026-12-03T18:00:00Z'));
 assert.equal(p.followers,2752);assert.equal(p.posts,243);assert.equal(p.bio,'Where culture is felt');assert.deepEqual(p.media,[]);assert.ok(p.missing.includes('posts and pinned order'));assert.ok(p.missing.includes('website'));assert.equal(p.website,null);
});
test('rounded public counts keep their original precision',()=>{assert.equal(parseProfile(base.replace('2,752 Followers','2.7K Followers')).followers,'2.7K');});
test('embedded data uses only the requested account and its posts',()=>{
 const html=base+`<script type="application/json">${JSON.stringify({user:{username:'hybrd.studios',biography:'Live bio',external_url:'https://hybrd.studio',edge_owner_to_timeline_media:{count:244,edges:[{node:{id:'123',shortcode:'ABC',display_url:'https://a.cdninstagram.com/photo.jpg'}}]}},other:{owner:{username:'other'},shortcode:'OTHER',display_url:'https://a.cdninstagram.com/other.jpg'}})}</script>`;
 const p=parseProfile(html);assert.equal(p.bio,'Live bio');assert.equal(p.posts,244);assert.equal(p.media.length,1);assert.equal(p.media[0].shortcode,'ABC');assert.equal(p.website,'https://hybrd.studio/');
});
test('login and challenge pages never become a successful sync',()=>{assert.throws(()=>parseProfile('<html>Log in</html>'));});
test('image proxy rejects internal addresses, deceptive hosts, credentials, and alternate ports',()=>{
 for(const url of ['http://a.cdninstagram.com/a','https://127.0.0.1/a','https://cdninstagram.com.attacker.test/a','https://a.cdninstagram.com:444/a','https://user:pass@a.cdninstagram.com/a','file:///etc/passwd'])assert.equal(safeImageURL(url),null);
 assert.equal(safeImageURL('https://a.cdninstagram.com/a.jpg'),'https://a.cdninstagram.com/a.jpg');
});
