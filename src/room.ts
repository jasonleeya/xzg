import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { environment, uniforms, W, D, RIM, H } from './water/optics.ts'
const vertexShader = `
varying vec3 vPos,vNormal;
void main(){
 vPos=(modelMatrix*vec4(position,1.)).xyz;
 vNormal=normalize(mat3(modelMatrix)*normal);
 gl_Position=projectionMatrix*viewMatrix*vec4(vPos,1.);
}`
export function roomScene(scene, textures) {
  const room = { value: textures.room },
    wood = { value: textures.wood }
  function shader(frag, opts = {}) {
    return new THREE.ShaderMaterial({
      uniforms: { room, wood, ...uniforms },
      vertexShader,
      fragmentShader:
        environment +
        `
   varying vec3 vPos,vNormal;
   uniform sampler2D wood;
   uniform float time;
   uniform bool dry;
   void main(){
      vec3 P=vPos, N=normalize(vNormal), I=normalize(P-cameraPosition);
      vec3 R=reflect(I,N);
      ` +
        frag +
        '}',
      ...opts,
    })
  }
  function obj(geo, material, x, y, z) {
    const a = new THREE.Mesh(geo, material)
    a.position.set(x, y, z)
    scene.add(a)
    return a
  }
  const box = (x, y, z, w, h, d, mat, r = 0) =>
    obj(r ? new RoundedBoxGeometry(w, h, d, 2, r) : new THREE.BoxGeometry(w, h, d), mat, x, y, z)
  // The interior panorama is projected onto a distant room proxy to give the camera parallax.
  const wall = shader(
    `
    vec3 c=roomLight(cameraPosition,I,1.40);
    if(I.y<-.001){
      vec2 floorPoint=cameraPosition.xz+I.xz*(-2.978-cameraPosition.y)/I.y;
      vec2 foot=max(abs(abs(floorPoint)-vec2(2.52,1.07))-vec2(.115),0.);
      vec2 shadow=max(abs(floorPoint-vec2(.34,-.14))-vec2(2.23,1.04),0.);
      float fade=1.-smoothstep(3.2,6.4,length(floorPoint));
      vec3 floorCol=mix(vec3(.56,.516,.46)*ambient,c,.42);
      float ao=1.-.78*exp(-length(foot)*9.3);
      ao*=1.-.45*exp(-dot(shadow,shadow)*.62);
      c=mix(c,floorCol*ao,fade);
    }
    gl_FragColor=vec4(c,1.);
 `,
    { side: THREE.BackSide, depthWrite: false },
  )
  const chamber = box(0, 1, 0, 44, 34, 44, wall)
  chamber.renderOrder = -100
  const woodMat = shader(`
   vec2 q=vec2(P.x*.185+P.y*.25,(P.z+P.y)*.31);
   vec3 grain=texture2D(wood,q).rgb;
   vec3 mahogany=pow(grain,vec3(1.15,1.49,1.81))*vec3(.97,.88,.80);
   vec3 L=normalize(vec3(-1.,1.7,.5));
   vec2 diff=max(abs(P.xz)-vec2(1.81,.79),0.);
   float dist=length(diff);
   float shadow=(1.-.74*exp(-dist*16.))*(1.-.28*exp(-dist*3.));
   float pool=exp(-2.7*length(max(abs(P.xz-vec2(.35,.09))-vec2(1.69,.72),0.)));
   float sun=smoothstep(-.4,1.8,-P.x-P.z*.52);
   float spot=smoothstep(-.31,.2,sin(P.x*4.+P.z*3.9+.7))*.18+.77;
   vec3 c=mahogany*(.49+.56*max(0.,dot(L,N))+.41*sun*spot)*(1.-.26*pool);
   vec3 sheen=sky(R,3.9)*vec3(1.,.84,.64);
   c+=sheen*(.064+.26*pow(1.-abs(dot(I,N)),4.))*(1.-pool);
   c*=shadow;
   c+=vec3(.054,.060,.047)*pool*shadow;
   c*=.62+.38*smoothstep(-.45,.03,P.y);
   gl_FragColor=vec4(c*ambient,1.);
 `)
  box(0, -0.085, 0, 5.68, 0.17, 2.77, woodMat, 0.032)
  for (let i of [-1, 1])
    for (let j of [-1, 1]) box(i * 2.52, -1.54, j * 1.07, 0.238, 2.88, 0.238, woodMat, 0.028)
  box(0, -0.303, 0, 5.17, 0.29, 2.18, woodMat, 0.018)
  const mat = shader(`float h=pow(1.-abs(dot(I,N)),3.);
    gl_FragColor=vec4(ambient*(vec3(.043,.057,.057)+sky(R,3.5)*(.03+.18*h)+max(0.,N.y)*.06),1.);`)
  box(0, 0.024, 0, 3.657, 0.048, 1.617, mat, 0.011)
  const edge = shader(
    `
    float rim=1.-abs(dot(I,N));
    vec3 env=sky(R,1.25);
    vec3 c=mix(vec3(.068,.152,.13),vec3(.71,.84,.79),rim*.56+max(N.y,0.)*.35);
    c+=env*(.39+.25*rim);
    gl_FragColor=vec4(c*ambient,.76);
 `,
    { transparent: true, depthWrite: false },
  )
  const glint = shader(`gl_FragColor=vec4(ambient*(vec3(.84,.92,.89)+sky(R,1.2)*.33),.79);`, {
    transparent: true,
    depthWrite: false,
  })
  const glass = shader(
    `
   float f=.055+.85*pow(1.-abs(dot(I,N)),5.);
   gl_FragColor=vec4(ambient*(sky(R,1.5)*.78+vec3(.23,.26,.24)),dry ? .017+.08*f : f+.053);`,
    { transparent: true, side: THREE.DoubleSide, depthWrite: false },
  )
  const panes = []
  const h = RIM - H
  box(0, 0.058, 0, W * 2 + 0.034, 0.024, D * 2 + 0.034, edge, 0.004)
  for (let s of [-1, 1]) {
    for (let r of [-1, 1]) {
      box((W + 0.005) * s, (RIM + 0.052) / 2, (D + 0.005) * r, 0.018, RIM - 0.052, 0.018, edge, 0.003)
      box((W + 0.015) * s, (RIM + 0.052) / 2, (D + 0.015) * r, 0.003, RIM - 0.052, 0.003, glint)
    }
    for (let axis of [0, 1]) {
      const rail = (y, w, t, material, off = 0.009) => {
        return box(
          axis ? s * (W + off) : 0,
          y,
          axis ? 0 : s * (D + off),
          axis ? w : 2 * W + 0.036,
          t,
          axis ? 2 * D : w,
          material,
          Math.min(t, w) * 0.17,
        )
      }
      panes.push(rail(RIM - h * 0.5, 0.018, h + 0.013, glass))
      rail(RIM, 0.018, 0.009, edge)
      rail(RIM + 0.004, 0.003, 0.003, glint, 0.016)
      rail(0.073, 0.017, 0.009, glint)
      rail(0.086, 0.018, 0.015, edge)
    }
  }
  // 满缸时水体材质负责水下玻璃。排水后玻璃延伸到缸底，只保留微弱反光。
  function setDrained(drained) {
    const height = drained ? RIM - 0.07 : h
    for (const pane of panes) {
      pane.position.y = RIM - height * 0.5
      pane.scale.y = (height + 0.013) / (h + 0.013)
    }
  }
  return { room, setDrained }
}
