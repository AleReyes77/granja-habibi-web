// web/src/inicio.ts
// Portada y secciones: desplazamiento, transiciones, menú y animaciones.
import './sitio.css';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import 'lenis/dist/lenis.css';
import { $, $$, BASE, el, pedir } from './api.ts';
import type { Escena, Estado } from './escena.ts';
import { limitar, mezclar, recorte, suave } from './huevo.ts';
import { crearPedido } from './pedido.ts';
import { crearSonido } from './sonido.ts';

gsap.registerPlugin(ScrollTrigger);
const raiz = document.documentElement;
const quieto = matchMedia('(prefers-reduced-motion: reduce)').matches;
const raton = matchMedia('(hover: hover) and (pointer: fine)').matches;
const movil = () => innerWidth <= 800;
raiz.classList.add('con-js');

// ---------- Desplazamiento fluido ----------
const lenis = quieto ? null : new Lenis({ lerp: 0.11, anchors: false });
lenis?.on('scroll', ScrollTrigger.update);
gsap.ticker.lagSmoothing(0);
function irA(destino: Element) {
  const espera = destino.matches('.campo, fieldset, .cierre') ? -110 : 0;
  if (lenis) lenis.scrollTo(destino as HTMLElement, { duration: 1.6, offset: espera });
  else scrollTo(0, destino.getBoundingClientRect().top + scrollY + espera);
}

// ---------- Menú ----------
const menu = $('#menu'), abrir = $('.abrir-menu');
function ponerMenu(si: boolean) {
  menu.classList.toggle('abierto', si); raiz.classList.toggle('menu-abierto', si);
  abrir.setAttribute('aria-expanded', String(si)); abrir.setAttribute('aria-label', si ? 'Cerrar menú' : 'Abrir menú');
  if (si) lenis?.stop(); else lenis?.start();
}
abrir.addEventListener('click', () => ponerMenu(!menu.classList.contains('abierto')));
addEventListener('keydown', (e) => { if (e.key === 'Escape' && menu.classList.contains('abierto')) { ponerMenu(false); abrir.focus(); } });
document.addEventListener('click', (e) => {
  const a = (e.target as Element).closest<HTMLAnchorElement>('a[href^="#"]');
  const destino = a && document.getElementById(a.hash.slice(1));
  if (!destino) return;
  e.preventDefault();
  ponerMenu(false);
  irA(destino);
  history.replaceState(null, '', a.hash);
  // El teclado sigue desde la sección a la que se llegó.
  destino.tabIndex = -1;
  destino.focus({ preventScroll: true });
});
$('#anio').textContent = String(new Date().getFullYear());
crearSonido($<HTMLButtonElement>('.sonido'));
for (const b of $$('[data-abre]')) b.addEventListener('click', () => { $<HTMLDialogElement>('#' + b.dataset.abre).showModal(); lenis?.stop(); });
for (const d of $$<HTMLDialogElement>('dialog')) {
  d.addEventListener('close', () => lenis?.start());
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
}

// ---------- Textos en palabras ----------
/** Envuelve cada palabra y conserva las negritas; los lectores de pantalla leen el texto completo. */
function palabras(e: HTMLElement, clase: string) {
  const out: HTMLElement[] = [];
  const recorrer = (n: Node) => {
    for (const h of [...n.childNodes]) {
      if (h.nodeType !== Node.TEXT_NODE) { recorrer(h); continue; }
      const f = document.createDocumentFragment();
      for (const parte of h.textContent!.split(/(\s+)/)) {
        if (!parte.trim()) { f.append(parte); continue; }
        const dentro = el('span', {}, parte);
        out.push(dentro);
        f.append(clase ? el('span', { className: clase }, dentro) : dentro);
      }
      h.parentNode!.replaceChild(f, h);
    }
  };
  recorrer(e);
  return out;
}

// ---------- Cajillas: vitrina ----------
{
  const tabs = $$<HTMLButtonElement>('.nidos button');
  const paneles = $$('.vitrina article');
  let actual = 0;
  const elegir = (i: number, foco = false) => {
    i = (i + tabs.length) % tabs.length;
    if (foco) tabs[i]!.focus();
    if (i === actual) return;
    const sale = paneles[actual]!, entra = paneles[i]!;
    tabs.forEach((t, j) => { t.setAttribute('aria-selected', String(i === j)); t.tabIndex = i === j ? 0 : -1; });
    gsap.killTweensOf([...paneles, ...$$('.vitrina figure, .vitrina img, .ficha > *')]);
    paneles.forEach((p) => { p.hidden = p !== entra && p !== sale; });
    actual = i;
    if (quieto) { sale.hidden = true; return; }
    const fig = $('figure', entra), [w, h] = [sale.offsetWidth, $('figure', sale).offsetHeight];
    gsap.set(entra, { zIndex: 2 }); gsap.set(sale, { zIndex: 1 });
    const p = { v: 0 };
    gsap.to(p, { v: 1, duration: 1.1, ease: 'power3.inOut', overwrite: true, onUpdate: () => { fig.style.clipPath = recorte(w / 2, h / 2, p.v * Math.hypot(w, h) * 1.7); }, onComplete: () => { fig.style.clipPath = ''; if (paneles[actual] === entra) sale.hidden = true; } });
    gsap.fromTo($('img', entra), { scale: 1.35 }, { scale: 1, duration: 1.4, ease: 'power3.out' });
    gsap.to($$('.ficha > *', sale), { autoAlpha: 0, y: -14, duration: 0.3 });
    gsap.fromTo($$('.ficha > *', entra), { autoAlpha: 0, y: 26 }, { autoAlpha: 1, y: 0, duration: 0.7, delay: 0.35, stagger: 0.07, ease: 'power3.out' });
  };
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => elegir(i));
    t.addEventListener('keydown', (e) => {
      const paso = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
      if (paso) { e.preventDefault(); elegir(i + paso, true); }
    });
  });
}

// ---------- Opiniones ----------
{
  const voces = $$('.voces blockquote');
  let i = -1, turno = 0;
  const mostrar = (n: number) => {
    const antes = voces[i];
    i = (n + voces.length) % voces.length;
    const v = voces[i]!;
    if (antes) gsap.to(antes, { autoAlpha: 0, duration: quieto ? 0 : 0.5 });
    gsap.set(v, { autoAlpha: 1, delay: antes && !quieto ? 0.45 : 0 });
    if (!quieto) {
      gsap.fromTo($$('p span', v), { opacity: 0, yPercent: 40 }, { opacity: 1, yPercent: 0, duration: 0.8, stagger: 0.025, delay: antes ? 0.45 : 0, ease: 'power3.out', overwrite: true });
      gsap.fromTo($('footer', v), { opacity: 0 }, { opacity: 1, delay: 1, overwrite: true });
    }
  };
  for (const v of voces) palabras($('p', v), '').forEach((s) => { s.style.display = 'inline-block'; });
  mostrar(0);
  const seguir = () => { clearInterval(turno); if (!quieto) turno = window.setInterval(() => mostrar(i + 1), 8000); };
  const caja = $('#voces');
  // Se detiene al leer con el cursor encima o con el teclado dentro.
  for (const ev of ['pointerenter', 'focusin']) caja.addEventListener(ev, () => clearInterval(turno));
  for (const ev of ['pointerleave', 'focusout']) caja.addEventListener(ev, seguir);
  for (const b of $$('[data-voz]')) b.addEventListener('click', () => mostrar(i + Number(b.dataset.voz)));
  seguir();
}

// ---------- Película ----------
const video = $<HTMLVideoElement>('#pelicula video');
const pausar = $<HTMLButtonElement>('.pausar');
let quiereVideo = !quieto;
const ponerVideo = (si: boolean) => { if (si) video.play().catch(() => {}); else video.pause(); };
pausar.textContent = quiereVideo ? 'Pausar' : 'Reproducir';
new IntersectionObserver(([e]) => {
  if (e!.isIntersecting && !video.src) { video.src = BASE + video.dataset.src!.slice(1); }
  ponerVideo(e!.isIntersecting && quiereVideo);
}, { rootMargin: '30%' }).observe($('#pelicula'));
pausar.addEventListener('click', () => { quiereVideo = !quiereVideo; pausar.textContent = quiereVideo ? 'Pausar' : 'Reproducir'; ponerVideo(quiereVideo); });

// ---------- Fotos y videos que sube la granja desde el panel ----------
async function sumarMedios() {
  const medios = await pedir<{ archivo: string; tipo: string; texto: string; ancho: number | null; alto: number | null }[]>('medios').catch(() => []);
  for (const m of medios) {
    const src = `${BASE}subidas/${m.archivo}`;
    const pieza = m.tipo === 'video'
      ? el('video', { src, muted: true, loop: true, autoplay: !quieto, controls: quieto, playsInline: true, ariaLabel: m.texto })
      : el('img', { src, alt: m.texto, loading: 'lazy', width: m.ancho ?? 1600, height: m.alto ?? 1000 });
    const fig = el('figure', { className: 'cuadro' }, el('div', {}, pieza), el('figcaption', {}, m.texto));
    fig.style.setProperty('--r', String(m.ancho && m.alto ? m.ancho / m.alto : 1.6));
    $('.tira').append(fig);
  }
  if (medios.length) refrescar();
}

// ---------- Mapa ----------
new IntersectionObserver((es, obs) => {
  if (!es[0]!.isIntersecting) return;
  obs.disconnect();
  void import('./mapa.ts').then((m) => m.crearMapa($('#mapa')));
}, { rootMargin: '600px' }).observe($('#mapa'));

// ---------- Fondo: cada sección trae su luz, que crece con forma de huevo ----------
const TONOS: Record<string, string> = { noche: '#08150e', botella: '#123524', crema: '#f7ebca', paja: '#e2ae4f', brasa: '#4d150d' };
const claros = new Set(['crema', 'paja']);
const secciones = $$<HTMLElement>('[data-tono]');
const [capa, ambiente, entra] = $$('#fondo > div') as [HTMLElement, HTMLElement, HTMLElement];
let arriba: number[] = [];
let bandas: { e: HTMLElement; ini: number; alto: number }[] = [];
const sitio = (id: string) => { const i = secciones.findIndex((s) => s.id === id); return { ini: arriba[i]!, fin: arriba[i + 1] ?? document.body.scrollHeight }; };
/** Avance 0–1 dentro de una sección con contenido pegado. */
const avance = (id: string, y: number) => { const s = sitio(id); return limitar((y - s.ini) / Math.max(1, s.fin - s.ini - innerHeight)); };
let pintado = '';
// Con movimiento reducido estas secciones traen su propio fondo (sitio.css) y nada se cruza.
const solidas = new Set(quieto ? ['historia', 'cajillas', 'variedades', 'mayoreo', 'pedidos', 'voces', 'contacto', 'preguntas'] : []);
function pintarFondo(y: number) {
  const H = innerHeight, W = innerWidth;
  let i = 0, p = 1;
  for (let k = 1; k < secciones.length; k++) {
    if (solidas.has(secciones[k]!.id)) continue;
    const v = (y + H * 0.98 - arriba[k]!) / (H * 0.5);
    if (v > 0) { i = k; p = limitar(v); }
  }
  const tono = secciones[i]!.dataset.tono!, previo = secciones[Math.max(0, i - 1)]!.dataset.tono!;
  if (quieto) p = 1;
  const llave = p >= 1 || tono === previo ? tono : `${tono}${p.toFixed(4)}${previo}`;
  if (llave !== pintado) {
    pintado = llave;
    if (p >= 1 || tono === previo) { capa.style.background = TONOS[tono]!; entra.style.visibility = 'hidden'; }
    else {
      capa.style.background = TONOS[previo]!; entra.style.background = TONOS[tono]!; entra.style.visibility = 'visible';
      const e = suave(p);
      entra.style.clipPath = quieto ? 'none' : recorte(W / 2, mezclar(H * 1.05, H * 0.5, e), e * Math.hypot(W, H) * 1.75);
    }
    raiz.classList.toggle('claro', claros.has(p > 0.93 ? tono : previo));
  }
  // Lo que sale se apaga mientras crece la luz de lo que entra.
  if (!quieto) for (let k = Math.max(0, i - 2); k <= Math.min(i + 1, secciones.length - 1); k++) {
    const o = k === i - 1 ? 1 - suave(limitar((p - 0.4) / 0.5)) : k < i ? 0 : 1;
    const e = secciones[k]!.id === 'inicio' ? null : secciones[k]!;
    if (e) e.style.opacity = o === 1 ? '' : o.toFixed(3);
  }
  return secciones[i]!.id;
}

// ---------- Estado del huevo según el punto de la página ----------
interface Pose { y: number; x: number; v: number; h: number; tras: number; rx?: number; ry?: number; rz?: number; sombra?: number }
let poses: Pose[] = [];
function armarPoses() {
  const H = innerHeight, m = movil();
  const s = (id: string) => sitio(id);
  const inicio: Pose = { y: 0, x: 0.5, v: m ? 0.42 : 0.5, h: m ? 0.41 : 0.66, tras: 1 };
  // Fuera de la pantalla de verdad: ni el resplandor se asoma, tampoco en un teléfono angosto.
  const lejos = 0.62 * (H / innerWidth);
  const fuera = (y: number, x: number, tras = 0): Pose => ({ y, x: x > 0.5 ? 1 + lejos : -lejos, v: 0.5, h: 0.4, tras });
  const pie = document.body.scrollHeight - H;
  const despedida = arriba.at(-1)! ;
  poses = [
    inicio,
    { ...inicio, y: s('pelicula').ini, h: m ? 0.5 : 0.8, ry: 1.2 },
    { ...inicio, y: s('pelicula').ini + (s('pelicula').fin - s('pelicula').ini - H) * 0.55, h: m ? 0.5 : 0.8, ry: 1.6 },
    fuera(s('pelicula').fin - H, 1.4, 1),
    { y: s('historia').ini, x: m ? 0.86 : 0.9, v: 0.24, h: m ? 0.16 : 0.27, tras: 0.75, rz: -0.35, ry: 2 },
    { y: s('historia').ini + H * 0.9, x: 1 + lejos, v: 0.2, h: 0.3, tras: 0.5, rz: -1.2, ry: 3 },
    fuera(s('granja').ini, 1.5), fuera(s('tamanos').ini - H * 0.95, 1.5), fuera(s('tamanos').ini - H * 0.9, -0.5),
    { y: s('tamanos').ini, x: m ? 0.25 : 0.3, v: 0.56, h: 0, tras: 0, sombra: 0.99 },
    { y: s('tamanos').fin - H, x: m ? 0.25 : 0.3, v: 0.56, h: 0, tras: 0, sombra: 0.99, ry: 5 },
    { ...fuera(s('tamanos').fin - H * 0.15, -0.5), rz: 2.5 },
    fuera(s('proceso').ini - H * 0.6, -0.5),
    { y: s('proceso').ini, x: -0.1, v: 0, h: 0, tras: 0 }, { y: s('proceso').fin - H, x: 1.1, v: 0, h: 0, tras: 0 },
    fuera(s('proceso').fin, 1.5), fuera(despedida - H * 0.9, 1.4, 1),
    { y: despedida, x: 0.5, v: m ? 0.44 : 0.5, h: m ? 0.42 : 0.62, tras: 1, rz: -6.283, ry: 4 },
    ...(pie > despedida + H * 0.5 ? [{ y: despedida + H, x: 0.5, v: -0.45, h: 0.5, tras: 1, rz: -6.283, ry: 5 } as Pose] : []),
  ];
}
const TALLAS = [1, 0.9, 0.81, 0.72];
const estado: Estado = { x: 0, y: 0, alto: 0, giroX: 0, giroY: 0, giroZ: 0, trasluz: 1, sombra: 0 };
function moverHuevo(y: number, t: number) {
  const H = innerHeight, W = innerWidth, m = movil();
  let k = 0;
  while (k < poses.length - 2 && poses[k + 1]!.y <= y) k++;
  const a = poses[k]!, b = poses[k + 1]!;
  const p = suave(limitar((y - a.y) / Math.max(1, b.y - a.y)));
  const de = (c: 'x' | 'v' | 'h' | 'tras' | 'rx' | 'ry' | 'rz' | 'sombra') => mezclar(a[c] ?? 0, b[c] ?? 0, p);
  const vivo = quieto ? 0 : 1;
  estado.x = de('x') * W; estado.y = de('v') * H + Math.sin(t * 0.8) * H * 0.008 * vivo;
  estado.alto = de('h') * H; estado.trasluz = de('tras'); estado.sombra = 0;
  estado.giroX = de('rx') + Math.sin(t * 0.5) * 0.05 * vivo; estado.giroY = de('ry') + t * 0.12 * vivo; estado.giroZ = de('rz') + Math.sin(t * 0.4) * 0.05 * vivo;

  const tam = sitio('tamanos'), pro = sitio('proceso');
  if (y > tam.ini - H * 0.9 && y < tam.fin) {
    // El huevo cambia de talla; siempre apoyado en el mismo suelo.
    const g = avance('tamanos', y) * 3.999;
    const i = Math.min(3, Math.floor(g)), f = suave(limitar((g - i - 0.72) / 0.28));
    const base = m ? 0.3 : 0.57;
    estado.alto = H * base * mezclar(TALLAS[i]!, TALLAS[Math.min(3, i + 1)]!, f);
    const llega = quieto ? 1 : suave(limitar((y - tam.ini + H * 0.9) / (H * 0.9))), sale = quieto ? 0 : suave(limitar((y - tam.fin + H) / (H * 0.8)));
    const cx = m ? 0.24 : 0.41;
    estado.x = W * (cx - (1 - llega) * 0.8 - sale * 0.9);
    estado.y = H * (m ? 0.68 : 0.84) - estado.alto / 2;
    estado.sombra = 1; estado.trasluz = 0;
    estado.giroZ = (1 - llega) * 5 + sale * 6 + Math.sin(t * 0.7) * 0.03 * vivo; estado.giroX = 0;
  } else if (y > pro.ini - H * 0.6 && y < pro.fin) {
    // El huevo rueda por el riel: gira lo mismo que avanza.
    const q = avance('proceso', y);
    const alto = m ? H * 0.17 : H * 0.23, riel = H * (m ? 0.6 : 0.68);
    const x = mezclar(-0.12, 1.12, q) * W;
    const giro = -x / (alto * 0.44);
    estado.alto = alto; estado.x = x; estado.giroZ = giro; estado.giroX = 0; estado.giroY = 0; estado.trasluz = 0;
    // Acostado es más bajo que de pie: el centro sube y baja al rodar, sin despegarse del suelo.
    const c = Math.abs(Math.cos(giro)), n = Math.abs(Math.sin(giro));
    const medio = Math.hypot(0.5 * c, 0.385 * n) * alto;
    estado.y = riel - medio; estado.sombra = (2 * medio) / alto;
  }
  return estado;
}

// ---------- Animaciones por desplazamiento ----------
const visor = $('.visor'), fotos = $$<HTMLImageElement>('.visor img'), escenas = $$('.escenas li');
const tallas = $$('.tallas li'), pasos = $$('.pasos li');
const titulo = $('#titulo'), partes = $$('#titulo span');
const portada = $('.portada'), rotulo = $$('.rotulo span'), tira = $('.tira');
const granja = $('#granja');
let largoTira = 0;
let paso = -1;
const marcar = (lista: Element[], i: number) => lista.forEach((x, j) => x.classList.toggle('ve', j === i));

tallas.forEach((li, i) => $('button', li).addEventListener('click', () => {
  const s = sitio('tamanos');
  const y = s.ini + ((i + 0.35) / 4) * (s.fin - s.ini - innerHeight);
  if (lenis) lenis.scrollTo(y, { duration: 1.1 }); else scrollTo(0, y);
}));

let escena: Escena | null = null;
function porSeccion(y: number, vel: number) {
  const H = innerHeight, W = innerWidth;
  // Portada: las dos palabras se abren para dejar pasar la película.
  const pel = sitio('pelicula');
  const ab = limitar(y / (pel.ini + H * 0.5));
  const verTitulo = y < pel.ini + H * 0.9;
  titulo.style.visibility = verTitulo ? 'visible' : 'hidden';
  if (verTitulo && entrada >= 1) {
    const lado = movil() ? 0.5 : 0.62;
    partes[0]!.style.transform = `translate3d(${-suave(ab) * W * lado}px,0,0)`;
    partes[1]!.style.transform = `translate3d(${suave(ab) * W * lado}px,0,0)`;
    portada.style.opacity = String(1 - limitar(y / (H * 0.3)));
    portada.style.visibility = y > H * 0.3 ? 'hidden' : 'visible';
  }
  // Película: nace dentro del huevo y llena la pantalla.
  const p = avance('pelicula', y);
  if (y < pel.fin && y > pel.ini - H) {
    const e = quieto ? 1 : suave(limitar(p / 0.5));
    const cy = mezclar(H * (movil() ? 0.42 : 0.5), H / 2, e);
    video.style.clipPath = e >= 1 ? 'none' : recorte(W / 2, cy, e * e * Math.hypot(W, H) * 1.7);
    video.style.transform = `scale(${1.25 - 0.25 * e})`;
    const r = limitar((p - 0.45) / 0.22), fuera = limitar((p - 0.86) / 0.14);
    rotulo.forEach((s, i) => { s.style.opacity = String(suave(r) * (1 - fuera)); s.style.transform = `translate3d(${(i ? 1 : -1) * ((1 - suave(r)) * 14 + fuera * 10)}vw,0,0)`; });
    pausar.style.visibility = p > 0.3 ? 'visible' : 'hidden';
  }
  // La granja por dentro.
  const gr = sitio('granja');
  const cerca = y > gr.ini - H && y < gr.fin;
  if (cerca) {
    const g = avance('granja', y) * 3.999, i = Math.min(3, Math.floor(g)), f = suave(limitar((g - i - 0.58) / 0.42));
    const hay = escena?.ponerVisor(visor.getBoundingClientRect(), fotos[i], fotos[Math.min(3, i + 1)], i === 3 ? 0 : f, vel / 60, Number(granja.style.opacity || 1));
    if (!hay) marcar(fotos, f > 0.5 ? i + 1 : i);
    escenas.forEach((li, j) => {
      const d = g - j; // 0–1 mientras es su turno
      const o = Math.min(limitar(j === 0 ? 1 : (d + 0.12) / 0.2), j === 3 ? 1 : 1 - limitar((d - 0.62) / 0.2));
      li.style.opacity = String(o); li.style.visibility = o > 0.01 ? 'visible' : 'hidden';
      li.style.transform = quieto ? '' : `translate3d(0,${(j === 0 && d < 0.2 ? 0 : 1 - limitar((d + 0.12) / 0.2)) * 60 - limitar((d - 0.62) / 0.2) * 60}px,0)`;
    });
    $('.avance i').style.transform = `scaleX(${avance('granja', y)})`;
    const cual = f > 0.5 ? Math.min(3, i + 1) : i;
    if (cual !== paso && fotos[cual]!.complete) { paso = cual; ambiente.style.backgroundImage = `url("${fotos[cual]!.currentSrc}")`; }
    ambiente.style.opacity = String(Math.min(limitar((y - gr.ini + H * 0.35) / (H * 0.35)), limitar((gr.fin - H * 0.95 - y) / (H * 0.3) + 0)));
  } else { if (ambiente.style.opacity !== '0') ambiente.style.opacity = '0'; escena?.ponerVisor(null); }

  if (y > sitio('tamanos').ini - H && y < sitio('tamanos').fin) marcar(tallas, Math.min(3, Math.floor(avance('tamanos', y) * 3.999 + 0.14)));
  const pr = sitio('proceso');
  if (y > pr.ini - H && y < pr.fin) {
    const q = avance('proceso', y);
    pasos.forEach((li, i) => li.classList.toggle('ve', quieto || q > 0.13 + i * 0.205));
    $('.riel i').style.transform = `scaleX(${limitar(mezclar(-0.12, 1.12, q))})`;
  }
  const ga = sitio('galeria');
  if (y > ga.ini - H && y < ga.fin) {
    const q = avance('galeria', y);
    tira.style.transform = `translate3d(${-q * largoTira}px,0,0) skewX(${quieto ? 0 : limitar(vel * 0.06, -4, 4)}deg)`;
    if (!quieto) for (const img of $$('.cuadro img, .cuadro video', tira)) {
      const r = img.parentElement!.getBoundingClientRect();
      img.style.transform = `scale(1.22) translate3d(${limitar((r.left + r.width / 2 - W / 2) / W, -1, 1) * -8}%,0,0)`;
    }
  }
  if (!quieto) for (const b of bandas) {
    const d = (b.ini + b.alto / 2 - y - H / 2) / H;
    if (Math.abs(d) < 1.6) b.e.style.transform = `translate3d(0,${(d * Number(b.e.dataset.deriva) * (W <= 800 ? 0.3 : 1)).toFixed(2)}vh,0)`;
  }
}

if (!quieto) {
  for (const h of $$('[data-titulo]')) {
    const ps = palabras(h, 'pal');
    gsap.from(ps, { yPercent: 115, rotate: 5, duration: 1.2, stagger: 0.09, ease: 'power4.out', scrollTrigger: { trigger: h, start: 'top 72%', toggleActions: 'play none none reverse' } });
    // Al irse, el título se desvanece y se separa del contenido.
    gsap.fromTo(h, { opacity: 1, y: 0 }, { opacity: 0, y: -70, ease: 'power1.in', scrollTrigger: { trigger: h, start: 'bottom 30%', end: 'bottom 0%', scrub: true } });
  }
  for (const e of $$('[data-aparece]')) gsap.from(e, { opacity: 0, y: 44, duration: 1.1, ease: 'power3.out', scrollTrigger: { trigger: e, start: 'top 88%', toggleActions: 'play none none reverse' } });
  for (const e of $$('.se-ilumina')) gsap.fromTo(palabras(e, ''), { opacity: 0.16 }, { opacity: 1, stagger: 0.1, ease: 'none', scrollTrigger: { trigger: e, start: 'top 80%', end: 'bottom 48%', scrub: true } });
  for (const a of $$('.arco:not(.logo) img')) gsap.fromTo(a, { scale: 1.4, yPercent: -5 }, { scale: 1.08, yPercent: 4, ease: 'none', scrollTrigger: { trigger: a.closest('.arco'), start: 'top bottom', end: 'bottom top', scrub: true } });
  gsap.from('.vitrina', { clipPath: 'inset(30% 18% 0% 18% round 30rem)', scale: 0.92, ease: 'power2.out', clearProps: 'clipPath', scrollTrigger: { trigger: '.vitrina', start: 'top 95%', end: 'top 35%', scrub: 0.6 } });
  gsap.from('.f-cajillas .fila', { opacity: 0, x: -50, stagger: 0.09, duration: 0.9, ease: 'power3.out', scrollTrigger: { trigger: '#pedido', start: 'top 78%' } });
  gsap.from('.faq details', { opacity: 0, y: 60, stagger: 0.09, duration: 1, ease: 'power3.out', scrollTrigger: { trigger: '.faq', start: 'top 85%', toggleActions: 'play none none reverse' } });
  gsap.from('#mapa', { clipPath: 'inset(45% 32% 0% 32% round 20rem)', ease: 'power2.out', scrollTrigger: { trigger: '#mapa', start: 'top 95%', end: 'top 35%', scrub: 0.6 } });

  // Cinta que nunca se detiene y acelera con el desplazamiento.
  const cinta = $('.cinta ul');
  const originales = [...cinta.children];
  for (let i = 0; i < 3; i++) for (const o of originales) { const c = o.cloneNode(true) as Element; c.setAttribute('aria-hidden', 'true'); cinta.append(c); }
  const giro = gsap.to(cinta, { xPercent: -25, duration: 16, ease: 'none', repeat: -1 });
  lenis!.on('scroll', ({ velocity }: { velocity: number }) => { giro.timeScale(1 + Math.min(Math.abs(velocity) * 0.09, 6)); });
}

// ---------- Cursor con forma de huevo y botones magnéticos ----------
const luz = { x: innerWidth * 0.5, y: innerHeight * 0.42 };
const dedo = { x: luz.x, y: luz.y, ultimo: -1e9 };
const inclina = { x: 0, y: 0 };
addEventListener('pointermove', (e) => { dedo.x = e.clientX; dedo.y = e.clientY; dedo.ultimo = performance.now(); }, { passive: true });
addEventListener('pointerdown', (e) => { dedo.x = e.clientX; dedo.y = e.clientY; dedo.ultimo = performance.now(); }, { passive: true });
if (raton && !quieto) {
  const c = $('#cursor');
  const mx = gsap.quickTo(c, 'x', { duration: 0.45, ease: 'power3' }), my = gsap.quickTo(c, 'y', { duration: 0.45, ease: 'power3' });
  addEventListener('pointermove', (e) => { c.style.opacity = '1'; mx(e.clientX); my(e.clientY); c.classList.toggle('toca', !!(e.target as Element).closest?.('a, button, summary, label, input')); }, { passive: true });
  raiz.addEventListener('pointerleave', () => { c.style.opacity = '0'; });
  for (const b of $$('[data-iman]')) {
    b.addEventListener('pointermove', (e) => { const r = b.getBoundingClientRect(); gsap.to(b, { x: (e.clientX - r.left - r.width / 2) * 0.3, y: (e.clientY - r.top - r.height / 2) * 0.4, duration: 0.5, ease: 'power3.out' }); });
    b.addEventListener('pointerleave', () => gsap.to(b, { x: 0, y: 0, duration: 0.9, ease: 'elastic.out(1, .4)' }));
  }
}

// ---------- Medidas ----------
function medir() {
  largoTira = Math.max(0, tira.scrollWidth - innerWidth);
  $('#galeria').style.height = `${largoTira + innerHeight}px`;
  arriba = secciones.map((s) => s.getBoundingClientRect().top + scrollY);
  bandas = $$('[data-deriva]').map((e) => { const t = e.style.transform; e.style.transform = ''; const r = e.getBoundingClientRect(); e.style.transform = t; return { e, ini: r.top + scrollY, alto: r.height }; });
  armarPoses();
  escena?.medir();
  pintado = '';
}
let anchoPrevio = 0;
function refrescar() { medir(); ScrollTrigger.refresh(); medir(); }
let turnoMedir = 0;
addEventListener('resize', () => {
  // En el teléfono, la barra del navegador cambia el alto al bajar: no hace falta rehacer todo.
  if (!raton && innerWidth === anchoPrevio) { escena?.medir(); return; }
  anchoPrevio = innerWidth;
  clearTimeout(turnoMedir); turnoMedir = window.setTimeout(refrescar, 150);
});
addEventListener('cambio-de-alto', refrescar);
new ResizeObserver(() => { clearTimeout(turnoMedir); turnoMedir = window.setTimeout(refrescar, 200); }).observe($('#contenido'));

// ---------- Bucle único ----------
let entrada = quieto ? 1 : 0; // la lámpara se enciende al llegar
let yPrevio = scrollY, vel = 0, seccionActual = '';
const enlaces = $$<HTMLAnchorElement>('.barra li a[href^="#"]');
const barra = $('.barra');
function cuadro(t: number, ms: number) {
  lenis?.raf(t * 1000);
  const y = scrollY, ahora = performance.now();
  const bruta = y - yPrevio;
  vel += (bruta - vel) * 0.2; yPrevio = y;
  if (y < innerHeight || bruta < -2) barra.classList.remove('lejos'); else if (bruta > 2) barra.classList.add('lejos');

  const id = pintarFondo(y);
  if (id !== seccionActual) { seccionActual = id; for (const a of enlaces) a.classList.toggle('aqui', a.hash === '#' + id); }
  porSeccion(y, vel);
  const e = moverHuevo(y, t);

  // La lámpara sigue al cursor; si nadie la mueve, recorre el huevo sola.
  const sola = ahora - dedo.ultimo > (raton ? 5000 : 1800);
  const dx = sola ? e.x + Math.sin(t * 0.55) * e.alto * 0.3 : dedo.x, dy = sola ? e.y + Math.cos(t * 0.42) * e.alto * 0.3 : dedo.y;
  const k = 1 - Math.exp(-ms / 160);
  luz.x += (dx - luz.x) * k; luz.y += (dy - luz.y) * k;
  inclina.x += ((dedo.x / innerWidth - 0.5) * 2 - inclina.x) * k * 0.6; inclina.y += ((dedo.y / innerHeight - 0.5) * 2 - inclina.y) * k * 0.6;
  if (titulo.style.visibility !== 'hidden') for (const s of partes) {
    // offsetLeft no cambia con la animación, así que no obliga a recalcular la página.
    s.style.setProperty('--lx', `${(luz.x - s.offsetLeft).toFixed(0)}px`); s.style.setProperty('--ly', `${(luz.y - s.offsetTop).toFixed(0)}px`);
  }
  if (escena && !quieto) { e.giroX += inclina.y * 0.12 * e.trasluz; e.giroZ += -inclina.x * 0.08 * e.trasluz; }
  escena?.dibujar(quieto ? 0 : t, ms, e, luz, 1.05 * (0.06 + 0.94 * encendido.v) * (quieto ? 1 : 0.96 + 0.04 * Math.sin(t * 2.3)), y / innerHeight * 0.3, inclina);
}
const encendido = { v: quieto ? 1 : 0 };

medir();
crearPedido(irA).catch(console.error);
void sumarMedios();

/** La lámpara se enciende y la luz descubre el nombre. */
function encender() {
  if (quieto) return;
  gsap.timeline({ onComplete: () => { entrada = 1; } })
    .to(encendido, { v: 0.45, duration: 0.12, ease: 'none' }).to(encendido, { v: 0.12, duration: 0.16 }).to(encendido, { v: 1, duration: 1.7, ease: 'power2.out' })
    .fromTo(partes[0]!, { x: innerWidth * 0.16, opacity: 0 }, { x: 0, opacity: 1, duration: 1.7, ease: 'power4.out' }, 0.25)
    .fromTo(partes[1]!, { x: -innerWidth * 0.16, opacity: 0 }, { x: 0, opacity: 1, duration: 1.7, ease: 'power4.out' }, 0.25)
    .fromTo('.portada > *', { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 1, stagger: 0.12, ease: 'power3.out' }, 1.1);
}
if (!quieto) gsap.set([...partes, ...$$('.portada > *')], { opacity: 0 });

import('./escena.ts').then((m) => {
  escena = m.crearEscena($<HTMLCanvasElement>('#escena'));
  raiz.classList.add('con-gl');
  $('#escena').addEventListener('webglcontextlost', () => { escena = null; raiz.classList.remove('con-gl'); });
  // Las fotos del visor se piden antes de llegar para que la transición no espere.
  new IntersectionObserver((es, o) => { if (es[0]!.isIntersecting) { o.disconnect(); fotos.forEach((f) => { f.loading = 'eager'; }); } }, { rootMargin: '1500px' }).observe($('#granja'));
}).catch((e) => console.warn('Sin 3D en este equipo:', e.message)).finally(() => {
  gsap.ticker.add((t, ms) => cuadro(t, ms));
  encender();
  document.fonts.ready.then(() => {
    refrescar();
    const destino = location.hash.length > 1 && document.getElementById(location.hash.slice(1));
    if (destino) scrollTo(0, destino.getBoundingClientRect().top + scrollY);
  });
});
