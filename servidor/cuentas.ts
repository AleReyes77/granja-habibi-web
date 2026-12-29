// servidor/cuentas.ts
// Registro, inicio de sesión y sesiones. Las claves se guardan con scrypt y las sesiones como huella SHA-256.
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { Base } from './base.ts';
import { Aviso } from './negocio.ts';

const derivar = promisify(scrypt) as (clave: string, sal: Buffer, largo: number) => Promise<Buffer>;
const huella = (t: string) => createHash('sha256').update(t).digest('hex');
export const DIAS_SESION = 30;

export interface Usuario { id: number; correo: string; nombre: string; telefono: string; rol: 'cliente' | 'admin' }

export async function cifrar(clave: string) {
  const sal = randomBytes(16);
  return `${sal.toString('base64')}:${(await derivar(clave, sal, 64)).toString('base64')}`;
}
async function coincide(clave: string, guardada: string) {
  const [sal, esperado] = guardada.split(':');
  const a = Buffer.from(esperado!, 'base64');
  return timingSafeEqual(a, await derivar(clave, Buffer.from(sal!, 'base64'), a.length));
}

export function crearCuentas(db: Base) {
  // Se compara contra esta clave cuando el correo no existe, para tardar siempre lo mismo.
  const senuelo = cifrar(randomBytes(12).toString('hex'));

  async function registrar(d: { correo: string; nombre: string; telefono?: string; clave: string }, rol: 'cliente' | 'admin' = 'cliente') {
    const correo = d.correo.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) throw new Aviso('Revisa el correo.', 422, 'correo');
    if (d.nombre.trim().length < 2) throw new Aviso('Escribe tu nombre.', 422, 'nombre');
    if (d.clave.length < 10) throw new Aviso('La contraseña necesita al menos 10 caracteres.', 422, 'clave');
    const cifrada = await cifrar(d.clave);
    try {
      return Number(db.prepare('INSERT INTO usuarios (correo,correo_huella,nombre,telefono,clave,rol) VALUES (cerrar(?),huella(?),?,cerrar(?),?,?)').run(correo, correo, d.nombre.trim(), d.telefono?.trim() ?? '', cifrada, rol).lastInsertRowid);
    } catch (e) {
      if (String(e).includes('UNIQUE')) throw new Aviso('Ya hay una cuenta con ese correo. Inicia sesión.', 409, 'correo');
      throw e;
    }
  }

  async function verificar(correo: string, clave: string) {
    const u = db.prepare('SELECT id, clave FROM usuarios WHERE correo_huella = huella(?)').get(correo.trim().toLowerCase()) as { id: number; clave: string } | undefined;
    const bien = await coincide(clave, u?.clave ?? (await senuelo));
    if (!u || !bien) throw new Aviso('El correo o la contraseña no coinciden.', 401);
    return u.id;
  }

  function abrirSesion(usuarioId: number) {
    const ficha = randomBytes(32).toString('base64url');
    db.prepare('DELETE FROM sesiones WHERE vence < ?').run(Date.now());
    db.prepare('INSERT INTO sesiones VALUES (?,?,?)').run(huella(ficha), usuarioId, Date.now() + DIAS_SESION * 86400_000);
    return ficha;
  }
  const cerrarSesion = (ficha: string) => { db.prepare('DELETE FROM sesiones WHERE huella = ?').run(huella(ficha)); };
  const deSesion = (ficha?: string) => (ficha
    ? (db.prepare('SELECT u.id, abrir(u.correo) AS correo, u.nombre, abrir(u.telefono) AS telefono, u.rol FROM sesiones s JOIN usuarios u ON u.id = s.usuario_id WHERE s.huella = ? AND s.vence > ?').get(huella(ficha), Date.now()) as Usuario | undefined)
    : undefined);

  return { registrar, verificar, abrirSesion, cerrarSesion, deSesion };
}
export type Cuentas = ReturnType<typeof crearCuentas>;
