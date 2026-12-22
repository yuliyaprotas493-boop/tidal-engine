import test from 'node:test';
import assert from 'node:assert/strict';
import {rewrite} from './rewrite.mjs';
test('rewrites real fetch, media, URL calls, not literals or property fetches; imports stay relative',()=>{
 const code="import('./actor.js');/* new URL('bad') */ const s=\"fetch('bad')\"; const a=fetch(new URL('./area.bin',import.meta.url)); const b=new Audio(src); x.fetch('file');";
 const result=rewrite(code);assert.match(result,/import\('\.\/actor\.js'\)/);assert.match(result,/\/\* new URL\('bad'\) \*\//);assert.ok(result.includes("\"fetch('bad')\""));
 assert.ok(result.includes("globalThis.__tidalPinned.fetch(new globalThis.__tidalPinned.URL("));
 assert.ok(result.includes('new Audio(globalThis.__tidalPinned.media(src))'));assert.ok(result.includes("x.fetch('file')"));
});

import {prependRuntime} from './rewrite.mjs';
test('installs one synchronous resolver before content even when head/html are implicit',()=>{
 const b='<script src="release-runtime.js"></script>';
 for(const [source,prefix] of [
  ['<!doctype html><meta charset=utf-8><script type=module>fetch("a")</script>','<!doctype html>'],
  ['\uFEFF<!-- <head> --><!DOCTYPE html>\n<HTML lang="et"><Head data-label="a>b"><title>x</title>','\uFEFF<!-- <head> --><!DOCTYPE html>\n<HTML lang="et"><Head data-label="a>b">'],
  ['<html lang=et><title>x</title>','<html lang=et>'],['<canvas></canvas>','']
 ]) assert.equal(prependRuntime(source,b),prefix+b+source.slice(prefix.length));
 assert.throws(()=>prependRuntime('<!-- unfinished',b),/Unclosed/);
});
