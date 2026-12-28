// web/src/ver-pedido.ts
// Seguimiento de un pedido en vivo.
import { $, BASE, el, Fallo, recibo, type Pedido } from './comun.ts';
import { pedir } from './api.ts';

// La llave viaja después del # y así no queda en los registros del servidor ni en otras páginas.
async function mostrar() {
  const [codigo = '', llave = ''] = location.hash.slice(1).split('.');
  try {
    if (!codigo || !llave) throw new Fallo('Abre esta página desde el enlace de tu pedido.', undefined, 404);
    const p = await pedir<Pedido>(`pedidos/${encodeURIComponent(codigo)}?llave=${encodeURIComponent(llave)}`);
    $('#vista').replaceChildren(recibo(p));
  } catch (e) {
    $('#vista').replaceChildren(el('p', {}, (e as Error).message), el('p', {}, el('a', { className: 'boton', href: `${BASE}#pedidos` }, 'Hacer un pedido')));
  }
}
addEventListener('hashchange', mostrar);
void mostrar();
new EventSource(`${BASE}api/eventos`).addEventListener('cambio', mostrar);
