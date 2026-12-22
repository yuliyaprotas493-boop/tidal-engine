import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const source=readFileSync(new URL('../experience/web/passage-world.js',import.meta.url),'utf8')
const weatherImport=/^import[^\n]*from '\.\/passage-weather\.mjs'[^\n]*$/m
const entry=source.match(weatherImport)[0]
const data=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64')
test('scene module links against the deployed predecessor without the optional wave export',async()=>{
 const pragma='export const groundPathExtinction=()=>0,cloudDirectRatio=()=>1'
 // The same static ES import used by the production module; the previous
 // named-import regression throws SyntaxError during linking, before fallback UI.
 await import(data(entry.replace('./passage-weather.mjs',data(pragma))))
 await import(data(entry.replace('./passage-weather.mjs',data(pragma+';export function riverWaveState(){}'))))
})
