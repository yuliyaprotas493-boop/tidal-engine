// Camera-volume rain for labelled public simulations. Actual 3D line segments,
// depth-tested against birds/buildings; not an image filter and not historical rain.
export function localRain(T,scene,uniforms){
 let mesh=null;
 const count=720;let x=0,y=0,z=0,previous=null;
 function make(){
 const seed=new Float32Array(count*6),edge=new Float32Array(count*2);
 // Static deterministic quasirandom drops. No reallocation, sort or per-drop CPU update.
 for(let i=0;i<count;i++)for(let j=0;j<2;j++){
  const k=2*i+j;edge[k]=j;
  seed[3*k]=(i*.754877666+.13)%1;seed[3*k+1]=(i*.569840296+.43)%1;seed[3*k+2]=(i*.438447187+.21)%1;
 }
  const g=new T.BufferGeometry();g.setAttribute('position',new T.BufferAttribute(seed,3));g.setAttribute('endpoint',new T.BufferAttribute(edge,1));
  const u={...uniforms,wxMotion:{value:new T.Vector3()},wxVector:{value:new T.Vector3()},wxAlpha:{value:0}};
  const m=new T.ShaderMaterial({uniforms:u,transparent:true,depthTest:true,depthWrite:false,
   vertexShader:`attribute float endpoint;uniform vec3 wxMotion,wxVector;uniform vec2 heading;uniform float wxAlpha;varying float opacity;
   void main(){vec3 size=vec3(24.,16.,24.);vec3 world=(fract(position+wxMotion)-.5)*size;
    float dist=length(world);opacity=wxAlpha*smoothstep(.55,1.8,dist)*(1.-smoothstep(6.5,12.5,dist));
    world+=endpoint*wxVector*(.023+.012*position.x); // a 23–35ms streak, falling toward the wind
    vec3 cam=vec3(dot(world.xz,vec2(heading.y,-heading.x)),world.y,-dot(world.xz,heading));
    gl_Position=projectionMatrix*viewMatrix*vec4(cam,1.);}`,
   fragmentShader:`uniform float daylight;varying float opacity;
   void main(){gl_FragColor=vec4(mix(vec3(.12,.15,.20),vec3(.49,.56,.61),daylight),opacity);
   #include <colorspace_fragment>
   }`});
  mesh=new T.LineSegments(g,m);mesh.frustumCulled=false;mesh.renderOrder=4;scene.add(mesh);return mesh
 }
 return function update(w,lon,lat,eye,clock){
  const rate=w?.source==='teaching-simulation'?w.rainMmH:0;
  const below=w?Math.max(0,Math.min(1,(w.cloudBaseM+80-eye)/100)):0;
  if(rate<.12||below<=0){if(mesh)mesh.visible=false;previous=null;return}
  const obj=mesh||make(),u=obj.material.uniforms;
  obj.visible=true;const strength=Math.min(1,rate/4.8)*below;
  obj.geometry.setDrawRange(0,2*Math.round(count*Math.sqrt(strength)));
  const ea=w.windEastMps*.75,no=w.windNorthMps*.75,fall=5.8+strength*2.3;
  const east=(lon-26)*111195.08*Math.cos(58*Math.PI/180),north=(lat-59)*111195.08;
  const wrap=(i,size)=>((i%size)+size)%size/size;
  // Integrate changing winds; multiplying the latest velocity by absolute time would teleport drops.
  const dt=previous===null?0:Math.max(0,Math.min(.25,clock-previous));previous=clock;
  x=(x+ea*dt)%24;y=(y-fall*dt)%16;z=(z+no*dt)%24;
  u.wxMotion.value.set(wrap(x-east,24),wrap(y-eye,16),wrap(z-north,24));
  u.wxVector.value.set(ea,-fall,no);u.wxAlpha.value=(.19+.23*strength)*below
 }
}

