// servidor/panel.ts
// Rutas del panel administrativo. Quien llega aquí ya fue comprobado como administrador.
import { randomBytes } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { open, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { FastifyInstance } from 'fastify';
import sharp from 'sharp';
import { PEDIDO, transaccion, type Base } from './base.ts';
import { Aviso, fechaValida, hoy, type Negocio } from './negocio.ts';

// Sin esto, sharp deja abierto el archivo original y Windows no permite borrarlo.
sharp.cache(false);

interface Contexto { db: Base; negocio: Negocio; avisar: () => Promise<void>; subidas: string }
const cadena = (maxLength: number, minLength = 0) => ({ type: 'string', maxLength, minLength });
const entero = (minimum: number, maximum: number) => ({ type: ['integer', 'null'], minimum, maximum });

function rango(desde: string, hasta: string) {
  if (!fechaValida(desde) || !fechaValida(hasta)) throw new Aviso('Revisa las fechas.');
  if (hasta < desde) throw new Aviso('La fecha final va antes que la inicial.');
}
const existe = (cambios: number | bigint) => { if (!Number(cambios)) throw new Aviso('Ya no existe. Recarga la página.', 404); };

export function rutasPanel(app: FastifyInstance, { db, negocio, avisar, subidas }: Contexto) {
  app.get('/resumen', async () => {
    const uno = (sql: string, ...v: string[]) => Number((db.prepare(sql).get(...v) as { n: number | null }).n ?? 0);
    const d = hoy();
    return {
      nuevos: uno("SELECT COUNT(*) n FROM pedidos WHERE estado = 'nuevo'"),
      porEntregar: uno("SELECT COUNT(*) n FROM pedidos WHERE estado IN ('confirmado','en_camino')"),
      cajillasPendientes: uno("SELECT SUM(l.cantidad) n FROM lineas l JOIN pedidos p ON p.id = l.pedido_id WHERE p.estado IN ('nuevo','confirmado','en_camino')"),
      cobradoMes: uno("SELECT SUM(total) n FROM pedidos WHERE pago = 'pagado' AND substr(fecha,1,7) = ?", d.slice(0, 7)),
      sinPrecio: uno('SELECT COUNT(*) n FROM productos WHERE activo = 1 AND precio IS NULL'),
    };
  });

  // ---------- Pedidos ----------
  app.get<{ Querystring: { estado?: string } }>('/pedidos', async (req) => {
    const e = String(req.query.estado ?? '');
    const filas = (e ? db.prepare(`SELECT ${PEDIDO} FROM pedidos WHERE estado = ? ORDER BY fecha, id LIMIT 300`).all(e) : db.prepare(`SELECT ${PEDIDO} FROM pedidos ORDER BY id DESC LIMIT 300`).all()) as Record<string, unknown>[];
    return filas.map((p) => ({ ...p, lineas: negocio.lineasDe(p.id as number) }));
  });
  app.patch<{ Params: { id: string }; Body: { estado?: string; pago?: string; enlace_pago?: string; total?: number | null } }>('/pedidos/:id', {
    schema: { body: { type: 'object', properties: { estado: { enum: ['nuevo', 'confirmado', 'en_camino', 'entregado', 'cancelado'] }, pago: { enum: ['pendiente', 'pagado', 'devuelto'] }, enlace_pago: cadena(500), total: entero(0, 1e9) } } },
  }, async (req) => {
    const b = req.body;
    if (b.enlace_pago && !/^https:\/\/[^\s"'<>]+$/.test(b.enlace_pago)) throw new Aviso('El enlace de pago debe empezar con https://');
    transaccion(db, () => {
      const p = db.prepare('SELECT * FROM pedidos WHERE id = ?').get(Number(req.params.id)) as { id: number; estado: string; pago: string; enlace_pago: string; total: number | null; cupon: string | null } | undefined;
      if (!p) throw new Aviso('Ese pedido no existe.', 404);
      if (p.estado === 'cancelado' && b.estado && b.estado !== 'cancelado') throw new Aviso('Un pedido cancelado ya liberó su cupo. Crea uno nuevo.', 409);
      db.prepare('UPDATE pedidos SET estado = ?, pago = ?, enlace_pago = ?, total = ? WHERE id = ?').run(b.estado ?? p.estado, b.pago ?? p.pago, b.enlace_pago ?? p.enlace_pago, b.total === undefined ? p.total : b.total, p.id);
      if (b.estado === 'cancelado' && p.estado !== 'cancelado' && p.cupon) db.prepare('UPDATE cupones SET usos = MAX(0, usos - 1) WHERE codigo = ?').run(p.cupon);
    });
    await avisar();
    return { bien: true };
  });

  // ---------- Cajillas ----------
  app.get('/productos', async () => negocio.productos());
  app.patch<{ Params: { slug: string }; Body: { precio: number | null; cupo: number | null; activo: boolean } }>('/productos/:slug', {
    schema: { body: { type: 'object', required: ['precio', 'cupo', 'activo'], properties: { precio: entero(1, 1e7), cupo: entero(0, 1e5), activo: { type: 'boolean' } } } },
  }, async (req) => {
    existe(db.prepare('UPDATE productos SET precio = ?, cupo = ?, activo = ? WHERE slug = ?').run(req.body.precio, req.body.cupo, req.body.activo ? 1 : 0, req.params.slug).changes);
    await avisar();
    return { bien: true };
  });

  // ---------- Temporadas ----------
  app.get('/temporadas', async () => db.prepare('SELECT * FROM temporadas ORDER BY desde DESC').all());
  app.post<{ Body: { nombre: string; desde: string; hasta: string; porcentaje: number } }>('/temporadas', {
    schema: { body: { type: 'object', required: ['nombre', 'desde', 'hasta', 'porcentaje'], properties: { nombre: cadena(60, 2), desde: cadena(10), hasta: cadena(10), porcentaje: { type: 'integer', minimum: -90, maximum: 200 } } } },
  }, async (req) => {
    const b = req.body;
    rango(b.desde, b.hasta);
    db.prepare('INSERT INTO temporadas (nombre,desde,hasta,porcentaje) VALUES (?,?,?,?)').run(b.nombre.trim(), b.desde, b.hasta, b.porcentaje);
    await avisar();
    return { bien: true };
  });
  app.delete<{ Params: { id: string } }>('/temporadas/:id', async (req) => {
    existe(db.prepare('DELETE FROM temporadas WHERE id = ?').run(Number(req.params.id)).changes);
    await avisar();
    return { bien: true };
  });

  // ---------- Días sin entrega ----------
  app.get('/cerrados', async () => db.prepare('SELECT * FROM cerrados WHERE fecha >= ? ORDER BY fecha').all(hoy()));
  app.post<{ Body: { fecha: string; motivo?: string } }>('/cerrados', {
    schema: { body: { type: 'object', required: ['fecha'], properties: { fecha: cadena(10), motivo: cadena(80) } } },
  }, async (req) => {
    if (!fechaValida(req.body.fecha)) throw new Aviso('Revisa la fecha.');
    db.prepare('INSERT OR REPLACE INTO cerrados VALUES (?,?)').run(req.body.fecha, req.body.motivo?.trim() ?? '');
    await avisar();
    return { bien: true };
  });
  app.delete<{ Params: { fecha: string } }>('/cerrados/:fecha', async (req) => {
    existe(db.prepare('DELETE FROM cerrados WHERE fecha = ?').run(req.params.fecha).changes);
    await avisar();
    return { bien: true };
  });

  // ---------- Cupones ----------
  app.get('/cupones', async () => db.prepare('SELECT * FROM cupones ORDER BY hasta DESC').all());
  app.post<{ Body: { codigo: string; porcentaje: number; desde: string; hasta: string; usos_max?: number | null } }>('/cupones', {
    schema: { body: { type: 'object', required: ['codigo', 'porcentaje', 'desde', 'hasta'], properties: { codigo: { type: 'string', pattern: '^[A-Za-z0-9-]{3,30}$' }, porcentaje: { type: 'integer', minimum: 1, maximum: 100 }, desde: cadena(10), hasta: cadena(10), usos_max: entero(1, 1e6) } } },
  }, async (req) => {
    const b = req.body;
    rango(b.desde, b.hasta);
    try {
      db.prepare('INSERT INTO cupones (codigo,porcentaje,desde,hasta,usos_max) VALUES (?,?,?,?,?)').run(b.codigo.toUpperCase(), b.porcentaje, b.desde, b.hasta, b.usos_max ?? null);
    } catch (e) {
      if (String(e).includes('UNIQUE')) throw new Aviso('Ya hay un cupón con ese código.', 409);
      throw e;
    }
    return { bien: true };
  });
  app.patch<{ Params: { codigo: string }; Body: { activo: boolean } }>('/cupones/:codigo', {
    schema: { body: { type: 'object', required: ['activo'], properties: { activo: { type: 'boolean' } } } },
  }, async (req) => {
    existe(db.prepare('UPDATE cupones SET activo = ? WHERE codigo = ?').run(req.body.activo ? 1 : 0, req.params.codigo).changes);
    return { bien: true };
  });

  // ---------- Clientes ----------
  app.get('/clientes', async () => db.prepare(`
    SELECT MAX(p.nombre) nombre, abrir(p.telefono) telefono, MAX(abrir(p.correo)) correo, MAX(p.negocio) negocio, COUNT(*) pedidos,
      SUM(CASE WHEN p.pago = 'pagado' THEN COALESCE(p.total,0) ELSE 0 END) pagado, MAX(p.fecha) ultimo, MAX(p.usuario_id IS NOT NULL) cuenta
    FROM pedidos p GROUP BY abrir(p.telefono) ORDER BY MAX(p.id) DESC LIMIT 500`).all());

  // ---------- Fotos y videos ----------
  app.get('/medios', async () => db.prepare('SELECT * FROM medios ORDER BY id DESC').all());
  app.post('/medios', async (req) => {
    const parte = await req.file();
    if (!parte) throw new Aviso('Elige una foto o un video.');
    const texto = String((parte.fields.texto as { value?: unknown } | undefined)?.value ?? '').trim().slice(0, 160);
    if (texto.length < 3) { parte.file.resume(); throw new Aviso('Describe lo que se ve en la foto o el video.', 422, 'texto'); }
    const base = randomBytes(10).toString('hex');
    const temporal = path.join(subidas, `.${base}.tmp`);
    try {
      await pipeline(parte.file, createWriteStream(temporal));
      if (parte.file.truncated) throw new Aviso('El archivo pasa de 80 MB.', 413);
      // El tipo se decide por el contenido, no por el nombre del archivo.
      const f = await open(temporal);
      const cabeza = Buffer.alloc(12);
      await f.read(cabeza, 0, 12, 0);
      await f.close();
      const mp4 = cabeza.toString('latin1', 4, 8) === 'ftyp' && !/avi[fs]|hei|mif1|msf1/.test(cabeza.toString('latin1', 8, 12));
      const webm = cabeza.readUInt32BE(0) === 0x1a45dfa3;
      let archivo: string, ancho: number | null = null, alto: number | null = null;
      if (mp4 || webm) {
        archivo = `${base}.${mp4 ? 'mp4' : 'webm'}`;
        await rename(temporal, path.join(subidas, archivo));
      } else {
        archivo = `${base}.webp`;
        const r = await sharp(temporal, { limitInputPixels: 80e6 }).rotate().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).webp({ quality: 84 }).toFile(path.join(subidas, archivo))
          .catch(() => { throw new Aviso('Ese archivo no es una foto ni un video MP4 o WebM.'); });
        ancho = r.width; alto = r.height;
      }
      db.prepare('INSERT INTO medios (archivo,tipo,texto,ancho,alto) VALUES (?,?,?,?,?)').run(archivo, mp4 || webm ? 'video' : 'foto', texto, ancho, alto);
      return { bien: true };
    } finally {
      await rm(temporal, { force: true, maxRetries: 3 }).catch((e) => console.error('No se borró el temporal:', e));
    }
  });
  app.patch<{ Params: { id: string }; Body: { visible: boolean } }>('/medios/:id', {
    schema: { body: { type: 'object', required: ['visible'], properties: { visible: { type: 'boolean' } } } },
  }, async (req) => {
    existe(db.prepare('UPDATE medios SET visible = ? WHERE id = ?').run(req.body.visible ? 1 : 0, Number(req.params.id)).changes);
    return { bien: true };
  });
  app.delete<{ Params: { id: string } }>('/medios/:id', async (req) => {
    const m = db.prepare('DELETE FROM medios WHERE id = ? RETURNING archivo').get(Number(req.params.id)) as { archivo: string } | undefined;
    if (!m) throw new Aviso('Ya no existe.', 404);
    await rm(path.join(subidas, m.archivo), { force: true });
    return { bien: true };
  });
}
