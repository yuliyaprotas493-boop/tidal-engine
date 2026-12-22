import test from 'node:test';
import assert from 'node:assert/strict';
import {rewrite} from './rewrite.mjs';
test('rewrites real fetch, media, URL calls, not literals or property fetches; imports stay relative',()=>{
 const code="import('./actor.js');/* new URL('bad') */ const s=\"fetch('bad')\"; const a=fetch(new URL('./area.bin',import.meta.url)); const b=new Audio(src); x.fetch('file');";
 const result=rewrite(code);assert.match(result,/import\('\.\/actor\.js'\)/);assert.match(result,/\/\* new URL\('bad'\) \*\//);assert.ok(result.includes("\"fetch('bad')\""));
 assert.ok(result.includes("globalThis.__tidalPinned.fetch(new globalThis.__tidalPinned.URL("));
 assert.ok(result.includes('new Audio(globalThis.__tidalPinned.media(src))'));assert.ok(result.includes("x.fetch('file')"));
});

