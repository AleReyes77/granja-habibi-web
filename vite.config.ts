// vite.config.ts
// Cómo se compila la página: dist/ para el servidor y vista/ para Go Live o cPanel.
import path from 'node:path';
import { defineConfig } from 'vite';

// `vite build` crea dist/ para el servidor. `--mode vista` crea vista/: la misma página como archivos
// sueltos, para Go Live o un hosting cPanel; ahí los pedidos salen directo por WhatsApp.
export default defineConfig(({ mode }) => {
  const vista = mode === 'vista';
  const raiz = import.meta.dirname;
  const paginas = ['index', ...(vista ? [] : ['cuenta', 'pedido', 'panel'])];
  return {
    root: path.join(raiz, 'web'),
    base: vista ? './' : '/',
    build: {
      outDir: path.join(raiz, vista ? 'vista' : 'dist'), emptyOutDir: true, assetsDir: 'recursos', assetsInlineLimit: 0, target: 'es2022',
      chunkSizeWarningLimit: 700,
      rolldownOptions: { input: Object.fromEntries(paginas.map((p) => [p, path.join(raiz, 'web', `${p}.html`)])) },
    },
    server: { port: 5173, proxy: { '/api': 'http://localhost:5580', '/subidas': 'http://localhost:5580' } },
    plugins: vista ? [{
      name: 'sin-servidor',
      transformIndexHtml: (html) => html.replaceAll(/\s*<li><a href="\/cuenta\.html">.*?<\/li>/g, '').replaceAll(/((?:href|src|poster|srcset)=")(\/imagenes\/[^"]*)/g, (_, a, b) => a + b.replaceAll('/imagenes/', './imagenes/')),
    }] : [],
  };
});
