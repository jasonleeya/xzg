import * as THREE from 'three'
import { bend, medium, uniforms } from './optics.ts'
import type { RefractionUniforms } from '../fish/modelRuntime.ts'

// 造景、鱼、虾、颗粒共用的全局 uniform。create() 返回的每个材质实例
// 都引用同一批对象，只额外带自己的 phase/turn（摆尾相位与弯身量）。
export interface SharedUniforms extends RefractionUniforms {
  water: { value: number }
  optics: { value: number }
  ripples: { value: THREE.Vector4[] }
  tint: { value: number }
  dry: { value: boolean }
  contours: { value: boolean }
  bedMap: { value: THREE.DataTexture | null }
  // 三张环境贴图在并行加载完成后由 setTextures 回填。
  stone: { value: THREE.Texture | null }
  slate: { value: THREE.Texture | null }
  leaves: { value: THREE.Texture | null }
  slateDetail: { value: THREE.Texture | null }
  driftwood: { value: THREE.Texture | null }
  woodDetail: { value: THREE.Texture | null }
  norm: { value: THREE.Texture | null }
  sand: { value: THREE.Texture | null }
  shadowTex: { value: THREE.Texture }
  pane: { value: THREE.Vector3 }
  planeOffset: { value: number }
}

export interface MaterialSystem {
  shared: SharedUniforms
  // 环境贴图就绪后回填；uniform 按引用共享，材质编译发生在首帧渲染时。
  setTextures(textures: Record<string, THREE.Texture>): void
  create(): THREE.ShaderMaterial
  // 把造景从灯光方向渲染成高度图（软阴影数据源），只在造景变化后调用。
  bake(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void
}
const projection = `
vec2 lightUV(vec3 p){return (p.xz+vec2(.32,-.18)*p.y)/vec2(4.95,2.55)+.5;}`
const vert =
  bend +
  projection +
  `
uniform float phase,turn;
uniform float t175,t092,t14;
attribute vec3 tint;
attribute vec2 info;
varying vec2 vUv,attr;
varying vec3 p,n,col;
void main(){
 vec3 pos=position;
 vec3 norm=normal;
 if(info.x>2.5&&info.x<3.5){
   float amount=info.y;
   pos.x+=amount*(.054*sin(t175+pos.x*3.+pos.z*5.+pos.y*1.32)+.032*sin(t092+4.*pos.z)+.06);
   pos.z+=amount*(.035*cos(t14+pos.y+5.*pos.x));
 }else if(info.x>3.5&&info.x<6.5){
   float a=clamp(.39-pos.x,0.,1.);
   float u=phase+pos.x*6.;
   // 鱼头先改变方向，尾部沿上一段弧线弯曲。
   pos.z+=a*a*(.125*sin(u)+.085*turn)+.009*sin(phase+1.);
   pos.x+=.028*a*a*sin(u)*sin(u);
   norm.x-=norm.z*.33*a*cos(u);
 }
 #ifdef USE_INSTANCING
   pos=(instanceMatrix*vec4(pos,1.)).xyz;
   mat3 basis=mat3(instanceMatrix);
   norm=basis*(norm/vec3(dot(basis[0],basis[0]),dot(basis[1],basis[1]),dot(basis[2],basis[2])));
 #endif
 p=(modelMatrix*vec4(pos,1.)).xyz;
 n=mat3(modelMatrix)*norm;
 vUv=uv;attr=info;col=tint;
 #ifdef USE_INSTANCING_COLOR
   col*=instanceColor;
 #endif
 gl_Position=projectionMatrix*viewMatrix*vec4(apparent(p),1.);
}`
const frag =
  projection +
  medium +
  `
uniform float water;
uniform float lamp;
uniform float ambient;
uniform vec3 lampColor;
uniform float t068,tn084,t084,tn054,t067,tn067;
uniform bool dry,contours;
uniform sampler2D shadowTex,sand,stone,norm,bedMap;
uniform sampler2D slate,slateDetail,driftwood,woodDetail,leaves;
varying vec3 p,n,col;
varying vec2 vUv,attr;
float noise(vec2 p){
 vec2 v=fract(p*vec2(123.34,345.45));
 v+=dot(v,v+34.53);
 return fract(v.x*v.y);
}
// 根据三维坐标选取正面、侧面或顶面的平面坐标，避免侧壁纵向拉丝。
// 粗粒材料用最近颗粒的距离模拟圆顶和暗缝，细砂保留照片纹理。
vec2 grainSlope=vec2(0.);
vec3 substrate(vec2 q,float kind,vec3 base){
 grainSlope=vec2(0.);
 vec3 grain=texture2D(sand,q*2.3).rgb;
 float coarse=texture2D(sand,q*.54+vec2(.24)).r;
 float grit=noise(floor(q*456.));
 if(kind<.5 || (kind>1.5 && kind<2.5)){
   vec3 color=kind<.5?base:vec3(.28,.287,.30);
   grainSlope=(texture2D(norm,q*2.1).xy-.5)*(kind<.5?.58:1.06);
   return color*pow(grain,vec3(1.6))*1.55*(.67+.56*coarse)*(.78+.204*grit);
 }
 bool gravel=kind>3.5&&kind<4.5;
 bool lava=kind>4.5;
 vec2 cell=q*(gravel?vec2(23.,31.):lava?vec2(22.,25.):vec2(58.,59.));
 cell+=.24*vec2(sin(cell.y*1.75),cos(cell.x*1.53));
 float closest=4.,second=4.,seed=0.;
 vec2 delta=vec2(0.);
 for(int i=-1;i<=1;i++) for(int j=-1;j<=1;j++){
    vec2 k=floor(cell)+vec2(float(i),float(j));
    float a=noise(k+19.43);
    vec2 d=cell-k-.16-.68*vec2(a,noise(k+5.32));
    float dist=dot(d,d);
    if(dist<closest){second=closest;closest=dist;delta=d;seed=noise(k-4.43);}
    else second=min(second,dist);
 }
 float dome=clamp(1.-closest*2.85,0.,1.);
 float shade=.56+.53*sqrt(dome)-dot(delta,vec2(.22,-.28));
 vec3 color=kind<1.5?vec3(.67,.405,.22):vec3(.255,.187,.133);
 if(gravel){
   color=mix(vec3(.34,.348,.337),vec3(.78,.693,.57),seed);
   float rim=smoothstep(.01,.21,second-closest);
   shade=(.50+.63*sqrt(dome)-.32*delta.y)*(.52+.48*rim);
 }
 if(lava)color=vec3(.38,.21,.147)*(.68+.47*grit)*(.6+.64*grain.r);
 // 用最近粒心构造法线，剖面也会随观察方向产生高光位移。
 grainSlope=delta*1.85*(.6+.4*sqrt(dome));
 if(lava)grainSlope+=vec2(grit-.5,grain.r-.5)*.69;
 return color*shade*(.72+.41*seed+.14*grit)*(.78+.31*grain.g);
}
float lightLines(vec2 p,float t81,float ta,float tb){
 p*=12.;
 vec2 s=p+1.2*sin(p.yx*1.23+t81)+.52*sin(p*2.3-ta);
 vec2 q=sin(s+sin(s.yx*.54+tb));
 float g=abs(q.x+q.y*.82);
 return smoothstep(.88,1.,1.-g*.42);
}
float softShadow(vec3 p){
 vec2 a=lightUV(p);
 float lit=0.;
 for(int i=-1;i<2;i++){
   for(int j=-1;j<2;j++){
      float h=texture2D(shadowTex,a+vec2(float(i),float(j))*.00135).r*2.;
      lit+=smoothstep(.005,.042,h-p.y);
   }
 }
 return 1.-lit*.066;
}
// 以世界坐标投影，色彩与凹凸沿同一层理分布。细节图 RG 为切线法线，B 为粗糙度。
vec3 rock(inout vec3 normal,out float roughness){
 vec3 weights=pow(abs(normal),vec3(4.));
 weights/=max(.001,dot(weights,vec3(1.)));
 vec3 k=p*vec3(1.24,1.63,1.27);
 k.y+=p.x*.54;
 vec3 albedo=texture2D(slate,k.xy).rgb*weights.z+texture2D(slate,k.xz).rgb*weights.y+texture2D(slate,k.zy).rgb*weights.x;
 vec3 xy=texture2D(slateDetail,k.xy).rgb;
 vec3 xz=texture2D(slateDetail,k.xz).rgb;
 vec3 zy=texture2D(slateDetail,k.zy).rgb;
 roughness=dot(vec3(zy.b,xz.b,xy.b),weights);
 vec3 bump=vec3(xy.rg-.5,0.)*weights.z+vec3(xz.r-.5,0.,xz.g-.5)*weights.y+vec3(0.,zy.g-.5,zy.r-.5)*weights.x;
 normal=normalize(normal+1.45*(bump-normal*dot(normal,bump)));
 return albedo;
}
void main(){
 vec3 N=normalize(n);
 vec3 V=normalize(cameraPosition-p);
 vec3 L=normalize(vec3(-.32,1.,.18));
 vec3 c=col;
 float id=attr.x;
 float sha=softShadow(p);
 float level=smoothstep(.06,1.7,p.y);
 float hilite=0.;
 if(id<.5){
   bool side=vUv.y>.5;
   vec2 q=side?(vUv.y>1.5?p.zy:p.xy):p.xz;
   vec2 texel=(vec2(78.,36.)+p.xz*vec2(156./3.6,72./1.56)+.5)/vec2(157.,73.);
   float kind=side?vUv.x:floor(texture2D(bedMap,texel).r*255.+.5);
   vec3 surface=substrate(q,kind,c);
   vec2 slope=grainSlope;
   if(!contours || !dry){
     vec3 relief=side?(vUv.y>1.5?vec3(0.,slope.y,slope.x):vec3(slope,0.)):vec3(slope.x,0.,slope.y);
     N=normalize(N+relief);
     hilite=.058*min(1.,length(slope)*3.)*pow(max(0.,dot(N,normalize(V+L))),18.);
     if(!side && (kind==1. || kind>2.5))surface*=.70;
   }
   if(!side){
     // 在不同材料的交界处，用邻接格子平滑混合，打散方格边缘。
     vec2 cell=texel*vec2(157.,73.)-.5;
     vec2 f=cell-floor(cell+.5);
     vec2 offset=sign(f)/vec2(157.,73.);
     float a=floor(texture2D(bedMap,texel+vec2(offset.x,0.)).r*255.+.5);
     float b=floor(texture2D(bedMap,texel+vec2(0.,offset.y)).r*255.+.5);
     if(a!=kind)surface=mix(surface,substrate(q,a,c),abs(f.x));
     if(b!=kind)surface=mix(surface,substrate(q,b,c),abs(f.y));
   }
   c=surface*attr.y;
   if(side) c*=1.34*(.67+.33*smoothstep(.068,.112,p.y));
 }else if(id<1.5){
   float roughness;
   vec3 color=rock(N,roughness);
   c*=pow(color*2.54,vec3(1.38));
   // 斜向石英脉与风化层理随石体转动。用像素宽度过滤远景细线。
   float strata=vUv.y*4.3+.057*sin(vUv.x*19.)+.019*sin(vUv.x*56.+vUv.y*17.);
   float edge=abs(fract(strata)-.5);
   float aa=max(.005,fwidth(strata)*.6);
   float vein=(1.-smoothstep(.007,.022+aa,edge))*(1.-smoothstep(.045,.35,aa));
   float wear=smoothstep(.14,.68,color.r+.18*sin(12.*vUv.x)+.19);
   c=mix(c,vec3(.66,.67,.60),vein*wear*.58);
   c*=.96+.045*sin(strata*6.283);
   c+=vec3(.009,.027,.012)*max(N.y,0.);
   c*=attr.y;
   hilite=mix(.13,.035,roughness)*pow(max(0.,dot(N,normalize(V+L))),mix(36.,8.,roughness));
 }else if(id<2.5){
   c*=(.62+.42*attr.y)*(.76+.4*texture2D(stone,p.xz*2.42+p.y*.58).r);
   hilite=.072*pow(max(0.,dot(N,normalize(V+L))),14.);
 }else if(id<3.5){
   if(vUv.x>1.5){
     vec3 leaf=texture2D(leaves,vec2(vUv.x-2.,vUv.y)).rgb;
     c*=mix(pow(leaf,vec3(1.34)),vec3(dot(leaf,vec3(.25,.56,.19))),.075)*vec3(1.08,1.06,1.04);
     if(dot(N,V)<0.)N=-N;
     c*=1.+.20*max(0.,-dot(N,L));
     hilite=.064*pow(max(0.,dot(N,normalize(V+L))),19.);
   }else{
   float stripe=abs(vUv.x);
   float spine=exp(-stripe*22.);
   float vein=pow(.5+.5*sin(vUv.y*95.-stripe*5.),9.);
   c*=.77+.23*stripe+.2*spine+.09*vein+.07*sin(18.*stripe+vUv.y*5.);
   c*=.64+.46*sqrt(vUv.y);
   if(dot(N,V)<0.)N=-N;
   c*=.81+.35*abs(dot(L,N));
   hilite=.115*pow(max(0.,dot(N,normalize(V+L))),12.);
   }
 }
 if(id>9.5){
   // 顶层实物颗粒的近地面遮蔽与材质响应。水草泥较哑光，卵石圆润，火山石有孔洞。
   bool lava=id>14.5;
   bool river=id>13.5 && !lava;
   float grit=texture2D(stone,(p.xz+p.y*vec2(.55,.74))*5.1).r;
   c*=mix(.50,1.12,sqrt(clamp(attr.y,0.,1.)))*(.74+.45*grit);
   if(lava){
     vec2 cell=(p.xz+vec2(.58,.41)*p.y)*143.;
     vec2 k=floor(cell);
     vec2 d=fract(cell)-.26-.48*vec2(noise(k),noise(k+19.));
     float pit=1.-smoothstep(.08,.32,length(d));
     c*=1.-.76*pit;
     N=normalize(N-vec3(d.x,0.,d.y)*pit*3.6);
   }
   hilite=(river?.145:lava?.028:.045)*pow(max(0.,dot(N,normalize(V+L))),river?19.:10.);
 }else if(id>7.5){
   if(vUv.y<0.){
     vec2 q=2.*vec2(vUv.x-.5,vUv.y+.5);
     float r=length(q);
     vec3 wood=texture2D(driftwood,q*.28).rgb;
     float ring=r*68.+6.*wood.r;
     float grain=1.+.13*sin(ring)*(1.-smoothstep(.4,2.,fwidth(ring)));
     float split=abs(sin(4.*atan(q.y,q.x+.00001)+wood.g*1.8));
     float crack=(1.-smoothstep(.02,.11,split))*smoothstep(.1,.84,r);
     c*=vec3(1.08,.98,.78)*(.42+wood.r)*grain*(1.-.62*crack)*attr.y;
   }else{
   // 环向坐标首尾相接，纵向木纹随每一段枝条转弯。
   vec2 uv=vec2(vUv.x+.012*sin(10.*vUv.y+6.283*vUv.x),vUv.y*1.55);
   vec3 bark=texture2D(driftwood,uv).rgb;
   vec3 detail=texture2D(woodDetail,uv).rgb;
   vec3 dx=dFdx(p),dy=dFdy(p);
   vec2 du=dFdx(uv),dv=dFdy(uv);
   vec3 t=normalize((dx*dv.y-dy*du.y)*sign(du.x*dv.y-du.y*dv.x)+vec3(.0000001));
   vec3 b=normalize(cross(N,t)+vec3(.0000001));
   N=normalize(N+1.22*((detail.r-.5)*t+(detail.g-.5)*b));
   c=mix(c*.67,bark*vec3(.88,.78,.65),.68)*(.54+1.06*bark.r);
   hilite=mix(.1,.018,detail.b)*pow(max(0.,dot(N,normalize(V+L))),18.);
   c*=attr.y;
   }
 }
 float diffuse=clamp(dot(N,L),0.,1.);

 vec2 loc=lightUV(p)*2.-1.;
 float pool=1.-.39*dot(loc,loc);
 float illumination=pool*(.44+.76*diffuse)*sha;
 if(id>2.5&&id<3.5)illumination=pool*(.69+.54*abs(dot(N,L)))*(.18+.82*sha);
 // 环境光（房间常驻 45%）与水草灯（可调 55%，带色温）相加：
 // 灯调到 0 也不会暗过环境光；100% 时恰好还原默认观感。
 vec3 light=vec3(1.012,1.02,.988)*illumination*.45*ambient+lampColor*illumination*.55*lamp;
 c=c*light+hilite*sha*(.45*ambient+.55*lamp);
 if(id>3.5&&id<7.5){
   float spec=pow(max(dot(N,normalize(L+V)),0.),18.);
   float edge=clamp(1.-abs(dot(N,V)),0.,1.);
   c=col*(.71+.36*diffuse+.08*N.y)*.45*ambient+col*lampColor*(.71+.36*diffuse+.08*N.y)*.55*lamp;
   if(id<4.5){
     vec2 s=vUv*vec2(28.,28.);
     s.x+=mod(floor(s.y),2.)*.5;
     float cell=length(fract(s)-.5);
     c*=.94+.085*smoothstep(.39,.5,cell)+.047*noise(floor(s));
     c+=vec3(1.,.84,.56)*(.28*spec+.104*edge*edge);
   }else if(id<5.5){
     float rays=.5+.5*sin(vUv.y*86.);
     c*=.88+.16*rays;
     c+=.085*edge;
   }else if(id<6.5){
     c+=vec3(.46)*pow(max(0.,dot(N,normalize(V+vec3(-.7,.9,.32)))),85.);
   }
   c*=.88+.16*sha;
   if(id>6.5)c=col*(.45*ambient+.55*lamp*lampColor);
 }
 if(dry){
   // 1 个世界单位为 25 cm。用屏幕导数保持不同坡度上的线宽一致。
   if(contours && id<.5){
     float cm=(p.y-.07)*25.;
     float delta=fwidth(cm);
     float d=abs(fract(cm+.5)-.5)/max(delta,.0001);
     float line=(1.-smoothstep(.35,1.1,d))*smoothstep(.0001,.001,delta);
     vec3 ink=dot(c,vec3(.299,.587,.114))>.46?vec3(.035,.21,.16):vec3(.78,1.,.88);
     c=mix(c,ink,.82*line);
   }
   gl_FragColor=vec4(c,1.);
   return;
 }
 float caustic=lightLines(lightUV(p)*vec2(4.95,2.55),t068,tn084,t084)*.65+lightLines(p.xz*1.07+p.y*.2,tn054,tn067,tn067)*.35;
 caustic*=lamp;
 c*=1.+water*caustic*(id>3.5?.095:.21)*sha;
 // Apply the same water attenuation to opaque objects and the background.
 vec3 dir=normalize(cameraPosition-p);
 vec3 wall=(sign(dir)*vec3(1.8,1.70,.78)-p)/dir;
 if(dir.y<0.)wall.y=(.04-p.y)/dir.y;
 float path=clamp(min(wall.x,min(wall.y,wall.z)),0.,3.6);
 c=throughWater(c,path,level);
 gl_FragColor=vec4(c,1.);
}`
export function materialSystem(textures: Record<string, THREE.Texture> = {}): MaterialSystem {
  const target = new THREE.WebGLRenderTarget(1536, 896)
  const shared: SharedUniforms = {
    ...uniforms,
    contours: { value: false },
    bedMap: { value: null },
    stone: { value: textures.stone },
    slate: { value: textures.slate },
    leaves: { value: textures.leaves },
    slateDetail: { value: textures.slateDetail },
    driftwood: { value: textures.driftwood },
    woodDetail: { value: textures.woodDetail },
    norm: { value: textures.norm },
    sand: { value: textures.sand },
    shadowTex: { value: target.texture },
    pane: { value: new THREE.Vector3(0, 0, 1) },
    planeOffset: { value: 0.78 },
  }
  function create() {
    return new THREE.ShaderMaterial({
      uniforms: { ...shared, phase: { value: 0 }, turn: { value: 0 } },
      vertexShader: vert,
      fragmentShader: frag,
      side: THREE.DoubleSide,
    })
  }
  function setTextures(textures: Record<string, THREE.Texture>) {
    shared.stone.value = textures.stone ?? null
    shared.slate.value = textures.slate ?? null
    shared.leaves.value = textures.leaves ?? null
    shared.slateDetail.value = textures.slateDetail ?? null
    shared.driftwood.value = textures.driftwood ?? null
    shared.woodDetail.value = textures.woodDetail ?? null
    shared.norm.value = textures.norm ?? null
    shared.sand.value = textures.sand ?? null
  }
  function bake(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    scene.overrideMaterial = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      vertexShader:
        projection +
        `varying float height;void main(){
       vec4 local=vec4(position,1.);
       #ifdef USE_INSTANCING
         local=instanceMatrix*local;
       #endif
       vec3 p=(modelMatrix*local).xyz;
       height=.5*p.y;gl_Position=vec4(lightUV(p)*2.-1.,.9-p.y,1.);
     }`,
      fragmentShader: `varying float height;void main(){gl_FragColor=vec4(height,0.,0.,1.);}`,
    })
    renderer.setClearColor(0, 0)
    renderer.setRenderTarget(target)
    renderer.render(scene, camera)
    renderer.setRenderTarget(null)
    scene.overrideMaterial.dispose()
    scene.overrideMaterial = null
  }
  return { shared, setTextures, create, bake }
}
