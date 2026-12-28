// web/src/pedido.ts
// Cajillas, precios, calendario y formulario de pedido.
import { $, $$, abrirWhatsApp, BASE, dinero, el, Fallo, fechaLarga, pedir, WHATSAPP, type Dia, type Linea, type Producto } from './api.ts';

export async function crearPedido(irA: (destino: Element) => void) {
  const form = $<HTMLFormElement>('#pedido');
  const calendario = $('.calendario', form);
  const cuentas = $$<HTMLDivElement>('.cuenta', form);
  const campo = (n: string) => form.elements.namedItem(n) as HTMLInputElement;
  let productos: Producto[] = [];
  let dias: Dia[] = diasLocales();
  let conServidor = false;
  let turnoCotizar = 0, ultima = 0;

  const cantidad = (c: HTMLElement) => {
    const n = Math.floor(Number($<HTMLInputElement>('input', c).value));
    return Number.isFinite(n) ? Math.min(500, Math.max(0, n)) : 0;
  };
  const lineas = (): Linea[] => cuentas.map((c) => ({ producto: c.dataset.slug!, cantidad: cantidad(c) })).filter((l) => l.cantidad > 0);
  const fecha = () => (form.elements.namedItem('fecha') as RadioNodeList | HTMLInputElement | null)?.value ?? '';
  const nombre = (slug: string) => { const [c, t] = slug.split('-'); return `${c} ${t!.toUpperCase()}`; };
  const cajillas = (n: number) => `${n} ${n === 1 ? 'cajilla' : 'cajillas'}`;
  const listado = (ls: Linea[]) => ls.map((l) => `${cajillas(l.cantidad)} de huevos ${nombre(l.producto)}`);

  function error(nombreCampo: string, texto: string) {
    const p = $(`[data-error="${nombreCampo}"]`, form) ?? $('[data-error=general]', form);
    p.textContent = texto;
    const entrada = form.elements.namedItem(nombreCampo);
    if (entrada instanceof HTMLInputElement) entrada.setAttribute('aria-invalid', String(!!texto));
    return p;
  }
  const limpiar = () => $$('.error', form).forEach((e) => error(e.dataset.error!, ''));

  function diasLocales(): Dia[] {
    // Hora de Nicaragua (UTC-6), igual que el servidor.
    const hoy = Date.now() - 6 * 3600_000;
    return Array.from({ length: 30 }, (_, i) => {
      const d = new Date(hoy + (i + 1) * 86400_000);
      return { fecha: d.toISOString().slice(0, 10), abierto: d.getUTCDay() !== 0, quedan: {} };
    });
  }
  function pintarCalendario() {
    const elegida = fecha();
    const pedidas = lineas();
    const primero = (new Date(dias[0]!.fecha + 'T12:00:00').getDay() + 6) % 7;
    calendario.replaceChildren(...['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((d) => el('span', { atrib: { 'aria-hidden': 'true' } }, d)));
    for (let i = 0; i < primero; i++) calendario.append(el('i'));
    dias.forEach((d, i) => {
      const cabe = pedidas.every((l) => { const q = d.quedan[l.producto]; return q == null || q >= l.cantidad; });
      const f = new Date(d.fecha + 'T12:00:00');
      const radio = el('input', { type: 'radio', name: 'fecha', value: d.fecha, disabled: !d.abierto || !cabe, checked: d.fecha === elegida && d.abierto && cabe, ariaLabel: fechaLarga(d.fecha) + (d.abierto ? (cabe ? '' : ', sin cupo para tu pedido') : ', sin entregas') });
      const mes: (Node | string)[] = i === 0 || f.getDate() === 1 ? [el('small', {}, f.toLocaleDateString('es-NI', { month: 'short' }))] : [];
      const dia = el('label', {}, radio, el('span', {}, String(f.getDate()), ...mes));
      calendario.append(dia);
    });
  }

  function pintar() {
    const ls = lineas();
    for (const c of cuentas) c.classList.toggle('lleva', cantidad(c) > 0);
    const total = ls.reduce((s, l) => s + l.cantidad, 0);
    const f = fecha();
    $('.resumen', form).textContent = total ? `${cajillas(total)}, ${total * 30} huevos${f ? `, para el ${fechaLarga(f)}` : ''}.` : 'Todavía no has elegido cajillas.';
    if (!conServidor) return;
    clearTimeout(turnoCotizar);
    turnoCotizar = window.setTimeout(cotizar, 250);
  }
  async function cotizar() {
    const caja = $('.total', form);
    const yo = ++ultima;
    const ls = lineas();
    if (!ls.length) { caja.textContent = ''; return; }
    try {
      const c = await pedir<{ total: number | null; descuento: number; cupon: string | null; porcentajeCupon: number }>('cotizar', 'POST', { lineas: ls, fecha: fecha() || dias.find((d) => d.abierto)!.fecha, cupon: campo('cupon').value });
      if (yo !== ultima) return;
      error('cupon', ''); error('lineas', '');
      caja.textContent = c.total === null ? '' : dinero(c.total);
      const r = $('.resumen', form);
      if (c.total === null) r.append(' Te confirmamos el precio por WhatsApp.');
      if (c.cupon) r.append(` Cupón ${c.cupon}: ${c.porcentajeCupon}% menos.`);
    } catch (e) {
      if (yo !== ultima) return;
      if (e instanceof Fallo && e.campo) error(e.campo, e.message);
      caja.textContent = '';
    }
  }

  async function cargar() {
    try {
      const [c, d] = await Promise.all([pedir<{ productos: Producto[]; temporada: string | null }>('catalogo'), pedir<Dia[]>('disponibilidad')]);
      productos = c.productos; dias = d; conServidor = true;
    } catch (e) {
      // 404: no hay servidor, solo archivos. Otro fallo: se conserva lo que ya había.
      if (!conServidor) form.classList.add('solo-whatsapp');
      return;
    }
    form.classList.remove('solo-whatsapp');
    const activos = new Map(productos.map((p) => [p.slug, p]));
    for (const c of cuentas) {
      const fuera = !activos.has(c.dataset.slug!);
      c.classList.toggle('fuera', fuera);
      $$<HTMLInputElement | HTMLButtonElement>('input, button', c).forEach((x) => { x.disabled = fuera; });
      if (fuera) $<HTMLInputElement>('input', c).value = '0';
    }
    const manana = dias.find((d) => d.abierto);
    for (const p of $$('[data-precio]')) {
      const x = activos.get(p.dataset.precio!);
      p.textContent = !x ? 'No disponible' : x.precio === null ? 'Precio por WhatsApp' : `${dinero(x.precio)} la cajilla`;
    }
    for (const p of $$('[data-quedan]')) {
      const q = manana?.quedan[p.dataset.quedan!];
      p.textContent = q == null || !manana ? 'Disponibilidad por confirmar' : q > 0 ? `Quedan ${q} para el ${fechaLarga(manana.fecha)}` : `Agotado para el ${fechaLarga(manana.fecha)}`;
    }
    for (const b of $$<HTMLButtonElement>('[data-agregar]')) b.disabled = !activos.has(b.dataset.agregar!);
    pintarCalendario();
    pintar();
  }

  // ---------- Eventos ----------
  function poner(c: HTMLElement, n: number) {
    $<HTMLInputElement>('input', c).value = String(Math.min(500, Math.max(0, n)));
    error('lineas', '');
    pintarCalendario();
    pintar();
  }
  for (const c of cuentas) {
    const [menos, mas] = $$('button', c);
    menos!.addEventListener('click', () => poner(c, cantidad(c) - 1));
    mas!.addEventListener('click', () => poner(c, cantidad(c) + 1));
    $('input', c).addEventListener('change', () => poner(c, cantidad(c)));
  }
  form.addEventListener('input', (e) => { const t = e.target as HTMLInputElement; if (t.name && t.name !== 'cupon') error(t.name, ''); });
  form.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.name === 'entrega') $('[data-solo=domicilio]', form).hidden = t.value === 'granja';
    if (t.name === 'fecha') { error('fecha', ''); pintar(); }
    if (t.name === 'cupon') { error('cupon', ''); pintar(); }
  });
  for (const b of $$('[data-agregar]')) {
    b.addEventListener('click', () => {
      const c = cuentas.find((x) => x.dataset.slug === b.dataset.agregar)!;
      poner(c, cantidad(c) + 1);
      irA($('#pedidos'));
    });
  }
  $('[data-negocio]').addEventListener('click', () => { campo('negocio').checked = true; });

  function mensaje(codigo?: string) {
    const direccion = campo('direccion').value.trim();
    const domicilio = (form.elements.namedItem('entrega') as RadioNodeList).value === 'domicilio';
    return ['Hola Huevos Habibí, quiero hacer un pedido:', ...(codigo ? [`Pedido ${codigo}`] : []), ...listado(lineas()).map((l) => `• ${l}`),
      `• Día: ${fechaLarga(fecha())}`, `• Entrega: ${domicilio ? `a domicilio, ${direccion}` : 'retiro en la granja'}`,
      ...(campo('negocio').checked ? ['• Es para un negocio (por mayor)'] : []), `• Nombre: ${campo('nombre').value.trim()}`, `• Teléfono: ${campo('telefono').value.trim()}`].join('\n');
  }
  function revisar() {
    limpiar();
    const fallas: [string, string][] = [];
    if (!lineas().length) fallas.push(['lineas', 'Agrega al menos una cajilla.']);
    if (!fecha()) fallas.push(['fecha', 'Elige el día de entrega.']);
    if (campo('nombre').value.trim().length < 2) fallas.push(['nombre', 'Escribe tu nombre.']);
    if (campo('telefono').value.replace(/\D/g, '').length < 8) fallas.push(['telefono', 'Escribe un teléfono de 8 dígitos.']);
    if ((form.elements.namedItem('entrega') as RadioNodeList).value === 'domicilio' && campo('direccion').value.trim().length < 4) fallas.push(['direccion', 'Escribe la dirección de entrega.']);
    const ps = fallas.map(([c, t]) => error(c, t));
    if (ps[0]) irA(ps[0].closest('.campo, fieldset')!);
    return !ps.length;
  }
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!revisar()) return;
    if (!conServidor) { abrirWhatsApp(mensaje()); return; }
    const boton = $<HTMLButtonElement>('[type=submit]', form);
    boton.disabled = true;
    try {
      const p = await pedir<{ codigo: string; llave: string; total: number | null }>('pedidos', 'POST', {
        nombre: campo('nombre').value, telefono: campo('telefono').value, correo: campo('correo').value, negocio: campo('negocio').checked,
        entrega: (form.elements.namedItem('entrega') as RadioNodeList).value, direccion: campo('direccion').value, fecha: fecha(), cupon: campo('cupon').value, lineas: lineas(),
      });
      const hecho = $('#hecho');
      const texto = mensaje(p.codigo);
      hecho.replaceChildren(
        el('h3', {}, 'Recibimos tu pedido'),
        el('p', {}, `Tu código es ${p.codigo}. Envíalo por WhatsApp para confirmar ${p.total === null ? 'el precio y ' : ''}la hora de entrega el ${fechaLarga(fecha())}.`),
        el('div', { className: 'acciones' },
          el('a', { className: 'boton', href: `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(texto)}`, target: '_blank', rel: 'noopener' }, 'Enviar por WhatsApp'),
          el('a', { className: 'enlace', href: `${BASE}pedido.html#${p.codigo}.${p.llave}` }, 'Ver mi pedido')),
      );
      form.hidden = true; hecho.hidden = false;
      dispatchEvent(new Event('cambio-de-alto'));
      irA($('#pedidos'));
      hecho.focus({ preventScroll: true });
    } catch (x) {
      const f = x as Fallo;
      const p = error(f.campo ?? 'general', f.message);
      irA(p.closest('.campo, fieldset, .cierre')!);
      if (f.estado === 409) void cargar();
    } finally {
      boton.disabled = false;
    }
  });

  pintarCalendario();
  await cargar();
  if (conServidor) {
    // Si la persona inició sesión, no tiene que volver a escribir sus datos.
    pedir<{ usuario: { nombre: string; telefono: string; correo: string } | null }>('cuenta').then(({ usuario }) => {
      if (usuario) for (const c of ['nombre', 'telefono', 'correo'] as const) campo(c).value ||= usuario[c];
    }).catch(() => {});
    // Cupos en vivo: si alguien más pide, el calendario se actualiza solo.
    const vivo = new EventSource(`${BASE}api/eventos`);
    let turno = 0;
    vivo.addEventListener('cambio', () => { clearTimeout(turno); turno = window.setTimeout(cargar, 400 + Math.random() * 800); });
  }
}
