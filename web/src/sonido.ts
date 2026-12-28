// web/src/sonido.ts
// Amanecer en el campo, creado en el navegador: viento suave y pájaros. Solo suena si la persona lo pide.
export function crearSonido(boton: HTMLButtonElement) {
  let ctx: AudioContext | undefined, volumen: GainNode, turno = 0;

  function preparar() {
    ctx = new AudioContext();
    volumen = ctx.createGain();
    volumen.gain.value = 0;
    volumen.connect(ctx.destination);
    const buf = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let v = 0;
    for (let i = 0; i < d.length; i++) { v = (v + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = v * 3; }
    const viento = new AudioBufferSourceNode(ctx, { buffer: buf, loop: true });
    const filtro = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 420 });
    const vaiven = new OscillatorNode(ctx, { frequency: 0.07 });
    const cuanto = new GainNode(ctx, { gain: 180 });
    vaiven.connect(cuanto).connect(filtro.frequency);
    viento.connect(filtro).connect(new GainNode(ctx, { gain: 0.35 })).connect(volumen);
    viento.start(); vaiven.start();
  }
  function pajaro() {
    if (!ctx) return;
    const notas = 2 + Math.floor(Math.random() * 4);
    const base = 2200 + Math.random() * 1700;
    const lado = new StereoPannerNode(ctx, { pan: Math.random() * 1.6 - 0.8 });
    lado.connect(volumen);
    for (let i = 0; i < notas; i++) {
      const t = ctx.currentTime + i * 0.17;
      const o = new OscillatorNode(ctx, { frequency: base });
      const g = new GainNode(ctx, { gain: 0 });
      o.frequency.setValueAtTime(base * (1 + Math.random() * 0.2), t);
      o.frequency.exponentialRampToValueAtTime(base * (0.8 + Math.random() * 0.5), t + 0.11);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.045, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
      o.connect(g).connect(lado); o.start(t); o.stop(t + 0.15);
    }
    turno = window.setTimeout(pajaro, 1800 + Math.random() * 4200);
  }
  function poner(si: boolean) {
    if (si && !ctx) preparar();
    if (!ctx) return;
    boton.setAttribute('aria-pressed', String(si));
    clearTimeout(turno);
    if (si) { void ctx.resume(); pajaro(); }
    volumen.gain.setTargetAtTime(si ? 0.8 : 0, ctx.currentTime, 0.5);
    if (!si) turno = window.setTimeout(() => void ctx?.suspend(), 2500);
  }
  boton.addEventListener('click', () => poner(boton.getAttribute('aria-pressed') !== 'true'));
  document.addEventListener('visibilitychange', () => { if (document.hidden) void ctx?.suspend(); else if (boton.getAttribute('aria-pressed') === 'true') void ctx?.resume(); });
}
