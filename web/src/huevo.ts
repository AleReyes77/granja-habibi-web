// web/src/huevo.ts
// La forma de huevo que comparten la escena 3D y las transiciones de la página.

/** Medio ancho del huevo a la altura t (0 = punta, 1 = base), con alto 1. */
export function perfil(t: number) {
  const y = t * 2 - 1;
  return 0.385 * Math.sqrt(Math.max(0, 1 - y * y)) * (1 + 0.17 * y - 0.03 * y * y);
}

const PASOS = 30;
const LADO = Array.from({ length: PASOS + 1 }, (_, i) => {
  const t = (1 - Math.cos((i / PASOS) * Math.PI)) / 2;
  return [perfil(t), t - 0.5] as const;
});

/** Recorte CSS con forma de huevo, en píxeles. */
export function recorte(cx: number, cy: number, alto: number) {
  let s = 'polygon(';
  for (const [x, y] of LADO) s += `${(cx + x * alto).toFixed(1)}px ${(cy + y * alto).toFixed(1)}px,`;
  for (let i = PASOS - 1; i > 0; i--) s += `${(cx - LADO[i]![0] * alto).toFixed(1)}px ${(cy + LADO[i]![1] * alto).toFixed(1)}px,`;
  return s.slice(0, -1) + ')';
}

export const limitar = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const mezclar = (a: number, b: number, t: number) => a + (b - a) * t;
export const suave = (t: number) => t * t * (3 - 2 * t);
