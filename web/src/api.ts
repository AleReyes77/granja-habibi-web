// web/src/api.ts
// Conversación con el servidor. Si el sitio está subido solo como archivos, todo sigue por WhatsApp.
export const BASE = import.meta.env.BASE_URL;
export const WHATSAPP = '50587035575';

export interface Linea { producto: string; cantidad: number }
export interface Producto { slug: string; color: string; talla: string; nombre: string; precio: number | null }
export interface Dia { fecha: string; abierto: boolean; quedan: Record<string, number | null> }
export class Fallo extends Error {
  constructor(mensaje: string, readonly campo: string | undefined, readonly estado: number) { super(mensaje); }
}

export async function pedir<T>(ruta: string, metodo = 'GET', cuerpo?: unknown): Promise<T> {
  if (import.meta.env.MODE === 'vista') throw new Fallo('Esta copia del sitio no tiene servidor.', undefined, 404);
  let r: Response;
  try {
    r = await fetch(`${BASE}api/${ruta}`, {
      method: metodo,
      ...(cuerpo instanceof FormData ? { body: cuerpo } : cuerpo === undefined ? {} : { body: JSON.stringify(cuerpo), headers: { 'Content-Type': 'application/json' } }),
    });
  } catch {
    throw new Fallo('No hay conexión. Revisa tu internet e intenta de nuevo.', undefined, 0);
  }
  const datos = r.headers.get('content-type')?.includes('json') ? await r.json() : null;
  if (!r.ok || datos === null) throw new Fallo(datos?.error ?? 'No se pudo completar. Intenta de nuevo.', datos?.campo, r.ok ? 404 : r.status);
  return datos as T;
}

export const dinero = (centavos: number) => 'C$' + (centavos / 100).toLocaleString('es-NI', { minimumFractionDigits: centavos % 100 ? 2 : 0, maximumFractionDigits: 2 });
export const fechaLarga = (f: string) => new Date(f + 'T12:00:00').toLocaleDateString('es-NI', { weekday: 'long', day: 'numeric', month: 'long' });

type Props<K extends keyof HTMLElementTagNameMap> = Partial<Omit<HTMLElementTagNameMap[K], 'style'>> & { atrib?: Record<string, string> };
/** Crea un elemento con texto seguro (nunca HTML que venga de datos). */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props<K> = {}, ...hijos: (Node | string)[]): HTMLElementTagNameMap[K] {
  const { atrib, ...resto } = props;
  const e = document.createElement(tag);
  Object.assign(e, resto);
  for (const [k, v] of Object.entries(atrib ?? {})) e.setAttribute(k, v);
  e.append(...hijos);
  return e;
}
export const $ = <T extends Element = HTMLElement>(s: string, en: ParentNode = document) => en.querySelector<T>(s)!;
export const $$ = <T extends Element = HTMLElement>(s: string, en: ParentNode = document) => [...en.querySelectorAll<T>(s)];

/** Abre WhatsApp en otra pestaña; si el navegador la bloquea, en esta misma. */
export function abrirWhatsApp(texto: string) {
  const url = `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(texto)}`;
  const v = window.open(url, '_blank');
  if (v) v.opener = null; else location.href = url;
}
