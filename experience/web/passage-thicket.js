import {treeFrustum,treeInView} from './tree-sites.mjs';
// Illustrative low woody vegetation, in metres. No painted cards, camera-facing
// plane or satellite colour. Individual shoots/species were not measured.
const TAU=2*Math.PI, E=111195*Math.cos(58.49*Math.PI/180), N=111195, X=24.97,Y=58.486;
const rand=k=>{k=Math.imul(k^(k>>>16),0x21f0aaad);k=Math.imul(k^(k>>>15),0x735a2d97);return ((k^(k>>>15))>>>0)/4294967296};
const cell=(x,y)=>Math.imul(x+41293,2654435761)^Math.imul(y+10331,2246822519);
const clamp=x=>Math.max(0,Math.min(1,x));
const at=(x,y)=>[(X+x/E-15)/18,(Y+y/N-51)/9];

// An object-space optical field made exclusively from curved plant parts.
// It is not a view atlas. Rotating the observer changes which twigs overlap.

// Metric optical plant model; decode only on an eligible public forest approach.
export async function readBrushField(signal){
 const packed=globalThis.maps?.forestThicket;
 if(!packed&&(globalThis.maps||/^(file|blob|data):/.test(import.meta.url)))throw Error('Riisa forest layer not included');
 const r=await fetch(packed||new URL('./riisa-thicket.bin.gz',import.meta.url),{signal,credentials:'omit',referrerPolicy:'no-referrer'});
 if(!r.ok)throw Error('Riisa forest layer unavailable');
 const data=new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
 if(data.length!==681632)throw Error('Unknown Riisa forest model');
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),n=>n.toString(16).padStart(2,'0')).join('');
 if(digest!=='e3080a00dcca863cfdec3cc14392e1052f29fe50b67069fcdcb0aa60ce3128ed')throw Error('Unknown Riisa forest field');
 return {W:88,H:88,D:24,L:44,V:20,F:88,bytes:data.subarray(0,371712),irr:data.subarray(371712,-160),hull:data.subarray(-160)};
}
export function forestThicket(T,surface,un,{floor,soil,canvas},field){
 const tex=new T.DataArrayTexture(field.bytes,field.W,field.H,field.D);tex.format=T.RGFormat;tex.type=T.UnsignedByteType;tex.magFilter=T.LinearFilter;tex.minFilter=T.LinearMipmapLinearFilter;tex.generateMipmaps=true;tex.unpackAlignment=1;tex.needsUpdate=true;
 const shade=new T.Data3DTexture(field.irr,field.L,field.V,field.F);shade.format=T.RGBAFormat;shade.minFilter=shade.magFilter=T.LinearFilter;shade.unpackAlignment=1;shade.needsUpdate=true;
 const g=new T.InstancedBufferGeometry(),positions=[],alternate=[],ids=[];
 for(let y=0;y<5;y++)for(let j=0;j<8;j++){const k=2*(y*8+j);positions.push(field.hull[k]/255,y/4,field.hull[k+1]/255);alternate.push(field.hull[k+80]/255,y/4,field.hull[k+81]/255)}
 for(let y=0;y<4;y++)for(let j=0;j<8;j++){const a=y*8+j,b=y*8+(j+1)%8;ids.push(a,a+8,b,b,a+8,b+8)}
 for(let j=1;j<7;j++){ids.push(0,j,j+1,32,32+j+1,32+j)}
 g.setAttribute('position',new T.Float32BufferAttribute(positions,3));g.setAttribute('shrubAlternative',new T.Float32BufferAttribute(alternate,3));g.setIndex(ids);const max=820;
 const attr=name=>{const a=new T.InstancedBufferAttribute(new Float32Array(max*4),4);a.setUsage(T.DynamicDrawUsage);g.setAttribute(name,a);return a};
 const roots=attr('thicketRoot'),tilt=attr('thicketTilt'),form=attr('thicketAspect');g.instanceCount=0;
 const mesh=surface(g,`attribute vec4 thicketRoot,thicketTilt,thicketAspect;attribute vec3 shrubAlternative;
 uniform vec3 brushSky,brushKey;
 varying vec3 unitRay0,unitRay1,homeRGB,leafRGB;varying float fineLod;varying vec3 solarLocal;varying float tone;flat varying float habit;
 void main(){
  habit=thicketAspect.w;vec3 point=mix(position,shrubAlternative,habit);
  vec2 cs=vec2(cos(thicketTilt.x),sin(thicketTilt.x)),xz=vec2(point.x-.5,.5-point.z)*2.*thicketRoot.w*thicketAspect.xy;
  vec2 d=vec2(dot(xz,vec2(cs.x,-cs.y)),dot(xz,cs.yx));
  vec2 en=thicketRoot.xy+d,st=origin+(scaleUV*.001)*thicketRoot.xy;
  float base=thicketRoot.z-eye,ht=base+dot(d,thicketTilt.zw)+point.y*thicketTilt.y;
  vec3 spot=vec3(dot(en,vec2(heading.y,-heading.x)),ht,-dot(en,heading));
  vec2 eyeOffset=world(vec2(cameraPosition.x,-cameraPosition.z))-thicketRoot.xy;
  unitRay0=vec3(.5+.5*dot(eyeOffset,cs)/(thicketRoot.w*thicketAspect.x),(cameraPosition.y-base-dot(eyeOffset,thicketTilt.zw))/thicketTilt.y,.5-.5*dot(eyeOffset,vec2(-cs.y,cs.x))/(thicketRoot.w*thicketAspect.y));
  unitRay1=point;
  vec2 wu=(st-woodSunRect.xy)*woodSunRect.zw+.5;float edge=.5-max(abs(wu.x-.5),abs(wu.y-.5)),shade=0.;
  if(woodSunGain>.01&&edge>0.)shade=textureLod(siteCast,wu,0.).r*woodSunGain*smoothstep(0.,.16,edge);
  // Canopy top and forest floor have different amounts of visible sky.
  vec3 sky=brushSky;
  float cloud=weatherAir.w>.5&&sun.y>-.032?cloudLoss(groundKm(st),thicketRoot.z*.001,sun):0.;
  vec3 key=brushKey*cloudSun.z*(1.-cloud)*(1.-shade);
  vec2 wen=world(vec2(sun.x,-sun.z));solarLocal=vec3(dot(wen,cs),sun.y,-dot(wen,vec2(-cs.y,cs.x)));tone=thicketAspect.z;
  vec2 cuv=(st-contactOrigin)*vec2(1120.,1000.)/2.56+.5;float tree=lowPass*textureLod(contact,cuv,0.).r;
  homeRGB=sky*(1.-.25*tree);leafRGB=key*(.32+.42*max(sun.y,0.))*(1.-.50*tree);
  fineLod=clamp(log2(max(1.,length(thicketRoot.xy)*.031/thicketRoot.w)),0.,2.);
  gl_Position=projectionMatrix*viewMatrix*vec4(spot,1.);
 }`,`uniform highp sampler2DArray thicketOptics;uniform highp sampler3D shrubIrr;varying vec3 unitRay0,unitRay1,homeRGB,leafRGB;varying float fineLod;varying vec3 solarLocal;varying float tone;flat varying float habit;
 void main(){
  vec3 d=normalize(unitRay1-unitRay0);vec3 end=(step(vec3(0.),d)-unitRay1)/(d+vec3(1e-8));float span=min(min(end.x,end.y),end.z);
  if(span<.0002)discard;float trans=1.,pig=0.,kmean=0.;vec3 ad=abs(d);
  int axis=ad.y>=max(ad.x,ad.z)?1:ad.z>ad.x?2:0;
  float x0=axis==0?unitRay1.x:axis==1?unitRay1.y:unitRay1.z,dr=axis==0?d.x:axis==1?d.y:d.z;
  int dir=dr<0.?-1:1,first=clamp(int(floor(x0*4.+float(dir)*.0001)),0,3);
  for(int j=0;j<4;j++){int lay=first+j*dir;if(lay<0||lay>3)break;
   float t1=(float(lay+(dir>0?1:0))*.25-x0)/dr,t0=max(0.,t1-.25/abs(dr));
   if(t0>=span)break;float endT=min(t1,span),t=(t0+endT)*.5;vec3 pos=unitRay1+d*t;
   vec2 uv=axis==0?pos.zy:axis==1?pos.xz:pos.xy;if(axis!=1)uv.y*=40./88.;
   vec2 l=textureLod(thicketOptics,vec3(uv,float(axis*4+lay)+12.*habit),fineLod).rg;
   float dist=max(0.,endT-t0)*4.;float correction=dist/(1.+.48*l.r*(dist-1.));float alpha=min(1.,l.r*correction);
   float seen=trans*alpha;pig+=trans*min(l.g*correction,alpha);kmean+=seen*t;trans*=1.-alpha;if(trans<.012)break;
  }
  vec3 back=unitRay1+d*span;float cover=1.-trans;if(cover<.012&&(back.y>.002||d.y>=-.01))discard;vec3 q=unitRay1+d*kmean/max(.001,cover);vec3 iq=clamp(q,vec3(.5/44.,.5/20.,.5/44.),vec3(1.-.5/44.,1.-.5/20.,1.-.5/44.));iq.z=(iq.z+habit)*.5;vec4 ir=textureLod(shrubIrr,iq,0.);
  vec2 horiz=vec2(solarLocal.x,solarLocal.z);float uplight=clamp(solarLocal.y,0.,1.);
  float direct=clamp(mix(ir.a,ir.r,uplight)+dot((ir.gb-.5)*1.4,horiz),0.,1.);
  float fresh=clamp(pig/max(.001,cover),0.,1.);vec3 wood=mix(vec3(.12,.082,.051),vec3(.26,.196,.13),tone);
  vec3 fol=mix(vec3(.045,.072,.034),vec3(.139,.174,.083),smoothstep(.39,.85,fresh)*(.44+.52*tone));
  vec3 pigment=mix(wood,fol,smoothstep(.10,.54,fresh));
  // In shade, part of the incident hemisphere is real-world forest floor and
  // vegetation bounce rather than blue overhead sky. Illustrative diffuse albedos.
  float bounce=(1.-ir.r)*dot(homeRGB,vec3(.2126,.7152,.0722));
  vec3 reflected=bounce*vec3(.20,.24,.105);
  vec3 topLeaf=vec3(1.10,1.025,.865);pigment*=mix(vec3(1.),topLeaf,smoothstep(.22,.72,fresh));
  vec3 lit=pigment*(homeRGB*(.20+.8*ir.r)+reflected+leafRGB*direct);
  float foot=back.y<.002&&d.y<-.01?(1.-textureLod(shrubIrr,vec3(back.x,.04,(clamp(back.z,.5/44.,1.-.5/44.)+habit)*.5),0.).r)*.26:0.;
  float opacity=cover+trans*foot;if(opacity<.012)discard;gl_FragColor=vec4(lit*cover/max(.001,opacity),opacity);
  #include <colorspace_fragment>
 }`,-1);
 mesh.material.uniforms={...mesh.material.uniforms,thicketOptics:{value:tex},shrubIrr:{value:shade},brushSky:{value:new T.Vector3(.08,.12,.19)},brushKey:{value:new T.Vector3(1,.93,.77)}};mesh.material.side=T.FrontSide;mesh.material.transparent=true;mesh.material.depthWrite=false;mesh.renderOrder=0;mesh.name='Riisa · illustrative volumetric forest understorey';mesh.visible=false;
 // Retire the old renderer-owned bindings while the old context is lost. Retain
 // only this layer's already-decoded field/mesh; restoration does not fetch again.
 const lost=()=>{tex.dispose();shade.dispose();g.dispose();mesh.material.dispose();tex.needsUpdate=true;shade.needsUpdate=true};
 canvas?.addEventListener?.('webglcontextlost',lost);
 const centres=[],visible=[],order=(a,b)=>b[13]-a[13];let key='',lastCount=0;const S=1.57,Ntile=7;let tiles=new Map(),stamp='';const frustum=new Float64Array(16);
 function rebuild(ix,iy,r,rev){
  let nc=0;const extent=Math.ceil(r/S)+2,next=new Map();
  for(let tj=Math.floor((iy-extent)/Ntile);tj<=Math.floor((iy+extent)/Ntile);tj++)for(let ti=Math.floor((ix-extent)/Ntile);ti<=Math.floor((ix+extent)/Ntile);ti++){
   const j0=tj*Ntile,i0=ti*Ntile,tk=ti+':'+tj,tile=tiles.get(tk)||[];next.set(tk,tile);
   // Quantised eyes span three cells. Include every root jittered up to .175 cells outside its nominal cell.
   const dx=Math.max(0,(i0-.175)-(ix+3),ix-(i0+Ntile+.175))*S,r2=r*r;
   for(let j=j0;j<j0+Ntile;j++){
    const dy=Math.max(0,(j-.175)-(iy+3),iy-(j+1.175))*S;if(dx*dx+dy*dy>r2+1e-8)continue;
    let row=tile[j-j0];if(!row){row=tile[j-j0]=[];for(let i=i0;i<i0+Ntile;i++){
   const k=cell(i,j),x=(i+.5+1.35*(rand(k+1)-.5))*S,y=(j+.5+1.35*(rand(k+2)-.5))*S;
   const patch=.50+.26*Math.cos(.28*x+.11*y+.73*Math.sin(.15*y))+.26*Math.sin(.34*y-.15*x+.71*Math.cos(.22*x))+.13*Math.sin(.53*x+.29*y);
   if(rand(k+3)>patch)continue;const [u,v]=at(x,y),size=.68+1.45*rand(k+6)*(.62+.70*patch),ht=.29+1.62*rand(k+9)*(.51+.86*patch);
   if(!soil(u,v,size))continue;
   const z=floor(u,v),dx=(floor(u+1/(E*18),v)-floor(u-1/(E*18),v))*.5,dy=(floor(u,v+1/(N*9))-floor(u,v-1/(N*9)))*.5;
   if(Number.isFinite(z+dx+dy)){const ax=.71+.70*rand(k+18),ay=.55+.55*rand(k+34),rr=size*Math.hypot(ax,ay);
    // Radius and slope-corrected half-height belong to the static site; the last two slots are reusable sort/fade scratch.
    row.push([x,y,z,rand(k+4)*TAU,size,ht,dx,dy,ax,ay,.23+.58*rand(k+45),rr,(ht+.12+rr*(Math.abs(dx)+Math.abs(dy)))*.5,0,0]);}
   }}for(const it of row)centres[nc++]=it;}
  }
  tiles=next;
  centres.length=nc;key=rev;
 }
 return {lighting(dome,cloud){
  if(!dome?.ready)return;
  // Same integrated upper hemisphere and clear solar beam as the flight layer.
  // Forest-floor bounce partially desaturates the incoming sky, canopy visibility is local.
  const um=mesh.material.uniforms,Y=dome.y,s=2.45*(.79+.21*cloud);
  um.brushSky.value.set(s*(.42*dome.r+.58*Y),s*(.42*dome.g+.58*Y),s*(.42*dome.b+.58*Y));
  um.brushKey.value.set(dome.directR,dome.directG,dome.directB);
 },update(lon,lat,h,yaw,aspect,active,revision,lo=false,pitch=0,roll=0){
  if(!active){if(key){g.instanceCount=0;mesh.visible=false;centres.length=visible.length=0;tiles.clear();key=''}return 0}
  if(revision!==stamp){tiles.clear();key='';stamp=revision}
  const ex=(lon-X)*E,ey=(lat-Y)*N,ix=Math.floor(ex/(S*3))*3,iy=Math.floor(ey/(S*3))*3,r=lo?41:54,K=ix+'/'+iy+'/'+revision+'/'+r;
  if(K!==key)rebuild(ix,iy,r,K);
  const fr=treeFrustum(yaw,pitch,roll,aspect,Math.tan(.33),frustum),r2=r*r,alt=clamp((68-h)/18);let count=0,nv=0;
  for(const it of centres){
   const e=it[0]-ex,n=it[1]-ey,d2=e*e+n*n;if(d2>r2||!treeInView(fr,e,it[2]+.5*it[5]-un.eye.value,-n,it[11],it[12]+.20))continue;
   const fade=Math.min(clamp((r-Math.sqrt(d2))/6),alt);if(fade<.05)continue;
   it[13]=d2;it[14]=Math.max(.04,it[5]*fade);visible[nv++]=it;
  }
  visible.length=nv;visible.sort(order);
  for(let i=Math.max(0,nv-max);i<nv;i++){const it=visible[i];roots.setXYZW(count,it[0]-ex,it[1]-ey,it[2]-.035,it[4]);tilt.setXYZW(count,it[3],it[14],it[6],it[7]);
   form.setXYZW(count,it[8],it[9],it[10],it[10]>.43&&it[8]>1.07?1:0);if(++count===max)break;
  }
  mesh.visible=count>0;g.instanceCount=count;for(const a of [roots,tilt,form])if(count){a.clearUpdateRanges();a.addUpdateRange(0,4*count);a.needsUpdate=true}lastCount=count;return count
 },dispose(){canvas?.removeEventListener?.('webglcontextlost',lost);centres.length=visible.length=0;tiles.clear();tex.dispose();shade.dispose();g.dispose();mesh.material.dispose();mesh.removeFromParent()},get triangles(){return lastCount*(ids.length/3)}}
}
