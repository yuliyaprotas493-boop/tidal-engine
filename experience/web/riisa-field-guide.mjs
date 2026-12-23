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
function natural(s,lon,lat){const k=s.codeAt(lon,lat);return (s.waterAt?.(lon,lat)===true?80:k)||0}
// A radius only selects a candidate. Also require the actual native land-cover
// class at the bird plus 4 immediate neighbours, not a map pin or HUD string.
export function riisaPlaceProof(s,lon,lat){
 if(!valid(s,lon,lat))return null;
 let pick=null;for(const p of RIISA_MARKS){if(dist(lon,lat,p)<=p.radiusM){pick=p;break}}
 if(!pick)return null;
 for(const [e,n] of [[0,0],[2.5,0],[-2.5,0],[0,2.5],[0,-2.5]])if(natural(s,lon+e/E,lat+n/N)!==pick.code)return null;
 return {id:pick.id,role:pick.role,kind:kind[pick.code],code:pick.code,label:pick.label,source:'ESA WorldCover 2021',cell:typeof s.cellAt==='function'?s.cellAt(lon,lat):null};
}
