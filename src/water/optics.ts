import * as THREE from 'three'
export const W = 1.8,
  D = 0.78,
  H = 1.7,
  RIM = 1.785
export const RIPPLE_CAPACITY = 16
export const water = { value: 1 },
  time = { value: 0 },
  optics = { value: 1 },
  ripples = { value: Array.from({ length: RIPPLE_CAPACITY }, () => new THREE.Vector4(0, 0, -20, 0)) }
let slot = 0
// 统一的局部扰动入口。鱼背接近水面或玩家触水时发出事件，后续出水口也能使用。
// spawn 记录发射时刻；着色器需要的年龄由 stepRipples 每帧回写进 vec4 的
// 第三分量——绝对时间不上 GPU，长跑（壁纸场景）不损失精度。
const spawns = new Float64Array(RIPPLE_CAPACITY).fill(-1)
export function disturb(x, z, energy, at = time.value) {
  spawns[slot] = at
  ripples.value[slot].set(x, z, at, energy)
  slot = (slot + 1) % ripples.value.length
}
export function stepRipples(now = time.value) {
  for (let i = 0; i < ripples.value.length; i++) ripples.value[i].z = spawns[i] < 0 ? -1 : now - spawns[i]
}

// 所有着色器的时间项都是三角函数的加性项：按各自频率在 CPU 侧卷绕成
// 0..2π 的相位再上传，float32 精度与运行时长无关。直接上传原始 time 会在
// 约一天半后出现波动抖动（float32 在 2^17 秒的粒度已超过帧长）。
const TAU = Math.PI * 2
const wrap = (t: number, k: number) => (((t * k) % TAU) + TAU) % TAU
export const phases = {
  // waveCode 环境波
  t18: { value: 0 },
  t19: { value: 0 },
  t07: { value: 0 },
  t21: { value: 0 },
  t29: { value: 0 },
  // 材质顶点：水草摆动
  t175: { value: 0 },
  t092: { value: 0 },
  t14: { value: 0 },
  // 材质片元：焦散 lightLines 的三处时间项（t*.81、−t、q 内层的 +t）
  t068: { value: 0 },
  t084: { value: 0 },
  tn084: { value: 0 },
  tn054: { value: 0 },
  t067: { value: 0 },
  tn067: { value: 0 },
  // 光柱
  t013: { value: 0 },
  // 粒子上升：按 8192 秒周期卷绕（速度吸附到 k/512 格点，wrap 处无缝）
  tP: { value: 0 },
  // 粒子摆动
  t093: { value: 0 },
  t127: { value: 0 },
  t054: { value: 0 },
}
export function wrapPhases(t: number) {
  for (const [key, k] of [
    ['t18', 1.8],
    ['t19', 1.9],
    ['t07', 0.7],
    ['t21', 2.1],
    ['t29', 2.9],
    ['t175', 1.75],
    ['t092', 0.92],
    ['t14', 1.4],
    ['t068', 0.6804],
    ['t084', 0.84],
    ['tn084', -0.84],
    ['tn054', -0.5427],
    ['t067', 0.67],
    ['tn067', -0.67],
    ['t013', 0.13],
    ['t093', 0.93],
    ['t127', 1.27],
    ['t054', 0.54],
  ] as const)
    phases[key].value = wrap(t, k)
  phases.tP.value = t % 8192
}
export function surfaceWake(f, now, emit = disturb) {
  const back = f.y + 0.21 * f.size
  const front = f.y + Math.sin(f.pitch) * 0.46 * f.size
  const depth = H - Math.max(back, front)
  const moved = Math.hypot(f.x - (f.lastX ?? f.x), f.z - (f.lastZ ?? f.z))
  const elapsed = now - (f.lastWake ?? -100)
  if (depth < 0.097 && elapsed > 1.25 && (!f.surfaced || moved > 0.28)) {
    const ahead = f.size * 0.24
    emit(
      f.x + ahead * Math.cos(f.yaw),
      f.z + ahead * Math.sin(f.yaw),
      (0.005 + 0.011 * f.size + 0.006 * f.speed) * Math.min(1, 1.25 - depth * 7),
      now,
    )
    f.lastWake = now
    f.surfaced = true
    f.lastX = f.x
    f.lastZ = f.z
  } else if (depth > 0.14) f.surfaced = false
}
export const tint = { value: 0 }
// 排水是独立的显示模式，不改变玩家保存的光学开关、染色和波幅。
export const dry = { value: false }
// time 保留给 JS 侧模拟使用；着色器一律消费卷绕后的 phases。
// 可调节灯光：强度倍率（1 为当前默认观感）与灯色（1,1,1 为中性）。
// 着色器侧作用于照明、焦散与光柱；GLB 鱼的 PBR 灯由 main 同步缩放。
export const lamp = { value: 1 }
export const lampColor = { value: new THREE.Vector3(1, 1, 1) }
// 环境光：房间常驻照明倍率。后续跟随真实时间（昼夜）时由控制器
// 程序化改写 setAmbient 即可，滑杆与真实时间共用同一入口。
export const ambient = { value: 1 }
export const uniforms = {
  water,
  optics,
  ripples,
  tint,
  dry,
  lamp,
  lampColor,
  ambient,
  ...phases,
}
// The zero setting represents clear fresh water. Tint increases the
// wavelength dependence of attenuation and the contribution of scattered light.
export const medium = `
uniform float tint;
vec3 throughWater(vec3 color,float distanceInWater,float level){
 vec3 absorption=vec3(.026,.021,.023)+tint*vec3(.65,.30,.235);
 vec3 transmittance=exp(-max(0.,distanceInWater)*absorption);
 vec3 scatter=mix(vec3(.50,.525,.49),vec3(.11,.51,.58),sqrt(tint));
 return mix(scatter*(.56+.59*level),color,transmittance);
}
`
export const environment = `
uniform sampler2D room;
uniform float ambient;
vec3 sky(vec3 d,float blur){
 d=normalize(d);
 vec2 uv=vec2(fract(atan(d.x,-d.z)*.15915494+.901),asin(clamp(d.y,-1.,1.))*.31831+.5);
 vec3 c=textureLod(room,uv,blur).rgb;
 // 环境光倍率在 HDRI 采样源头生效：房间背景、玻璃与水面的反射、
 // 透过缸体看到的房间全部随环境光滑杆明暗（sky 只采样房间环境）。
 return (c*c*(1.04+smoothstep(.79,1.,c.g)*.65)+.012)*ambient;
}
// Same projection and white balance inside and outside the aquarium.
vec3 roomLight(vec3 origin,vec3 direction,float lod){
 vec3 dir=normalize(direction+(origin-vec3(0.,1.32,0.))*.048);
 return pow(sky(dir,lod),vec3(.598))*vec3(.8118,.76506,.70356)+vec3(.01,.021,.024);
}
`
export const waveCode = `
uniform float water,optics;
uniform float t18,t19,t07,t21,t29;
uniform vec4 ripples[16];
float ring(vec2 p, vec2 center, float t,float energy){
 float r=length(p-center), s=r-.47*t;
 return energy*sin(56.*s)*exp(-42.*s*s-1.08*t)*smoothstep(0.,.06,t);
}
float wave(vec2 p){
 float y=.0024*sin(p.x*8.+p.y*6.-t18)+.0026*sin(p.y*13.-p.x*4.+t19)
 +.0015*sin(17.*p.x+4.*sin(p.y*3.+t07)+t21)+.0008*sin(dot(p,vec2(14.,23.))-t29);
 for(int i=0;i<16;i++){
   vec4 hit=ripples[i];
   float age=hit.z;
   if(age>=0. && age<3.8)y+=ring(p,hit.xy,age,hit.w);
 }
 return y*water;
}
`
// Intersection of a camera ray and a parallel stack of dielectrics.
// Solve the tangential distance equation for tan(incident angle).
export const bend = `
uniform vec3 pane;
uniform float planeOffset;
uniform float optics;
uniform bool dry;
vec3 apparent(vec3 p){
 if(dry || optics==0.) return p;
 float h=max(0.,planeOffset-dot(p,pane));
 float a=max(.003,dot(cameraPosition,pane)-planeOffset);
 float g=(pane.y<.5 ? .018 : 0.);
 vec3 v=p-cameraPosition;
 float r=length(v-pane*dot(v,pane));
 float t=r/(a+g*.66+h*.75);
 for(int i=0;i<4;i++){
   float w=inversesqrt(1.776889+.776889*t*t);
   float b=inversesqrt(2.3104+1.3104*t*t);
   t-=(t*(a+w*h+b*g)-r)/(a+h*1.776889*w*w*w+g*2.3104*b*b*b);
 }
 float hw=h*inversesqrt(1.776889+.776889*t*t);
 float hg=g*inversesqrt(2.3104+1.3104*t*t);
 return p+pane*(h-hw+g-hg)*optics;
}
`
const surfaceVertex =
  waveCode +
  `
uniform vec3 face;
varying vec3 wp;
void main(){
 wp=(modelMatrix*vec4(position,1.)).xyz;
 if(face.y>.5 || wp.y>1.699)wp.y+=wave(wp.xz);
 gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.);
}
`
const surfaceFragment =
  waveCode +
  environment +
  medium +
  `
varying vec3 wp;
uniform vec3 face;
uniform mat4 projectionMatrix;
uniform vec2 resolution;
uniform sampler2D image,depthMap;
uniform float t013;
uniform float lamp;
float fresnel(float u,float eta){
 float c=sqrt(max(0.,1.-eta*eta*(1.-u*u)));
 vec2 f=vec2(eta*u-c,u-eta*c)/max(vec2(.0001),vec2(eta*u+c,u+eta*c));
 return .5*dot(f,f);
}
void main(){
 bool top=face.y>.5;
 vec3 incident=normalize(wp-cameraPosition);
 vec2 q=wp.xz;
 float y=wave(q);
 vec2 slope=(vec2(wave(q+vec2(.003,0)),wave(q+vec2(0,.003)))-y)/.003;
 vec3 n=top?normalize(vec3(-slope.x,1.,-slope.y)):face;
 float u=clamp(-dot(n,incident),0.,1.);
 vec3 reflected=reflect(incident,n);
 vec3 rt=refract(incident,n,1./1.333);
 vec3 flatRay=refract(incident,face,1./1.333);
 vec3 ray=mix(incident,rt,optics);
 vec3 bounds=mix(vec3(-1.8,.035,-.78),vec3(1.8,1.70,.78),step(vec3(0.),ray));
 vec3 end=(bounds-wp)*sign(ray)/max(abs(ray),vec3(.000001));
 end=mix(vec3(1e4),end,step(vec3(.000001),abs(ray)));
 float dist=min(min(end.x,end.y),end.z);
 dist=clamp(dist,0.,4.);
 // For a ray from below, intersect the displaced free surface rather
 // than a flat ceiling. Two fixed-point steps suffice for small ripples.
 if(!top && ray.y>.004 && end.y<dist+.47){
    for(int i=0;i<2;i++){
      vec2 probe=wp.xz+ray.xz*clamp(end.y,0.,dist+.24);
      end.y=(1.70+wave(probe)-wp.y)/ray.y;
    }
    dist=clamp(min(min(end.x,end.y),end.z),0.,4.);
 }
 vec3 exitPoint=wp+ray*dist;
 vec3 exitN=end.x<min(end.y,end.z)?vec3(sign(ray.x),0.,0.):
            end.y<end.z?vec3(0.,sign(ray.y),0.):vec3(0.,0.,sign(ray.z));
 vec3 interfaceN=exitN;
 if(exitN.y>.5){
    vec2 back=exitPoint.xz;
    float base=wave(back);
    vec2 rise=vec2(wave(back+vec2(.004,0)),wave(back+vec2(0,.004)))-base;
    interfaceN=normalize(vec3(-rise.x,.004,-rise.y));
 }
 vec2 uv=gl_FragCoord.xy/resolution;
 if(top){
   vec3 delta=mat3(viewMatrix)*(rt-flatRay);
   uv+=-delta.xy*vec2(resolution.y/resolution.x,1.)*.34*optics;
 }
 // Premultiplied render target holds the refracted view through just this pane.
 vec4 capture=texture2D(image,clamp(uv,.001,.999));
 float level=clamp(exitPoint.y/1.7,0.,1.);
 // Trace the light leaving the tank. Parallel planes restore the original
 // direction, but the ray is displaced by its travel through the water.
 float cosExit=clamp(dot(ray,interfaceN),0.,1.);
 vec3 airRay=refract(ray,-interfaceN,1.333);
 float tir=optics*(1.-smoothstep(.661,.69,cosExit));
 vec3 outgoing=mix(incident,airRay,optics);
 if(tir>0.){
   vec3 reflectedAir=reflect(incident,interfaceN);
   outgoing=mix(outgoing,reflectedAir,tir);
 }
 outgoing=normalize(outgoing);
 vec3 displaced=cameraPosition+dist*(ray-incident);
 vec3 rear=roomLight(displaced,outgoing,1.50+.7*tint);
 rear=throughWater(rear,dist,level);
 float shafts=(exitPoint.x+.38*exitPoint.z)*25.+3.*cos(exitPoint.x*9.+t013)+level*12.;
 rear+=vec3(.018,.020,.016)*pow(max(sin(shafts),0.),3.)*level*abs(exitN.z)*lamp;
 if(tir>0.){
    vec3 bounce=reflect(ray,interfaceN);
    float thickness=dot(abs(face),vec3(3.6,1.655,1.56));
    float rest=max(0.,thickness/max(.001,-dot(ray,face))-dist);
    vec3 mirrorPoint=exitPoint+bounce*rest;
    float k=abs(dot(ray,face));
    float reduced=sqrt(max(0.,1.-(1.-k*k)*1.776889))*.75019/max(.001,k);
    mirrorPoint+=face*thickness*(1.-reduced);
    vec4 clip=projectionMatrix*viewMatrix*vec4(mirrorPoint,1.);
    vec2 uv2=clip.xy/clip.w*.5+.5;
    if(exitN.y>.5)uv2+=interfaceN.xz*.016;
    vec2 at=clamp(uv2,.002,.998);
    vec4 mir=texture2D(image,at);
    // Reject foreground pixels along the reflected path. Depth is the virtual
    // depth after refraction, so compare in projected camera space.
    float z=2.*texture2D(depthMap,at).r-1.;
    float visibleDepth=projectionMatrix[3].z/(z+projectionMatrix[2].z);
    vec3 virtualExit=exitPoint+face*dist*max(0.,-dot(ray,face))*(1.-reduced);
    float hitDepth=-(viewMatrix*vec4(virtualExit,1.)).z;
    float depthWeight=smoothstep(-.025,.125,visibleDepth-hitDepth);
    vec3 silver=rear*.84+vec3(.045,.052,.048);
    float mirrorWeight=(top?.84:.56)*smoothstep(.0,.20,rest)*depthWeight;
    rear=mix(rear,silver*(1.-mir.a*mirrorWeight)+mir.rgb*mirrorWeight*.88,tir*smoothstep(0.,.13,rest));
 }
 if(exitPoint.y<.05)rear=vec3(.36,.30,.21);
 vec3 c=capture.rgb+rear*(1.-capture.a);
 vec3 env=sky(reflected,top?1.5:2.55);
 float F=top?fresnel(u,.75019):fresnel(u,.657895)+.004;
 float spec=pow(max(dot(reflected,normalize(vec3(-.25,1.,-.6))),0.),110.);
 env+=vec3(1.,1.,.93)*spec*1.25;
 c=mix(c,env*vec3(1.,.998,.98)+.032,F*optics);
 if(!top){
   // Soft reflections of the high windows on the polished front pane.
   float sheen=.5+.5*cos(14.*reflected.x+3.*sin(reflected.x*5.)+reflected.y*2.);
   c+=vec3(.042,.044,.039)*pow(sheen,6.)*smoothstep(.0,.95,wp.y/1.7)*optics;
 }
 if(!top){
   float waterline=1.70+y-wp.y;
   float meniscus=exp(-abs(waterline)*145.);
   c=mix(c,vec3(.94,.98,.945),meniscus*.74);
   c+=vec3(.415,.46,.44)*exp(-abs(waterline-.012)*460.);
   c*=1.-.22*exp(-abs(waterline-.023)*170.);
   float edge=abs(face.x)>.5?.78-abs(wp.z):1.8-abs(wp.x);
   c*=.86+.14*smoothstep(0.,.055,edge);
   c+=exp(-edge*164.)*vec3(.15,.205,.19);
 }else{
   c+=vec3(.21,.225,.21)*smoothstep(.045,.16,length(slope))*optics;
   c+=vec3(.071,.083,.077)*pow(1.-u,2.)*optics;
   c+=.17*exp(-min(1.8-abs(q.x),.78-abs(q.y))*98.);
 }
 gl_FragColor=vec4(c,1.);
}`
export function makeWater(scene, room) {
  const faces = []
  // Opposing panes can never face the camera together. Share their color/depth buffers.
  const byAxis = new Map()
  const resolution = { value: new THREE.Vector2() }
  for (const [x, y, z] of [
    [0, 0, 1],
    [1, 0, 0],
    [-1, 0, 0],
    [0, 0, -1],
    [0, 1, 0],
  ]) {
    const face = new THREE.Vector3(x, y, z),
      offset = y ? H : x ? W : D
    const axis = y ? 'y' : x ? 'x' : 'z'
    if (!byAxis.has(axis))
      byAxis.set(
        axis,
        new THREE.WebGLRenderTarget(1, 1, { samples: 2, depthTexture: new THREE.DepthTexture(1, 1) }),
      )
    const target = byAxis.get(axis)
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        ...uniforms,
        room,
        resolution,
        face: { value: face },
        image: { value: target.texture },
        depthMap: { value: target.depthTexture },
      },
      vertexShader: surfaceVertex,
      fragmentShader: surfaceFragment,
    })
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(x ? D * 2 : W * 2, y ? D * 2 : H - 0.04, 144, y ? 68 : 1),
      mat,
    )
    mesh.position.set(x * W, y ? H : (H + 0.04) / 2, z * D)
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), face)
    mesh.frustumCulled = false
    scene.add(mesh)
    faces.push({ mesh, face, offset, target })
  }
  return function render(renderer, camera, inner, shared) {
    // 排水时整个造景和房间共用一次深度测试，直接从相机看砂面。
    // 将缸内场景挂到房间下，透明缸边就会排在砂石之后绘制。
    if (dry.value) {
      for (const { mesh } of faces) mesh.visible = false
      if (!inner.parent) scene.add(inner)
      renderer.render(scene, camera)
      return
    }
    if (inner.parent) scene.remove(inner)
    renderer.getDrawingBufferSize(resolution.value)
    const { x: w, y: h } = resolution.value
    renderer.setClearColor(0, 0)
    for (const { mesh, face, offset, target } of faces) {
      mesh.visible = camera.position.dot(face) > offset + 0.001
      if (!mesh.visible) continue
      const ratio = face.y > 0 ? 0.9 : 1
      target.setSize(Math.ceil(w * ratio), Math.ceil(h * ratio))
      shared.pane.value.copy(face)
      shared.planeOffset.value = offset
      renderer.setRenderTarget(target)
      renderer.render(inner, camera)
    }
    renderer.setRenderTarget(null)
    renderer.render(scene, camera)
  }
}
