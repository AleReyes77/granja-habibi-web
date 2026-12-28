// servidor/correo.ts
// Confirmaciones por correo. Sin SMTP_URL no se envía nada y el pedido sigue por WhatsApp.
import nodemailer from 'nodemailer';
import { config } from './config.ts';

const transporte = config.smtp ? nodemailer.createTransport(config.smtp) : null;

export async function enviarConfirmacion(p: { codigo: string; llave: string; nombre: string; correo?: string; fecha: string }) {
  if (!transporte || !config.correoRemitente) return;
  const enlace = `${config.urlPublica}/pedido.html#${p.codigo}.${p.llave}`;
  const mandar = (to: string, subject: string, text: string) => transporte.sendMail({ from: config.correoRemitente, to, subject, text });
  const envios = [];
  if (p.correo) envios.push(mandar(p.correo, `Recibimos tu pedido ${p.codigo}`, `Hola ${p.nombre}:\n\nRecibimos tu pedido ${p.codigo} para el ${p.fecha}. Te confirmaremos precio y hora de entrega.\n\nMíralo aquí: ${enlace}\n\nHuevos Habibí\n+505 8703 5575`));
  if (config.correoGranja) envios.push(mandar(config.correoGranja, `Pedido nuevo ${p.codigo}`, `${p.nombre} hizo un pedido para el ${p.fecha}.\n\n${config.urlPublica}/panel.html`));
  for (const r of await Promise.allSettled(envios)) if (r.status === 'rejected') console.error('Correo:', r.reason?.message);
}
