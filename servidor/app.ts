// servidor/app.ts
// Aplicación Fastify: API pública, cuentas, panel y archivos de la interfaz.
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import type { ServerResponse } from 'node:http';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import estaticos from '@fastify/static';
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import { abrirBase } from './base.ts';
import { crearCache } from './cache.ts';
import { config } from './config.ts';
import { enviarConfirmacion } from './correo.ts';
import { crearCuentas, DIAS_SESION, type Usuario } from './cuentas.ts';
import { Aviso, crearNegocio, type DatosPedido, type Linea } from './negocio.ts';
import { rutasPanel } from './panel.ts';

const GALLETA = 'habibi_sesion';
const texto = (max: number, min = 0) => ({ type: 'string', maxLength: max, minLength: min });
const LINEAS = {
  type: 'array', maxItems: 20,
  items: { type: 'object', required: ['producto', 'cantidad'], properties: { producto: texto(30, 1), cantidad: { type: 'integer', minimum: 1, maximum: 500 } } },
};

export async function crearApp(opciones: { datos?: string; redis?: string; clave?: string; registro?: boolean } = {}) {
  const datos = opciones.datos ?? config.datos;
  const db = abrirBase(datos, opciones.clave ?? config.claveDatos);
  const cache = crearCache(opciones.redis ?? config.redis);
  const negocio = crearNegocio(db);
  const cuentas = crearCuentas(db);
  const app = Fastify({ logger: opciones.registro ? { level: config.produccion ? 'info' : 'warn' } : false, trustProxy: config.detrasDeProxy, bodyLimit: 64 * 1024 });

  await app.register(cookie);
  await app.register(multipart, { limits: { fileSize: 80 * 1024 * 1024, files: 1, fields: 5 } });

  // ---------- Avisos en vivo (Server-Sent Events) ----------
  const oyentes = new Set<ServerResponse>();
  const latido = setInterval(() => { for (const o of oyentes) o.write(': sigo aquí\n\n'); }, 25_000);
  latido.unref();
  async function avisar() {
    await cache.borrar('catalogo');
    await cache.borrar('disponibilidad');
    for (const o of oyentes) o.write('event: cambio\ndata: 1\n\n');
  }
  app.addHook('preClose', async () => { clearInterval(latido); for (const o of oyentes) o.end(); });
  app.addHook('onClose', async () => { await cache.cerrar(); db.close(); });

  // ---------- Seguridad ----------
  app.addHook('onRequest', async (req, rep) => {
    rep.headers({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Cross-Origin-Opener-Policy': 'same-origin',
      // Otra web no puede incrustar las fotos ni los videos de esta.
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://tile.openstreetmap.org https://randomuser.me; media-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
    });
    if (config.produccion) rep.header('Strict-Transport-Security', 'max-age=31536000');
    if (req.url.startsWith('/api/')) rep.header('Cache-Control', 'no-store');
    // Nadie puede enviar formularios desde otra página usando la sesión de alguien.
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      const origen = req.headers.origin;
      const propio = config.urlPublica || `${req.protocol}://${req.headers.host}`;
      if (origen ? origen !== propio : req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') throw new Aviso('Solicitud rechazada: viene de otra página.', 403);
    }
  });

  app.setErrorHandler((error: Error & { validation?: unknown; statusCode?: number }, req, rep) => {
    if (error instanceof Aviso) return rep.code(error.estado).send({ error: error.message, campo: error.campo });
    if (error.validation) return rep.code(400).send({ error: 'Hay datos que faltan o no son válidos.' });
    if (error.statusCode && error.statusCode < 500) return rep.code(error.statusCode).send({ error: error.statusCode === 413 ? 'El archivo es demasiado grande.' : 'No se pudo completar la solicitud.' });
    console.error(req.method, req.url, error);
    return rep.code(500).send({ error: 'Algo falló de nuestro lado. Intenta de nuevo en un momento.' });
  });

  async function limitar(req: FastifyRequest, nombre: string, maximo: number, segundos: number, extra = '') {
    if (await cache.contar(`limite:${nombre}:${req.ip}:${extra}`, segundos) > maximo) throw new Aviso('Demasiados intentos seguidos. Espera unos minutos.', 429);
  }
  const usuario = (req: FastifyRequest): Usuario | undefined => cuentas.deSesion(req.cookies[GALLETA]);
  const exigir = (req: FastifyRequest) => {
    const u = usuario(req);
    if (!u) throw new Aviso('Inicia sesión para continuar.', 401);
    return u;
  };
  const ponerSesion = (rep: FastifyReply, id: number) => rep.setCookie(GALLETA, cuentas.abrirSesion(id), { path: '/', httpOnly: true, sameSite: 'lax', secure: config.urlPublica.startsWith('https:'), maxAge: DIAS_SESION * 86400 });

  const guardado = async (clave: string, segundos: number, crear: () => unknown) => {
    const previo = await cache.leer(clave);
    if (previo) return JSON.parse(previo);
    const valor = crear();
    await cache.guardar(clave, JSON.stringify(valor), segundos);
    return valor;
  };

  // ---------- Público ----------
  app.get('/salud', async (_req, rep) => {
    db.prepare('SELECT 1').get();
    const bien = await cache.listo();
    return rep.code(bien ? 200 : 503).send({ bien });
  });
  app.get('/api/catalogo', () => guardado('catalogo', 60, negocio.catalogo));
  app.get('/api/disponibilidad', () => guardado('disponibilidad', 30, negocio.disponibilidad));
  app.get('/api/medios', async () => db.prepare('SELECT id, archivo, tipo, texto, ancho, alto FROM medios WHERE visible = 1 ORDER BY id DESC LIMIT 40').all());
  app.get('/api/eventos', (req, rep) => {
    if (oyentes.size > 500) { rep.code(503).send({ error: 'Demasiadas conexiones.' }); return; }
    rep.hijack();
    rep.raw.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
    rep.raw.write('retry: 8000\n\n');
    oyentes.add(rep.raw);
    req.raw.on('close', () => oyentes.delete(rep.raw));
  });

  app.post<{ Body: { lineas: Linea[]; fecha: string; cupon?: string } }>('/api/cotizar', {
    schema: { body: { type: 'object', required: ['lineas', 'fecha'], properties: { lineas: LINEAS, fecha: texto(10), cupon: texto(30) } } },
  }, async (req) => {
    // Probar cupones al azar se corta pronto; cotizar sin cupón, no.
    if (req.body.cupon) await limitar(req, 'cupon', 30, 600);
    return negocio.cotizar(req.body.lineas, req.body.fecha, req.body.cupon);
  });

  app.post<{ Body: DatosPedido }>('/api/pedidos', {
    schema: {
      body: {
        type: 'object', required: ['nombre', 'telefono', 'entrega', 'fecha', 'lineas'],
        properties: {
          nombre: texto(80), telefono: texto(25), correo: texto(120), negocio: { type: 'boolean' }, entrega: { enum: ['domicilio', 'granja'] },
          direccion: texto(200), fecha: texto(10), nota: texto(300), cupon: texto(30), lineas: LINEAS,
        },
      },
    },
  }, async (req, rep) => {
    await limitar(req, 'pedido', 10, 3600);
    const correo = req.body.correo?.trim();
    if (correo && !/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(correo)) throw new Aviso('Revisa el correo.', 422, 'correo');
    const p = negocio.crearPedido(req.body, usuario(req)?.id ?? null);
    await avisar();
    void enviarConfirmacion({ ...p, nombre: req.body.nombre, correo, fecha: req.body.fecha });
    return rep.code(201).send(p);
  });
  app.get<{ Params: { codigo: string }; Querystring: { llave?: string } }>('/api/pedidos/:codigo', async (req) => {
    await limitar(req, 'consulta', 120, 600);
    return negocio.pedidoPublico(req.params.codigo, String(req.query.llave ?? ''));
  });

  // ---------- Cuentas ----------
  const CUENTA = { type: 'object', required: ['correo', 'clave'], properties: { correo: texto(120), clave: texto(200), nombre: texto(80), telefono: texto(25) } };
  type Cuenta = { correo: string; clave: string; nombre?: string; telefono?: string };
  app.post<{ Body: Cuenta }>('/api/cuenta/registro', { schema: { body: CUENTA } }, async (req, rep) => {
    await limitar(req, 'registro', 10, 3600);
    ponerSesion(rep, await cuentas.registrar({ ...req.body, nombre: req.body.nombre ?? '' }));
    return rep.code(201).send({ bien: true });
  });
  app.post<{ Body: Cuenta }>('/api/cuenta/entrar', { schema: { body: CUENTA } }, async (req, rep) => {
    await limitar(req, 'entrar', 30, 900);
    await limitar(req, 'entrar', 8, 900, req.body.correo.trim().toLowerCase());
    ponerSesion(rep, await cuentas.verificar(req.body.correo, req.body.clave));
    return { bien: true };
  });
  app.post('/api/cuenta/salir', async (req, rep) => {
    const f = req.cookies[GALLETA];
    if (f) cuentas.cerrarSesion(f);
    rep.clearCookie(GALLETA, { path: '/' });
    return { bien: true };
  });
  app.get('/api/cuenta', async (req) => ({ usuario: usuario(req) ?? null }));
  app.get('/api/cuenta/pedidos', async (req) => negocio.pedidosDe(exigir(req).id));

  // ---------- Panel ----------
  const subidas = path.join(datos === ':memory:' ? path.join(config.raiz, 'data', 'prueba') : datos, 'subidas');
  mkdirSync(subidas, { recursive: true });
  await app.register(async (panel) => {
    panel.addHook('preHandler', async (req) => {
      if (exigir(req).rol !== 'admin') throw new Aviso('Esta cuenta no tiene acceso al panel.', 403);
    });
    rutasPanel(panel, { db, negocio, avisar, subidas });
  }, { prefix: '/api/panel' });

  // ---------- Archivos ----------
  await app.register(estaticos, { root: subidas, prefix: '/subidas/', decorateReply: false, index: false, maxAge: '30d', immutable: true });
  const interfaz = path.join(config.raiz, 'dist');
  if (existsSync(interfaz)) {
    await app.register(estaticos, {
      root: interfaz, cacheControl: false,
      setHeaders: (rep, ruta) => {
        const largo = /[\\/](recursos)[\\/]/.test(ruta) ? 'public, max-age=31536000, immutable' : /\.(webp|jpg|png|ico|mp4)$/.test(ruta) ? 'public, max-age=604800' : 'no-cache';
        rep.header('Cache-Control', largo);
      },
    });
  }
  app.setNotFoundHandler((req, rep) => {
    if (req.url.startsWith('/api/') || !existsSync(path.join(interfaz, '404.html'))) return rep.code(404).send({ error: 'No existe.' });
    return rep.code(404).type('text/html; charset=utf-8').sendFile('404.html');
  });

  return { app, db, cuentas };
}
