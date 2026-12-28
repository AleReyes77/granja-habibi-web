// tests/sitio.test.mjs
// Revisa la página compilada: contenido, enlaces, imágenes, SEO y peso. Antes: npm run build && npm run vista
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const DOMINIO = 'https://granjahabibi.com.ni';
const leer = (f) => readFileSync(f, 'utf8');
const html = leer('dist/index.html');
const todos = (re, t = html) => [...t.matchAll(re)].map((m) => m[1]);
const srcset = (s) => s.split(',').map((p) => p.trim().split(/\s+/)[0]);
const rutas = (t) => [...todos(/\s(?:src|href|poster|data-src)="([^"]+)"/g, t), ...todos(/\ssrcset="([^"]+)"/g, t).flatMap(srcset)].filter((r) => !/^(https?:|tel:|data:|#)/.test(r));

test('todos los archivos que piden las páginas existen', () => {
  for (const f of ['index', 'cuenta', 'pedido', 'panel', '404']) {
    for (const r of rutas(leer(`dist/${f}.html`))) assert.ok(existsSync(`dist/${r.replace(/^\//, '').replace(/#.*/, '') || 'index.html'}`), `${f}.html: falta ${r}`);
  }
});

test('la versión en archivos sueltos usa rutas relativas y no necesita servidor', () => {
  const v = leer('vista/index.html');
  for (const r of rutas(v)) {
    if (r === '/video/granja.mp4') continue; // el código le agrega la base
    assert.ok(!r.startsWith('/'), `ruta absoluta: ${r}`);
    assert.ok(existsSync(`vista/${r}`), `falta ${r}`);
  }
  assert.ok(!v.includes('cuenta.html'));
});

test('se conserva toda la información de la granja', () => {
  for (const t of ['Raíces que alimentan', 'criamos gallinas libres y felices en las laderas de San Ramón', 'agricultura regenerativa', 'Busca nuestro sello en cada cajilla', '100% naturales', 'Frescos del campo', 'Alimentación natural',
    'Nuestras cajillas de 30', 'Los huevos según su peso', 'Huevos con personalidad', 'Campesino', 'Orgánico', 'De corral', 'Del día', 'Nuestra granja por dentro', 'Pollitos con calor', 'Crianza cuidada', 'Gallinas saludables', 'Directo a ti',
    'Nuestro proceso artesanal', 'Maíz y forraje sin químicos', 'Huevos por mayor en Matagalpa', 'Arte en cáscara', 'Texturas', 'Cáscara café', 'Brillo natural', 'Cosecha diaria', 'María José', 'Carlos Rizo', 'Ana Lucia', 'Encuéntranos',
    'Carretera a Yucul, 1 km al sur', '+505 8703 5575', 'Tradición familiar desde 1975', 'Lunes a sábado: 6:00 a 17:00', 'Preguntas frecuentes']) assert.ok(html.includes(t), `falta: ${t}`);
  for (const f of ['logo-granja-habibi', 'historia', 'pollito-bajo-calor', 'pollitos-en-crianza', 'gallinas-en-galera', 'entrega-de-cajillas', 'cajilla-huevos-rojos-xl', 'cajilla-huevos-rojos-l', 'cajilla-huevos-rojos-m', 'cajilla-huevos-blancos-s',
    'huevo-rojo-entero', 'tres-huevos-rojos', 'huevos-rojos-fondo-negro', 'huevo-blanco-entre-rojos', 'huevos-segun-su-peso']) assert.ok(html.includes(`/${f}-`), `falta la foto ${f}`);
});

test('los enlaces internos llegan a una sección y no hay ids repetidos', () => {
  const ids = todos(/\sid="([^"]+)"/g);
  assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), []);
  for (const a of todos(/\shref="#([^"]+)"/g)) assert.ok(ids.includes(a), `falta id="${a}"`);
  for (const a of todos(/aria-(?:controls|labelledby)="([^"]+)"/g)) assert.ok(ids.includes(a), `falta id="${a}"`);
});

test('las fotos son WebP, tienen descripción, medidas y pesan poco', () => {
  const fotos = html.match(/<img\b[^>]*src="\/imagenes\/[^>]*>/g);
  assert.ok(fotos.length >= 18);
  for (const f of fotos) {
    assert.match(f, /\salt="[^"]{10,}"/, f);
    assert.match(f, /width="\d+" height="\d+" loading="lazy"/, f);
    for (const r of srcset(f.match(/srcset="([^"]+)"/)[1])) { assert.match(r, /\.webp$/); assert.ok(statSync(`dist${r}`).size < 250 * 1024, `${r} pesa demasiado`); }
  }
  assert.ok(statSync('dist/video/granja.mp4').size < 4 * 1024 * 1024);
});

test('el código que se descarga al entrar pesa menos de 260 KB comprimido', () => {
  const js = readdirSync('dist/recursos').filter((f) => /^(index|escena|api).*\.(js|css)$/.test(f));
  const total = js.reduce((s, f) => s + gzipSync(readFileSync(`dist/recursos/${f}`)).length, 0);
  assert.ok(total < 260 * 1024, `${Math.round(total / 1024)} KB`);
});

test('SEO: título, descripción, canonical, Open Graph y un solo h1', () => {
  assert.ok(html.match(/<title>([^<]+)</)[1].length <= 75);
  const d = html.match(/<meta name="description" content="([^"]+)"/)[1];
  assert.ok(d.length >= 120 && d.length <= 240);
  assert.match(html, new RegExp(`<link rel="canonical" href="${DOMINIO}/">`));
  assert.match(html, /property="og:image" content="https:\/\/[^"]+\.jpg"/);
  assert.equal(html.match(/<h1\b/g).length, 1);
  for (const p of ['cuenta', 'pedido', 'panel']) assert.match(leer(`dist/${p}.html`), /content="noindex"/);
});

test('los datos para Google coinciden con la página', () => {
  const datos = JSON.parse(todos(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)[0]);
  const g = datos['@graph'];
  assert.equal(g.find((n) => n['@type'] === 'LocalBusiness').telephone, '+505 8703 5575');
  assert.deepEqual(g.find((n) => n['@type'] === 'FAQPage').mainEntity.map((q) => q.name), todos(/<summary>([^<]+)</g));
  for (const u of `${JSON.stringify(datos)} ${leer('dist/sitemap.xml')}`.match(/https:\/\/granjahabibi\.com\.ni\/imagenes\/[^"<]+/g)) assert.ok(existsSync(u.replace(DOMINIO, 'dist')), u);
  assert.match(leer('dist/robots.txt'), new RegExp(`Sitemap: ${DOMINIO}/sitemap.xml`));
  for (const i of JSON.parse(leer('dist/manifest.webmanifest')).icons) assert.ok(existsSync(`dist/${i.src}`));
});

test('WhatsApp de la granja y del programador', () => {
  for (const e of todos(/href="(https:\/\/wa\.me\/[^"?]+)/g)) assert.ok(['https://wa.me/50587035575', 'https://wa.me/50576287760'].includes(e), e);
  assert.match(html, /class="btn-programador" href="https:\/\/wa\.me\/50576287760\?text=/);
});

test('la política de seguridad no choca con la página: sin JavaScript suelto', () => {
  for (const f of ['index', 'cuenta', 'pedido', 'panel', '404']) {
    const t = leer(`dist/${f}.html`);
    assert.ok(!/<script(?![^>]*(?:\ssrc=|ld\+json))/.test(t), f);
    assert.ok(!/\son(?:click|load|error)=/.test(t), f);
  }
});
