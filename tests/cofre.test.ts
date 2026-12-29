// tests/cofre.test.ts
// Teléfonos, correos y direcciones cifrados: nadie los lee en una copia de la base, y el panel sigue igual.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { crearApp } from '../servidor/app.ts';

const CLAVE = randomBytes(32).toString('base64url');
const TELEFONO = '8765 4321';
const CORREO = 'cliente.privado@prueba.test';
const DIRECCION = 'Del parque dos cuadras al norte';
const CONTRASENA = 'una-clave-larga';

const carpetas: string[] = [];
const carpeta = () => { const c = mkdtempSync(path.join(tmpdir(), 'habibi-cofre-')); carpetas.push(c); return c; };
after(() => { for (const c of carpetas) rmSync(c, { recursive: true, force: true, maxRetries: 5 }); });

/** Todo lo que hay en el disco: la base y sus archivos auxiliares. */
const enDisco = (c: string) => Buffer.concat(readdirSync(c).filter((f) => f.startsWith('habibi.db')).map((f) => readFileSync(path.join(c, f))));

let ip = 1;
async function abrirSitio(datos: string, clave: string) {
  const s = await crearApp({ datos, redis: '', clave });
  const pedir = (method: 'GET' | 'POST', url: string, payload?: object, cookie = '') => s.app.inject({ method, url, payload, headers: { cookie }, remoteAddress: `10.1.0.${ip++ % 250}` });
  const entrar = async (correo: string) => {
    const r = await pedir('POST', '/api/cuenta/entrar', { correo, clave: CONTRASENA });
    assert.equal(r.statusCode, 200, r.body);
    return `habibi_sesion=${r.cookies.find((x) => x.name === 'habibi_sesion')!.value}`;
  };
  return { ...s, pedir, entrar, cerrar: () => s.app.close() };
}

async function llenar(s: Awaited<ReturnType<typeof abrirSitio>>) {
  await s.cuentas.registrar({ nombre: 'Admin', correo: 'admin@prueba.test', clave: CONTRASENA }, 'admin');
  await s.cuentas.registrar({ nombre: 'Rosa Visible', correo: CORREO, telefono: TELEFONO, clave: CONTRASENA });
  const dias = (await s.pedir('GET', '/api/disponibilidad')).json() as { fecha: string; abierto: boolean }[];
  const datos = { nombre: 'Rosa Visible', telefono: TELEFONO, correo: CORREO, entrega: 'domicilio', direccion: DIRECCION, fecha: dias.find((d) => d.abierto)!.fecha, lineas: [{ producto: 'rojos-l', cantidad: 1 }] };
  const pedidos = [];
  for (const nota of ['uno', 'dos']) {
    const r = await s.pedir('POST', '/api/pedidos', { ...datos, nota });
    assert.equal(r.statusCode, 201, r.body);
    pedidos.push(r.json() as { codigo: string; llave: string });
  }
  return pedidos;
}

function nadaLegible(c: string) {
  const bytes = enDisco(c);
  assert.ok(bytes.includes('Rosa Visible'), 'la prueba está leyendo la base correcta');
  for (const dato of [TELEFONO, CORREO, DIRECCION, 'admin@prueba.test']) assert.ok(!bytes.includes(dato), `se lee «${dato}» en el disco`);
}

/** Deja la base como la creaba la versión anterior del sitio. */
function volverAtras(c: string) {
  const db = new DatabaseSync(path.join(c, 'habibi.db'));
  db.exec('DROP TABLE cofre; DROP INDEX usuarios_correo; ALTER TABLE usuarios DROP COLUMN correo_huella;');
  db.close();
}

test('en el disco no se leen teléfonos, correos ni direcciones', async () => {
  const c = carpeta();
  const s = await abrirSitio(c, CLAVE);
  await llenar(s);
  nadaLegible(c);
  await s.cerrar();
  nadaLegible(c);
});

test('el panel, el cliente y su cuenta los siguen viendo', async () => {
  const s = await abrirSitio(':memory:', CLAVE);
  const [p] = await llenar(s);
  const admin = await s.entrar('admin@prueba.test');
  const [pedido] = (await s.pedir('GET', '/api/panel/pedidos', undefined, admin)).json();
  assert.deepEqual([pedido.telefono, pedido.correo, pedido.direccion], [TELEFONO, CORREO, DIRECCION]);
  const clientes = (await s.pedir('GET', '/api/panel/clientes', undefined, admin)).json();
  assert.equal(clientes.length, 1, 'los dos pedidos son del mismo cliente');
  assert.deepEqual([clientes[0].telefono, clientes[0].correo, clientes[0].pedidos], [TELEFONO, CORREO, 2]);
  assert.equal((await s.pedir('GET', `/api/pedidos/${p!.codigo}?llave=${p!.llave}`)).json().direccion, DIRECCION);
  const { usuario } = (await s.pedir('GET', '/api/cuenta', undefined, await s.entrar(CORREO.toUpperCase()))).json();
  assert.deepEqual([usuario.correo, usuario.telefono], [CORREO, TELEFONO]);
  await s.cerrar();
});

test('al poner la clave se cifra lo que ya estaba guardado, sin dejar rastro', async () => {
  const c = carpeta();
  const antes = await abrirSitio(c, '');
  const [p] = await llenar(antes);
  await antes.cerrar();
  volverAtras(c);
  assert.ok(enDisco(c).includes(TELEFONO), 'antes sí se leía');

  const s = await abrirSitio(c, CLAVE);
  nadaLegible(c);
  await s.entrar(CORREO);
  const admin = await s.entrar('admin@prueba.test');
  const pedidos = (await s.pedir('GET', '/api/panel/pedidos', undefined, admin)).json();
  assert.deepEqual(pedidos.map((x: { telefono: string; direccion: string }) => [x.telefono, x.direccion]), [[TELEFONO, DIRECCION], [TELEFONO, DIRECCION]]);
  assert.equal((await s.pedir('GET', `/api/pedidos/${p!.codigo}?llave=${p!.llave}`)).json().direccion, DIRECCION);
  await s.cerrar();
});

test('una base de la versión anterior sigue sirviendo sin clave', async () => {
  const c = carpeta();
  const antes = await abrirSitio(c, '');
  await llenar(antes);
  await antes.cerrar();
  volverAtras(c);
  const s = await abrirSitio(c, '');
  await s.entrar(CORREO);
  await s.cerrar();
});

test('con otra clave o sin clave no arranca, y no daña los datos', async () => {
  const c = carpeta();
  const s = await abrirSitio(c, CLAVE);
  await llenar(s);
  await s.cerrar();
  await assert.rejects(() => crearApp({ datos: c, redis: '', clave: randomBytes(32).toString('base64url') }), /no es la clave/);
  await assert.rejects(() => crearApp({ datos: c, redis: '', clave: '' }), /DATOS_CLAVE/);
  const otra = await abrirSitio(c, CLAVE);
  await otra.entrar(CORREO);
  await otra.cerrar();
});

test('rechaza claves cortas o inventadas', async () => {
  for (const clave of ['granja123', 'a'.repeat(20), 'ñ'.repeat(43)]) await assert.rejects(() => crearApp({ datos: ':memory:', redis: '', clave }), /npm run clave/);
});

test('en producción no arranca sin clave', () => {
  const r = spawnSync(process.execPath, ['servidor/index.ts'], { encoding: 'utf8', timeout: 5_000, env: { ...process.env, NODE_ENV: 'production', URL_PUBLICA: 'https://granja.example', DATOS_CLAVE: '', DATOS: carpeta(), PORT: '5599' } });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /DATOS_CLAVE/);
});
