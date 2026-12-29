// servidor/crear-admin.ts
// Crea la cuenta que entra al panel: npm run admin
// La contraseña se escribe en la terminal y no se muestra ni se guarda en ningún archivo.
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { abrirBase } from './base.ts';
import { config } from './config.ts';
import { crearCuentas } from './cuentas.ts';

let oculto = false;
const salida = new Writable({ write(t, _c, listo) { if (!oculto) process.stdout.write(t); listo(); } });
const rl = createInterface({ input: process.stdin, output: salida, terminal: true });
const db = abrirBase(config.datos, config.claveDatos);
try {
  const nombre = await rl.question('Nombre: ');
  const correo = await rl.question('Correo: ');
  process.stdout.write('Contraseña (10 caracteres o más, no se verá): ');
  oculto = true;
  const clave = await rl.question('');
  oculto = false;
  await crearCuentas(db).registrar({ nombre, correo, clave }, 'admin');
  console.log('\nListo. Entra en /panel.html con ese correo.');
} catch (e) {
  oculto = false;
  console.error('\n' + (e as Error).message);
  process.exitCode = 1;
} finally {
  rl.close();
  db.close();
}
