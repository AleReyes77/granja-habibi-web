// web/src/panel.ts
// Panel de la granja: pedidos, cajillas, fechas, cupones, clientes, fotos y videos.
import { $, avisar, BASE, campo, dinero, el, ESTADOS, Fallo, fechaLarga, formulario, lista, PAGOS, type Pedido } from './comun.ts';
import { pedir } from './api.ts';

const vista = $('#vista');
const centavos = (v: string) => { const t = v.trim().replace(',', '.'); if (!t) return null; const n = Math.round(Number(t) * 100); if (!Number.isFinite(n) || n < 0) throw new Fallo('Escribe el precio en córdobas, por ejemplo 185.50', undefined, 422); return n; };
const numero = (v: string) => { const t = v.trim(); if (!t) return null; const n = Number(t); if (!Number.isInteger(n) || n < 0) throw new Fallo('Escribe un número entero.', undefined, 422); return n; };
const intentar = async (f: () => Promise<unknown>, bien: string) => { try { await f(); avisar(bien); return true; } catch (e) { avisar((e as Error).message, true); return false; } };
const boton = (texto: string, f: () => unknown, clase = 'enlace') => { const b = el('button', { type: 'button', className: clase }, texto); b.addEventListener('click', f); return b; };
const tabla = (cabezas: string[], filas: (Node | string)[][], vacio: string) => filas.length
  ? el('div', { className: 'caja-tabla' }, el('table', {}, el('thead', {}, el('tr', {}, ...cabezas.map((c) => el('th', { scope: 'col' }, c)))), el('tbody', {}, ...filas.map((f) => el('tr', {}, ...f.map((c) => el('td', {}, c)))))))
  : el('p', {}, vacio);
const elegir = (nombre: string, opciones: Record<string, string>, valor: string) => {
  const id = `s-${Math.random().toString(36).slice(2, 8)}`;
  const s = el('select', { id }, ...Object.entries(opciones).map(([v, t]) => el('option', { value: v, selected: v === valor }, t)));
  return { s, caja: el('div', { className: 'campo' }, el('label', { htmlFor: id }, nombre), s) };
};

let filtro = '';
const SECCIONES: Record<string, () => Promise<Node[]>> = {
  async Pedidos() {
    const [r, ps] = await Promise.all([pedir<Record<string, number>>('panel/resumen'), pedir<Pedido[]>(`panel/pedidos${filtro ? `?estado=${filtro}` : ''}`)]);
    const cifra = (t: string, v: string) => el('div', {}, el('dt', {}, t), el('dd', {}, v));
    const f = elegir('Mostrar', { '': 'Todos', ...ESTADOS }, filtro);
    f.s.addEventListener('change', () => { filtro = f.s.value; void abrir('Pedidos'); });
    return [
      ...(r.sinPrecio ? [el('p', { className: 'aviso' }, `Hay ${r.sinPrecio} cajillas sin precio. Ponlo en «Cajillas» y el sitio mostrará el total del pedido.`)] : []),
      el('dl', { className: 'cifras' }, cifra('pedidos por confirmar', String(r.nuevos)), cifra('por entregar', String(r.porEntregar)), cifra('cajillas pendientes', String(r.cajillasPendientes)), cifra('cobrado este mes', dinero(r.cobradoMes!))),
      f.caja, ...(ps.length ? ps.map(filaPedido) : [el('p', { atrib: { style: 'margin-top:1.5rem' } }, 'No hay pedidos aquí todavía.')]),
    ];
  },
  async Cajillas() {
    const ps = await pedir<{ slug: string; nombre: string; peso: string; precio: number | null; cupo: number | null; activo: number }[]>('panel/productos');
    return [el('p', {}, 'El precio es por cajilla de 30, en córdobas. El cupo es cuántas cajillas puedes entregar por día; vacío significa sin límite.'),
      tabla(['Cajilla', 'Precio (C$)', 'Cupo por día', 'A la venta', ''], ps.map((p) => {
        const precio = el('input', { inputMode: 'decimal', value: p.precio === null ? '' : String(p.precio / 100), ariaLabel: `Precio de ${p.nombre}` });
        const cupo = el('input', { inputMode: 'numeric', value: p.cupo === null ? '' : String(p.cupo), ariaLabel: `Cupo de ${p.nombre}` });
        const activo = el('input', { type: 'checkbox', checked: !!p.activo, ariaLabel: `${p.nombre} a la venta` });
        return [p.nombre, precio, cupo, activo, boton('Guardar', () => intentar(async () => pedir(`panel/productos/${p.slug}`, 'PATCH', { precio: centavos(precio.value), cupo: numero(cupo.value), activo: activo.checked }), `${p.nombre}: guardado`))];
      }), '')];
  },
  async Fechas() {
    const [ts, cs] = await Promise.all([pedir<{ id: number; nombre: string; desde: string; hasta: string; porcentaje: number }[]>('panel/temporadas'), pedir<{ fecha: string; motivo: string }[]>('panel/cerrados')]);
    return [el('div', { className: 'dos' },
      el('section', {}, formulario('Temporada de precios', 'Guardar temporada', [campo('nombre', 'Nombre, por ejemplo Navidad'), el('div', { className: 'linea' }, campo('desde', 'Desde', { type: 'date' }), campo('hasta', 'Hasta', { type: 'date' })), campo('porcentaje', 'Cambio en el precio (%), 10 sube y -10 baja', { type: 'number', value: '10' })],
        async (d) => { await pedir('panel/temporadas', 'POST', { ...d, porcentaje: Number(d.porcentaje) }); avisar('Temporada guardada'); await abrir('Fechas'); }),
        tabla(['Temporada', 'Fechas', 'Precio', ''], ts.map((t) => [t.nombre, `${t.desde} a ${t.hasta}`, `${t.porcentaje > 0 ? '+' : ''}${t.porcentaje}%`, boton('Quitar', async () => { if (await intentar(() => pedir(`panel/temporadas/${t.id}`, 'DELETE'), 'Temporada quitada')) void abrir('Fechas'); })]), 'No hay temporadas: se usa el precio normal.')),
      el('section', {}, formulario('Día sin entregas', 'Cerrar ese día', [campo('fecha', 'Fecha', { type: 'date' }), campo('motivo', 'Motivo (opcional)')],
        async (d) => { await pedir('panel/cerrados', 'POST', d); avisar('Día cerrado'); await abrir('Fechas'); }),
        tabla(['Día', 'Motivo', ''], cs.map((c) => [fechaLarga(c.fecha), c.motivo, boton('Abrir', async () => { if (await intentar(() => pedir(`panel/cerrados/${c.fecha}`, 'DELETE'), 'Día abierto')) void abrir('Fechas'); })]), 'Solo se cierran los domingos.')))];
  },
  async Cupones() {
    const cs = await pedir<{ codigo: string; porcentaje: number; desde: string; hasta: string; usos: number; usos_max: number | null; activo: number }[]>('panel/cupones');
    return [formulario('Nuevo cupón', 'Crear cupón', [el('div', { className: 'linea' }, campo('codigo', 'Código', { maxLength: 30 }), campo('porcentaje', 'Descuento (%)', { type: 'number', value: '10' }), campo('desde', 'Desde', { type: 'date' }), campo('hasta', 'Hasta', { type: 'date' }), campo('usos_max', 'Máximo de usos', { type: 'number' }))],
      async (d) => { await pedir('panel/cupones', 'POST', { ...d, porcentaje: Number(d.porcentaje), usos_max: numero(d.usos_max!) }); avisar('Cupón creado'); await abrir('Cupones'); }),
      tabla(['Código', 'Descuento', 'Fechas', 'Usos', ''], cs.map((c) => [c.codigo, `${c.porcentaje}%`, `${c.desde} a ${c.hasta}`, `${c.usos}${c.usos_max ? ` de ${c.usos_max}` : ''}`,
        boton(c.activo ? 'Desactivar' : 'Activar', async () => { if (await intentar(() => pedir(`panel/cupones/${encodeURIComponent(c.codigo)}`, 'PATCH', { activo: !c.activo }), c.activo ? 'Cupón desactivado' : 'Cupón activado')) void abrir('Cupones'); })]), 'Todavía no hay cupones.')];
  },
  async Clientes() {
    const cs = await pedir<{ nombre: string; telefono: string; correo: string; negocio: number; pedidos: number; pagado: number; ultimo: string }[]>('panel/clientes');
    return [tabla(['Cliente', 'Teléfono', 'Correo', 'Pedidos', 'Ha pagado', 'Última entrega'], cs.map((c) => [c.nombre + (c.negocio ? ' (negocio)' : ''), el('a', { href: `tel:${c.telefono.replace(/[^\d+]/g, '')}` }, c.telefono), c.correo, String(c.pedidos), dinero(c.pagado), c.ultimo]), 'Aquí aparecerán las personas que hagan pedidos.')];
  },
  async 'Fotos y videos'() {
    const ms = await pedir<{ id: number; archivo: string; tipo: string; texto: string; visible: number }[]>('panel/medios');
    return [formulario('Subir a la galería', 'Subir', [campo('texto', 'Qué se ve en la foto o el video', { maxLength: 160 }), campo('archivo', 'Foto, o video MP4 o WebM de hasta 80 MB', { type: 'file', accept: 'image/*,video/mp4,video/webm' })],
      async (d, f) => {
        const a = (f.elements.namedItem('archivo') as HTMLInputElement).files?.[0];
        if (!a) throw new Fallo('Elige un archivo.', 'archivo', 422);
        const cuerpo = new FormData();
        cuerpo.append('texto', d.texto!); cuerpo.append('archivo', a);
        await pedir('panel/medios', 'POST', cuerpo);
        avisar('Ya está en la galería'); await abrir('Fotos y videos');
      }),
      el('div', { className: 'medios' }, ...ms.map((m) => {
        const src = `${BASE}subidas/${m.archivo}`;
        return el('figure', {}, m.tipo === 'video' ? el('video', { src, controls: true, preload: 'metadata', className: m.visible ? '' : 'oculta' }) : el('img', { src, alt: m.texto, loading: 'lazy', className: m.visible ? '' : 'oculta' }), el('figcaption', {}, m.texto),
          el('div', { className: 'botones' }, boton(m.visible ? 'Ocultar' : 'Mostrar', async () => { if (await intentar(() => pedir(`panel/medios/${m.id}`, 'PATCH', { visible: !m.visible }), m.visible ? 'Oculta' : 'Visible')) void abrir('Fotos y videos'); }),
            boton('Borrar', async () => { if (confirm(`¿Borrar «${m.texto}»? No se puede deshacer.`) && await intentar(() => pedir(`panel/medios/${m.id}`, 'DELETE'), 'Borrada')) void abrir('Fotos y videos'); })));
      }))];
  },
};

function filaPedido(p: Pedido) {
  const estado = elegir('Estado', ESTADOS, p.estado), pago = elegir('Pago', PAGOS, p.pago);
  estado.s.disabled = p.estado === 'cancelado';
  const total = campo('total', 'Total (C$)', { value: p.total === null ? '' : (p.total / 100).toFixed(2), inputMode: 'decimal' });
  const enlace = campo('enlace', 'Enlace de pago (https://)', { type: 'url', value: p.enlace_pago ?? '' });
  const digitos = p.telefono!.replace(/\D/g, '');
  const mensaje = `Hola ${p.nombre}, le escribimos de Huevos Habibí por su pedido ${p.codigo}. Puede verlo aquí: ${location.origin}${BASE}pedido.html#${p.codigo}.${p.llave}`;
  return el('article', { className: 'pedido' },
    el('div', {}, el('h3', {}, p.codigo), el('span', { className: `estado ${p.estado}` }, ESTADOS[p.estado]!), el('p', {}, `${fechaLarga(p.fecha)}. ${p.entrega === 'domicilio' ? p.direccion : 'Retira en la granja'}`), lista(p), ...(p.cupon ? [el('p', {}, `Cupón ${p.cupon}`)] : [])),
    el('div', {}, el('p', {}, el('strong', {}, p.nombre), p.negocio ? ' (negocio)' : ''), el('p', {}, p.telefono!), el('p', {}, p.correo ?? ''),
      el('a', { className: 'enlace', target: '_blank', rel: 'noopener', href: `https://wa.me/${digitos.length === 8 ? '505' + digitos : digitos}?text=${encodeURIComponent(mensaje)}` }, 'Escribir por WhatsApp')),
    el('div', { className: 'linea' }, estado.caja, pago.caja, total, enlace, boton('Guardar', async () => {
      if (estado.s.value === 'cancelado' && p.estado !== 'cancelado' && !confirm(`¿Cancelar el pedido ${p.codigo}? Se libera su cupo y no se puede reabrir.`)) return;
      const cambios: Record<string, unknown> = { pago: pago.s.value, enlace_pago: $<HTMLInputElement>('input', enlace).value.trim() };
      if (estado.s.value !== p.estado) cambios.estado = estado.s.value;
      if (await intentar(async () => pedir(`panel/pedidos/${p.id}`, 'PATCH', { ...cambios, total: centavos($<HTMLInputElement>('input', total).value) }), `${p.codigo}: guardado`)) void abrir('Pedidos');
    }, 'boton chico')));
}

let actual = 'Pedidos';
const pestanas = el('nav', { className: 'pestanas', ariaLabel: 'Panel' }, ...Object.keys(SECCIONES).map((n) => boton(n, () => void abrir(n), '')));
const contenido = el('div');
async function abrir(nombre: string) {
  actual = nombre;
  for (const b of pestanas.children) b.setAttribute('aria-current', String(b.textContent === nombre));
  try { const n = await SECCIONES[nombre]!(); if (actual === nombre) contenido.replaceChildren(...n); } catch (e) { contenido.replaceChildren(el('p', {}, (e as Error).message)); }
}

async function iniciar() {
  const { usuario } = await pedir<{ usuario: { rol: string } | null }>('cuenta');
  if (usuario?.rol !== 'admin') {
    vista.replaceChildren(...(usuario ? [el('p', { className: 'aviso' }, 'Tu cuenta no tiene acceso al panel. Entra con la cuenta de la granja.')] : []),
      formulario('Entrar', 'Entrar', [campo('correo', 'Correo', { type: 'email', autocomplete: 'email' }), campo('clave', 'Contraseña', { type: 'password', autocomplete: 'current-password' })],
        async (d) => { await pedir('cuenta/entrar', 'POST', d); await iniciar(); }));
    return;
  }
  vista.replaceChildren(pestanas, contenido);
  await abrir('Pedidos');
  // Un pedido nuevo aparece solo, salvo que se esté escribiendo en un campo.
  new EventSource(`${BASE}api/eventos`).addEventListener('cambio', () => { if (actual === 'Pedidos' && !contenido.contains(document.activeElement)) void abrir('Pedidos'); });
}
iniciar().catch((e: Error) => vista.replaceChildren(el('p', {}, e.message)));
