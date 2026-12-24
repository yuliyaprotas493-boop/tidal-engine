// A filtered *mixture* of classified areas. Never filter numeric class IDs:
// the halfway value between trees (10) and water (80) is not a land use.
const studyCoords=`
uniform sampler2D studyCover;uniform float studyBlend;
vec2 studyPx(vec2 groundUV){
 return (groundUV-vec2((24.922-15.)/18.,(58.529-51.)/9.))*vec2(216000.,-108000.);
}
`
export const studyGroveGLSL=studyCoords+`
void nativeGrove(vec2 st,inout vec4 cover){
 if(studyBlend<=0.)return;
 vec2 px=studyPx(st),limits=vec2(1656.,852.);
 if(any(lessThan(px,vec2(0.)))||any(greaterThanEqual(px,limits)))return;
 int id=int(floor(texelFetch(studyCover,ivec2(floor(px)),0).r*255.+.5));
 // Only a stand already selected by the CPU is rendered. Its visible
 // dimensions must not go to zero just because the coarser map said water.
 if(id==10)cover.rg=mix(cover.rg,vec2(1.,0.),studyBlend);
}
`
export const studyHabitatGLSL=studyCoords+`
float observedSward=0.;
void habitatClass(ivec2 at,float weight,inout vec4 ground,inout float marsh,inout float available){
 int code=int(floor(texelFetch(studyCover,at,0).r*255.+.5));
 if(code==0)return;
 available+=weight;
 observedSward+=weight*float(code==30);
 ground+=weight*vec4(float(code==10),float(code==80),float(code==50),float(code==40));
 marsh+=weight*float(code==90);
}
float studyHabitat(vec2 groundUV,float rayKm,inout vec4 base,inout float wet,out float observedBog){
 observedBog=0.;
 if(studyBlend<=0.||rayKm>=3.4)return 0.;
 vec2 px=studyPx(groundUV);vec2 border=min(px,vec2(1656.,852.)-px);
 if(min(border.x,border.y)<=1.)return 0.;
 vec2 centre=px-.5;ivec2 cell=ivec2(floor(centre));vec2 f=fract(centre);
 // Forest/water represent interpreted ground areas; blend only their colour at boundaries.
 vec4 values=vec4(0.);float m=0.,avail=0.;
 habitatClass(cell,(1.-f.x)*(1.-f.y),values,m,avail);
 habitatClass(cell+ivec2(1,0),f.x*(1.-f.y),values,m,avail);
 habitatClass(cell+ivec2(0,1),(1.-f.x)*f.y,values,m,avail);
 habitatClass(cell+ivec2(1),f.x*f.y,values,m,avail);
 if(avail<.001)return 0.;
 float k=studyBlend*avail*smoothstep(1.,5.,min(border.x,border.y))*(1.-smoothstep(2.,3.4,rayKm));
 base=mix(base,values/avail,k);wet=mix(wet,m/avail,k);observedBog=k*m/avail;observedSward*=k/avail;return k;
}
`
