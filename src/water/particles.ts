import * as THREE from 'three'
import { rnd } from '../geometry.ts'
import { bend } from './optics.ts'
export function makeParticles(scene, shared) {
  const buffer = new THREE.BufferGeometry(),
    positions = [],
    params = []
  for (let i = 0; i < 280; i++) {
    const bubble = i < 78,
      second = i > 48
    const x = bubble ? (second ? 0.785 : -1.31) + rnd(-0.055, 0.055) : rnd(-1.753, 1.753)
    const z = bubble ? (second ? -0.318 : 0.18) + rnd(-0.065, 0.065) : rnd(-0.72, 0.72)
    positions.push(x, rnd(0, 1), z)
    const rise = bubble ? rnd(0.11, 0.22) : rnd(0.004, 0.019)
    params.push(
      bubble ? rnd(0.004, 0.021) : rnd(0.0018, 0.006),
      // 上升速度吸附到 k/512 格点：tP 按 8192 秒周期卷绕后，周期切换处
      // 每颗粒的位移恰为整数圈，fract 相位无缝衔接。
      Math.round(rise * 512) / 512,
      rnd(0, 27),
    )
  }
  buffer.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  buffer.setAttribute('param', new THREE.Float32BufferAttribute(params, 3))
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...shared, height: { value: innerHeight } },
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    vertexShader:
      bend +
      `
  attribute vec3 param;
  uniform float tP,t093,t127,t054,height,lamp,ambient;
  varying float bubble,alpha;
  void main(){
    vec3 p=position;
    bubble=step(.075,param.y);
    float a=fract(p.y+tP*param.y);
    p.y=.225+a*1.47;
    p.x+=.037*sin(p.y*7.+t093+param.z)+.045*sin(t127+param.z*.34)*a;
    p.z+=.036*sin(a*6.+t054+param.z);
    // 气泡与悬浮微粒被水草灯照亮：关灯时保留环境光底亮。
    alpha=smoothstep(.0,.09,a)*(1.-smoothstep(.948,1.,a))*(.45+.55*lamp);
    gl_Position=projectionMatrix*viewMatrix*vec4(apparent(p),1.);
    gl_PointSize=max(1.,height*.56*projectionMatrix[1][1]*param.x/gl_Position.w);
  }`,
    fragmentShader: `
  varying float bubble,alpha;
  void main(){
    vec2 p=gl_PointCoord*2.-1.;
    float r=length(p);
    if(r>1.)discard;
    float rim=smoothstep(.43,.87,r);
    float glint=1.-smoothstep(.09,.62,length(p+vec2(.36,.44)));
    float glow=.16+.48*rim+.6*glint;
    vec3 tint=mix(vec3(.79,.98,.94),vec3(.32,.65,.68)+.45*rim+.49*glint,bubble);
    gl_FragColor=vec4(tint,alpha*mix(.38*(1.-r*r),glow,bubble));
  }`,
  })
  const particles = new THREE.Points(buffer, mat)
  particles.frustumCulled = false
  particles.onBeforeRender = (renderer) =>
    (mat.uniforms.height.value = renderer.getRenderTarget().height)
  scene.add(particles)
}
