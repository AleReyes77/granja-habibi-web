// web/src/cuenta.ts
// Mi cuenta: entrar, registrarse y ver los pedidos.
import { $, BASE, campo, el, formulario, recibo, type Pedido } from './comun.ts';
import { pedir } from './api.ts';

async function mostrar() {
  const vista = $('#vista');
  const { usuario } = await pedir<{ usuario: { nombre: string; rol: string } | null }>('cuenta');
  if (!usuario) {
    vista.replaceChildren(el('div', { className: 'dos' },
      formulario('Entrar', 'Entrar', [campo('correo', 'Correo', { type: 'email', autocomplete: 'email' }), campo('clave', 'Contraseña', { type: 'password', autocomplete: 'current-password' })],
        async (d) => { await pedir('cuenta/entrar', 'POST', d); await mostrar(); }),
      formulario('Crear cuenta', 'Crear cuenta', [campo('nombre', 'Tu nombre', { autocomplete: 'name' }), campo('telefono', 'Teléfono o WhatsApp', { type: 'tel', autocomplete: 'tel' }), campo('correo', 'Correo', { type: 'email', autocomplete: 'email' }), campo('clave', 'Contraseña (10 caracteres o más)', { type: 'password', autocomplete: 'new-password' })],
        async (d) => { await pedir('cuenta/registro', 'POST', d); await mostrar(); })));
    return;
  }
  const pedidos = await pedir<Pedido[]>('cuenta/pedidos');
  const salir = el('button', { className: 'enlace', type: 'button' }, 'Cerrar sesión');
  salir.addEventListener('click', async () => { await pedir('cuenta/salir', 'POST', {}); await mostrar(); });
  vista.replaceChildren(
    el('p', {}, `Hola, ${usuario.nombre}.`),
    el('div', { className: 'botones' }, el('a', { className: 'boton', href: `${BASE}#pedidos` }, 'Pedir huevos'), ...(usuario.rol === 'admin' ? [el('a', { className: 'enlace', href: `${BASE}panel.html` }, 'Ir al panel')] : []), salir),
    el('h2', {}, 'Tus pedidos'),
    ...(pedidos.length ? pedidos.map((p) => { const r = recibo(p); r.style.cssText = 'padding:1.8rem 0;border-top:1.5px solid rgb(20 38 26/.3);margin:0'; return r; }) : [el('p', {}, 'Aún no tienes pedidos. Los que hagas con tu sesión abierta aparecerán aquí.')]));
}
mostrar().catch((e: Error) => $('#vista').replaceChildren(el('p', {}, e.message)));
