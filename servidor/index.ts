// servidor/index.ts
// Arranque del servidor.
import { crearApp } from './app.ts';
import { config } from './config.ts';

const { app } = await crearApp({ registro: true });
await app.listen({ host: config.host, port: config.puerto });
console.log(`Huevos Habibí listo en ${config.urlPublica || `http://localhost:${config.puerto}`}`);
for (const senal of ['SIGINT', 'SIGTERM'] as const) process.once(senal, () => { void app.close().then(() => process.exit(0)); });
