import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { corsHeaders } from '../src/http.js';
import { apiURL } from '../src/paths.js';
test('GitHub Pages can read public preview endpoints without credential sharing',()=>{
 const headers=corsHeaders('https://va1ia.github.io');
 assert.equal(headers.get('Access-Control-Allow-Origin'),'https://va1ia.github.io');
 assert.equal(headers.get('Access-Control-Allow-Credentials'),null);
 assert.equal(corsHeaders('https://unrelated.example').get('Access-Control-Allow-Origin'),null);
});
test('API requests use the configured backend while editor assets remain path-relative',async()=>{
 const original=globalThis.HYBRD_CONFIG;
 try {globalThis.HYBRD_CONFIG={apiOrigin:'https://api.example'};assert.equal(apiURL('/api/profile'),'https://api.example/api/profile');}
 finally {globalThis.HYBRD_CONFIG=original;}
 for(const file of ['public/index.html','public/style.css','src/app.js','src/render.js']) {
  const source=await readFile(new URL('../'+file,import.meta.url),'utf8');
  assert.doesNotMatch(source, /["'`(]\/assets\//);
 }
});
