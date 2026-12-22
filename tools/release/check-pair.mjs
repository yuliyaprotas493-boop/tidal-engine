// Validate candidate bytecode against the real bindgen-generated host ABI.
// This instantiates wasm (including bindgen table initialization) but never
// calls the application start() entrypoint or claims a frame was rendered.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

export async function checkPair(js, input, required = []) {
  const glue = await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
  const core = await glue.default({module_or_path:input});
  for (const fn of required) {
    assert.equal(typeof glue[fn], 'function', 'missing JS API: '+fn);
    assert.equal(typeof core[fn], 'function', 'missing WASM export: '+fn);
  }
  return Object.keys(core).length;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [, , glue, wasm, ...required] = process.argv;
  try {
    const count = await checkPair(await readFile(glue), await readFile(wasm), required);
    console.log(`PASS bindgen init: ${count} exports`);
  } catch (err) {
    console.error(`WASM/glue init failed: ${err.message}`);
    process.exitCode = 1;
  }
}
