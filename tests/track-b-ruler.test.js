'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const hud = require('../experience/web/immersion-hud.js');

test('field minimap scale bar measures the same local metres as a mapped landmark throughout zoom', () => {
  function check(zoomMode, aglM) {
    const w=196,h=118; let wetlandX,barWidth,labelM,x, y;
    const ctx = new Proxy({
      moveTo(a,b){ x=a; y=b; },
      lineTo(a,b){ if(x===8 && y===h-9 && b===y && a>x)barWidth=a-x; x=a; y=b; },
      arc(a,b,r){ if(r===10)wetlandX=a; },
      fillText(text){const m=/^(\d+) (m|km)$/.exec(text); if(m)labelM=Number(m[1])*(m[2]==='km'?1000:1);},
    }, {get(t,k){return k in t?t[k]:()=>{};}});
    // A 40 m eastward displacement; compare actual path coordinates, not the returned scale.
    hud.drawRectMinimap(ctx,w,h,{player:[0,0,0],wetland:[40,0]},null,{zoomMode,aglM});
    const pxPerMetre=(wetlandX-w/2)/40;
    assert.ok(Number.isFinite(labelM)&&barWidth>=25&&barWidth<64, 'readable, finite ruler');
    assert.ok(Math.abs(barWidth/pxPerMetre-labelM)<1e-8, zoomMode+' AGL '+aglM+' ruler metres');
  }
  check('auto',null); check('basin',12);
  for(let a=0;a<=740;a++)check('auto',a);
});
