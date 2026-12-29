// servidor/base.ts
// Base de datos SQLite (incluida en Node). Los montos se guardan en centavos de córdoba.
// Teléfonos, correos y direcciones se guardan cifrados: se escriben con cerrar() y se leen con abrir() (ver cofre.ts).
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { instalarCofre } from './cofre.ts';

const ESQUEMA = `
CREATE TABLE IF NOT EXISTS usuarios (
  id INTEGER PRIMARY KEY, correo TEXT NOT NULL UNIQUE, nombre TEXT NOT NULL, telefono TEXT NOT NULL DEFAULT '',
  clave TEXT NOT NULL, rol TEXT NOT NULL DEFAULT 'cliente' CHECK (rol IN ('cliente','admin')),
  creado TEXT NOT NULL DEFAULT (datetime('now')), correo_huella TEXT
);
CREATE TABLE IF NOT EXISTS sesiones (
  huella TEXT PRIMARY KEY, usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE, vence INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS productos (
  slug TEXT PRIMARY KEY, color TEXT NOT NULL, talla TEXT NOT NULL, nombre TEXT NOT NULL, peso TEXT NOT NULL,
  precio INTEGER CHECK (precio IS NULL OR precio > 0),
  cupo INTEGER CHECK (cupo IS NULL OR cupo >= 0),
  activo INTEGER NOT NULL DEFAULT 1, orden INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS temporadas (
  id INTEGER PRIMARY KEY, nombre TEXT NOT NULL, desde TEXT NOT NULL, hasta TEXT NOT NULL,
  porcentaje INTEGER NOT NULL CHECK (porcentaje BETWEEN -90 AND 200), CHECK (hasta >= desde)
);
CREATE TABLE IF NOT EXISTS cerrados (fecha TEXT PRIMARY KEY, motivo TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS cupones (
  codigo TEXT PRIMARY KEY, porcentaje INTEGER NOT NULL CHECK (porcentaje BETWEEN 1 AND 100),
  desde TEXT NOT NULL, hasta TEXT NOT NULL, usos_max INTEGER, usos INTEGER NOT NULL DEFAULT 0, activo INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS pedidos (
  id INTEGER PRIMARY KEY, codigo TEXT NOT NULL UNIQUE, llave TEXT NOT NULL, usuario_id INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  nombre TEXT NOT NULL, telefono TEXT NOT NULL, correo TEXT NOT NULL DEFAULT '', negocio INTEGER NOT NULL DEFAULT 0,
  entrega TEXT NOT NULL CHECK (entrega IN ('domicilio','granja')), direccion TEXT NOT NULL DEFAULT '', fecha TEXT NOT NULL,
  nota TEXT NOT NULL DEFAULT '', cupon TEXT, subtotal INTEGER, descuento INTEGER NOT NULL DEFAULT 0, total INTEGER,
  estado TEXT NOT NULL DEFAULT 'nuevo' CHECK (estado IN ('nuevo','confirmado','en_camino','entregado','cancelado')),
  pago TEXT NOT NULL DEFAULT 'pendiente' CHECK (pago IN ('pendiente','pagado','devuelto')), enlace_pago TEXT NOT NULL DEFAULT '',
  creado TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS pedidos_fecha ON pedidos(fecha, estado);
CREATE INDEX IF NOT EXISTS pedidos_usuario ON pedidos(usuario_id);
CREATE TABLE IF NOT EXISTS lineas (
  pedido_id INTEGER NOT NULL REFERENCES pedidos(id) ON DELETE CASCADE, producto TEXT NOT NULL REFERENCES productos(slug),
  cantidad INTEGER NOT NULL CHECK (cantidad > 0), precio INTEGER, PRIMARY KEY (pedido_id, producto)
);
CREATE INDEX IF NOT EXISTS lineas_producto ON lineas(producto);
CREATE TABLE IF NOT EXISTS medios (
  id INTEGER PRIMARY KEY, archivo TEXT NOT NULL, tipo TEXT NOT NULL CHECK (tipo IN ('foto','video')), texto TEXT NOT NULL,
  ancho INTEGER, alto INTEGER, visible INTEGER NOT NULL DEFAULT 1, creado TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS cofre (id INTEGER PRIMARY KEY CHECK (id = 1), prueba TEXT NOT NULL, limpio INTEGER NOT NULL DEFAULT 0);`;

/** Un pedido con sus datos de contacto ya descifrados. */
export const PEDIDO = `id, codigo, llave, usuario_id, nombre, abrir(telefono) AS telefono, abrir(correo) AS correo, negocio, entrega,
  abrir(direccion) AS direccion, fecha, nota, cupon, subtotal, descuento, total, estado, pago, enlace_pago, creado`;

const TALLAS = [
  ['XL', 'Súper grandes', 'Más de 70 g'],
  ['L', 'Grandes', 'De 60 a 69 g'],
  ['M', 'Medianos', 'De 50 a 59 g'],
  ['S', 'Pequeños', 'Menos de 49 g'],
] as const;

export type Base = DatabaseSync;

export function abrirBase(carpeta: string, clave: string): Base {
  const memoria = carpeta === ':memory:';
  if (!memoria) mkdirSync(carpeta, { recursive: true });
  const db = new DatabaseSync(memoria ? ':memory:' : path.join(carpeta, 'habibi.db'));
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 4000;');
  db.exec(ESQUEMA);
  // Las bases creadas antes del cifrado no tienen esta columna.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('usuarios') WHERE name = 'correo_huella'").get()) db.exec('ALTER TABLE usuarios ADD COLUMN correo_huella TEXT');
  try {
    instalarCofre(db, clave);
  } catch (e) {
    db.close();
    throw e;
  }
  db.exec(`UPDATE usuarios SET correo_huella = huella(correo) WHERE correo_huella IS NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS usuarios_correo ON usuarios(correo_huella);`);
  // Precio y cupo empiezan vacíos: los pone la granja desde el panel, no se inventan.
  const alta = db.prepare('INSERT OR IGNORE INTO productos (slug,color,talla,nombre,peso,orden) VALUES (?,?,?,?,?,?)');
  let orden = 0;
  for (const color of ['rojos', 'blancos']) {
    for (const [talla, , peso] of TALLAS) alta.run(`${color}-${talla.toLowerCase()}`, color, talla, `Huevos ${color} ${talla}`, peso, orden++);
  }
  return db;
}

/** Ejecuta todo o nada. BEGIN IMMEDIATE evita vender dos veces el mismo cupo. */
export function transaccion<T>(db: Base, tarea: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = tarea();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
