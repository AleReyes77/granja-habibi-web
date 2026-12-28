// web/src/escena.ts
// Un solo lienzo WebGL fijo: el huevo a trasluz, el polvo dorado y el visor de fotos de la granja.
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, DoubleSide, LatheGeometry, Mesh, PerspectiveCamera,
  PlaneGeometry, Points, Scene, ShaderMaterial, SRGBColorSpace, LinearFilter, Texture, Vector2, WebGLRenderer,
} from 'three';
import { limitar, perfil } from './huevo.ts';

const RUIDO = /* glsl */ `
float azar(vec3 p){ p=fract(p*.3183099+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float ruido(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.-2.*f);
  return mix(mix(mix(azar(i),azar(i+vec3(1,0,0)),f.x),mix(azar(i+vec3(0,1,0)),azar(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(azar(i+vec3(0,0,1)),azar(i+vec3(1,0,1)),f.x),mix(azar(i+vec3(0,1,1)),azar(i+vec3(1,1,1)),f.x),f.y),f.z); }`;

export interface Estado {
  /** Centro del huevo en píxeles de la ventana y alto en píxeles. */
  x: number; y: number; alto: number;
  giroX: number; giroY: number; giroZ: number;
  /** 1 = a trasluz en la oscuridad; 0 = a plena luz del día. */
  trasluz: number;
  sombra: number;
}

export function crearEscena(lienzo: HTMLCanvasElement) {
  const r = new WebGLRenderer({ canvas: lienzo, alpha: true, antialias: true, powerPreference: 'high-performance' });
  r.outputColorSpace = SRGBColorSpace;
  r.setClearColor(0, 0);
  const escena = new Scene();
  const camara = new PerspectiveCamera(24, 1, 1, 60);
  camara.position.z = 20;
  const altoMundo = 2 * 20 * Math.tan((12 * Math.PI) / 180);
  let densidad = Math.min(devicePixelRatio, innerWidth < 800 ? 1.75 : 1.5);
  let W = 1, H = 1;

  // ---------- Huevo ----------
  const puntos = Array.from({ length: 65 }, (_, i) => {
    const t = (1 + Math.cos((i / 64) * Math.PI)) / 2; // de la base a la punta
    return new Vector2(Math.max(perfil(t), 1e-4), 0.5 - t);
  });
  const matHuevo = new ShaderMaterial({
    uniforms: { uLuz: { value: new Vector2() }, uTras: { value: 1 }, uFuerza: { value: 0 }, uT: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vP, vN, vV; varying vec2 vPlano;
      void main(){ vP=position; vN=normalize(normalMatrix*normal); vec4 m=modelViewMatrix*vec4(position,1.); vV=normalize(-m.xyz);
        // Posición vista de frente, para la yema y la lámpara: no giran con la cáscara.
        vPlano=(mat3(modelViewMatrix)*position).xy/length(modelViewMatrix[0].xyz);
        gl_Position=projectionMatrix*m; }`,
    fragmentShader: /* glsl */ `
      precision highp float; varying vec3 vP, vN, vV; varying vec2 vPlano;
      uniform vec2 uLuz; uniform float uTras, uFuerza, uT; ${RUIDO}
      void main(){
        float manchas=ruido(vP*7.)*.6+ruido(vP*19.)*.4;
        float poros=ruido(vP*95.);
        float grano=ruido(vP*190.);
        vec3 n=normalize(vN + (vec3(ruido(vP*95.+3.1),ruido(vP*95.+7.7),poros)-.5)*.13 + (vec3(ruido(vP*42.+1.3),ruido(vP*42.+5.9),0.)-.5)*.07);
        float borde=max(dot(normalize(vN),vV),0.);
        // --- De día: cáscara café, luz cálida desde arriba a la izquierda ---
        vec3 cascara=mix(vec3(.60,.235,.095),vec3(.83,.43,.22),manchas)*(.93+.12*grano);
        vec3 L=normalize(vec3(-.55,.8,.75));
        float dif=max(dot(n,L),0.); float env=.5+.5*dot(n,normalize(vec3(-.3,1.,.2)));
        vec3 dia=cascara*(dif*1.0+env*vec3(.33,.30,.28)+max(dot(n,normalize(vec3(.6,-.8,.3))),0.)*vec3(.24,.16,.08));
        dia+=vec3(1.,.9,.78)*pow(max(dot(n,normalize(L+vV)),0.),26.)*.17;
        dia*=mix(.55,1.,smoothstep(0.,.5,borde));
        // --- A trasluz: la lámpara está detrás y la luz atraviesa la cáscara ---
        float d=length(vPlano-uLuz);
        float foco=exp(-d*d*9.);
        float paso=pow(borde,.75)*(.30+1.02*foco)*uFuerza;
        paso*=.78+.44*manchas; paso*=.93+.14*poros;
        // La yema flota y hace sombra; en la base se ve la cámara de aire.
        vec2 cy=vec2(.012*sin(uT*.7),-.055+.012*cos(uT*.9))-uLuz*.12;
        float yema=smoothstep(.235,.10,length((vPlano-cy)*vec2(1.,1.12)));
        paso*=1.-.46*yema;
        paso+=smoothstep(-.345,-.40,vPlano.y+.012*sin(vPlano.x*14.))*.16*borde*uFuerza;
        vec3 brasa=mix(vec3(.16,.018,.004),vec3(.93,.20,.022),smoothstep(0.,.55,paso));
        brasa=mix(brasa,vec3(1.,.55,.10),smoothstep(.42,.95,paso));
        brasa=mix(brasa,vec3(1.,.86,.50),smoothstep(.9,1.5,paso));
        vec3 noche=brasa*min(paso*1.25,1.15)+cascara*vec3(.030,.045,.036)*(.4+env)+vec3(.9,.42,.12)*pow(1.-borde,3.)*.16*uFuerza;
        gl_FragColor=vec4(mix(dia,noche,uTras),1.);
        #include <colorspace_fragment>
      }`,
  });
  const huevo = new Mesh(new LatheGeometry(puntos, 72), matHuevo);
  huevo.rotation.order = 'ZXY';
  escena.add(huevo);

  // Halo de la lámpara (suma luz sobre la página) y sombra de contacto (la oscurece).
  const plano = new PlaneGeometry(1, 1);
  const radial = (color: string, opaco: string, suma: boolean) => new ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: false, ...(suma ? { blending: AdditiveBlending } : {}), premultipliedAlpha: true,
    uniforms: { uF: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv*2.-1.; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec2 vUv; uniform float uF; void main(){ float a=max(0.,1.-length(vUv)); a=a*a*uF; gl_FragColor=vec4(${color}*a,${opaco}); }`,
  });
  const halo = new Mesh(plano, radial('vec3(.95,.42,.10)', '0.', true));
  const sombra = new Mesh(plano, radial('vec3(0.)', 'a', false));
  halo.renderOrder = -2; sombra.renderOrder = -1;
  escena.add(halo, sombra);

  // ---------- Polvo dorado ----------
  const N = innerWidth < 800 ? 140 : 320;
  const pos = new Float32Array(N * 3), sem = new Float32Array(N);
  for (let i = 0; i < N; i++) { pos.set([Math.random(), Math.random(), Math.random()], i * 3); sem[i] = Math.random(); }
  const gPolvo = new BufferGeometry();
  gPolvo.setAttribute('position', new BufferAttribute(pos, 3));
  gPolvo.setAttribute('semilla', new BufferAttribute(sem, 1));
  const matPolvo = new ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: false, premultipliedAlpha: true,
    uniforms: { uT: { value: 0 }, uTam: { value: new Vector2() }, uLampara: { value: new Vector2() }, uDesp: { value: 0 }, uPx: { value: 1 }, uTras: { value: 1 }, uColor: { value: new Color() } },
    vertexShader: /* glsl */ `
      attribute float semilla; uniform float uT, uDesp, uPx; uniform vec2 uTam, uLampara; varying float vA;
      void main(){ vec3 p=position; float hondo=.35+p.z;
        p.y=fract(p.y+uT*(.006+.012*semilla)-uDesp*hondo*.35); p.x=fract(p.x+sin(uT*.12+semilla*40.)*.03+uT*.004);
        vec2 q=(p.xy-.5)*uTam*1.1; float cerca=exp(-pow(length(q-uLampara)/(uTam.y*.38),2.));
        vA=(.14+.86*cerca)*(.45+.55*sin(uT*(.6+semilla)+semilla*30.))*smoothstep(0.,.08,p.y)*smoothstep(1.,.92,p.y);
        gl_PointSize=(1.2+3.2*p.z*p.z)*uPx; gl_Position=projectionMatrix*modelViewMatrix*vec4(q,0.,1.); }`,
    fragmentShader: `varying float vA; uniform float uTras; uniform vec3 uColor; void main(){ float d=length(gl_PointCoord-.5)*2.; float a=smoothstep(1.,.2,d)*max(vA,0.)*mix(.35,.9,uTras); gl_FragColor=vec4(uColor*a,a*mix(1.,.25,uTras)); }`,
  });
  const polvo = new Points(gPolvo, matPolvo);
  polvo.frustumCulled = false; polvo.renderOrder = 3;
  escena.add(polvo);

  // ---------- Visor: pasa de una foto a otra abriendo un huevo de luz ----------
  const vacia = new Texture();
  const matVisor = new ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: false, side: DoubleSide,
    uniforms: { uA: { value: vacia }, uB: { value: vacia }, uRa: { value: 1 }, uRb: { value: 1 }, uR: { value: 0.64 }, uP: { value: 0 }, uT: { value: 0 }, uVer: { value: 0 }, uRaton: { value: new Vector2() }, uVel: { value: 0 } },
    vertexShader: /* glsl */ `varying vec2 vUv; uniform float uVel, uT;
      void main(){ vUv=uv; vec3 p=position; p.x+=sin(uv.y*3.1416)*uVel*.05; gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.); }`,
    fragmentShader: /* glsl */ `precision highp float; varying vec2 vUv; uniform sampler2D uA, uB; uniform float uRa, uRb, uR, uP, uT, uVer; uniform vec2 uRaton; ${RUIDO}
      vec2 cubrir(vec2 u, float foto, float z){ vec2 e=foto>uR?vec2(uR/foto,1.):vec2(1.,foto/uR); return (u-.5)*e*z+.5; }
      float alturaArco(float x){ // el mismo arco del logo: curva hacia fuera y punta
        float s=abs(x-.5)*2.; float t=1.-s; return 1.-(.27*pow(s,.62)*(1.-.52*pow(t,.9)*s*1.6)); }
      void main(){
        float a=1.-smoothstep(-.002,.002,vUv.y-alturaArco(vUv.x));
        vec2 c=vUv-vec2(.5,.42); c.x*=uR; float angosto=1.-.28*c.y/max(uP,.05)*.6;
        float n=ruido(vec3(vUv*vec2(uR,1.)*9.,uT*.25))*.6+ruido(vec3(vUv*26.,uT*.2))*.4;
        float dist=length(vec2(c.x/max(angosto,.4)*1.25,c.y))+ (n-.5)*.10*sin(uP*3.1416);
        float radio=uP*1.12; float dentro=1.-smoothstep(radio-.015,radio+.015,dist); if(uP<=0.)dentro=0.;
        float aro=exp(-pow((dist-radio)/.05,2.))*sin(clamp(uP,0.,1.)*3.1416);
        vec2 empuje=normalize(c+1e-4)*aro*.05;
        vec2 fondo=uRaton*.012; // profundidad: la foto se mueve un poco con el cursor
        vec3 A=texture2D(uA,cubrir(vUv,uRa,.94-uP*.10)+fondo-empuje).rgb;
        vec3 B=texture2D(uB,cubrir(vUv,uRb,1.02-uP*.08-.04)+fondo+empuje).rgb;
        vec3 col=mix(A*(1.-.5*uP),B,dentro)+vec3(1.,.56,.15)*aro*1.1;
        gl_FragColor=vec4(col,a*uVer);
        #include <colorspace_fragment>
      }`,
  });
  const visor = new Mesh(plano, matVisor);
  visor.visible = false; visor.renderOrder = 1;
  escena.add(visor);
  // Una copia suelta de la imagen: dentro de la página, su ancho es el de la pantalla y no el del archivo.
  const texturas = new Map<string, { t: Texture; razon: number } | null>();
  function textura(img: HTMLImageElement) {
    const src = img.currentSrc;
    if (!src) return null;
    const previa = texturas.get(src);
    if (previa !== undefined) return previa;
    texturas.set(src, null);
    const copia = new Image();
    copia.src = src;
    copia.decode().then(() => {
      const t = new Texture(copia);
      t.colorSpace = SRGBColorSpace; t.minFilter = LinearFilter; t.generateMipmaps = false;
      t.needsUpdate = true;
      r.initTexture(t);
      texturas.set(src, { t, razon: copia.naturalWidth / copia.naturalHeight });
    }).catch(() => {});
    return null;
  }

  const aMundo = (px: number, py: number) => [((px - W / 2) / H) * altoMundo, ((H / 2 - py) / H) * altoMundo] as const;

  function medir() {
    // clientWidth: la medida visible real, también en teléfonos con barra que se esconde.
    W = lienzo.clientWidth || innerWidth; H = lienzo.clientHeight || innerHeight;
    r.setPixelRatio(densidad);
    r.setSize(W, H, false);
    camara.aspect = W / H;
    camara.updateProjectionMatrix();
    matPolvo.uniforms.uTam!.value.set((W / H) * altoMundo, altoMundo);
    matPolvo.uniforms.uPx!.value = densidad * 1.4;
  }
  medir();

  // Si el equipo no llega, baja la nitidez del lienzo antes que la fluidez.
  let lentos = 0, cuadros = 0;
  function vigilar(ms: number) {
    if (ms > 200) return; // pestaña dormida
    cuadros++;
    if (ms > 24) lentos++;
    if (cuadros < 90) return;
    if (lentos > 40 && densidad > 0.75) { densidad = Math.max(0.75, densidad - 0.25); medir(); }
    cuadros = lentos = 0;
  }

  return {
    medir,
    get densidad() { return densidad; },
    /** Foto A → foto B; `rect` es el sitio del visor en la ventana. */
    ponerVisor(rect: DOMRect | null, a?: HTMLImageElement, b?: HTMLImageElement, p = 0, vel = 0, ver = 1) {
      const A = rect && a ? textura(a) : null;
      const B = (b && textura(b)) || A;
      visor.visible = !!A;
      if (!rect || !A || !B) return false;
      const u = matVisor.uniforms;
      u.uA!.value = A.t; u.uB!.value = B.t;
      u.uRa!.value = A.razon; u.uRb!.value = B.razon;
      u.uR!.value = rect.width / rect.height; u.uP!.value = p; u.uVer!.value = ver; u.uVel!.value = limitar(vel, -1, 1);
      const [x, y] = aMundo(rect.left + rect.width / 2, rect.top + rect.height / 2);
      visor.position.set(x, y, 0);
      visor.scale.set((rect.width / H) * altoMundo, (rect.height / H) * altoMundo, 1);
      return true;
    },
    dibujar(t: number, ms: number, e: Estado, lampara: { x: number; y: number }, fuerza: number, desplazado: number, raton: { x: number; y: number }) {
      vigilar(ms);
      const k = (e.alto / H) * altoMundo;
      const [x, y] = aMundo(e.x, e.y);
      const visible = e.alto > 4 && e.x > -e.alto && e.x < W + e.alto && e.y > -e.alto && e.y < H + e.alto;
      huevo.visible = visible;
      huevo.position.set(x, y, 0); huevo.scale.setScalar(k);
      huevo.rotation.set(e.giroX, e.giroY, e.giroZ);
      const u = matHuevo.uniforms;
      u.uLuz!.value.set(limitar((lampara.x - e.x) / e.alto, -0.42, 0.42), limitar((e.y - lampara.y) / e.alto, -0.5, 0.5));
      u.uTras!.value = e.trasluz; u.uFuerza!.value = fuerza; u.uT!.value = t;
      const [lx, ly] = aMundo(lampara.x, lampara.y);
      halo.visible = visible && e.trasluz * fuerza > 0.01;
      halo.position.set(x + (lx - x) * 0.35, y + (ly - y) * 0.35, -1); halo.scale.setScalar(k * 2.5);
      (halo.material as ShaderMaterial).uniforms.uF!.value = 0.55 * e.trasluz * fuerza;
      sombra.visible = visible && e.sombra > 0.01;
      sombra.position.set(x, y - k * e.sombra * 0.5, -0.5); sombra.scale.set(k * 1.05, k * 0.17, 1);
      (sombra.material as ShaderMaterial).uniforms.uF!.value = 0.75 * (1 - e.trasluz);
      const p = matPolvo.uniforms;
      p.uT!.value = t; p.uDesp!.value = desplazado; p.uLampara!.value.set(lx, ly); p.uTras!.value = e.trasluz;
      (p.uColor!.value as Color).setRGB(1, 0.66 - 0.25 * (1 - e.trasluz), 0.26);
      matVisor.uniforms.uT!.value = t; matVisor.uniforms.uRaton!.value.set(raton.x, raton.y);
      r.render(escena, camara);
    },
  };
}
export type Escena = ReturnType<typeof crearEscena>;
