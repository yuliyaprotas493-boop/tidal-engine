// Solar-relative sky radiance, not a weather reconstruction. Values are
// linear-light radiances stored with a square-root byte transfer to retain
// gradients at night. It shares the Atlas Rayleigh/Mie terms; this is a
// compact approximation, not a full multiple-scattering or lunar solver.
const nx=48,ny=32
const smooth=(value,min,max)=>{const x=Math.min(1,Math.max(0,(value-min)/(max-min)));return x*x*(3-2*x)}
export function skyView(skyPixels){
 if(!(skyPixels instanceof Uint8Array)||skyPixels.length!==nx*ny*4)throw Error('wrong sky table size')
 const blueSky=[.073,.202,.462],horizonGrey=[.40,.51,.63],horizonWarm=[.72,.35,.14]
 const nightZenith=[.007,.014,.029],nightHorizon=[.012,.025,.053]
 const forwardDusk=[.115,.046,.021],oppositeDusk=[.031,.038,.065],oppositePink=[.035,.014,.020]
 let previousSun=Infinity,previousElev=Infinity
 return function updateDome(sy,eye){
  if(Math.abs(sy-previousSun)<.0018&&Math.abs(eye-previousElev)<45)return false
  previousSun=sy;previousElev=eye
  const km=Math.max(0,Math.min(9,eye*.001)),sr=Math.exp(-km/8),sm=Math.exp(-km/1.2)
  const optical=x=>Math.min(34,1/(Math.max(.001,x)+.15*(Math.max(.001,x)*57.3+3.885)**(-1.253)))
  const day=smooth(sy,-.232,.089),direct=smooth(sy,-.042,.065)
  const warm=smooth(sy,-.218,-.026)*(1-smooth(sy,.02,.28))
  const azlen=Math.sqrt(Math.max(0,1-sy*sy)),airSun=optical(sy)
  const r=[.0052,.0138,.0365].map(v=>v*sr),m=[.0022,.0025,.003].map(v=>v*sm)
  const tau=r.map((v,i)=>v+1.05*m[i]+[.00065,.00188,.000085][i])
  const beam=tau.map(v=>Math.exp(-v*airSun))
  for(let j=0;j<ny;j++){
   const elev=(j/(ny-1))**2,hor=Math.sqrt(1-elev*elev),air=optical(elev)
   const scatter=tau.map((a,i)=>beam[i]*(-Math.expm1(-a*air))/(r[i]+m[i]))
   const thin=Math.exp(-elev*6.5),vertical=Math.exp(-elev*5),z=smooth(elev,.045,.66)
   for(let i=0;i<nx;i++){
    const lateral=1-2*(i/(nx-1))**2,cs=hor*azlen*lateral+elev*sy
    const pr=.059683*(1+cs*cs),pm=.031162/Math.max(.005,1.6084-1.56*cs)**1.5
    const forward=smooth(lateral,-.4,.96),away=1-smooth(lateral,-.92,-.05)
    const shadow=warm*away*Math.exp(-(((elev-Math.max(.032,-sy+.03))/.063)**2))
    const daylight=(.47+.53*forward)*warm
    for(let k=0;k<3;k++){
     const blue=blueSky[k],grey=horizonGrey[k],orange=horizonWarm[k]
     const base=nightZenith[k]+nightHorizon[k]*vertical
     const airLight=(r[k]*pr+m[k]*pm)*scatter[k]*4.25*direct
     const circum=(grey+(orange-grey)*daylight)*thin*.66 +blue*z*.63
     const dusk=warm*thin*(forwardDusk[k]*forward+oppositeDusk[k]*away)
     const pink=shadow*oppositePink[k]
     const out=base*(1-day)+day*(airLight+circum)+dusk+pink
     skyPixels[(j*nx+i)*4+k]=Math.min(255,Math.round(255*Math.sqrt(Math.max(0,out)/1.7)))
    }
    skyPixels[(j*nx+i)*4+3]=255
   }
  }
  return true
 }
}
