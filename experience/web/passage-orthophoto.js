// One immutable fixed-site public image, shared by the chart and field material.
// No online fallback, coordinates, DOM/GPU objects, or unknown/other-site lookup.
const images=new WeakMap()
function fixedWebp(site,publicTeaching,item){
 if(!publicTeaching||!['koeru','riisa'].includes(site))return null
 if(!item||item.site!==site||typeof item.webp!=='string')return null
 if(!images.has(item)){
  const data=typeof Uint8Array.fromBase64==='function'?Uint8Array.fromBase64(item.webp):Uint8Array.from(atob(item.webp),c=>c.charCodeAt(0))
  if(data.length<12||String.fromCharCode(...data.subarray(0,4))!=='RIFF'||String.fromCharCode(...data.subarray(8,12))!=='WEBP')throw Error('离线正射图不是 WebP')
  images.set(item,new Blob([data],{type:'image/webp'}))
 }
 return images.get(item)
}

export function packedOrthophoto(site,publicTeaching,pack=globalThis.maps){
 return fixedWebp(site,publicTeaching,pack?.sitePhoto)
}
export function packedLandMaterial(site,publicTeaching,pack=globalThis.maps){
 return fixedWebp(site,publicTeaching,pack?.siteLand)
}
