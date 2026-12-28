// scripts/pelicula.mjs
// Película de presentación hecha con las fotos reales de la granja (necesita ffmpeg).
// Uso: npm run pelicula
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';

const G = 'web/public/imagenes/granja/';
const [W, H] = [1600, 900];
const FPS = 25;
const SEG = 4.2;
const FUNDIDO = 0.9;
// Las fotos verticales van de tres en tres para no estirarlas; las anchas, a pantalla completa.
const TOMAS = [
  { fotos: [G + 'pollito-bajo-calor-870.webp'], ancla: 0.78, acerca: true },
  { fotos: [G + 'pollitos-en-crianza-860.webp', G + 'gallinas-en-galera-860.webp', G + 'entrega-de-cajillas-870.webp'] },
  { fotos: [G + 'gallinas-en-galera-860.webp'], ancla: 0.82, acerca: true },
  { fotos: ['fotos-originales/historia.jpg'], ancla: 0.5 },
  { fotos: ['fotos-originales/cajillas/cajilla-blancos-s.webp'], ancla: 0.6, acerca: true },
  { fotos: ['fotos-originales/huevos-portada.jpg'], ancla: 0.5 },
];

const temp = mkdtempSync(path.join(tmpdir(), 'habibi-'));
const E = 1.5; // margen para que el acercamiento sea suave
const [w, h] = [W * E, H * E];
const entradas = [];
const filtros = [];
for (const [i, t] of TOMAS.entries()) {
  const n = t.fotos.length;
  const ancho = Math.round((w - (n - 1) * 12) / n);
  const piezas = await Promise.all(t.fotos.map(async (f, j) => {
    const m = await sharp(f).metadata();
    const alto = Math.max(h, Math.round((m.height * ancho) / m.width));
    const base = await sharp(f).resize(ancho, alto, { fit: 'cover' }).toBuffer();
    return { input: await sharp(base).extract({ left: 0, top: Math.round((alto - h) * (t.ancla ?? 0.6)), width: ancho, height: h }).toBuffer(), left: j * (ancho + 12), top: 0 };
  }));
  const archivo = path.join(temp, `${i}.png`);
  await sharp({ create: { width: w, height: h, channels: 3, background: '#08150e' } }).composite(piezas).png().toFile(archivo);
  const cuadros = Math.round(SEG * FPS);
  const z = t.acerca ? `1+0.12*on/${cuadros}` : `1.12-0.12*on/${cuadros}`;
  entradas.push('-i', archivo);
  filtros.push(`[${i}]zoompan=z='${z}':x='(iw-iw/zoom)/2':y='(ih-ih/zoom)/2':d=${cuadros}:s=${W}x${H}:fps=${FPS},eq=contrast=1.06:saturation=1.05,format=yuv420p[v${i}]`);
}
let previo = 'v0';
for (let i = 1; i < TOMAS.length; i++) {
  filtros.push(`[${previo}][v${i}]xfade=transition=fade:duration=${FUNDIDO}:offset=${(i * (SEG - FUNDIDO)).toFixed(2)}[x${i}]`);
  previo = `x${i}`;
}
mkdirSync('web/public/video', { recursive: true });
const r = spawnSync('ffmpeg', ['-y', '-v', 'error', ...entradas, '-filter_complex', filtros.join(';'), '-map', `[${previo}]`, '-c:v', 'libx264', '-preset', 'medium', '-crf', '27', '-movflags', '+faststart', '-an', 'web/public/video/granja.mp4'], { stdio: 'inherit' });
rmSync(temp, { recursive: true, force: true });
if (r.status !== 0) throw new Error('ffmpeg no pudo crear la película');
console.log('Listo: web/public/video/granja.mp4');
