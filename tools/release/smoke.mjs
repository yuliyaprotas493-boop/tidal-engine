// Exercise the published bytes over HTTP, not the checkout. This is a
// packaging/instantiate gate, not a WebGPU draw, device or FPS measurement.
import assert from 'node:assert/strict';
import {checkPair} from './check-pair.mjs';

const base = new URL(process.argv[2]);
async function get(url) {
  const res = await fetch(new URL(url, base));
  assert.equal(res.status, 200, `HTTP ${res.status}: ${res.url}`);
  return res;
}
for (const path of ['web/index.html', 'web/snapshot.html', 'atlas/web/index.html', 'flight-studio/index.html']) {
  const page = await get(path), html = await page.text();
  assert.match(html, /<!doctype html>/i);
  // Actual script sources, import maps, literal imports and internal hrefs.
  const refs = [
    ...Array.from(html.matchAll(/\b(?:href|src)=(?:"([^"]+)"|'([^']+)')/gi), m=>m[1]||m[2]),
    ...Array.from(html.matchAll(/import\(['"](\.\.?\/[^'"]+)['"]\)/g), m=>m[1]),
    ...Array.from(html.matchAll(/"three"\s*:\s*"([^"]+)"/g), m=>m[1]),
  ];
  for (const ref of new Set(refs)) {
    const url = new URL(ref, page.url);
    if (url.origin === base.origin && !ref.startsWith('#')) {
      const r = await get(url);
      await r.body.cancel();
    }
  }
}
for (const [stem, required] of [
  ['web/pkg/tidal_engine', ['start','start_snapshot','set_scope','set_biome']],
  ['atlas/web/tidal_atlas', ['open_atlas']],
]) {
  const js = await (await get(stem+'.js')).text();
  const rawUrl = stem+'_bg.wasm';
  const res = await get(rawUrl);
  assert.match(res.headers.get('content-type') || '', /^application\/wasm(?:;|$)/i);
  const raw = Buffer.from(await res.arrayBuffer());
  assert.ok(raw.length > 8 && raw.length <= 3145728, '3 MiB WASM budget: '+stem);
  const encoded = (await (await get(rawUrl+'.b64')).text()).replace(/\s/g, '');
  assert.equal(encoded, raw.toString('base64'), 'text sibling differs from raw: '+stem);
  // Node cannot import an http(s) module natively; evaluate exactly the
  // fetched glue, passing the real HTTP response for streaming compilation.
  let count;
  try { count = await checkPair(js, await get(rawUrl), required); }
  catch (err) { throw new Error(stem + ': ' + err.message); }
  if (stem === 'web/pkg/tidal_engine') {
    const declarations = await (await get(stem+'.d.ts')).text();
    const api = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'));
    const declared = Array.from(declarations.matchAll(/^export function (\w+)\(/gm), m=>m[1]).sort();
    const actual = Object.keys(api).filter(k=>k!=='default' && typeof api[k]==='function').sort();
    assert.deepEqual(declared, actual, 'public JavaScript functions differ from TypeScript declarations');
    console.log('PASS: all ' + actual.length + ' public JS functions match shipped TypeScript declarations');
  }
  console.log(`PASS HTTP + JS/WASM init: ${stem}, ${raw.length} B, ${count} exports`);
}
