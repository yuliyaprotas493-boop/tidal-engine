# Portable bird compatibility decoder

[fflate 0.8.4](https://github.com/101arrowz/fflate), MIT, by Arjun Barrett. See `fflate-LICENSE.txt`. This is the upstream browser ESM `gunzipSync` export, tree-shaken and minified by esbuild 0.28.2. No decoder is fetched from a CDN. Only old browsers without the native gzip decompression stream invoke it. Do not include this in the normal online page or use it to modify artistic assets.

Reproduce offline with the verified npm packages `fflate@0.8.4` and `esbuild@0.28.2`: extract `package/esm/browser.js` into `fflate/browser.js`; create `export.mjs` with `export {gunzipSync} from './fflate/browser.js';` then run:

    esbuild export.mjs --bundle --minify --legal-comments=none --format=esm --target=es2018 --outfile=fflate-gunzip-0.8.4.mjs

Official fflate package: https://registry.npmjs.org/fflate/-/fflate-0.8.4.tgz
npm integrity: `sha512-31zLjOeUJqsPvFbeH42HtJbWsD1yuoqmx8qkBr34rC7FbWbN8R8wdFydoXLcT2zM+LjOdXZxUQ6e7lcub5vuoQ==`. The required MIT copyright and permission notice is also embedded inside each generated public HTML.
