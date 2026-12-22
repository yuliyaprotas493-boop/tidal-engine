// Check the actual served ES-module graph without executing application code.
// Uses Node's own ECMAScript parser. No npm packages or network dependencies.
// Run: node --experimental-vm-modules tools/release/module-graph.mjs <site root URL>
import assert from 'node:assert/strict';
import {SourceTextModule} from 'node:vm';

const base = new URL(process.argv[2]);
const all = new Set();
async function read(url, js = false) {
  assert.equal(url.origin, base.origin, 'release expects self-hosted runtime imports: ' + url);
  const r = await fetch(url);
  assert.equal(r.status, 200, 'missing from release: ' + url);
  if (js) assert.match(r.headers.get('content-type') || '', /(?:javascript|ecmascript)/i, 'not an ES module: ' + url);
  return r.text();
}
const type = (attrs, name) => new RegExp('(?:^|\\s)' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i').exec(attrs)?.slice(1).find(Boolean);
for (const name of ['web/index.html', 'web/snapshot.html', 'atlas/web/index.html', 'flight-studio/index.html']) {
  const page = new URL(name, base);
  const tags = [...(await read(page)).matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)];
  const map = Object.assign({}, ...tags.filter(t => type(t[1], 'type') === 'importmap').map(t => JSON.parse(t[2]).imports));
  const visited = new Set();
  async function walk(url, inline) {
    if (inline == null) {
      if (visited.has(url.href)) return;
      visited.add(url.href); all.add(url.href);
    }
    const src = inline ?? await read(url, true);
    const mod = new SourceTextModule(src, {identifier: url.href});
    const imports = mod.moduleRequests?.map(r=>r.specifier) ?? mod.dependencySpecifiers;
    // Our optional scenes also use literal dynamic imports; no runtime-generated
    // import path is inferred. Other dynamically chosen assets require staged
    // catalogs and the real browser smoke; this is not a substitute for them.
    const lazy = [...src.matchAll(/\bimport\s*\(\s*(['"])([^'"]+)\1\s*\)/g)].map(m=>m[2]);
    for (const spec of new Set([...imports, ...lazy])) {
      const target = Object.hasOwn(map, spec) ? new URL(map[spec], page)
        : /^(?:\.\.?\/|\/)/.test(spec) ? new URL(spec, url) : null;
      assert.ok(target, 'unmapped import ' + spec + ' from ' + url);
      await walk(target, null);
    }
  }
  for (const [,attrs,src] of tags) if (type(attrs, 'type') === 'module') {
    const external = type(attrs, 'src');
    await walk(external ? new URL(external, page) : page, external ? null : src);
  }
}
console.log('PASS: resolved ' + all.size + ' unique served ES modules across all four entry pages');
