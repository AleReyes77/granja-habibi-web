// servidor/config.ts
// Toda la configuración sale de variables de entorno (ver .env.ejemplo).
import { existsSync } from 'node:fs';
import path from 'node:path';

const raiz = path.resolve(import.meta.dirname, '..');
if (existsSync(path.join(raiz, '.env'))) process.loadEnvFile(path.join(raiz, '.env'));

const env = process.env;

export const config = {
  raiz,
  produccion: env.NODE_ENV === 'production',
  host: env.HOST || '127.0.0.1',
  puerto: Number(env.PORT) || 5580,
  // Dirección pública; con ella se comprueba el origen de los formularios.
  urlPublica: (env.URL_PUBLICA || '').replace(/\/+$/, ''),
  detrasDeProxy: env.DETRAS_DE_PROXY === '1',
  datos: path.resolve(raiz, env.DATOS || 'data'),
  // Cifra teléfonos, correos y direcciones. Se crea con npm run clave.
  claveDatos: (env.DATOS_CLAVE || '').trim(),
  redis: env.REDIS_URL || '',
  smtp: env.SMTP_URL || '',
  correoRemitente: env.CORREO_REMITENTE || '',
  correoGranja: env.CORREO_GRANJA || '',
  whatsapp: '50587035575',
};

if (config.produccion && !config.urlPublica) {
  throw new Error('En producción hace falta URL_PUBLICA, por ejemplo https://granjahabibi.com.ni');
}
if (config.produccion && !config.claveDatos) {
  throw new Error('En producción hace falta DATOS_CLAVE para cifrar los datos de los clientes: crea una con npm run clave');
}
