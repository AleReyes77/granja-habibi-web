// servidor/negocio.ts
// Reglas de la granja: precios, temporadas, cupos, cupones y pedidos.
import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { PEDIDO, transaccion, type Base } from './base.ts';

/** Error que se le puede mostrar a la persona tal cual. */
export class Aviso extends Error {
  estado: number;
  campo?: string;
  constructor(mensaje: string, estado = 422, campo?: string) {
    super(mensaje);
    this.estado = estado;
    this.campo = campo;
  }
}

export const DIAS_VISIBLES = 30;
export const MAX_CAJILLAS = 500;

/** Fecha de hoy en Nicaragua (UTC-6, sin horario de verano). */
export const hoy = (ahora = Date.now()) => new Date(ahora - 6 * 3600_000).toISOString().slice(0, 10);
export const sumarDias = (fecha: string, n: number) => new Date(Date.parse(fecha + 'T00:00:00Z') + n * 86400_000).toISOString().slice(0, 10);
export const fechaValida = (f: string) => /^\d{4}-\d{2}-\d{2}$/.test(f) && !Number.isNaN(Date.parse(f)) && new Date(f + 'T00:00:00Z').toISOString().slice(0, 10) === f;
const esDomingo = (f: string) => new Date(f + 'T00:00:00Z').getUTCDay() === 0;

export interface Producto { slug: string; color: string; talla: string; nombre: string; peso: string; precio: number | null; cupo: number | null; activo: number }
export interface Linea { producto: string; cantidad: number }
export interface DatosPedido {
  nombre: string; telefono: string; correo?: string; negocio?: boolean; entrega: 'domicilio' | 'granja';
  direccion?: string; fecha: string; nota?: string; cupon?: string; lineas: Linea[];
}

export function crearNegocio(db: Base) {
  const productos = () => db.prepare('SELECT * FROM productos ORDER BY orden').all() as unknown as Producto[];

  /** Si dos temporadas se cruzan, vale la que empezó después. */
  const temporada = (fecha: string) => db.prepare('SELECT nombre, porcentaje FROM temporadas WHERE desde <= ? AND hasta >= ? ORDER BY desde DESC, id DESC LIMIT 1')
    .get(fecha, fecha) as { nombre: string; porcentaje: number } | undefined;

  const conTemporada = (precio: number | null, porcentaje = 0) => (precio === null ? null : Math.max(1, Math.round((precio * (100 + porcentaje)) / 100)));

  function catalogo() {
    const t = temporada(hoy());
    return {
      temporada: t?.nombre ?? null,
      productos: productos().filter((p) => p.activo).map((p) => ({ slug: p.slug, color: p.color, talla: p.talla, nombre: p.nombre, peso: p.peso, precio: conTemporada(p.precio, t?.porcentaje) })),
    };
  }

  const vendidos = (desde: string, hasta: string) => {
    const filas = db.prepare(`SELECT p.fecha, l.producto, SUM(l.cantidad) n FROM pedidos p JOIN lineas l ON l.pedido_id = p.id
      WHERE p.fecha BETWEEN ? AND ? AND p.estado <> 'cancelado' GROUP BY p.fecha, l.producto`).all(desde, hasta) as { fecha: string; producto: string; n: number }[];
    return new Map(filas.map((f) => [f.fecha + f.producto, f.n]));
  };

  /** Días con entrega y cuántas cajillas quedan de cada una (null = se confirma por WhatsApp). */
  function disponibilidad() {
    const desde = sumarDias(hoy(), 1);
    const hasta = sumarDias(hoy(), DIAS_VISIBLES);
    const cerrados = new Set((db.prepare('SELECT fecha FROM cerrados').all() as { fecha: string }[]).map((c) => c.fecha));
    const usados = vendidos(desde, hasta);
    const lista = productos().filter((p) => p.activo);
    return Array.from({ length: DIAS_VISIBLES }, (_, i) => {
      const fecha = sumarDias(desde, i);
      const abierto = !esDomingo(fecha) && !cerrados.has(fecha);
      const quedan = Object.fromEntries(lista.map((p) => [p.slug, p.cupo === null ? null : Math.max(0, p.cupo - (usados.get(fecha + p.slug) ?? 0))]));
      return { fecha, abierto, quedan };
    });
  }

  function cupon(codigo: string) {
    const c = db.prepare('SELECT * FROM cupones WHERE codigo = ?').get(codigo.trim().toUpperCase()) as { codigo: string; porcentaje: number; desde: string; hasta: string; usos_max: number | null; usos: number; activo: number } | undefined;
    const d = hoy();
    if (!c || !c.activo || c.desde > d || c.hasta < d) throw new Aviso('Ese cupón no existe o ya venció.', 422, 'cupon');
    if (c.usos_max !== null && c.usos >= c.usos_max) throw new Aviso('Ese cupón ya se usó todas las veces permitidas.', 422, 'cupon');
    return c;
  }

  /** Único lugar donde se calcula un total: el precio nunca viene del navegador. */
  function cotizar(lineas: Linea[], fecha: string, codigo?: string) {
    const porSlug = new Map(productos().map((p) => [p.slug, p]));
    const juntas = new Map<string, number>();
    for (const l of lineas) juntas.set(l.producto, (juntas.get(l.producto) ?? 0) + l.cantidad);
    const cajillas = [...juntas.values()].reduce((a, b) => a + b, 0);
    if (cajillas < 1) throw new Aviso('Agrega al menos una cajilla.', 422, 'lineas');
    if (cajillas > MAX_CAJILLAS) throw new Aviso(`Para más de ${MAX_CAJILLAS} cajillas escríbenos por WhatsApp.`, 422, 'lineas');
    const t = temporada(fecha);
    const detalle = [...juntas].map(([slug, cantidad]) => {
      const p = porSlug.get(slug);
      if (!p || !p.activo) throw new Aviso('Una de las cajillas ya no está disponible.', 422, 'lineas');
      return { producto: slug, nombre: p.nombre, cantidad, precio: conTemporada(p.precio, t?.porcentaje), cupo: p.cupo };
    });
    const c = codigo?.trim() ? cupon(codigo) : null;
    const subtotal = detalle.some((d) => d.precio === null) ? null : detalle.reduce((s, d) => s + d.precio! * d.cantidad, 0);
    const descuento = c && subtotal !== null ? Math.round((subtotal * c.porcentaje) / 100) : 0;
    return { detalle, cajillas, temporada: t?.nombre ?? null, cupon: c?.codigo ?? null, porcentajeCupon: c?.porcentaje ?? 0, subtotal, descuento, total: subtotal === null ? null : subtotal - descuento };
  }

  function crearPedido(d: DatosPedido, usuarioId: number | null) {
    const nombre = d.nombre.replace(/\s+/g, ' ').trim();
    if (nombre.length < 2) throw new Aviso('Escribe tu nombre.', 422, 'nombre');
    if (d.telefono.replace(/\D/g, '').length < 8) throw new Aviso('Escribe un teléfono de 8 dígitos.', 422, 'telefono');
    const direccion = (d.direccion ?? '').replace(/\s+/g, ' ').trim();
    if (d.entrega === 'domicilio' && direccion.length < 4) throw new Aviso('Escribe la dirección de entrega.', 422, 'direccion');
    if (!fechaValida(d.fecha)) throw new Aviso('Elige el día de entrega.', 422, 'fecha');

    return transaccion(db, () => {
      const dia = disponibilidad().find((x) => x.fecha === d.fecha);
      if (!dia?.abierto) throw new Aviso('Ese día no hay entregas. Elige otro.', 422, 'fecha');
      const c = cotizar(d.lineas, d.fecha, d.cupon);
      for (const l of c.detalle) {
        const quedan = dia.quedan[l.producto];
        if (quedan !== null && quedan !== undefined && l.cantidad > quedan) {
          throw new Aviso(quedan ? `Para ese día quedan ${quedan} de ${l.nombre}.` : `Para ese día ya no quedan ${l.nombre}.`, 409, 'lineas');
        }
      }
      const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
      const codigo = 'HB-' + Array.from({ length: 6 }, () => abc[randomInt(abc.length)]).join('');
      const llave = randomBytes(18).toString('base64url');
      const { lastInsertRowid } = db.prepare(`INSERT INTO pedidos (codigo,llave,usuario_id,nombre,telefono,correo,negocio,entrega,direccion,fecha,nota,cupon,subtotal,descuento,total)
        VALUES (?,?,?,?,cerrar(?),cerrar(?),?,?,cerrar(?),?,?,?,?,?,?)`).run(codigo, llave, usuarioId, nombre, d.telefono.trim(), (d.correo ?? '').trim().toLowerCase(), d.negocio ? 1 : 0, d.entrega, d.entrega === 'domicilio' ? direccion : '', d.fecha, (d.nota ?? '').trim(), c.cupon, c.subtotal, c.descuento, c.total);
      const linea = db.prepare('INSERT INTO lineas (pedido_id,producto,cantidad,precio) VALUES (?,?,?,?)');
      for (const l of c.detalle) linea.run(lastInsertRowid, l.producto, l.cantidad, l.precio);
      if (c.cupon) db.prepare('UPDATE cupones SET usos = usos + 1 WHERE codigo = ?').run(c.cupon);
      return { codigo, llave, total: c.total };
    });
  }

  const lineasDe = (id: number) => db.prepare('SELECT l.producto, p.nombre, l.cantidad, l.precio FROM lineas l JOIN productos p ON p.slug = l.producto WHERE pedido_id = ? ORDER BY p.orden').all(id);

  function pedidoPublico(codigo: string, llave: string) {
    const p = db.prepare(`SELECT ${PEDIDO} FROM pedidos WHERE codigo = ?`).get(codigo) as Record<string, unknown> | undefined;
    const a = Buffer.from(String(p?.llave ?? ''));
    const b = Buffer.from(llave);
    if (!p || a.length !== b.length || !timingSafeEqual(a, b)) throw new Aviso('No encontramos ese pedido.', 404);
    return publico(p);
  }
  function publico(p: Record<string, unknown>) {
    const { codigo, nombre, entrega, direccion, fecha, estado, pago, subtotal, descuento, total, cupon, creado, llave } = p;
    // El enlace solo sirve mientras falte pagar y el pedido siga en pie.
    const enlacePago = pago === 'pendiente' && estado !== 'cancelado' ? p.enlace_pago : '';
    return { codigo, llave, nombre, entrega, direccion, fecha, estado, pago, enlacePago, subtotal, descuento, total, cupon, creado, lineas: lineasDe(p.id as number) };
  }
  const pedidosDe = (usuarioId: number) => (db.prepare(`SELECT ${PEDIDO} FROM pedidos WHERE usuario_id = ? ORDER BY id DESC LIMIT 100`).all(usuarioId) as Record<string, unknown>[]).map(publico);

  return { productos, catalogo, disponibilidad, cotizar, crearPedido, pedidoPublico, pedidosDe, lineasDe };
}
export type Negocio = ReturnType<typeof crearNegocio>;
