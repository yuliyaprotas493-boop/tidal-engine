// Read-only public lesson evidence. This module never fetches, retains a position,
// scores a bird observation or modifies a flight. Call only for player action.
export const RIISA_MARKS=Object.freeze([
 {id:'grass',role:'photo',label:'开阔草地',code:30,lat:58.488541666667,lon:24.985041666667,radiusM:35,row:485,col:756},
 {id:'mire',role:'photo',label:'草本湿地',code:90,lat:58.488791666667,lon:24.983458333333,radiusM:45,row:482,col:737},
 {id:'return',role:'return',label:'南侧开阔草地',code:30,lat:58.486291666667,lon:24.986125,radiusM:24,row:512,col:769}
].map(Object.freeze));
const N=111195,E=N*Math.cos(58.4885*Math.PI/180),kind={10:'forest',20:'shrub',30:'grassland',40:'cropland',50:'built',60:'bare',80:'water',90:'wetland'};
const known=(lon,lat)=>Number.isFinite(lon)&&Number.isFinite(lat)&&lon>24.947&&lon<25.025&&lat>58.459&&lat<58.499;
const dist=(lon,lat,p)=>Math.hypot((lon-p.lon)*E,(lat-p.lat)*N);
function valid(s,lon,lat){return s?.publicManual===true&&known(lon,lat)&&typeof s.codeAt==='function'}
function natural(s,lon,lat){const k=s.codeAt(lon,lat);if(typeof s.waterAt!=='function')return k||0;const wet=s.waterAt(lon,lat);return wet===true?80:wet===false?k||0:0}
// A radius only selects a candidate. Also require the actual native land-cover
// class at the bird plus 4 immediate neighbours, not a map pin or HUD string.
export function riisaPlaceProof(s,lon,lat){
 if(!valid(s,lon,lat))return null;
 let pick=null;for(const p of RIISA_MARKS){if(dist(lon,lat,p)<=p.radiusM){pick=p;break}}
 if(!pick)return null;
 for(const [e,n] of [[0,0],[2.5,0],[-2.5,0],[0,2.5],[0,-2.5]])if(natural(s,lon+e/E,lat+n/N)!==pick.code)return null;
 return {id:pick.id,role:pick.role,kind:kind[pick.code],code:pick.code,label:pick.label,source:'ESA WorldCover 2021',cell:typeof s.cellAt==='function'?s.cellAt(lon,lat):null};
}
// The 2% texture seam blends the regional fallback; it does not provide a
// surveyed landing support plane. Keep the entire checked approach inside it.
const interior=(lon,lat)=>lon>=24.947+.078*.02&&lon<=25.025-.078*.02&&lat>=58.459+.040*.02&&lat<=58.499-.040*.02;
const offsets=[[0,0],[-5,0],[5,0],[0,-5],[0,5],[-4,9],[4,9],[-4,18],[0,18],[4,18]];
// A conservative GAME surface, never a statement about soil firmness or nests.
// Check the actual modelled near site, not the higher roof returned by a
// general obstacle function. All terrain/obstacle queries are supplied by
// the owning world. Incomplete data is a rejection, not a zero-height surface.
export function surveyedRestSite(s,lon,lat,yaw){
 const no=(k,reason)=>({kind:k,canLand:false,groundM:null,reason});
 if(!valid(s,lon,lat)||!Number.isFinite(yaw)||typeof s.waterAt!=='function'||typeof s.floorAt!=='function'||typeof s.clearAt!=='function')return no('unknown','no-survey');
 const site=natural(s,lon,lat),k=kind[site]||'unknown';
 if(site!==30)return no(k,'not-open-grass');
 const si=Math.sin(yaw),co=Math.cos(yaw);let base;
 for(const [r,f] of offsets){
  const a=lon+(r*co+f*si)/E,b=lat+(f*co-r*si)/N;
  if(!interior(a,b))return no('unknown','no-survey');
  if(natural(s,a,b)!==30)return no(k,'mixed-ground');
  const h=s.floorAt(a,b);
  if(!Number.isFinite(h))return no('unknown','no-survey');
  if(base===undefined)base=h;
  if(Math.abs(h-base)>.12*Math.hypot(r,f)+.08)return no(k,'sloping');
  if(s.clearAt(a,b,2.5)!==true)return no(k,'obstructed');
 }
 return {kind:k,canLand:true,groundM:base,reason:'open-modelled-grass'};
}
