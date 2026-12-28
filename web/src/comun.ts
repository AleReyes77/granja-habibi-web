// web/src/comun.ts
// Piezas compartidas por la cuenta, el pedido y el panel.
import './gestion.css';
import { $, $$, BASE, dinero, el, Fallo, fechaLarga, WHATSAPP } from './api.ts';

export interface Pedido {
  id?: number; codigo: string; llave: string; nombre: string; telefono?: string; correo?: string; negocio?: number; entrega: string; direccion: string; fecha: string;
  estado: string; pago: string; enlacePago?: string; enlace_pago?: string; subtotal: number | null; descuento: number; total: number | null; cupon: string | null; nota?: string;
  lineas: { producto: string; nombre: string; cantidad: number; precio: number | null }[];
}
export const ESTADOS: Record<string, string> = { nuevo: 'Por confirmar', confirmado: 'Confirmado', en_camino: 'En camino', entregado: 'Entregado', cancelado: 'Cancelado' };
export const PAGOS: Record<string, string> = { pendiente: 'Pendiente', pagado: 'Pagado', devuelto: 'Devuelto' };

export function avisar(texto: string, mal = false) {
  const p = el('p', { className: mal ? 'mal' : '' }, texto);
  $('#avisos').append(p);
  setTimeout(() => p.remove(), 5000);
}
export function campo(nombre: string, etiqueta: string, props: { [k: string]: unknown } = {}) {
  const id = `c-${nombre}-${Math.random().toString(36).slice(2, 7)}`;
  const entrada = Object.assign(el('input', { id, name: nombre }), props);
  return el('div', { className: 'campo' }, el('label', { htmlFor: id }, etiqueta), entrada, el('p', { className: 'error', atrib: { 'data-error': nombre, role: 'alert' } }));
}
/** Formulario que muestra cada error junto a su campo. */
export function formulario(titulo: string, boton: string, campos: Node[], enviar: (d: Record<string, string>, f: HTMLFormElement) => Promise<unknown>, clase = 'ficha') {
  const b = el('button', { className: 'boton', type: 'submit' }, boton);
  const f = el('form', { className: clase, noValidate: true }, ...(titulo ? [el('h2', {}, titulo)] : []), ...campos, b, el('p', { className: 'error', atrib: { 'data-error': 'general', role: 'alert' } }));
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    $$('.error', f).forEach((x) => { x.textContent = ''; });
    b.disabled = true;
    try {
      await enviar(Object.fromEntries([...new FormData(f)].filter(([, v]) => typeof v === 'string')) as Record<string, string>, f);
    } catch (x) {
      const m = x as Fallo;
      const p = $(`[data-error="${m.campo ?? 'general'}"]`, f) ?? $('[data-error=general]', f);
      p.textContent = m.message;
      p.parentElement?.querySelector<HTMLInputElement>('.campo > input')?.focus();
    } finally { b.disabled = false; }
  });
  return f;
}
export const lista = (p: Pedido) => el('ul', {}, ...p.lineas.map((l) => el('li', {}, `${l.cantidad} ${l.cantidad === 1 ? 'cajilla' : 'cajillas'}, ${l.nombre.charAt(0).toLowerCase()}${l.nombre.slice(1)}`)));

export function recibo(p: Pedido) {
  const orden = ['nuevo', 'confirmado', 'en_camino', 'entregado'];
  const i = orden.indexOf(p.estado);
  return el('article', { className: 'recibo' },
    el('h2', {}, `Pedido ${p.codigo}`),
    p.estado === 'cancelado' ? el('p', {}, el('span', { className: 'estado cancelado' }, 'Cancelado'))
      : el('ol', { className: 'camino' }, ...orden.map((e, j) => el('li', { className: j <= i ? 'ya' : '', atrib: j === i ? { 'aria-current': 'step' } : {} }, ESTADOS[e]!))),
    el('p', {}, `${p.entrega === 'domicilio' ? `Entrega en ${p.direccion}` : 'Retiro en la granja'}, el ${fechaLarga(p.fecha)}.`),
    lista(p),
    ...(p.descuento ? [el('p', {}, `Cupón ${p.cupon}: ${dinero(p.descuento)} menos.`)] : []),
    el('p', { className: 'suma' }, p.total === null ? 'Precio por confirmar' : dinero(p.total)),
    el('p', {}, `Pago: ${PAGOS[p.pago]!.toLowerCase()}.`),
    el('div', { className: 'botones' },
      ...(p.enlacePago ? [el('a', { className: 'boton', href: p.enlacePago, target: '_blank', rel: 'noopener noreferrer' }, 'Pagar en línea')] : []),
      el('a', { className: p.enlacePago ? 'enlace' : 'boton', target: '_blank', rel: 'noopener', href: `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(`Hola Huevos Habibí, escribo por mi pedido ${p.codigo}.`)}` }, 'Escribir por WhatsApp')));
}
export { $, $$, BASE, dinero, el, Fallo, fechaLarga };
