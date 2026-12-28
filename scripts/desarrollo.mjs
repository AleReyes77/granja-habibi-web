// scripts/desarrollo.mjs
// Servidor y página con recarga al guardar: http://localhost:5173
import { spawn } from 'node:child_process';
const hijos = [['--watch', 'servidor/index.ts'], ['node_modules/vite/bin/vite.js']].map((a) => spawn(process.execPath, a, { stdio: 'inherit' }));
for (const h of hijos) h.on('exit', (c) => { hijos.forEach((x) => x.kill()); process.exit(c ?? 0); });
