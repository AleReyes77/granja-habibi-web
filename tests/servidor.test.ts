// tests/servidor.test.ts
// Pruebas del backend con una base en memoria. Con REDIS_URL_PRUEBA se repiten sobre Redis.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { crearApp } from '../servidor/app.ts';
import { hoy, sumarDias } from '../servidor/negocio.ts';

type Ctx = Awaited<ReturnType<typeof crearApp>>;
let c: Ctx;
let admin = '';
let ip = 1;

before(async () => {
  c = await crearApp({ datos: ':memory:', redis: process.env.REDIS_URL_PRUEBA ?? '', clave: randomBytes(32).toString('base64url') });
  await c.cuentas.registrar({ nombre: 'Admin', correo: 'admin@prueba.test', clave: 'clave-de-prueba' }, 'admin');
  const r = await pedir('POST', '/api/cuenta/entrar', { correo: 'admin@prueba.test', clave: 'clave-de-prueba' });
  admin = galleta(r);
});
after(() => c.app.close());

const galleta = (r: { cookies: { name: string; value: string }[] }) => `habibi_sesion=${r.cookies.find((x) => x.name === 'habibi_sesion')!.value}`;
// Cada llamada usa otra IP para que el límite de intentos no se mezcle entre pruebas.
const pedir = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object, cookie = '', extra: Record<string, string> = {}, desde = `10.${process.pid % 250}.0.${ip++ % 250}`) =>
  c.app.inject({ method, url, payload, headers: { cookie, ...extra }, remoteAddress: desde });
async function diaAbierto(n = 0) {
  const dias = (await pedir('GET', '/api/disponibilidad')).json() as { fecha: string; abierto: boolean; quedan: Record<string, number | null> }[];
  return dias.filter((d) => d.abierto)[n]!;
}
const pedido = (fecha: string, extra = {}) => ({ nombre: 'Ana Pérez', telefono: '8888 7777', entrega: 'domicilio', direccion: 'Barrio Guanuca', fecha, lineas: [{ producto: 'rojos-l', cantidad: 2 }], ...extra });
const poner = (slug: string, precio: number | null, cupo: number | null, activo = true) => pedir('PATCH', `/api/panel/productos/${slug}`, { precio, cupo, activo }, admin);

test('el catálogo empieza sin precios inventados', async () => {
  const { productos } = (await pedir('GET', '/api/catalogo')).json();
  assert.equal(productos.length, 8);
  assert.ok(productos.every((p: { precio: unknown }) => p.precio === null));
});

test('no hay entregas los domingos ni los días cerrados', async () => {
  const dias = (await pedir('GET', '/api/disponibilidad')).json();
  assert.equal(dias.length, 30);
  assert.equal(dias[0].fecha, sumarDias(hoy(), 1));
  for (const d of dias) assert.equal(d.abierto, new Date(d.fecha + 'T00:00Z').getUTCDay() !== 0);
  const { fecha } = await diaAbierto(5);
  await pedir('POST', '/api/panel/cerrados', { fecha }, admin);
  assert.equal((await pedir('POST', '/api/pedidos', pedido(fecha))).statusCode, 422);
  await pedir('DELETE', `/api/panel/cerrados/${fecha}`, undefined, admin);
});

test('un pedido sin precio queda por confirmar y solo se ve con su llave', async () => {
  const { fecha } = await diaAbierto();
  const r = await pedir('POST', '/api/pedidos', pedido(fecha));
  assert.equal(r.statusCode, 201);
  const { codigo, llave, total } = r.json();
  assert.equal(total, null);
  assert.equal((await pedir('GET', `/api/pedidos/${codigo}?llave=${llave}`)).json().lineas[0].cantidad, 2);
  assert.equal((await pedir('GET', `/api/pedidos/${codigo}?llave=mala`)).statusCode, 404);
});

test('el precio, la temporada y el cupón se calculan en el servidor', async () => {
  const { fecha } = await diaAbierto(1);
  await poner('blancos-m', 20000, null);
  await pedir('POST', '/api/panel/temporadas', { nombre: 'Fiestas', desde: fecha, hasta: fecha, porcentaje: 10 }, admin);
  await pedir('POST', '/api/panel/cupones', { codigo: 'granja10', porcentaje: 10, desde: hoy(), hasta: fecha, usos_max: 1 }, admin);
  const lineas = [{ producto: 'blancos-m', cantidad: 3, precio: 1 }];
  const q = (await pedir('POST', '/api/cotizar', { lineas, fecha, cupon: 'GRANJA10' })).json();
  assert.deepEqual([q.subtotal, q.descuento, q.total], [66000, 6600, 59400]);
  const r = await pedir('POST', '/api/pedidos', pedido(fecha, { lineas, cupon: 'granja10', total: 1 }));
  assert.equal(r.json().total, 59400);
  assert.equal((await pedir('POST', '/api/pedidos', pedido(fecha, { lineas, cupon: 'granja10' }))).statusCode, 422);
});

test('no se vende más que el cupo del día y cancelar lo libera', async () => {
  await poner('rojos-xl', 25000, 5);
  const { fecha } = await diaAbierto(2);
  const p = (n: number) => pedido(fecha, { lineas: [{ producto: 'rojos-xl', cantidad: n }] });
  const rs = await Promise.all([p(3), p(3)].map((x) => pedir('POST', '/api/pedidos', x)));
  assert.deepEqual(rs.map((r) => r.statusCode).sort(), [201, 409]);
  assert.equal((await diaAbierto(2)).quedan['rojos-xl'], 2);
  const lista = (await pedir('GET', '/api/panel/pedidos?estado=nuevo', undefined, admin)).json();
  const id = lista.find((x: { lineas: { producto: string }[] }) => x.lineas[0]!.producto === 'rojos-xl').id;
  assert.equal((await pedir('PATCH', `/api/panel/pedidos/${id}`, { estado: 'cancelado' }, admin)).statusCode, 200);
  assert.equal((await diaAbierto(2)).quedan['rojos-xl'], 5);
  assert.equal((await pedir('PATCH', `/api/panel/pedidos/${id}`, { estado: 'nuevo' }, admin)).statusCode, 409);
});

test('rechaza datos incompletos y cantidades imposibles', async () => {
  const { fecha } = await diaAbierto();
  for (const x of [{ nombre: 'A' }, { telefono: '12' }, { direccion: '' }, { fecha: '2020-01-01' }, { fecha: '2026-02-31' }, { lineas: [] }, { lineas: [{ producto: 'nada', cantidad: 1 }] }, { correo: 'a@b.c, otro@d.e' }]) {
    assert.equal((await pedir('POST', '/api/pedidos', pedido(fecha, x))).statusCode, 422, JSON.stringify(x));
  }
  for (const cantidad of [0, -1, 501, 1.5]) assert.equal((await pedir('POST', '/api/pedidos', pedido(fecha, { lineas: [{ producto: 'rojos-l', cantidad }] }))).statusCode, 400);
});

test('cuentas: registro, sesión, pedidos propios y salida', async () => {
  const datos = { correo: 'Ana@Prueba.test', clave: 'una-clave-larga', nombre: 'Ana' };
  const r = await pedir('POST', '/api/cuenta/registro', { ...datos, rol: 'admin' });
  assert.equal(r.statusCode, 201);
  const g = galleta(r);
  const u = (await pedir('GET', '/api/cuenta', undefined, g)).json().usuario;
  assert.equal(u.rol, 'cliente');
  assert.equal(u.clave, undefined);
  assert.equal((await pedir('POST', '/api/cuenta/registro', datos)).statusCode, 409);
  assert.equal((await pedir('POST', '/api/cuenta/entrar', { ...datos, clave: 'otra-clave-mala' })).statusCode, 401);
  await pedir('POST', '/api/pedidos', pedido((await diaAbierto()).fecha), g);
  assert.equal((await pedir('GET', '/api/cuenta/pedidos', undefined, g)).json().length, 1);
  assert.equal((await pedir('GET', '/api/panel/resumen', undefined, g)).statusCode, 403);
  await pedir('POST', '/api/cuenta/salir', undefined, g);
  assert.equal((await pedir('GET', '/api/cuenta/pedidos', undefined, g)).statusCode, 401);
});

test('el panel exige sesión de administrador y rechaza otras páginas', async () => {
  for (const r of ['resumen', 'pedidos', 'productos', 'clientes', 'cupones', 'temporadas', 'cerrados', 'medios']) {
    assert.equal((await pedir('GET', `/api/panel/${r}`)).statusCode, 401, r);
    assert.equal((await pedir('GET', `/api/panel/${r}`, undefined, admin)).statusCode, 200, r);
  }
  const { fecha } = await diaAbierto();
  assert.equal((await pedir('POST', '/api/pedidos', pedido(fecha), '', { origin: 'https://otro.example' })).statusCode, 403);
  assert.equal((await pedir('POST', '/api/pedidos', pedido(fecha), '', { 'sec-fetch-site': 'cross-site' })).statusCode, 403);
});

test('el enlace de pago solo admite https y desaparece al pagar', async () => {
  const { codigo, llave } = (await pedir('POST', '/api/pedidos', pedido((await diaAbierto()).fecha))).json();
  const { id } = (await pedir('GET', '/api/panel/pedidos', undefined, admin)).json().find((p: { codigo: string }) => p.codigo === codigo);
  assert.equal((await pedir('PATCH', `/api/panel/pedidos/${id}`, { enlace_pago: 'javascript:alert(1)' }, admin)).statusCode, 422);
  await pedir('PATCH', `/api/panel/pedidos/${id}`, { enlace_pago: 'https://pagos.example/abc', total: 40000 }, admin);
  const ver = async () => (await pedir('GET', `/api/pedidos/${codigo}?llave=${llave}`)).json();
  assert.equal((await ver()).enlacePago, 'https://pagos.example/abc');
  await pedir('PATCH', `/api/panel/pedidos/${id}`, { pago: 'pagado' }, admin);
  assert.equal((await ver()).enlacePago, '');
});

test('las fotos se convierten a WebP y se rechaza lo que no es foto ni video', async () => {
  const subir = (contenido: Buffer) => {
    const b = 'xLimite';
    const payload = Buffer.concat([Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="texto"\r\n\r\nGallinas en la galera\r\n--${b}\r\nContent-Disposition: form-data; name="archivo"; filename="a.png"\r\nContent-Type: image/png\r\n\r\n`), contenido, Buffer.from(`\r\n--${b}--\r\n`)]);
    return c.app.inject({ method: 'POST', url: '/api/panel/medios', payload, headers: { cookie: admin, 'content-type': `multipart/form-data; boundary=${b}` } });
  };
  assert.equal((await subir(readFileSync('web/public/imagenes/granja/pollito-bajo-calor-480.webp'))).statusCode, 200);
  assert.equal((await subir(Buffer.from('<script>alert(1)</script>'))).statusCode, 422);
  const [m] = (await pedir('GET', '/api/medios')).json();
  assert.match(m.archivo, /\.webp$/);
  const foto = await pedir('GET', `/subidas/${m.archivo}`);
  assert.equal(foto.headers['content-type'], 'image/webp');
  await pedir('DELETE', `/api/panel/medios/${m.id}`, undefined, admin);
  assert.equal((await pedir('GET', `/subidas/${m.archivo}`)).statusCode, 404);
});

test('se cortan los intentos repetidos de contraseña', async () => {
  const estados = [];
  for (let i = 0; i < 10; i++) estados.push((await pedir('POST', '/api/cuenta/entrar', { correo: 'x@y.zz', clave: 'mala-mala-mala' }, '', {}, '10.9.9.9')).statusCode);
  assert.equal(estados.at(-1), 429);
});

test('la salud responde y las cabeceras de seguridad están puestas', async () => {
  const r = await pedir('GET', '/salud');
  assert.equal(r.statusCode, 200);
  assert.match(String(r.headers['content-security-policy']), /default-src 'self'/);
});
