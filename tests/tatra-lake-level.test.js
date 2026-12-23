// Public teaching surface, NOT a 2014 gauge or bathymetry.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {decodeRows, localHeight} from '../experience/web/survey-ground.mjs'

test('the mapped upper lake is level at both low flight sites; the other lakes and massif keep their own elevations',()=>{
 const s={W:1344,H:1200,base:0,step:16,fine:true}
 const z=decodeRows(gunzipSync(readFileSync(new URL('../experience/web/tatra-ground.bin.gz',import.meta.url))),s)
 const at=(lon,lat)=>localHeight(z,s,(lon-19.88)/.46,(lat-49.085)/.27,0,1)
 for (const [lon,lat] of [[20.0764,49.1883],[20.0762,49.1867],[20.0759,49.19035]])
   assert(Math.abs(at(lon,lat)-1581)<.001,'Czarny Staw pod Rysami: use the common hydro-edited surface')
 assert(Math.abs(at(20.070,49.197)-1395)<10,'Morskie Oko is a separate, lower lake')
 assert(Math.abs(at(20.039,49.207)-1665)<10,'Wielki Staw is not in this basin')
 assert(at(20.088,49.1795)>2350,'no flattening the Rysy massif')
})
