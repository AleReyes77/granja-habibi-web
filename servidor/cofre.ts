// servidor/cofre.ts
// Cifra teléfonos, correos y direcciones antes de guardarlos (AES-256-GCM). La clave (DATOS_CLAVE) vive fuera de la
// base: quien consiga una copia del archivo no puede leerlos. En el SQL se usan tres funciones:
//   cerrar(texto) cifra, abrir(texto) descifra y huella(texto) da un código fijo para buscar sin descifrar.
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

const MARCA = 'c1.';
const PRUEBA = 'cofre';

function crearCofre(clave: string) {
  if (!/^[A-Za-z0-9+/_-]{43}=?$/.test(clave)) throw new Error('DATOS_CLAVE no es válida: crea una con npm run clave');
  // De la clave salen dos, una por tarea, para no usar la misma en dos algoritmos.
  const derivar = (uso: string) => Buffer.from(hkdfSync('sha256', Buffer.from(clave, 'base64'), '', `granja-habibi/${uso}`, 32));
  const cifrado = derivar('cifrado');
  const busqueda = derivar('busqueda');
  return {
    cerrar(texto: string) {
      const iv = randomBytes(12);
      const c = createCipheriv('aes-256-gcm', cifrado, iv);
      const cuerpo = Buffer.concat([c.update(texto, 'utf8'), c.final()]);
      return MARCA + Buffer.concat([iv, c.getAuthTag(), cuerpo]).toString('base64url');
    },
    abrir(guardado: string) {
      const b = Buffer.from(guardado.slice(MARCA.length), 'base64url');
      const d = createDecipheriv('aes-256-gcm', cifrado, b.subarray(0, 12), { authTagLength: 16 });
      d.setAuthTag(b.subarray(12, 28));
      return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
    },
    huella: (texto: string) => createHmac('sha256', busqueda).update(texto).digest('base64url'),
  };
}

/** Prepara la base para guardar datos cifrados y cifra lo que ya estaba. Sin clave (solo en desarrollo) guarda texto normal. */
export function instalarCofre(db: DatabaseSync, clave: string) {
  const cofre = clave ? crearCofre(clave) : null;
  const usar = (nombre: string, tarea: (t: string) => string) =>
    db.function(nombre, { directOnly: true }, (v) => (v === null || v === '' ? v : tarea(String(v))));
  usar('cerrar', (t) => cofre?.cerrar(t) ?? t);
  usar('abrir', (t) => (cofre && t.startsWith(MARCA) ? cofre.abrir(t) : t));
  usar('huella', (t) => cofre?.huella(t) ?? t);

  let limpiar = false;
  db.exec('BEGIN IMMEDIATE');
  try {
    const previo = db.prepare('SELECT prueba, limpio FROM cofre').get() as { prueba: string; limpio: number } | undefined;
    if (previo && !cofre) throw new Error('Esta base tiene datos cifrados: falta DATOS_CLAVE, la clave con la que se cifraron.');
    if (previo) {
      let sirve = false;
      try { sirve = cofre!.abrir(previo.prueba) === PRUEBA; } catch { /* otra clave */ }
      if (!sirve) throw new Error('DATOS_CLAVE no es la clave con la que se cifraron los datos de esta base.');
    }
    if (cofre) {
      if (!previo) db.prepare('INSERT INTO cofre (id, prueba) VALUES (1, ?)').run(cofre.cerrar(PRUEBA));
      // La primera vez no hay nada cifrado; después solo falta lo que no tenga la marca.
      const claro = (columna: string) => `${columna} <> ''${previo ? ` AND substr(${columna}, 1, ${MARCA.length}) <> '${MARCA}'` : ''}`;
      let cambios = Number(db.prepare(`UPDATE usuarios SET correo_huella = huella(correo), correo = cerrar(correo) WHERE ${claro('correo')}`).run().changes);
      for (const [tabla, columna] of [['usuarios', 'telefono'], ['pedidos', 'telefono'], ['pedidos', 'correo'], ['pedidos', 'direccion']] as const) {
        cambios += Number(db.prepare(`UPDATE ${tabla} SET ${columna} = cerrar(${columna}) WHERE ${claro(columna)}`).run().changes);
      }
      limpiar = cambios > 0 || !previo?.limpio;
      if (limpiar) db.exec('UPDATE cofre SET limpio = 0');
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  if (!limpiar) return;
  // SQLite deja el texto anterior en espacio libre del archivo: se reescribe entero para que no quede.
  db.exec('PRAGMA temp_store = MEMORY; VACUUM;');
  const { busy } = db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get() as { busy: number };
  if (!busy) db.exec('UPDATE cofre SET limpio = 1');
}
