// servidor/cache.ts
// Caché y límite de intentos: usa Redis si hay REDIS_URL; si no, la memoria del proceso.
import { Redis } from 'ioredis';

export interface Cache {
  leer(clave: string): Promise<string | null>;
  guardar(clave: string, valor: string, segundos: number): Promise<void>;
  borrar(clave: string): Promise<void>;
  /** Suma un intento y devuelve cuántos van dentro de la ventana. */
  contar(clave: string, segundos: number): Promise<number>;
  listo(): Promise<boolean>;
  cerrar(): Promise<void>;
}

function enMemoria(): Cache {
  const m = new Map<string, { v: string; vence: number }>();
  const vivo = (k: string) => {
    const e = m.get(k);
    if (e && e.vence > Date.now()) return e;
    m.delete(k);
    return undefined;
  };
  const limpieza = setInterval(() => { for (const k of m.keys()) vivo(k); }, 60_000);
  limpieza.unref();
  return {
    leer: async (k) => vivo(k)?.v ?? null,
    guardar: async (k, v, s) => { m.set(k, { v, vence: Date.now() + s * 1000 }); },
    borrar: async (k) => { m.delete(k); },
    contar: async (k, s) => {
      const e = vivo(k);
      if (e) { e.v = String(Number(e.v) + 1); return Number(e.v); }
      m.set(k, { v: '1', vence: Date.now() + s * 1000 });
      return 1;
    },
    listo: async () => true,
    cerrar: async () => clearInterval(limpieza),
  };
}

function enRedis(url: string): Cache {
  const r = new Redis(url, { keyPrefix: 'habibi:', maxRetriesPerRequest: 2 });
  r.on('error', (e: Error) => console.error('Redis:', e.message));
  return {
    // Si Redis se cae, el sitio sigue leyendo de la base.
    leer: (k) => r.get(k).catch(() => null),
    guardar: async (k, v, s) => { await r.set(k, v, 'EX', s).catch(() => null); },
    borrar: async (k) => { await r.del(k).catch(() => null); },
    contar: async (k, s) => {
      const res = await r.multi().incr(k).expire(k, s, 'NX').exec();
      return Number(res?.[0]?.[1] ?? 1);
    },
    listo: async () => (await r.ping().catch(() => '')) === 'PONG',
    cerrar: async () => { r.disconnect(); },
  };
}

export const crearCache = (url: string): Cache => (url ? enRedis(url) : enMemoria());
